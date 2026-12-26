/**
 * The Goldilocks **cubic extension field** (`felt`) — the bedrock of the native
 * STARK verifier (`verify:nv`).
 *
 * Ported from `hoon/common/ztd/two.hoon` (`math-ext`, extension degree 3). A
 * `felt` is an element of `GF(p^3)` where `p = 2^64 - 2^32 + 1` (Goldilocks),
 * represented as the residue ring `GF(p)[x] / (x^3 - x + 1)` — i.e. a degree-2
 * polynomial `a0 + a1·x + a2·x^2`.
 *
 * The irreducible polynomial is `deg-to-irp` entry 3:
 *   `init-bpoly ~[1 (p-1) 0 1]`  ==  `1 - x + 0·x^2 + x^3`  ==  `x^3 - x + 1`.
 *
 * In Hoon a `felt` is an `@ux` packing `deg` belts as 64-bit chunks (`rip 6`).
 * Here we use an explicit 3-tuple of belts (coefficients, little-endian to match
 * `bpoly-to-list` / `rip` order); {@link feltFromAtom} / {@link feltToAtom}
 * bridge to the packed-atom form when reading felts out of proof nouns.
 *
 * All base-field (`belt`) arithmetic is reused from the Goldilocks belt module.
 */

import {
  badd,
  bmul,
  bneg,
  bsub,
  binv,
  bpow,
  PRIME,
  type Belt,
} from '../core/belt.js';

/** Extension degree (cubic). */
export const FELT_DEG = 3;

/**
 * A `felt`: an element of `GF(p^3)` as coefficients `[a0, a1, a2]` of
 * `a0 + a1·x + a2·x^2`, each a reduced Goldilocks belt (`0 <= ai < PRIME`).
 */
export type Felt = readonly [Belt, Belt, Belt];

/** The additive identity, `lift(0)`. */
export const F0: Felt = [0n, 0n, 0n];
/** The multiplicative identity, `lift(1)`. */
export const F1: Felt = [1n, 0n, 0n];

/** Is `a` a valid felt (three based belts)? Mirrors `+fat`. */
export const isFelt = (a: readonly bigint[]): a is Felt =>
  a.length === FELT_DEG && a.every(b => b >= 0n && b < PRIME);

/** `+lift`: the canonical embedding of a base-field belt into the extension. */
export const lift = (b: Belt): Felt => [b, 0n, 0n];

/** `+drop`: inverse of {@link lift} — the constant (`x^0`) coefficient. */
export const drop = (a: Felt): Belt => a[0];

/** Structural equality of two felts. */
export const feltEq = (a: Felt, b: Felt): boolean =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** `+fadd`: field addition (componentwise). */
export const fadd = (a: Felt, b: Felt): Felt => [
  badd(a[0], b[0]),
  badd(a[1], b[1]),
  badd(a[2], b[2]),
];

/** `+fneg`: field negation (componentwise). */
export const fneg = (a: Felt): Felt => [bneg(a[0]), bneg(a[1]), bneg(a[2])];

/** `+fsub`: field subtraction. */
export const fsub = (a: Felt, b: Felt): Felt => [
  bsub(a[0], b[0]),
  bsub(a[1], b[1]),
  bsub(a[2], b[2]),
];

/**
 * `+fmul`: field multiplication, reduced mod `x^3 - x + 1` via the Karatsuba
 * trick. Replicates the exact arithmetic of `fmul` in `ztd/two.hoon`.
 *
 * With `x^3 = x - 1` and `x^4 = x^2 - x`,
 *   (a0+a1x+a2x²)(b0+b1x+b2x²)
 *     = [a0b0 - (a1b2+a2b1)]
 *     + [(a0b1+a1b0) + (a1b2+a2b1) - a2b2] x
 *     + [(a0b2+a2b0) + a1b1 + a2b2] x².
 */
export const fmul = (a: Felt, b: Felt): Felt => {
  const [a0, a1, a2] = a;
  const [b0, b1, b2] = b;

  const a0b0 = bmul(a0, b0);
  const a1b1 = bmul(a1, b1);
  const a2b2 = bmul(a2, b2);
  // Karatsuba cross terms: (ai+aj)(bi+bj) - ai·bi - aj·bj = ai·bj + aj·bi.
  const a0b1a1b0 = bsub(bsub(bmul(badd(a0, a1), badd(b0, b1)), a0b0), a1b1);
  const a1b2a2b1 = bsub(bsub(bmul(badd(a1, a2), badd(b1, b2)), a1b1), a2b2);
  const a0b2a2b0 = bsub(bsub(bmul(badd(a0, a2), badd(b0, b2)), a0b0), a2b2);

  return [
    bsub(a0b0, a1b2a2b1),
    bsub(badd(a0b1a1b0, a1b2a2b1), a2b2),
    badd(badd(a0b2a2b0, a1b1), a2b2),
  ];
};

/**
 * Schoolbook reference multiply (poly-mul then reduce mod `x^3 - x + 1`).
 * Independent of {@link fmul}; used only to cross-check it in tests. Mirrors
 * `fmul-naive` (`bpmul` then `bpmod` by the irreducible).
 */
export const fmulNaive = (a: Felt, b: Felt): Felt => {
  const [a0, a1, a2] = a;
  const [b0, b1, b2] = b;
  // Degree-4 product coefficients c0..c4.
  const c0 = bmul(a0, b0);
  const c1 = badd(bmul(a0, b1), bmul(a1, b0));
  const c2 = badd(badd(bmul(a0, b2), bmul(a1, b1)), bmul(a2, b0));
  const c3 = badd(bmul(a1, b2), bmul(a2, b1));
  const c4 = bmul(a2, b2);
  // Reduce: x^3 = x - 1, x^4 = x^2 - x.
  //   c0 + c1 x + c2 x² + c3(x-1) + c4(x²-x)
  //   = (c0 - c3) + (c1 + c3 - c4) x + (c2 + c4) x²
  return [bsub(c0, c3), bsub(badd(c1, c3), c4), badd(c2, c4)];
};

