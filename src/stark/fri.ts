/** FRI low-degree test (`verify:fri`). */

import type {DigestBelts} from '../core/digest.js';
import {maryHash, proofDataDigest} from './hash.js';
import {feltEq, fdiv, fmul, fpow, lift, type Felt} from './field.js';
import {
  indexToAxis,
  pathFromNoun,
  verifyMerkProof,
  type MerkData,
} from './merkle.js';
import {asCell, readDigest} from '../noun/index.js';
import {
  fdegree,
  fpIfft,
  fpeval,
  fpolyCank,
  fpolyFromNoun,
  orderedRoot,
  type FPoly,
} from './poly.js';
import {parsePath, ProofStream, TAG} from './proof-stream.js';
import {fiatShamir} from './rng.js';

const EXPAND = 64;
const SPOTS = 8;
const FOLD = 8;
const GENERATOR = 7n;

const xeb = (n: number): number => {
  let bits = 0;
  let x = n;
  while (x > 0) {
    bits += 1;
    x >>= 1;
  }
  return bits;
};

const nextPow2 = (n: number): number => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

export const friDomainLen = (heights: readonly number[]): number =>
  nextPow2(Math.max(...heights)) * EXPAND;

export const friRounds = (domainLen: number): number => {
  let len = domainLen;
  let num = 0;
  while (len > EXPAND && SPOTS * 4 < len) {
    num += 1;
    len = Math.floor(len / FOLD);
  }
  return Math.max(1, num - 1);
};

const lastCodewordLen = (domainLen: number, rounds: number): number =>
  Math.floor(domainLen / FOLD ** rounds);

const hashFpoly = (
  leaf: FPoly,
  noun: Parameters<typeof maryHash>[0],
): DigestBelts => {
  void leaf;
  return maryHash(noun, 3n);
};

export interface FriResult {
  readonly indices: number[];
  readonly merks: MerkData[];
  readonly deepCosets: Map<number, Felt[]>;
  readonly ok: boolean;
}

export const verifyFri = (
  stream: ProofStream,
  deepRoot: DigestBelts,
  heights: readonly number[],
): FriResult => {
  const domainLen = friDomainLen(heights);
  const rounds = friRounds(domainLen);
  const omega = orderedRoot(domainLen);
  const lastLen = lastCodewordLen(domainLen, rounds);
  const depth0 = xeb(domainLen / FOLD);

  const roots: DigestBelts[] = [deepRoot];
  const alphas: Felt[] = [];
  for (let i = 0; i < rounds; i++) {
    if (i !== 0) {
      const rootObj = stream.pull(proofDataDigest);
      roots.push(readDigest(stream.expect(TAG.mRoot, rootObj)));
    }
    const rng = fiatShamir(stream.hashes);
    alphas.push(rng.felt());
  }

  const lastObj = stream.pull(proofDataDigest);
  const lastNoun = stream.expect(TAG.codeword, lastObj);
  const lastCodeword = fpolyFromNoun(lastNoun);
  if (lastCodeword.len !== lastLen) {
    throw new Error('last codeword len is not correct');
  }
  if (
    (stream.version === 3 || stream.version === 5) &&
    !fpolyCank(lastCodeword)
  ) {
    throw new Error('last codeword is not canonical');
  }
  const lastPoly = fpIfft(lastCodeword.felts);
  const deg = fdegree(lastPoly);
  const degreeBound = domainLen / EXPAND / FOLD ** rounds;
  if (!(deg < degreeBound)) throw new Error('last codeword is not low degree');

  const indexRng = fiatShamir(stream.hashes);
  const top = indexRng.indices(SPOTS, domainLen, lastLen);

  const deepCosets = new Map<number, Felt[]>();
  const merks: MerkData[] = [];
  const firstIndices: number[] = [];
  for (const idx of top) {
    const cosetIdx = idx % (domainLen / FOLD);
    const axis = indexToAxis(depth0, cosetIdx);
    const openingObj = stream.pull(proofDataDigest);
    const openingNoun = stream.expect(TAG.mPath, openingObj);
    const opening = parsePath(openingNoun);
    if (
      (stream.version === 3 || stream.version === 5) &&
      (opening.leaf.len !== FOLD || !fpolyCank(opening.leaf))
    ) {
      throw new Error('FRI opening is not canonical');
    }
    firstIndices.push(idx);
    deepCosets.set(cosetIdx, opening.leaf.felts);
    merks.push({
      leaf: hashFpoly(opening.leaf, asCell(openingNoun)[0]),
      axis,
      root: deepRoot,
      path: pathFromNoun(opening.path),
    });
  }

  let prevIndices = firstIndices;
  let prevCosets = deepCosets;
  let prevLen = domainLen;
  let roundOmega: Felt = lift(omega);
  let roundOffset: Felt = lift(GENERATOR);
  let rootCursor = 1;
  let alphaCursor = 0;

  for (let round = 0; round < rounds; round++) {
    const newLen = prevLen / FOLD;
    const cosets = new Map<number, Felt[]>();
    const indices: number[] = [];
    if (round + 1 !== rounds) {
      const root = roots[rootCursor]!;
      rootCursor += 1;
      for (const prevIdx of prevIndices) {
        const newIdx = prevIdx % (prevLen / FOLD);
        const cosetIdx = newIdx % (newLen / FOLD);
        const depth = xeb(newLen / FOLD);
        const axis = indexToAxis(depth, cosetIdx);
        const openingObj = stream.pull(proofDataDigest);
        const openingNoun = stream.expect(TAG.mPath, openingObj);
        const opening = parsePath(openingNoun);
        indices.push(newIdx);
        cosets.set(cosetIdx, opening.leaf.felts);
        merks.push({
          leaf: hashFpoly(opening.leaf, asCell(openingNoun)[0]),
          axis,
          root,
          path: pathFromNoun(opening.path),
        });
      }
    }
    const alpha = alphas[alphaCursor]!;
    alphaCursor += 1;
    for (const prevIdx of prevIndices) {
      const prevCosetIdx = prevIdx % (prevLen / FOLD);
      const prev = prevCosets.get(prevCosetIdx);
      if (!prev) throw new Error(`missing FRI coset ${prevCosetIdx}`);
      const coeffs = fpIfft(prev);
      const evalPoint = fdiv(
        alpha,
        fmul(roundOffset, fpow(roundOmega, BigInt(prevCosetIdx))),
      );
      const folded = fpeval(
        {len: coeffs.length, dat: 0n, felts: coeffs},
        evalPoint,
      );
      let nextVal: Felt;
      if (round + 1 === rounds) {
        nextVal = lastCodeword.felts[prevCosetIdx]!;
      } else {
        const newCosetIdx = prevCosetIdx % (newLen / FOLD);
        const entry = Math.floor(prevCosetIdx / (newLen / FOLD));
        const coset = cosets.get(newCosetIdx);
        if (!coset) throw new Error(`missing next FRI coset ${newCosetIdx}`);
        nextVal = coset[entry]!;
      }
      if (!feltEq(folded, nextVal)) {
        return {indices: top, merks, deepCosets, ok: false};
      }
    }
    prevIndices = indices;
    prevCosets = cosets;
    prevLen = newLen;
    roundOmega = fpow(roundOmega, BigInt(FOLD));
    roundOffset = fpow(roundOffset, BigInt(FOLD));
  }

  for (const merk of merks) {
    if (!verifyMerkProof(merk)) {
      return {indices: top, merks, deepCosets, ok: false};
    }
  }
  return {indices: top, merks, deepCosets, ok: true};
};
