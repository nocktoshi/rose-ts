/** Tip5 Merkle path verification (`verify-merk-proof`). */

import {digestFromBelts, type DigestBelts} from '../core/digest.js';
import {hashPair} from '../core/hashable.js';
import type {NounTree} from '../noun/types.js';
import {digestEq, listItems, readDigest} from '../noun/index.js';

export interface MerkData {
  readonly leaf: DigestBelts;
  readonly axis: number;
  readonly root: DigestBelts;
  readonly path: DigestBelts[];
}

export const indexToAxis = (height: number, index: number): number =>
  (1 << (height - 1)) + index;

export const verifyMerkProof = (data: MerkData): boolean => {
  let axis = data.axis;
  if (axis === 0) return false;
  let leaf = data.leaf;
  let path = [...data.path];
  while (true) {
    if (axis === 1) return digestEq(data.root, leaf) && path.length === 0;
    if (path.length === 0) return false;
    const sib = path[0]!;
    path = path.slice(1);
    if (axis === 2) {
      return digestEq(data.root, hashPair(leaf, sib)) && path.length === 0;
    }
    if (axis === 3) {
      return digestEq(data.root, hashPair(sib, leaf)) && path.length === 0;
    }
    if (axis % 2 === 0) {
      axis = axis / 2;
      leaf = hashPair(leaf, sib);
    } else {
      axis = (axis - 1) / 2;
      leaf = hashPair(sib, leaf);
    }
  }
};

export const pathFromNoun = (path: NounTree): DigestBelts[] =>
  listItems(path).map(readDigest);

export const digestFromList = (belts: readonly bigint[]): DigestBelts =>
  digestFromBelts([belts[0]!, belts[1]!, belts[2]!, belts[3]!, belts[4]!]);
