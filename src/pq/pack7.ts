/**
 * pq-bytes pack7 / canonical unpack (CAMERA-READY Part II §2.7).
 * b_j is the big-endian value of bytes 7j..7j+6; last chunk zero-padded.
 */
import {mustAt} from '../core/must.js';

export const pack7 = (bytes: Uint8Array): bigint[] => {
  const k = Math.ceil(bytes.length / 7) || 0;
  const out: bigint[] = [];
  for (let j = 0; j < k; j++) {
    let v = 0n;
    for (let i = 0; i < 7; i++) {
      const idx = j * 7 + i;
      const b = idx < bytes.length ? mustAt(bytes, idx) : 0;
      v = (v << 8n) | BigInt(b);
    }
    out.push(v);
  }
  return out;
};

export const unpack7 = (len: number, dat: readonly bigint[]): Uint8Array => {
  if (len < 0) throw new Error('pq-bytes length');
  const k = len === 0 ? 0 : Math.ceil(len / 7);
  if (dat.length !== k) throw new Error('pq-bytes dat length');
  const out = new Uint8Array(len);
  for (let j = 0; j < k; j++) {
    let v = mustAt(dat, j);
    if (v < 0n || v >= 1n << 56n) throw new Error('pq-bytes limb >= 2^56');
    const chunk = new Uint8Array(7);
    for (let i = 6; i >= 0; i--) {
      chunk[i] = Number(v & 0xffn);
      v >>= 8n;
    }
    const start = j * 7;
    const take = Math.min(7, len - start);
    out.set(chunk.subarray(0, take), start);
    if (take < 7) {
      for (let i = take; i < 7; i++) {
        if (chunk[i] !== 0) throw new Error('pq-bytes padding not zero');
      }
    }
  }
  return out;
};

export const pqBytesCanonical = (
  len: number,
  dat: readonly bigint[],
  expected: number,
): boolean => {
  if (len !== expected) return false;
  try {
    const bytes = unpack7(len, dat);
    const packed = pack7(bytes);
    if (packed.length !== dat.length) return false;
    return packed.every((v, i) => v === dat[i]);
  } catch {
    return false;
  }
};
