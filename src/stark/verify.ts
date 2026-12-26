/**
 * Native `verify:nv` — STARK soundness for a ZK proof noun.
 * Returns true only when every check in `verify-inner` passes.
 */

import type {NounTree} from '../noun/types.js';
import {maryHash, proofDataDigest} from './hash.js';
import {
  countConstraints,
  mpevalUltra,
  preprocessForVersion,
  type ConstraintData,
  type TableConstraints,
} from './constraints.js';
import {
  F0,
  F1,
  fadd,
  feltEq,
  fdiv,
  finv,
  fmul,
  fpow,
  fsub,
  lift,
  type Felt,
} from './field.js';
import {friDomainLen, friRounds, verifyFri} from './fri.js';
import {
  indexToAxis,
  pathFromNoun,
  verifyMerkProof,
  type MerkData,
} from './merkle.js';
import {asAtom, asCell, readDigest} from '../noun/index.js';
import {
  bpolyChck,
  bpolyFromNoun,
  bpevalLift,
  fpolyChck,
  fpolyFromNoun,
  orderedRoot,
  type BPoly,
  type FPoly,
} from './poly.js';
import {
  parseHeights,
  parsePathBf,
  parsePuzzle,
  ProofStream,
  TAG,
} from './proof-stream.js';
import {buildTreeData, puzzleNock} from './puzzle.js';
import {fiatShamir} from './rng.js';
import {allTerminalNames, tablesForVersion} from './tables.js';

const CHAL_RD1 = 42;
const CHAL_RD2 = 36;

const xeb = (n: number): number => {
  let bits = 0;
  let x = n;
  while (x > 0) {
    bits += 1;
    x >>= 1;
  }
  return bits;
};

const gotPelt = (terms: Map<string, bigint>, name: string): Felt => [
  terms.get(`${name}-a`) ?? 0n,
  terms.get(`${name}-b`) ?? 0n,
  terms.get(`${name}-c`) ?? 0n,
];

const compress = (cs: readonly Felt[], ps: readonly Felt[]): Felt => {
  let acc: Felt = F0;
  for (let i = 0; i < cs.length; i++) acc = fadd(acc, fmul(cs[i]!, ps[i]!));
  return acc;
};

const linkingChecks = (
  subject: ReturnType<typeof buildTreeData>,
  formula: ReturnType<typeof buildTreeData>,
  product: ReturnType<typeof buildTreeData>,
  j: Felt,
  k: Felt,
  l: Felt,
  m: Felt,
  z: Felt,
  terms: Map<string, bigint>,
): boolean => {
  const debug = (reason: string): false => {
    if (process.env['ROSE_STARK_DEBUG'] === '1')
      console.error(`stark: ${reason}`);
    return false;
  };
  const ifpF = compress([j, k, l], [formula.size, formula.dyck, formula.leaf]);
  const ifpS = compress([j, k, l], [subject.size, subject.dyck, subject.leaf]);
  const memoryNc = subject.noun.tag === 'atom' ? z : fmul(z, z);
  if (!feltEq(memoryNc, gotPelt(terms, 'memory-nc'))) {
    return debug(
      `memory-nc atom=${subject.noun.tag === 'atom'} z=${z.join(',')} got=${gotPelt(terms, 'memory-nc').join(',')} keys=${[...terms.keys()].slice(0, 6).join(',')}`,
    );
  }
  const memoryKvs =
    subject.noun.tag === 'atom'
      ? fmul(z, fadd(ifpF, F0))
      : fadd(fmul(z, fadd(ifpS, m)), fmul(fmul(z, z), fadd(ifpF, F0)));
  // pscal 0 m = 0, pscal 1 m = m. The atom branch uses pscal 0 m.
  const memoryKvsFixed =
    subject.noun.tag === 'atom'
      ? fmul(z, ifpF)
      : fadd(fmul(z, fadd(ifpS, m)), fmul(fmul(z, z), ifpF));
  void memoryKvs;
  if (!feltEq(memoryKvsFixed, gotPelt(terms, 'memory-kvs'))) {
    return debug('memory-kvs');
  }
  if (!feltEq(subject.size, gotPelt(terms, 'compute-s-size'))) {
    return debug('compute-s-size');
  }
  if (!feltEq(subject.dyck, gotPelt(terms, 'compute-s-dyck'))) {
    return debug('compute-s-dyck');
  }
  if (!feltEq(subject.leaf, gotPelt(terms, 'compute-s-leaf'))) {
    return debug('compute-s-leaf');
  }
  if (!feltEq(formula.size, gotPelt(terms, 'compute-f-size'))) {
    return debug('compute-f-size');
  }
  if (!feltEq(formula.dyck, gotPelt(terms, 'compute-f-dyck'))) {
    return debug('compute-f-dyck');
  }
  if (!feltEq(formula.leaf, gotPelt(terms, 'compute-f-leaf'))) {
    return debug('compute-f-leaf');
  }
  if (!feltEq(product.size, gotPelt(terms, 'compute-e-size'))) {
    return debug('compute-e-size');
  }
  if (!feltEq(product.dyck, gotPelt(terms, 'compute-e-dyck'))) {
    return debug('compute-e-dyck');
  }
  if (!feltEq(product.leaf, gotPelt(terms, 'compute-e-leaf'))) {
    return debug('compute-e-leaf');
  }
  if (
    !feltEq(
      gotPelt(terms, 'compute-decode-mset'),
      gotPelt(terms, 'memory-decode-mset'),
    )
  ) {
    return false;
  }
  if (
    !feltEq(
      gotPelt(terms, 'compute-op0-mset'),
      gotPelt(terms, 'memory-op0-mset'),
    )
  ) {
    return false;
  }
  return true;
};

