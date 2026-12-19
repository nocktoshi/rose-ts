/** Pure Sige %2 lock: LMS in branch p, SLH-DSA in branch q. */
import type {Digest, Lock, SpendCondition} from '../types.js';
import {pqkDigests} from './hash.js';

export const spendConditionPqk = (hpk: Digest): SpendCondition => [
  {tag: 'pqk', m: 1, hashes: [hpk]},
];

export const purePqkLock = (hLms: Digest, hSlh: Digest): Lock => ({
  tag: 2,
  p: spendConditionPqk(hLms),
  q: spendConditionPqk(hSlh),
});

export const purePqkLockFromKeys = (
  lmsPk: Uint8Array,
  slhPk: Uint8Array,
): {
  lock: Lock;
  hLms: Digest;
  hSlh: Digest;
  root: Digest;
  firstName: Digest;
} => {
  const d = pqkDigests(lmsPk, slhPk);
  return {
    lock: purePqkLock(d.hLms, d.hSlh),
    hLms: d.hLms,
    hSlh: d.hSlh,
    root: d.root,
    firstName: d.firstName,
  };
};

export const isPurePqkLock = (lock: Lock): boolean => {
  if (Array.isArray(lock) || lock.tag !== 2) return false;
  const p = lock.p;
  const q = lock.q;
  return (
    p.length === 1 &&
    q.length === 1 &&
    p[0]?.tag === 'pqk' &&
    q[0]?.tag === 'pqk'
  );
};
