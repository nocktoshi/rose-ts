/**
 * RFC 8554 LMS-SHA256-M32 / LMOTS W4, heights 5 and 10 only.
 * Deterministic C_q = SHA-256(I ‖ u32(q) ‖ u16(0xFFFD) ‖ u8(0xff) ‖ SEED).
 */
import {sha256} from '@noble/hashes/sha2.js';
import type {LmsHeight} from './kdf.js';
import {bytesEqual, concatBytes, readU32be, u8, u16be, u32be} from './bytes.js';

const N = 32;
const W = 4;
const P = 67;
const LS = 4;
const U = 64;
const OTS_TYPE = 3;
const D_PBLC = 0x8080;
const D_MESG = 0x8181;
const D_LEAF = 0x8282;
const D_INTR = 0x8383;
const C_TAG = 0xfffd;

export const LMS_PK_LEN = 56;
/** RFC 8554: u32(q) ‖ LMOTS sig ‖ u32(lms_type) ‖ path[h]. H5=2348, H10=2508. */
export const lmsSigLen = (h: LmsHeight): number =>
  4 + 4 + N + N * P + 4 + N * h;

export const lmsTypecode = (h: LmsHeight): number => (h === 5 ? 5 : 6);

const H = (data: Uint8Array): Uint8Array => sha256(data);

const coef = (s: Uint8Array, i: number, w: number): number => {
  const bits = i * w;
  const byte = Math.floor(bits / 8);
  const shift = 8 - (w * (i % (8 / w)) + w);
  return (s[byte]! >> shift) & ((1 << w) - 1);
};

const checksum = (q: Uint8Array): number => {
  let sum = 0;
  for (let i = 0; i < U; i++) sum += (1 << W) - 1 - coef(q, i, W);
  return sum << LS;
};

const digits = (qDigest: Uint8Array): number[] => {
  const a: number[] = [];
  for (let i = 0; i < U; i++) a.push(coef(qDigest, i, W));
  const cks = checksum(qDigest);
  const cksBytes = u16be(cks);
  for (let i = 0; i < 3; i++) a.push(coef(cksBytes, i, W));
  return a;
};

const chain = (
  I: Uint8Array,
  q: number,
  i: number,
  start: number,
  steps: number,
  x: Uint8Array,
): Uint8Array => {
  let tmp = x;
  for (let j = start; j < start + steps; j++) {
    tmp = H(concatBytes(I, u32be(q), u16be(i), u8(j), tmp));
  }
  return tmp;
};

const otsSecret = (
  I: Uint8Array,
  seed: Uint8Array,
  q: number,
  i: number,
): Uint8Array => H(concatBytes(I, u32be(q), u16be(i), u8(0xff), seed));

const otsPublicKey = (
  I: Uint8Array,
  seed: Uint8Array,
  q: number,
): Uint8Array => {
  const zs: Uint8Array[] = [];
  for (let i = 0; i < P; i++) {
    const x = otsSecret(I, seed, q, i);
    zs.push(chain(I, q, i, 0, (1 << W) - 1, x));
  }
  return H(concatBytes(I, u32be(q), u16be(D_PBLC), ...zs));
};

export const prfC = (I: Uint8Array, seed: Uint8Array, q: number): Uint8Array =>
  H(concatBytes(I, u32be(q), u16be(C_TAG), u8(0xff), seed));

export interface LmsKey {
  height: LmsHeight;
  seed: Uint8Array;
  I: Uint8Array;
  tree: Uint8Array[];
  publicKey: Uint8Array;
}

const leafHash = (
  I: Uint8Array,
  height: LmsHeight,
  q: number,
  K: Uint8Array,
): Uint8Array => {
  const r = (1 << height) + q;
  return H(concatBytes(I, u32be(r), u16be(D_LEAF), K));
};

const intrHash = (
  I: Uint8Array,
  r: number,
  left: Uint8Array,
  right: Uint8Array,
): Uint8Array => H(concatBytes(I, u32be(r), u16be(D_INTR), left, right));

export const lmsKeygen = (
  seed: Uint8Array,
  I: Uint8Array,
  height: LmsHeight,
): LmsKey => {
  if (seed.length !== 32) throw new Error('LMS SEED must be 32 bytes');
  if (I.length !== 16) throw new Error('LMS I must be 16 bytes');
  const nLeaves = 1 << height;
  const tree: Uint8Array[] = new Array(2 * nLeaves);
  for (let q = 0; q < nLeaves; q++) {
    tree[nLeaves + q] = leafHash(I, height, q, otsPublicKey(I, seed, q));
  }
  for (let r = nLeaves - 1; r >= 1; r--) {
    tree[r] = intrHash(I, r, tree[2 * r]!, tree[2 * r + 1]!);
  }
  const publicKey = concatBytes(
    u32be(lmsTypecode(height)),
    u32be(OTS_TYPE),
    I,
    tree[1]!,
  );
  return {height, seed, I, tree, publicKey};
};

