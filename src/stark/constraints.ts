/** Load preprocessed AIR constraints and evaluate `mp-ultra` polynomials. */

import {cue as cueTree} from '../noun/cue.js';
import type {NounTree} from '../noun/types.js';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {F0, F1, fadd, fmul, fpow, lift, type Felt} from './field.js';
import {asAtom, asCell, cord, listItems, mapEntries} from '../noun/index.js';
import {bpolyFromNoun, type BPoly} from './poly.js';

const MEGA = cord('mega');
const COMP = cord('comp');

export interface ConstraintData {
  readonly degs: number[];
  readonly poly: MpUltra;
}

export interface TableConstraints {
  readonly boundary: ConstraintData[];
  readonly row: ConstraintData[];
  readonly transition: ConstraintData[];
  readonly terminal: ConstraintData[];
  readonly extra: ConstraintData[];
}

export interface ConstraintCounts {
  readonly boundary: number;
  readonly row: number;
  readonly transition: number;
  readonly terminal: number;
  readonly extra: number;
}

export interface Preprocess {
  readonly constraintMap: Map<number, TableConstraints>;
  readonly countMap: Map<number, ConstraintCounts>;
}

export type MegaTerm = {readonly belts: bigint[]; readonly coeff: bigint};

export type MpUltra =
  | {readonly kind: 'mega'; readonly terms: Map<string, MegaTerm>}
  | {
      readonly kind: 'comp';
      readonly dep: MegaTerm[][];
      readonly com: MegaTerm[][];
    };

type Mega = Map<string, MegaTerm>;

const parseMega = (n: NounTree): Mega => {
  const terms = new Map<string, {belts: bigint[]; coeff: bigint}>();
  for (const [key, value] of mapEntries(n)) {
    const poly = bpolyFromNoun(key);
    terms.set(poly.belts.join(','), {belts: poly.belts, coeff: asAtom(value)});
  }
  return terms;
};

const parseUltra = (n: NounTree): MpUltra => {
  const [tag, rest] = asCell(n);
  const kind = asAtom(tag);
  if (kind === MEGA) return {kind: 'mega', terms: parseMega(rest)};
  if (kind === COMP) {
    const [dep, com] = asCell(rest);
    return {
      kind: 'comp',
      dep: listItems(dep).map(item => [...parseMega(item).values()]),
      com: listItems(com).map(item => [...parseMega(item).values()]),
    };
  }
  throw new Error(`unknown mp-ultra tag ${kind}`);
};

const parseConstraintList = (n: NounTree): ConstraintData[] =>
  listItems(n).map(item => {
    const [poly, degs] = asCell(item);
    return {
      degs: listItems(degs).map(d => Number(asAtom(d))),
      poly: parseUltra(poly),
    };
  });

const parseConstraints = (n: NounTree): TableConstraints => {
  const [boundary, r1] = asCell(n);
  const [row, r2] = asCell(r1);
  const [transition, r3] = asCell(r2);
  const [terminal, extra] = asCell(r3);
  return {
    boundary: parseConstraintList(boundary),
    row: parseConstraintList(row),
    transition: parseConstraintList(transition),
    terminal: parseConstraintList(terminal),
    extra: parseConstraintList(extra),
  };
};

const parseCounts = (n: NounTree): ConstraintCounts => {
  const [boundary, r1] = asCell(n);
  const [row, r2] = asCell(r1);
  const [transition, r3] = asCell(r2);
  const [terminal, extra] = asCell(r3);
  return {
    boundary: Number(asAtom(boundary)),
    row: Number(asAtom(row)),
    transition: Number(asAtom(transition)),
    terminal: Number(asAtom(terminal)),
    extra: Number(asAtom(extra)),
  };
};

const jamPath = (name: string): string => {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, name);
};

const loadPreprocess = (file: string, versionTag: bigint): Preprocess => {
  const noun = cueTree(readFileSync(jamPath(file)));
  if (!noun) throw new Error(`failed to cue ${file}`);
  const [tag, data] = asCell(noun);
  if (asAtom(tag) !== versionTag) {
    throw new Error(`constraint jam ${file} has unexpected version`);
  }
  const [, afterCd] = asCell(data);
  const [constraintMapNoun, countMapNoun] = asCell(afterCd);
  const constraintMap = new Map<number, TableConstraints>();
  for (const [key, value] of mapEntries(constraintMapNoun)) {
    constraintMap.set(Number(asAtom(key)), parseConstraints(value));
  }
  const countMap = new Map<number, ConstraintCounts>();
  for (const [key, value] of mapEntries(countMapNoun)) {
    countMap.set(Number(asAtom(key)), parseCounts(value));
  }
  return {constraintMap, countMap};
};

let pre01: Preprocess | undefined;
let pre2: Preprocess | undefined;

export const preprocessForVersion = (version: number): Preprocess => {
  if (version <= 1) {
    pre01 ??= loadPreprocess('constraints-0-1.jam', 0n);
    return pre01;
  }
  pre2 ??= loadPreprocess('constraints-2.jam', 2n);
  return pre2;
};

const TYP_LEN = 3n;
const IDX_LEN = 10n;
const EXP_LEN = 30n;

const brek = (term: bigint): {typ: number; idx: number; exp: bigint} => ({
  typ: Number(term & ((1n << TYP_LEN) - 1n)),
  idx: Number((term >> TYP_LEN) & ((1n << IDX_LEN) - 1n)),
  exp: (term >> (TYP_LEN + IDX_LEN)) & ((1n << EXP_LEN) - 1n),
});

const evalMega = (
  terms: Iterable<{belts: bigint[]; coeff: bigint}>,
  args: readonly Felt[],
  chals: BPoly,
  dyns: BPoly,
  comMap: Map<number, Felt>,
): Felt => {
  let acc: Felt = F0;
  for (const {belts, coeff} of terms) {
    if (coeff === 0n) continue;
    let prod: Felt = lift(coeff);
    for (const ter of belts) {
      const {typ, idx, exp} = brek(ter);
      let base: Felt;
      if (typ === 1) base = args[idx] ?? F0;
      else if (typ === 2) base = lift(chals.belts[idx] ?? 0n);
      else if (typ === 3) base = lift(dyns.belts[idx] ?? 0n);
      else if (typ === 0) base = F1;
      else if (typ === 4) base = comMap.get(idx) ?? F0;
      else throw new Error(`unknown mega type ${typ}`);
      prod = fmul(prod, fpow(base, exp));
    }
    acc = fadd(acc, prod);
  }
  return acc;
};

export const mpevalUltra = (
  poly: MpUltra,
  args: readonly Felt[],
  chals: BPoly,
  dyns: BPoly,
): Felt[] => {
  if (poly.kind === 'mega') {
    return [evalMega(poly.terms.values(), args, chals, dyns, new Map())];
  }
  const comMap = new Map<number, Felt>();
  poly.dep.forEach((mega, i) => {
    comMap.set(i, evalMega(mega, args, chals, dyns, new Map()));
  });
  return poly.com.map(mega => evalMega(mega, args, chals, dyns, comMap));
};

export const countConstraints = (c: ConstraintCounts, extra: boolean): number =>
  c.boundary + c.row + c.transition + c.terminal + (extra ? c.extra : 0);
