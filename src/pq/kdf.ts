/**
 * Sige PQ KDF (CAMERA-READY Part II §3.1), tag `nockchain-pq-v1`.
 * Flat HMAC-SHA-512; never SLIP-10.
 */
import {hmac} from '@noble/hashes/hmac.js';
import {sha512} from '@noble/hashes/sha2.js';
import {concatBytes, u32be, utf8} from './bytes.js';

export const PQ_KDF_TAG = utf8('nockchain-pq-v1');

export const TC_LMS_H5_W4 = Uint8Array.of(0, 0, 0, 5, 0, 0, 0, 3);
export const TC_LMS_H10_W4 = Uint8Array.of(0, 0, 0, 6, 0, 0, 0, 3);
export const TC_SLH_128S = utf8('SLH-128s');

const hmacSha512 = (key: Uint8Array, data: Uint8Array): Uint8Array =>
  hmac(sha512, key, data);

export const pqRoot = (seed64: Uint8Array): Uint8Array => {
  if (seed64.length !== 64) throw new Error('PQ KDF seed must be 64 bytes');
  return hmacSha512(PQ_KDF_TAG, seed64);
};

export const kdfOut = (
  seed64: Uint8Array,
  acct: number,
  idx: number,
  tc8: Uint8Array,
): Uint8Array => {
  if (tc8.length !== 8) throw new Error('tc8 must be 8 bytes');
  if (acct < 0 || acct > 0xffffffff || idx < 0 || idx > 0xffffffff) {
    throw new Error('acct and idx must be u32');
  }
  return hmacSha512(pqRoot(seed64), concatBytes(tc8, u32be(acct), u32be(idx)));
};

export const lmsSeed = (out: Uint8Array): Uint8Array => out.subarray(0, 32);
export const lmsI = (out: Uint8Array): Uint8Array => out.subarray(32, 48);
export const slhSkSeed = (out: Uint8Array): Uint8Array => out.subarray(0, 16);
export const slhSkPrf = (out: Uint8Array): Uint8Array => out.subarray(16, 32);
export const slhPkSeed = (out: Uint8Array): Uint8Array => out.subarray(32, 48);

export type LmsHeight = 5 | 10;

export const lmsTc8 = (height: LmsHeight): Uint8Array =>
  height === 5 ? TC_LMS_H5_W4 : TC_LMS_H10_W4;