const authPath = (key: LmsKey, q: number): Uint8Array[] => {
  const path: Uint8Array[] = [];
  let node = (1 << key.height) + q;
  for (let i = 0; i < key.height; i++) {
    path.push(key.tree[node ^ 1]!);
    node >>= 1;
  }
  return path;
};

export const lmsSign = (
  key: LmsKey,
  q: number,
  msg: Uint8Array,
): Uint8Array => {
  const nLeaves = 1 << key.height;
  if (q < 0 || q >= nLeaves) throw new Error('LMS leaf out of range');
  const C = prfC(key.I, key.seed, q);
  const Q = H(concatBytes(key.I, u32be(q), u16be(D_MESG), C, msg));
  const a = digits(Q);
  const ys: Uint8Array[] = [];
  for (let i = 0; i < P; i++) {
    const x = otsSecret(key.I, key.seed, q, i);
    ys.push(chain(key.I, q, i, 0, a[i]!, x));
  }
  const path = authPath(key, q);
  return concatBytes(
    u32be(q),
    u32be(OTS_TYPE),
    C,
    ...ys,
    u32be(lmsTypecode(key.height)),
    ...path,
  );
};

const decodePk = (
  pk: Uint8Array,
): {height: LmsHeight; I: Uint8Array; root: Uint8Array} | null => {
  if (pk.length !== LMS_PK_LEN) return null;
  const lmsType = readU32be(pk, 0);
  const otsType = readU32be(pk, 4);
  if (otsType !== OTS_TYPE) return null;
  const height: LmsHeight | null =
    lmsType === 5 ? 5 : lmsType === 6 ? 10 : null;
  if (height === null) return null;
  return {height, I: pk.subarray(8, 24), root: pk.subarray(24, 56)};
};

export const lmsVerify = (
  pk: Uint8Array,
  sig: Uint8Array,
  msg: Uint8Array,
): boolean => {
  const parsed = decodePk(pk);
  if (!parsed) return false;
  if (sig.length !== lmsSigLen(parsed.height)) return false;
  const q = readU32be(sig, 0);
  if (q >= 1 << parsed.height) return false;
  if (readU32be(sig, 4) !== OTS_TYPE) return false;
  const C = sig.subarray(8, 40);
  const ys: Uint8Array[] = [];
  let off = 40;
  for (let i = 0; i < P; i++) {
    ys.push(sig.subarray(off, off + N));
    off += N;
  }
  if (readU32be(sig, off) !== lmsTypecode(parsed.height)) return false;
  off += 4;
  const path: Uint8Array[] = [];
  for (let i = 0; i < parsed.height; i++) {
    path.push(sig.subarray(off, off + N));
    off += N;
  }
  const Q = H(concatBytes(parsed.I, u32be(q), u16be(D_MESG), C, msg));
  const a = digits(Q);
  const zs: Uint8Array[] = [];
  for (let i = 0; i < P; i++) {
    zs.push(chain(parsed.I, q, i, a[i]!, (1 << W) - 1 - a[i]!, ys[i]!));
  }
  const Kc = H(concatBytes(parsed.I, u32be(q), u16be(D_PBLC), ...zs));
  let node = leafHash(parsed.I, parsed.height, q, Kc);
  let r = (1 << parsed.height) + q;
  for (let i = 0; i < parsed.height; i++) {
    const sib = path[i]!;
    node =
      (r & 1) === 0
        ? intrHash(parsed.I, r >> 1, node, sib)
        : intrHash(parsed.I, r >> 1, sib, node);
    r >>= 1;
  }
  return bytesEqual(node, parsed.root);
};

export const lmsSelfVerify = (
  key: LmsKey,
  q: number,
  msg: Uint8Array,
  sig: Uint8Array,
): boolean => {
  if (sig.length < 4) return false;
  if (readU32be(sig, 0) !== q) return false;
  return lmsVerify(key.publicKey, sig, msg);
};

export const lmsHeightFromPk = (pk: Uint8Array): LmsHeight | null =>
  decodePk(pk)?.height ?? null;