/**
 * `+finv`: multiplicative inverse. Since `GF(p^3)` is a field, the inverse is
 * unique; we solve the linear system `M·v = e0` where `M`'s columns are
 * `fmul(a, e_j)` for the standard basis (Gaussian elimination over `GF(p)`).
 * This yields the same element as Hoon's `bpegcd`-based `finv`.
 */
export const finv = (a: Felt): Felt => {
  if (feltEq(a, F0)) throw new RangeError('finv: zero is not invertible');

  // Columns of the multiplication-by-a matrix: M[:,j] = fmul(a, e_j).
  const cols = [
    fmul(a, [1n, 0n, 0n]),
    fmul(a, [0n, 1n, 0n]),
    fmul(a, [0n, 0n, 1n]),
  ];
  // Augmented matrix rows: row i = [M[i,0], M[i,1], M[i,2] | (e0)_i].
  const m: Belt[][] = [
    [cols[0]![0], cols[1]![0], cols[2]![0], 1n],
    [cols[0]![1], cols[1]![1], cols[2]![1], 0n],
    [cols[0]![2], cols[1]![2], cols[2]![2], 0n],
  ];

  for (let col = 0; col < 3; col++) {
    // Find a pivot in this column at or below the diagonal.
    let pivot = col;
    while (pivot < 3 && m[pivot]![col] === 0n) pivot++;
    if (pivot === 3)
      throw new Error('finv: singular matrix (unreachable in a field)');
    if (pivot !== col) [m[col], m[pivot]] = [m[pivot]!, m[col]!];

    // Normalize the pivot row.
    const inv = binv(m[col]![col]!);
    for (let j = col; j < 4; j++) m[col]![j] = bmul(m[col]![j]!, inv);

    // Eliminate the column from the other rows.
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = m[r]![col]!;
      if (factor === 0n) continue;
      for (let j = col; j < 4; j++)
        m[r]![j] = bsub(m[r]![j]!, bmul(factor, m[col]![j]!));
    }
  }

  return [m[0]![3]!, m[1]![3]!, m[2]![3]!];
};

/** `+fdiv`: `a / b = a · b⁻¹`. */
export const fdiv = (a: Felt, b: Felt): Felt => fmul(a, finv(b));

/**
 * `+fpow`: `x^n` by square-and-multiply (LSB-first), matching `ztd/two.hoon`.
 * `n` is a non-negative integer exponent.
 */
export const fpow = (x: Felt, n: bigint): Felt => {
  if (n < 0n) throw new RangeError('fpow: negative exponent');
  let y: Felt = F1;
  let base = x;
  let e = n;
  while (e > 0n) {
    if (e & 1n) y = fmul(y, base);
    base = fmul(base, base);
    e >>= 1n;
  }
  return y;
};

/**
 * `+mass-inversion`: invert a list of felts with a single base inversion
 * (Montgomery's batch-inversion trick). All elements must be non-zero.
 */
export const massInvert = (xs: readonly Felt[]): Felt[] => {
  const n = xs.length;
  if (n === 0) return [];
  // Forward prefix products: prefix[i] = x0·x1·…·x(i-1).
  const prefix: Felt[] = new Array(n);
  let acc: Felt = F1;
  for (let i = 0; i < n; i++) {
    prefix[i] = acc;
    if (feltEq(xs[i]!, F0)) throw new RangeError('massInvert: cannot invert 0');
    acc = fmul(acc, xs[i]!);
  }
  // acc is now the product of everything; invert once.
  let inv = finv(acc);
  const out: Felt[] = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    out[i] = fmul(prefix[i]!, inv);
    inv = fmul(inv, xs[i]!);
  }
  return out;
};

const CHUNK = 64n;
const MASK = (1n << CHUNK) - 1n;

/**
 * Read a `felt` from its packed-atom form (`@ux`, `rip 6` → `deg` belts).
 * Mirrors `frip` / `bpoly-to-list` on a felt atom; missing high coefficients
 * are zero.
 */
export const feltFromAtom = (a: bigint): Felt => {
  const c0 = a & MASK;
  const c1 = (a >> CHUNK) & MASK;
  const c2 = (a >> (CHUNK * 2n)) & MASK;
  if (c0 >= PRIME || c1 >= PRIME || c2 >= PRIME)
    throw new RangeError('feltFromAtom: unbased coefficient');
  return [c0, c1, c2];
};

/** Pack a `felt` back into its `@ux` atom form (`frep`). */
export const feltToAtom = (a: Felt): bigint =>
  a[0] | (a[1] << CHUNK) | (a[2] << (CHUNK * 2n));

/** Build a felt from a list of up to `deg` belts (zero-padded). Mirrors `frep`. */
export const feltFromBelts = (belts: readonly Belt[]): Felt => {
  if (belts.length > FELT_DEG)
    throw new RangeError(
      `feltFromBelts: too many coefficients (${belts.length})`,
    );
  return [belts[0] ?? 0n, belts[1] ?? 0n, belts[2] ?? 0n];
};

/** The felt's coefficients as a plain array (`frip`). */
export const feltToBelts = (a: Felt): Belt[] => [a[0], a[1], a[2]];

/** Re-export the base-field power for callers building roots of unity. */
export {bpow};
