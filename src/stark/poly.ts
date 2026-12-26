/**
 * `bpoly` / `fpoly` arithmetic for the STARK verifier.
 * A mary is `[len dat]` with a high sentinel bit, matching `init-bpoly`.
 */

import {badd, binv, bmul, bpow, PRIME} from '../core/belt.js';
import type {NounTree} from '../noun/types.js';
import {
  F0,
  fadd,
  feltFromAtom,
  feltToAtom,
  fmul,
  fpow,
  type Felt,
} from './field.js';
import {asAtom, asCell} from '../noun/index.js';

const U64 = (1n << 64n) - 1n;

export interface BPoly {
  readonly len: number;
  readonly dat: bigint;
  readonly belts: bigint[];
}

export interface FPoly {
  readonly len: number;
  readonly dat: bigint;
  readonly felts: Felt[];
}

const ripWords = (dat: bigint): bigint[] => {
  const out: bigint[] = [];
  let x = dat;
  while (x > 0n) {
    out.push(x & U64);
    x >>= 64n;
  }
  if (out.length === 0) return [];
  out.pop();
  return out;
};

export const bpolyFromNoun = (n: NounTree): BPoly => {
  const [lenNode, datNode] = asCell(n);
  const len = Number(asAtom(lenNode));
  const dat = asAtom(datNode);
  const belts = ripWords(dat);
  if (belts.length !== len) {
    throw new Error(`bpoly length ${len} != payload ${belts.length}`);
  }
  return {len, dat, belts};
};

export const fpolyFromNoun = (n: NounTree): FPoly => {
  const [lenNode, datNode] = asCell(n);
  const len = Number(asAtom(lenNode));
  const dat = asAtom(datNode);
  const words = ripWords(dat);
  if (words.length !== len * 3) {
    throw new Error(`fpoly length ${len} != payload ${words.length / 3}`);
  }
  const felts: Felt[] = [];
  for (let i = 0; i < len; i++) {
    felts.push([words[i * 3]!, words[i * 3 + 1]!, words[i * 3 + 2]!]);
  }
  return {len, dat, felts};
};

export const bpolyChck = (p: BPoly): boolean =>
  p.len === p.belts.length && p.belts.every(b => b < PRIME);

export const fpolyChck = (p: FPoly): boolean =>
  p.len === p.felts.length &&
  p.felts.every(f => f[0] < PRIME && f[1] < PRIME && f[2] < PRIME);

export const bpolyCank = (p: BPoly): boolean => {
  const words = p.len;
  let met = 0n;
  let x = p.dat;
  while (x > 0n) {
    met += 1n;
    x >>= 64n;
  }
  return (
    bpolyChck(p) &&
    met === BigInt(words) + 1n &&
    p.dat >> (64n * BigInt(words)) === 1n
  );
};

export const fpolyCank = (p: FPoly): boolean => {
  const words = p.len * 3;
  let met = 0n;
  let x = p.dat;
  while (x > 0n) {
    met += 1n;
    x >>= 64n;
  }
  return (
    fpolyChck(p) &&
    met === BigInt(words) + 1n &&
    p.dat >> (64n * BigInt(words)) === 1n
  );
};

export const bpevalLift = (p: BPoly, x: Felt): Felt => {
  if (p.len === 0) return F0;
  let acc: Felt = F0;
  for (let i = p.len - 1; i >= 0; i--) {
    acc = fadd(fmul(acc, x), [p.belts[i]!, 0n, 0n]);
  }
  return acc;
};

export const fpeval = (p: FPoly, x: Felt): Felt => {
  if (p.len === 0) return F0;
  let acc: Felt = F0;
  for (let i = p.len - 1; i >= 0; i--) {
    acc = fadd(fmul(acc, x), p.felts[i]!);
  }
  return acc;
};

export const fdegree = (coeffs: readonly Felt[]): number => {
  let i = coeffs.length - 1;
  while (
    i > 0 &&
    coeffs[i]![0] === 0n &&
    coeffs[i]![1] === 0n &&
    coeffs[i]![2] === 0n
  ) {
    i -= 1;
  }
  if (
    coeffs.length === 0 ||
    (coeffs[0]![0] === 0n &&
      coeffs[0]![1] === 0n &&
      coeffs[0]![2] === 0n &&
      i === 0)
  ) {
    return 0;
  }
  return i;
};

const ROOTS: readonly bigint[] = [
  0x1n,
  0xffffffff00000000n,
  0x1000000000000n,
  0xfffffffeff000001n,
  0xefffffff00000001n,
  0x3fffffffffc000n,
  0x8000000000n,
  0xf80007ff08000001n,
  0xbf79143ce60ca966n,
  0x1905d02a5c411f4en,
  0x9d8f2ad78bfed972n,
  0x653b4801da1c8cfn,
  0xf2c35199959dfcb6n,
  0x1544ef2335d17997n,
  0xe0ee099310bba1e2n,
  0xf6b2cffe2306baacn,
  0x54df9630bf79450en,
  0xabd0a6e8aa3d8a0en,
  0x81281a7b05f9beacn,
  0xfbd41c6b8caa3302n,
  0x30ba2ecd5e93e76dn,
  0xf502aef532322654n,
  0x4b2a18ade67246b5n,
  0xea9d5a1336fbc98bn,
  0x86cdcc31c307e171n,
  0x4bbaf5976ecfefd8n,
  0xed41d05b78d6e286n,
  0x10d78dd8915a171dn,
  0x59049500004a4485n,
  0xdfa8c93ba46d2666n,
  0x7e9bd009b86a0845n,
  0x400a7f755588e659n,
  0x185629dcda58878cn,
];

export const orderedRoot = (n: number): bigint => {
  if (n <= 0 || (n & (n - 1)) !== 0) {
    throw new Error(`ordered-root: ${n} is not a power of two`);
  }
  const log = 31 - Math.clz32(n);
  const root = ROOTS[log];
  if (root === undefined) throw new Error(`ordered-root: ${n} too large`);
  return root;
};

export const fpNtt = (coeffs: readonly Felt[], root: Felt): Felt[] => {
  const n = coeffs.length;
  if (n === 1) return [coeffs[0]!];
  const half = n / 2;
  const odds: Felt[] = [];
  const evens: Felt[] = [];
  for (let i = 0; i < n; i++) {
    if (i % 2 === 0) evens.push(coeffs[i]!);
    else odds.push(coeffs[i]!);
  }
  const oddNtt = fpNtt(odds, fmul(root, root));
  const evenNtt = fpNtt(evens, fmul(root, root));
  const out: Felt[] = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = fadd(
      evenNtt[i % half]!,
      fmul(fpow(root, BigInt(i)), oddNtt[i % half]!),
    );
  }
  return out;
};

export const fpIfft = (evals: readonly Felt[]): Felt[] => {
  const n = evals.length;
  const root = orderedRoot(n);
  const invRoot: Felt = [binv(root), 0n, 0n];
  const transformed = fpNtt(evals, invRoot);
  const scale: Felt = [binv(BigInt(n)), 0n, 0n];
  return transformed.map(f => fmul(scale, f));
};

export const bpCan = (belts: readonly bigint[]): bigint[] => {
  let i = belts.length - 1;
  while (i > 0 && belts[i] === 0n) i -= 1;
  return belts.slice(0, i + 1);
};

export {feltFromAtom, feltToAtom, badd, bmul, bpow};