const degreeProcessing = (
  heights: readonly number[],
  constraints: Map<number, TableConstraints>,
  extra: boolean,
): {
  bound: number;
  map: Map<
    number,
    {
      boundary: ConstraintData[];
      row: ConstraintData[];
      transition: ConstraintData[];
      terminal: ConstraintData[];
      extra: ConstraintData[];
    }
  >;
} => {
  let maxDeg = 0;
  const map = new Map<
    number,
    {
      boundary: ConstraintData[];
      row: ConstraintData[];
      transition: ConstraintData[];
      terminal: ConstraintData[];
      extra: ConstraintData[];
    }
  >();
  const scale = (
    list: ConstraintData[],
    height: number,
    kind: 'boundary' | 'row' | 'transition' | 'terminal',
  ): {list: ConstraintData[]; deg: number} => {
    let deg = 0;
    const out = list.map(cd => {
      const degs = cd.degs.map(d => {
        if (kind === 'transition') return (d - 1) * (height - 1);
        if (kind === 'row') {
          if (height === 1 || d === 1) return 0;
          return d * (height - 1) - height;
        }
        if (height === 1) return 0;
        return d * (height - 1) - 1;
      });
      for (const d of degs) deg = Math.max(deg, d);
      return {degs, poly: cd.poly};
    });
    return {list: out, deg};
  };
  for (let i = 0; i < heights.length; i++) {
    const height = heights[i]!;
    const cs = constraints.get(i);
    if (!cs) throw new Error(`missing constraints for table ${i}`);
    const bnd = scale(cs.boundary, height, 'boundary');
    const row = scale(cs.row, height, 'row');
    const trn = scale(cs.transition, height, 'transition');
    const trm = scale(cs.terminal, height, 'terminal');
    const xta = extra
      ? scale(cs.extra, height, 'row')
      : {list: [] as ConstraintData[], deg: 0};
    maxDeg = Math.max(maxDeg, bnd.deg, row.deg, trn.deg, trm.deg, xta.deg);
    map.set(i, {
      boundary: bnd.list,
      row: row.list,
      transition: trn.list,
      terminal: trm.list,
      extra: xta.list,
    });
  }
  const bound = maxDeg <= 1 ? 1 : 1 << (32 - Math.clz32(maxDeg - 1));
  return {bound: bound - 1, map};
};

