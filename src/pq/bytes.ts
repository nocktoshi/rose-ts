/** Byte helpers for Sige PQ encodings (big-endian integers, hex, concat). */

export const concatBytes = (...parts: Uint8Array[]): Uint8Array => {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

export const u8 = (v: number): Uint8Array => Uint8Array.of(v & 0xff);

export const u16be = (v: number): Uint8Array =>
  Uint8Array.of((v >>> 8) & 0xff, v & 0xff);

export const u32be = (v: number): Uint8Array => {
  const x = v >>> 0;
  return Uint8Array.of(
    (x >>> 24) & 0xff,
    (x >>> 16) & 0xff,
    (x >>> 8) & 0xff,
    x & 0xff,
  );
};

export const u64be = (v: bigint): Uint8Array => {
  const out = new Uint8Array(8);
  let x = v;
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
};

export const readU32be = (b: Uint8Array, offset = 0): number =>
  ((b[offset]! << 24) |
    (b[offset + 1]! << 16) |
    (b[offset + 2]! << 8) |
    b[offset + 3]!) >>>
  0;

export const readU16be = (b: Uint8Array, offset = 0): number =>
  ((b[offset]! << 8) | b[offset + 1]!) >>> 0;

export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
};

export const hexToBytes = (hex: string): Uint8Array => {
  const s = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (s.length % 2 !== 0) throw new Error('odd hex length');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

export const bytesToHex = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
};

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
