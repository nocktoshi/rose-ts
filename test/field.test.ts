import {PRIME, bmul, bpow} from '@nockchain/rose-ts/internal';
import {describe, expect, it} from 'vitest';
import {
  F0,
  F1,
  fadd,
  fdiv,
  feltEq,
  feltFromAtom,
  feltFromBelts,
  feltToAtom,
  feltToBelts,
  fmul,
  fmulNaive,
  fneg,
  fpow,
  finv,
  fsub,
  isFelt,
  lift,
  massInvert,
  type Felt,
} from '../src/stark/field.js';

// A small deterministic LCG over Goldilocks so the property tests are
// reproducible without a PRNG dependency.
const mkRng = (seed: bigint) => {
  let s = seed % PRIME;
  return (): bigint => {
    s = (s * 6364136223846793005n + 1442695040888963407n) % PRIME;
    return s;
  };
};
const rndFelt = (next: () => bigint): Felt => [next(), next(), next()];

describe('felt — cubic extension field GF(p^3), x^3 - x + 1', () => {
  const next = mkRng(0x9e3779b97f4a7c15n);
  const samples: Felt[] = Array.from({length: 200}, () => rndFelt(next));

  it('lift / drop round-trip and embed the base field', () => {
    for (let i = 0; i < 50; i++) {
      const b = next();
      expect(feltEq(lift(b), [b, 0n, 0n])).toBe(true);
      expect(isFelt(lift(b))).toBe(true);
    }
    // lift is a ring homomorphism: lift(a)·lift(b) == lift(a·b).
    for (let i = 0; i < 50; i++) {
      const a = next();
      const b = next();
      expect(feltEq(fmul(lift(a), lift(b)), lift(bmul(a, b)))).toBe(true);
    }
  });

  it('fmul agrees with the independent schoolbook fmulNaive', () => {
    for (const a of samples) {
      for (let k = 0; k < 5; k++) {
        const b = samples[(samples.indexOf(a) + 1 + k) % samples.length]!;
        expect(feltEq(fmul(a, b), fmulNaive(a, b))).toBe(true);
      }
    }
  });

  it('is a commutative ring: + and · commute, distribute, have identities', () => {
    for (let i = 0; i + 1 < samples.length; i += 2) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      const c = samples[(i + 2) % samples.length]!;
      // commutativity
      expect(feltEq(fadd(a, b), fadd(b, a))).toBe(true);
      expect(feltEq(fmul(a, b), fmul(b, a))).toBe(true);
      // identities
      expect(feltEq(fadd(a, F0), a)).toBe(true);
      expect(feltEq(fmul(a, F1), a)).toBe(true);
      // additive inverse
      expect(feltEq(fadd(a, fneg(a)), F0)).toBe(true);
      expect(feltEq(fsub(a, a), F0)).toBe(true);
      // distributivity: a·(b+c) == a·b + a·c
      expect(feltEq(fmul(a, fadd(b, c)), fadd(fmul(a, b), fmul(a, c)))).toBe(
        true,
      );
      // associativity of ·
      expect(feltEq(fmul(fmul(a, b), c), fmul(a, fmul(b, c)))).toBe(true);
    }
  });

  it('finv / fdiv: a·a⁻¹ == 1 and (a/b)·b == a', () => {
    for (const a of samples) {
      if (feltEq(a, F0)) continue;
      expect(feltEq(fmul(a, finv(a)), F1)).toBe(true);
      for (let k = 0; k < 3; k++) {
        const b = samples[(samples.indexOf(a) + 7 + k) % samples.length]!;
        if (feltEq(b, F0)) continue;
        expect(feltEq(fmul(fdiv(a, b), b), a)).toBe(true);
      }
    }
  });

  it('finv throws on zero', () => {
    expect(() => finv(F0)).toThrow();
  });

  it('fpow matches repeated multiplication and Fermat (x^(|F*|) == 1)', () => {
    // |GF(p^3)*| = p^3 - 1.
    const order = PRIME ** 3n - 1n;
    for (let i = 0; i < 20; i++) {
      const a = samples[i]!;
      if (feltEq(a, F0)) continue;
      // small exponents vs naive
      let acc: Felt = F1;
      for (let e = 0; e <= 6; e++) {
        expect(feltEq(fpow(a, BigInt(e)), acc)).toBe(true);
        acc = fmul(acc, a);
      }
      // Fermat's little theorem in the extension field.
      expect(feltEq(fpow(a, order), F1)).toBe(true);
    }
  });

  it('x (the field generator polynomial) satisfies x^3 = x - 1', () => {
    const x: Felt = [0n, 1n, 0n];
    // x^3 - x + 1 == 0  =>  x^3 == x - 1
    expect(feltEq(fpow(x, 3n), fsub(x, F1))).toBe(true);
    // and x^4 == x^2 - x
    expect(feltEq(fpow(x, 4n), fsub([0n, 0n, 1n], x))).toBe(true);
  });

  it('massInvert equals elementwise finv', () => {
    const nonzero = samples.filter(a => !feltEq(a, F0)).slice(0, 64);
    const batch = massInvert(nonzero);
    expect(batch.length).toBe(nonzero.length);
    for (let i = 0; i < nonzero.length; i++) {
      expect(feltEq(batch[i]!, finv(nonzero[i]!))).toBe(true);
    }
  });

  it('packed-atom interop: feltFromAtom / feltToAtom / belts round-trip', () => {
    for (let i = 0; i < 30; i++) {
      const a = samples[i]!;
      expect(feltEq(feltFromAtom(feltToAtom(a)), a)).toBe(true);
      expect(feltEq(feltFromBelts(feltToBelts(a)), a)).toBe(true);
    }
    // A base-field root of unity packs/unpacks intact.
    const g = bpow(7n, (PRIME - 1n) / 8n); // an 8th root of unity-ish belt
    expect(feltEq(feltFromAtom(feltToAtom(lift(g))), lift(g))).toBe(true);
  });
});
