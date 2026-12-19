/**
 * Tip5 hashes for %pqk public keys, %2 lock roots, and first-names.
 * H(pk) = hash [leaf+tag [leaf+len leaf+dat]]
 */
import {
  hashToDigest,
  hashTuple,
  hashU64,
  hashString,
} from '../core/hashable.js';
import {hashZSetSingleton} from '../core/zbase.js';
import {
  digestFromBase58,
  digestFromBelts,
  type DigestBelts,
} from '../core/digest.js';
import {hashNounWholeBelts} from '../hash/structural.js';
import {atom, cons, type NounTree} from '../noun/types.js';
import {UBig} from '../core/ubig.js';
import type {Digest} from '../types.js';
import {pack7} from './pack7.js';
import {LMS_PK_LEN} from './lms.js';
import {SLH_PK_LEN} from './slh.js';

/** Hoon list noun `[b0 [b1 … 0]]`. */
const hoonList = (limbs: readonly bigint[]): NounTree => {
  let acc: NounTree = atom(UBig.zero());
  for (let i = limbs.length - 1; i >= 0; i--) {
    acc = cons(atom(UBig.from(limbs[i]!)), acc);
  }
  return acc;
};

/**
 * Hashable `.leaf noun` is `hash-noun` (varlen over leaves+Dyck), not the
 * recursive structural hash used by lock trees.
 */
const leafNoun = (noun: NounTree): DigestBelts =>
  digestFromBelts(hashNounWholeBelts(noun));

export const hashPqkPk = (
  tag: 'lms-sha' | 'slh-sha',
  pk: Uint8Array,
): Digest => {
  const expected = tag === 'lms-sha' ? LMS_PK_LEN : SLH_PK_LEN;
  if (pk.length !== expected) {
    throw new Error(`expected ${expected}-byte ${tag} public key`);
  }
  const dat = leafNoun(hoonList(pack7(pk)));
  const inner = hashTuple(hashU64(BigInt(pk.length)), dat);
  return hashToDigest(hashTuple(hashString(tag), inner));
};

/** One-element %pqk spend-condition hash S(d). */
export const hashPqkSpendCondition = (hpk: Digest): DigestBelts => {
  const prim = hashTuple(
    hashString('pqk'),
    hashTuple(
      hashU64(1n),
      hashZSetSingleton(hpk, d => digestFromBase58(d)),
    ),
  );
  return hashTuple(prim, hashU64(0n));
};

export const lockRootV2 = (hLms: Digest, hSlh: Digest): Digest =>
  hashToDigest(
    hashTuple(
      hashU64(2n),
      hashTuple(hashPqkSpendCondition(hLms), hashPqkSpendCondition(hSlh)),
    ),
  );

export const firstNameOfRoot = (root: Digest): Digest =>
  hashToDigest(hashTuple(hashU64(0n), digestFromBase58(root)));

export const pqkDigests = (
  lmsPk: Uint8Array,
  slhPk: Uint8Array,
): {hLms: Digest; hSlh: Digest; root: Digest; firstName: Digest} => {
  const hLms = hashPqkPk('lms-sha', lmsPk);
  const hSlh = hashPqkPk('slh-sha', slhPk);
  const root = lockRootV2(hLms, hSlh);
  return {hLms, hSlh, root, firstName: firstNameOfRoot(root)};
};