const evalConstraints = (
  constraints: readonly ConstraintData[],
  dyns: BPoly,
  evals: readonly Felt[],
  weights: BPoly,
  weightOffset: number,
  challenges: BPoly,
  point: Felt,
  bound: number,
  powers: readonly Felt[],
): Felt => {
  let acc: Felt = F0;
  let idx = 0;
  for (const constraint of constraints) {
    const evaled = mpevalUltra(constraint.poly, evals, challenges, dyns);
    for (let j = 0; j < evaled.length; j++) {
      const deg = constraint.degs[j] ?? 0;
      const alpha = weights.belts[weightOffset + 2 * idx] ?? 0n;
      const beta = weights.belts[weightOffset + 2 * idx + 1] ?? 0n;
      const scaled = fmul(
        evaled[j]!,
        fadd(
          lift(beta),
          fmul(
            lift(alpha),
            powers[bound - deg] ?? fpow(point, BigInt(bound - deg)),
          ),
        ),
      );
      acc = fadd(acc, scaled);
      idx += 1;
    }
  }
  return acc;
};

const evalComposition = (
  trace: FPoly,
  heights: readonly number[],
  constraintMap: Map<number, TableConstraints>,
  countMap: Map<
    number,
    {
      boundary: number;
      row: number;
      transition: number;
      terminal: number;
      extra: number;
    }
  >,
  dynList: readonly BPoly[],
  weights: Map<number, BPoly>,
  challenges: BPoly,
  point: Felt,
  widths: readonly number[],
  extra: boolean,
): Felt => {
  const dp = degreeProcessing(heights, constraintMap, extra);
  const powers: Felt[] = [F1];
  for (let i = 1; i <= dp.bound; i++) powers.push(fmul(powers[i - 1]!, point));
  const boundaryZ = finv(fsub(point, lift(1n)));
  let acc: Felt = F0;
  let evalOffset = 0;
  for (let i = 0; i < heights.length; i++) {
    const height = heights[i]!;
    const width = widths[i]!;
    const omicron = lift(orderedRoot(height));
    const lastRow = fsub(point, finv(omicron));
    const terminalZ = finv(lastRow);
    const rowZ = finv(fsub(fpow(point, BigInt(height)), lift(1n)));
    const transitionZ = fmul(lastRow, rowZ);
    const current = trace.felts.slice(evalOffset, evalOffset + 2 * width);
    evalOffset += 2 * width;
    const cs = dp.map.get(i)!;
    const counts = countMap.get(i)!;
    const w = weights.get(i)!;
    const dyns = dynList[i]!;
    acc = fadd(
      acc,
      fmul(
        boundaryZ,
        evalConstraints(
          cs.boundary,
          dyns,
          current,
          w,
          0,
          challenges,
          point,
          dp.bound,
          powers,
        ),
      ),
    );
    acc = fadd(
      acc,
      fmul(
        rowZ,
        evalConstraints(
          cs.row,
          dyns,
          current,
          w,
          2 * counts.boundary,
          challenges,
          point,
          dp.bound,
          powers,
        ),
      ),
    );
    acc = fadd(
      acc,
      fmul(
        transitionZ,
        evalConstraints(
          cs.transition,
          dyns,
          current,
          w,
          2 * (counts.boundary + counts.row),
          challenges,
          point,
          dp.bound,
          powers,
        ),
      ),
    );
    acc = fadd(
      acc,
      fmul(
        terminalZ,
        evalConstraints(
          cs.terminal,
          dyns,
          current,
          w,
          2 * (counts.boundary + counts.row + counts.transition),
          challenges,
          point,
          dp.bound,
          powers,
        ),
      ),
    );
    if (extra) {
      acc = fadd(
        acc,
        fmul(
          rowZ,
          evalConstraints(
            cs.extra,
            dyns,
            current,
            w,
            2 *
              (counts.boundary +
                counts.row +
                counts.transition +
                counts.terminal),
            challenges,
            point,
            dp.bound,
            powers,
          ),
        ),
      );
    }
  }
  return acc;
};

const splitWeights = (
  belts: readonly bigint[],
  counts: Map<
    number,
    {
      boundary: number;
      row: number;
      transition: number;
      terminal: number;
      extra: number;
    }
  >,
  tables: number,
  extra: boolean,
): Map<number, BPoly> => {
  const map = new Map<number, BPoly>();
  let offset = 0;
  for (let i = 0; i < tables; i++) {
    const n = countConstraints(counts.get(i)!, extra) * 2;
    const slice = belts.slice(offset, offset + n);
    map.set(i, {len: slice.length, dat: 0n, belts: slice});
    offset += n;
  }
  return map;
};

