/** Tip5 hashes of STARK proof objects, used by Fiat-Shamir and Merkle leaves. */

import {hashVarlen} from '../core/tip5/index.js';
import {digestFromBelts, type DigestBelts} from '../core/digest.js';
import {hashPair} from '../core/hashable.js';
import {hashNounWholeBelts} from '../hash/structural.js';
import type {NounTree} from '../noun/types.js';
import {asAtom, asCell, cord, readDigest} from '../noun/index.js';
import {TAG} from './proof-stream.js';

const U64 = (1n << 64n) - 1n;
const M_MPATH = cord('m-mpath');

const leafHash = (noun: NounTree): DigestBelts =>
  digestFromBelts(hashNounWholeBelts(noun));

const leafOfAtom = (v: bigint): DigestBelts =>
  digestFromBelts(hashVarlen([1n, v]));

const hashBeltsList = (belts: bigint[]): DigestBelts =>
  digestFromBelts(hashVarlen(belts));

const foldTuple = (parts: DigestBelts[]): DigestBelts =>
  parts.reduceRight((acc, part) => hashPair(part, acc));

const ripBelts = (dat: bigint): bigint[] => {
  const out: bigint[] = [];
  let x = dat;
  while (x > 0n) {
    out.push(x & U64);
    x >>= 64n;
  }
  out.pop();
  return out;
};

/** mary hash for a `bpoly`/`fpoly` `[len dat]`. */
export const maryHash = (poly: NounTree, step: bigint): DigestBelts => {
  const [lenNode, datNode] = asCell(poly);
  return foldTuple([
    leafOfAtom(step),
    leafHash(lenNode),
    hashBeltsList(ripBelts(asAtom(datNode))),
  ]);
};

const nounDigestsHash = (path: NounTree): DigestBelts =>
  digestFromBelts(hashNounWholeBelts(path));

/** `hash-hashable (hashable-proof-data pd)` for one proof object. */
export const proofDataDigest = (pd: NounTree): DigestBelts => {
  const [tag, tail] = asCell(pd);
  const leafTag = leafHash(tag);
  switch (asAtom(tag)) {
    case TAG.mRoot:
      return hashPair(leafTag, readDigest(tail));
    case TAG.compM: {
      const [p, num] = asCell(tail);
      return foldTuple([leafTag, readDigest(p), leafHash(num)]);
    }
    case TAG.heights:
      return hashPair(leafTag, leafHash(tail));
    case TAG.puzzle: {
      const [comm, r1] = asCell(tail);
      const [nonce, r2] = asCell(r1);
      const [len, p] = asCell(r2);
      return foldTuple([
        leafTag,
        readDigest(comm),
        readDigest(nonce),
        leafHash(len),
        leafHash(p),
      ]);
    }
    case TAG.codeword:
    case TAG.evals:
      return hashPair(leafTag, maryHash(tail, 3n));
    case TAG.terms:
    case TAG.poly:
      return hashPair(leafTag, maryHash(tail, 1n));
    case TAG.mPathbf: {
      const [leaf, path] = asCell(tail);
      return foldTuple([leafTag, maryHash(leaf, 1n), nounDigestsHash(path)]);
    }
    case TAG.mPath: {
      const [leaf, path] = asCell(tail);
      return foldTuple([
        leafOfAtom(M_MPATH),
        maryHash(leaf, 3n),
        nounDigestsHash(path),
      ]);
    }
    default:
      throw new Error(`unknown proof-data tag ${asAtom(tag)}`);
  }
};
