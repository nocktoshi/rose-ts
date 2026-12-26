/** Proof-stream reader: pull typed objects and keep the Fiat-Shamir hashes. */

import type {DigestBelts} from '../core/digest.js';
import type {NounTree} from '../noun/types.js';
import {asAtom, asCell, cord, listItems, readDigest} from '../noun/index.js';
import {bpolyFromNoun, fpolyFromNoun, type BPoly, type FPoly} from './poly.js';

export const TAG = {
  mRoot: cord('m-root'),
  puzzle: cord('puzzle'),
  codeword: cord('codeword'),
  terms: cord('terms'),
  mPath: cord('m-path'),
  mPathbf: cord('m-pathbf'),
  compM: cord('comp-m'),
  evals: cord('evals'),
  heights: cord('heights'),
  poly: cord('poly'),
} as const;

export interface Puzzle {
  readonly commitment: DigestBelts;
  readonly nonce: DigestBelts;
  readonly len: bigint;
  readonly product: NounTree;
}

export interface ProofPath {
  readonly leaf: FPoly;
  readonly path: NounTree;
}

export interface ProofPathBf {
  readonly leaf: BPoly;
  readonly path: NounTree;
}

export class ProofStream {
  readonly version: number;
  readonly objects: NounTree[];
  hashes: DigestBelts[] = [];
  readIndex = 0;

  constructor(proof: NounTree) {
    const [version, rest] = asCell(proof);
    this.version = Number(asAtom(version));
    const [objects] = asCell(rest);
    this.objects = listItems(objects);
  }

  get remaining(): NounTree[] {
    return this.objects.slice(this.readIndex);
  }

  pull(hashObject: (pd: NounTree) => DigestBelts): NounTree {
    const obj = this.objects[this.readIndex];
    if (!obj) throw new Error('proof stream exhausted');
    this.hashes.push(hashObject(obj));
    this.readIndex += 1;
    return obj;
  }

  expect(tag: bigint, obj: NounTree): NounTree {
    const [got, tail] = asCell(obj);
    if (asAtom(got) !== tag) {
      throw new Error(`expected proof tag ${tag}, got ${asAtom(got)}`);
    }
    return tail;
  }
}

export const parsePuzzle = (tail: NounTree): Puzzle => {
  const [commitment, r1] = asCell(tail);
  const [nonce, r2] = asCell(r1);
  const [len, product] = asCell(r2);
  return {
    commitment: readDigest(commitment),
    nonce: readDigest(nonce),
    len: asAtom(len),
    product,
  };
};

export const parseHeights = (tail: NounTree): number[] =>
  listItems(tail).map(item => Number(asAtom(item)));

export const parsePath = (tail: NounTree): ProofPath => {
  const [leaf, path] = asCell(tail);
  return {leaf: fpolyFromNoun(leaf), path};
};

export const parsePathBf = (tail: NounTree): ProofPathBf => {
  const [leaf, path] = asCell(tail);
  return {leaf: bpolyFromNoun(leaf), path};
};