const evaluateDeep = (
  traceEvals: readonly Felt[],
  extraEvals: readonly Felt[],
  compEvals: readonly Felt[],
  traceElems: readonly bigint[],
  compElems: readonly bigint[],
  weightList: readonly Felt[],
  heights: readonly number[],
  widths: readonly number[],
  omega: Felt,
  index: number,
  deep: Felt,
  extraPoint: Felt,
): Felt => {
  const allEvals = [...traceEvals, ...extraEvals];
  const omegaPow = fmul(lift(GENERATOR), fpow(omega, BigInt(index)));
  let acc: Felt = F0;
  let num = 0;
  let elemIdx = 0;
  let weights = weightList;
  const process = (
    elems: readonly bigint[],
    evals: readonly Felt[],
    width: number,
    denom: Felt,
  ): void => {
    for (let i = 0; i < width; i++) {
      acc = fadd(
        acc,
        fmul(weights[num]!, fdiv(fsub(lift(elems[i]!), evals[num]!), denom)),
      );
      num += 1;
    }
  };
  for (let t = 0; t < heights.length; t++) {
    const width = widths[t]!;
    const omicron = lift(orderedRoot(heights[t]!));
    const elems = traceElems.slice(elemIdx, elemIdx + width);
    process(elems, allEvals, width, fsub(omegaPow, deep));
    process(elems, allEvals, width, fsub(omegaPow, fmul(deep, omicron)));
    elemIdx += width;
  }
  elemIdx = 0;
  for (let t = 0; t < heights.length; t++) {
    const width = widths[t]!;
    const omicron = lift(orderedRoot(heights[t]!));
    const elems = traceElems.slice(elemIdx, elemIdx + width);
    process(elems, allEvals, width, fsub(omegaPow, extraPoint));
    process(elems, allEvals, width, fsub(omegaPow, fmul(extraPoint, omicron)));
    elemIdx += width;
  }
  weights = weightList.slice(num);
  num = 0;
  process(
    compElems,
    compEvals,
    compElems.length,
    fsub(omegaPow, fpow(deep, BigInt(compElems.length))),
  );
  return acc;
};

const GENERATOR = 7n;

const augmentChallenges = (
  raw: readonly bigint[],
  subject: NounTree,
): BPoly => {
  const named = new Map<string, bigint>();
  const names: string[] = [];
  for (const base of [
    'a',
    'b',
    'c',
    'd',
    'e',
    'f',
    'g',
    'p',
    'q',
    'r',
    's',
    't',
    'u',
    'alf',
    'j',
    'k',
    'l',
    'm',
    'n',
    'o',
    'w',
    'x',
    'y',
    'z',
    'bet',
    'gam',
  ]) {
    names.push(`${base}-a`, `${base}-b`, `${base}-c`);
  }
  names.forEach((name, i) => named.set(name, raw[i] ?? 0n));
  const alf = gotPelt(named, 'alf');
  const inv = finv(alf);
  const tree = buildTreeData(subject, alf);
  const ifp = compress(
    [gotPelt(named, 'a'), gotPelt(named, 'b'), gotPelt(named, 'c')],
    [tree.size, tree.dyck, tree.leaf],
  );
  const belts = [...raw, inv[0], inv[1], inv[2], ifp[0], ifp[1], ifp[2]];
  return {len: belts.length, dat: 0n, belts};
};

/** Verify a ZK STARK proof noun. Returns true only when every check passes. */
export const verifyStarkProof = (proof: NounTree): boolean => {
  try {
    return verifyInner(proof);
  } catch (err) {
    if (process.env['ROSE_STARK_DEBUG'] === '1') {
      console.error(err);
    }
    return false;
  }
};

const debug = (reason: string): false => {
  if (process.env['ROSE_STARK_DEBUG'] === '1')
    console.error(`stark: ${reason}`);
  return false;
};

const verifyInner = (proof: NounTree): boolean => {
  const stream = new ProofStream(proof);
  const tables = tablesForVersion(stream.version);
  const prep = preprocessForVersion(stream.version);
  const puzzle = parsePuzzle(
    stream.expect(TAG.puzzle, stream.pull(proofDataDigest)),
  );
  const {subject, formula} = puzzleNock(
    puzzle.commitment,
    puzzle.nonce,
    puzzle.len,
  );
  const heights = parseHeights(
    stream.expect(TAG.heights, stream.pull(proofDataDigest)),
  );
  if (heights.length !== tables.length) {
    return debug(`heights ${heights.length} != tables ${tables.length}`);
  }

  const expectedItems =
    12 +
    friRounds(friDomainLen(heights)) +
    friRounds(friDomainLen(heights)) * 8 +
    4 * 8;
  if (stream.objects.length !== expectedItems) {
    return debug(
      `proof items ${stream.objects.length} != ${expectedItems} heights=${heights.join(',')}`,
    );
  }

  const baseRoot = readDigest(
    stream.expect(TAG.mRoot, stream.pull(proofDataDigest)),
  );
  let rng = fiatShamir(stream.hashes);
  const chals1 = rng.belts(CHAL_RD1);
  const extRoot = readDigest(
    stream.expect(TAG.mRoot, stream.pull(proofDataDigest)),
  );
  rng = fiatShamir(stream.hashes);
  const chals2 = rng.belts(CHAL_RD2);
  const rawChals = [...chals1, ...chals2];
  const named = new Map<string, bigint>();
  const chalNames: string[] = [];
  for (const base of [
    'a',
    'b',
    'c',
    'd',
    'e',
    'f',
    'g',
    'p',
    'q',
    'r',
    's',
    't',
    'u',
    'alf',
    'j',
    'k',
    'l',
    'm',
    'n',
    'o',
    'w',
    'x',
    'y',
    'z',
    'bet',
    'gam',
  ]) {
    chalNames.push(`${base}-a`, `${base}-b`, `${base}-c`);
  }
  chalNames.forEach((name, i) => named.set(name, rawChals[i] ?? 0n));
  if (process.env['ROSE_STARK_DEBUG'] === '1') {
    console.error(
      `stark: chals ${rawChals.length} z=${gotPelt(named, 'z').join(',')} alf=${gotPelt(named, 'alf').join(',')}`,
    );
  }
  const alf = gotPelt(named, 'alf');
  const augmented = augmentChallenges(rawChals, subject);
  const subjData = buildTreeData(subject, alf);
  const formData = buildTreeData(formula, alf);
  const prodData = buildTreeData(puzzle.product, alf);

  const terminals = bpolyFromNoun(
    stream.expect(TAG.terms, stream.pull(proofDataDigest)),
  );
  if (!bpolyChck(terminals)) return debug('terminals not based');
  rng = fiatShamir(stream.hashes);
  void rng;

  const termNames = allTerminalNames(stream.version);
  const expectedTerms = termNames.reduce((n, names) => n + names.length, 0);
  if (terminals.len !== expectedTerms) {
    return debug(`terminals ${terminals.len} != ${expectedTerms}`);
  }
  if (process.env['ROSE_STARK_DEBUG'] === '1') {
    console.error(
      `stark: terminals ${terminals.len} memory-nc=${terminals.belts.slice(0, 3).join(',')}`,
    );
  }
  const termMap = new Map<string, bigint>();
  const dynList: BPoly[] = [];
  let termIdx = 0;
  for (const names of termNames) {
    const slice = terminals.belts.slice(termIdx, termIdx + names.length);
    names.forEach((name, i) => termMap.set(name, slice[i]!));
    dynList.push({len: slice.length, dat: 0n, belts: slice});
    termIdx += names.length;
  }
  if (
    !linkingChecks(
      subjData,
      formData,
      prodData,
      gotPelt(named, 'j'),
      gotPelt(named, 'k'),
      gotPelt(named, 'l'),
      gotPelt(named, 'm'),
      gotPelt(named, 'z'),
      termMap,
    )
  ) {
    return debug('linking checks failed');
  }

  let extraCount = 0;
  for (let i = 0; i < tables.length; i++) {
    extraCount += countConstraints(prep.countMap.get(i)!, true);
  }
  rng = fiatShamir(stream.hashes);
  const extraWeightBelts = rng.belts(2 * extraCount);
  const extraWeights = splitWeights(
    extraWeightBelts,
    prep.countMap,
    tables.length,
    true,
  );
  const extraComp = bpolyFromNoun(
    stream.expect(TAG.poly, stream.pull(proofDataDigest)),
  );
  rng = fiatShamir(stream.hashes);
  const extraPoint = rng.felt();
  const extraEvals = fpolyFromNoun(
    stream.expect(TAG.evals, stream.pull(proofDataDigest)),
  );
  const totalCols = tables.reduce((n, t) => n + t.full, 0);
  if (extraEvals.len !== 2 * totalCols || !fpolyChck(extraEvals)) {
    return debug(`extra evals ${extraEvals.len} != ${2 * totalCols}`);
  }
  const extraEval = evalComposition(
    extraEvals,
    heights,
    prep.constraintMap,
    prep.countMap,
    dynList,
    extraWeights,
    augmented,
    extraPoint,
    tables.map(t => t.full),
    true,
  );
  if (!feltEq(extraEval, bpevalLift(extraComp, extraPoint))) {
    return debug('extra composition eval mismatch');
  }

  const megaRoot = readDigest(
    stream.expect(TAG.mRoot, stream.pull(proofDataDigest)),
  );
  let mainCount = 0;
  for (let i = 0; i < tables.length; i++) {
    mainCount += countConstraints(prep.countMap.get(i)!, false);
  }
  rng = fiatShamir(stream.hashes);
  const mainWeights = splitWeights(
    rng.belts(2 * mainCount),
    prep.countMap,
    tables.length,
    false,
  );
  const compObj = stream.pull(proofDataDigest);
  const compTail = stream.expect(TAG.compM, compObj);
  const [compRootNoun, compNumNoun] = asCell(compTail);
  const compRoot = readDigest(compRootNoun);
  const compPieces = Number(asAtom(compNumNoun));
  rng = fiatShamir(stream.hashes);
  const domainLen = friDomainLen(heights);
  let deep = rng.felt();
  const offsetPow = lift(
    // generator^domainLen
    (() => {
      let acc = 1n;
      let base = GENERATOR;
      let e = BigInt(domainLen);
      const mod = 0xffffffff00000001n;
      while (e > 0n) {
        if (e & 1n) acc = (acc * base) % mod;
        base = (base * base) % mod;
        e >>= 1n;
      }
      return acc;
    })(),
  );
  while (true) {
    const powered = fpow(deep, BigInt(domainLen));
    if (!feltEq(powered, lift(1n)) && !feltEq(powered, offsetPow)) break;
    deep = rng.felt();
  }

  const traceEvals = fpolyFromNoun(
    stream.expect(TAG.evals, stream.pull(proofDataDigest)),
  );
  if (traceEvals.len !== 2 * totalCols || !fpolyChck(traceEvals)) return false;
  if (stream.version === 3 || stream.version === 5) {
    const extraDeep = evalComposition(
      traceEvals,
      heights,
      prep.constraintMap,
      prep.countMap,
      dynList,
      extraWeights,
      augmented,
      deep,
      tables.map(t => t.full),
      true,
    );
    if (!feltEq(extraDeep, bpevalLift(extraComp, deep))) return false;
  }

  const pieceEvals = fpolyFromNoun(
    stream.expect(TAG.evals, stream.pull(proofDataDigest)),
  );
  if (pieceEvals.len !== compPieces || !fpolyChck(pieceEvals)) return false;
  rng = fiatShamir(stream.hashes);
  void rng;
  const compositionEval = evalComposition(
    traceEvals,
    heights,
    prep.constraintMap,
    prep.countMap,
    dynList,
    mainWeights,
    augmented,
    deep,
    tables.map(t => t.full),
    false,
  );
  let decomposition: Felt = F0;
  for (let i = 0; i < compPieces; i++) {
    decomposition = fadd(
      decomposition,
      fmul(fpow(deep, BigInt(i)), pieceEvals.felts[i]!),
    );
  }
  if (!feltEq(compositionEval, decomposition)) return false;

  const deepWeightCount =
    traceEvals.len +
    extraEvals.len +
    pieceEvals.len +
    (stream.version === 3 || stream.version === 5 ? totalCols : 0);
  rng = fiatShamir(stream.hashes);
  const deepWeights = rng.felts(deepWeightCount);
  const deepRoot = readDigest(
    stream.expect(TAG.mRoot, stream.pull(proofDataDigest)),
  );
  const fri = verifyFri(stream, deepRoot, heights);
  if (!fri.ok) return false;

  const baseLen = tables.reduce((n, t) => n + t.base, 0);
  const extLen = tables.reduce((n, t) => n + t.ext, 0);
  const megaLen = tables.reduce((n, t) => n + t.mega, 0);
  const merks: MerkData[] = [...fri.merks];
  const opened: {
    idx: number;
    trace: bigint[];
    comp: bigint[];
    deepElem: Felt;
  }[] = [];
  const friDepth = xeb(domainLen);
  for (const idx of fri.indices) {
    const axis = indexToAxis(friDepth, idx);
    const baseObj = stream.pull(proofDataDigest);
    const extObj = stream.pull(proofDataDigest);
    const megaObj = stream.pull(proofDataDigest);
    const pieceObj = stream.pull(proofDataDigest);
    const baseNoun = stream.expect(TAG.mPathbf, baseObj);
    const extNoun = stream.expect(TAG.mPathbf, extObj);
    const megaNoun = stream.expect(TAG.mPathbf, megaObj);
    const pieceNoun = stream.expect(TAG.mPathbf, pieceObj);
    const baseOpen = parsePathBf(baseNoun);
    const extOpen = parsePathBf(extNoun);
    const megaOpen = parsePathBf(megaNoun);
    const pieceOpen = parsePathBf(pieceNoun);
    if (stream.version === 3 || stream.version === 5) {
      if (
        baseOpen.leaf.len !== baseLen ||
        extOpen.leaf.len !== extLen ||
        megaOpen.leaf.len !== megaLen ||
        pieceOpen.leaf.len !== compPieces
      ) {
        return false;
      }
    }
    merks.push(
      {
        leaf: maryHash(asCell(baseNoun)[0], 1n),
        axis,
        root: baseRoot,
        path: pathFromNoun(baseOpen.path),
      },
      {
        leaf: maryHash(asCell(extNoun)[0], 1n),
        axis,
        root: extRoot,
        path: pathFromNoun(extOpen.path),
      },
      {
        leaf: maryHash(asCell(megaNoun)[0], 1n),
        axis,
        root: megaRoot,
        path: pathFromNoun(megaOpen.path),
      },
      {
        leaf: maryHash(asCell(pieceNoun)[0], 1n),
        axis,
        root: compRoot,
        path: pathFromNoun(pieceOpen.path),
      },
    );
    const trace: bigint[] = [];
    let b = 0;
    let e = 0;
    let m = 0;
    for (const table of tables) {
      trace.push(...baseOpen.leaf.belts.slice(b, b + table.base));
      b += table.base;
      trace.push(...extOpen.leaf.belts.slice(e, e + table.ext));
      e += table.ext;
      trace.push(...megaOpen.leaf.belts.slice(m, m + table.mega));
      m += table.mega;
    }
    const cosetIdx = idx % (domainLen / 8);
    const entry = Math.floor(idx / (domainLen / 8));
    const coset = fri.deepCosets.get(cosetIdx);
    if (!coset) return false;
    opened.push({
      idx,
      trace,
      comp: pieceOpen.leaf.belts,
      deepElem: coset[entry]!,
    });
    if (process.env['ROSE_STARK_DEBUG'] === '1' && opened.length === 1) {
      console.error(
        `stark: open base=${baseOpen.leaf.len}/${baseLen} ext=${extOpen.leaf.len}/${extLen} mega=${megaOpen.leaf.len}/${megaLen} trace=${trace.length} cols=${tables.reduce((n, t) => n + t.full, 0)} weights=${deepWeights.length} evals=${traceEvals.len + extraEvals.len}`,
      );
    }
  }
  for (const merk of merks) {
    if (!verifyMerkProof(merk)) return false;
  }

  const omega = lift(orderedRoot(domainLen));
  for (const row of opened) {
    const deepEval = evaluateDeep(
      traceEvals.felts,
      extraEvals.felts,
      pieceEvals.felts,
      row.trace,
      row.comp,
      deepWeights,
      heights,
      tables.map(t => t.full),
      omega,
      row.idx,
      deep,
      extraPoint,
    );
    if (!feltEq(deepEval, row.deepElem)) return false;
  }
  return stream.readIndex === stream.objects.length;
};
