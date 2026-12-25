import {montReduction, montify, PRIME_128} from '../belt.js';
import {
  LOOKUP_TABLE,
  MDS_MATRIX,
  NUM_ROUNDS,
  NUM_SPLIT_AND_LOOKUP,
  R,
  RATE,
  ROUND_CONSTANTS,
  STATE_SIZE,
} from './constants.js';

const MDS_SMALL: number[][] = MDS_MATRIX.map(row =>
  row.map(value => Number(value)),
);
const ROUND_LO = new Uint32Array(NUM_ROUNDS * STATE_SIZE);
const ROUND_HI = new Uint32Array(NUM_ROUNDS * STATE_SIZE);
for (let i = 0; i < ROUND_CONSTANTS.length; i++) {
  const reduced = (ROUND_CONSTANTS[i]! * R) % PRIME_128;
  ROUND_LO[i] = Number(reduced & 0xffffffffn);
  ROUND_HI[i] = Number(reduced >> 32n);
}

const SBOX_BYTES = new Uint8Array(8);
const MUL_W = new Float64Array(8);
const SBOX_LO = new Uint32Array(STATE_SIZE);
const SBOX_HI = new Uint32Array(STATE_SIZE);
const LINEAR_LO = new Uint32Array(STATE_SIZE);
const LINEAR_HI = new Uint32Array(STATE_SIZE);

const addLimbs = (
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): [number, number] => {
  let lo = aLo + bLo;
  let hi = aHi + bHi + (lo >= 0x100000000 ? 1 : 0);
  lo >>>= 0;
  const top = hi >= 0x100000000 ? 1 : 0;
  hi >>>= 0;
  if (top) {
    const nlo = lo + 0xffffffff;
    lo = nlo >>> 0;
    hi = (hi + (nlo >= 0x100000000 ? 1 : 0)) >>> 0;
  }
  if (hi === 0xffffffff && lo >= 1) {
    lo = (lo - 1) >>> 0;
    hi = 0;
  }
  return [lo, hi];
};

const mulWords = (
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): Float64Array => {
  const a0 = aLo & 0xffff;
  const a1 = aLo >>> 16;
  const a2 = aHi & 0xffff;
  const a3 = aHi >>> 16;
  const b0 = bLo & 0xffff;
  const b1 = bLo >>> 16;
  const b2 = bHi & 0xffff;
  const b3 = bHi >>> 16;
  const w = MUL_W;
  w[0] = a0 * b0;
  w[1] = a0 * b1 + a1 * b0;
  w[2] = a0 * b2 + a1 * b1 + a2 * b0;
  w[3] = a0 * b3 + a1 * b2 + a2 * b1 + a3 * b0;
  w[4] = a1 * b3 + a2 * b2 + a3 * b1;
  w[5] = a2 * b3 + a3 * b2;
  w[6] = a3 * b3;
  w[7] = 0;
  for (let i = 0; i < 7; i++) {
    const carry = Math.floor(w[i]! / 0x10000);
    w[i] = w[i]! - carry * 0x10000;
    w[i + 1] = w[i + 1]! + carry;
  }
  return w;
};

const reduceWords = (w: Float64Array): [number, number] => {
  const x0 = (w[0]! + w[1]! * 0x10000) >>> 0;
  const x1 = (w[2]! + w[3]! * 0x10000) >>> 0;
  const x2 = (w[4]! + w[5]! * 0x10000) >>> 0;
  const x3 = (w[6]! + w[7]! * 0x10000) >>> 0;
  let lo = x0 - x2;
  let borrow = 0;
  if (lo < 0) {
    lo += 0x100000000;
    borrow = 1;
  }
  let hi = x1 - x3 - borrow;
  let under = 0;
  if (hi < 0) {
    hi += 0x100000000;
    under = 1;
  }
  let mid = hi + x2;
  let carry = 0;
  if (mid >= 0x100000000) {
    mid -= 0x100000000;
    carry = 1;
  }
  let top = x3 + carry;
  if (under) top -= 1;
  let rLo = lo >>> 0;
  let rHi = mid >>> 0;
  while (top !== 0) {
    let nLo = rLo - top;
    let borrowLo = 0;
    if (nLo < 0) {
      nLo += 0x100000000;
      borrowLo = 1;
    }
    let nHi = rHi - borrowLo;
    let underHi = 0;
    if (nHi < 0) {
      nHi += 0x100000000;
      underHi = 1;
    }
    let folded = nHi + top;
    let carryHi = 0;
    if (folded >= 0x100000000) {
      folded -= 0x100000000;
      carryHi = 1;
    }
    rLo = nLo >>> 0;
    rHi = folded >>> 0;
    top = carryHi - underHi;
  }
  if (rHi === 0xffffffff && rLo >= 1) {
    rLo = (rLo - 1) >>> 0;
    rHi = 0;
  }
  return [rLo, rHi];
};

const mulLimbs = (
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): [number, number] => reduceWords(mulWords(aLo, aHi, bLo, bHi));

const mulSmall = (
  aLo: number,
  aHi: number,
  coeff: number,
): [number, number] => {
  const low = aLo * coeff;
  const high = aHi * coeff;
  const lo = low >>> 0;
  const mid = Math.floor(low / 0x100000000) + high;
  const hi = mid >>> 0;
  let top = Math.floor(mid / 0x100000000);
  let rLo = lo;
  let rHi = hi;
  while (top !== 0) {
    let nLo = rLo - top;
    let borrowLo = 0;
    if (nLo < 0) {
      nLo += 0x100000000;
      borrowLo = 1;
    }
    let nHi = rHi - borrowLo;
    let underHi = 0;
    if (nHi < 0) {
      nHi += 0x100000000;
      underHi = 1;
    }
    let folded = nHi + top;
    let carryHi = 0;
    if (folded >= 0x100000000) {
      folded -= 0x100000000;
      carryHi = 1;
    }
    rLo = nLo >>> 0;
    rHi = folded >>> 0;
    top = carryHi - underHi;
  }
  if (rHi === 0xffffffff && rLo >= 1) {
    rLo = (rLo - 1) >>> 0;
    rHi = 0;
  }
  return [rLo, rHi];
};

const pow7 = (lo: number, hi: number): [number, number] => {
  const [squareLo, squareHi] = mulLimbs(lo, hi, lo, hi);
  const [quadLo, quadHi] = mulLimbs(squareLo, squareHi, squareLo, squareHi);
  const [tailLo, tailHi] = mulLimbs(squareLo, squareHi, lo, hi);
  return mulLimbs(quadLo, quadHi, tailLo, tailHi);
};

const permuteLimbs = (lo: Uint32Array, hi: Uint32Array): void => {
  for (let round = 0; round < NUM_ROUNDS; round++) {
    for (let i = 0; i < NUM_SPLIT_AND_LOOKUP; i++) {
      const low = lo[i]!;
      const high = hi[i]!;
      SBOX_BYTES[0] = LOOKUP_TABLE[low & 0xff]!;
      SBOX_BYTES[1] = LOOKUP_TABLE[(low >>> 8) & 0xff]!;
      SBOX_BYTES[2] = LOOKUP_TABLE[(low >>> 16) & 0xff]!;
      SBOX_BYTES[3] = LOOKUP_TABLE[low >>> 24]!;
      SBOX_BYTES[4] = LOOKUP_TABLE[high & 0xff]!;
      SBOX_BYTES[5] = LOOKUP_TABLE[(high >>> 8) & 0xff]!;
      SBOX_BYTES[6] = LOOKUP_TABLE[(high >>> 16) & 0xff]!;
      SBOX_BYTES[7] = LOOKUP_TABLE[high >>> 24]!;
      SBOX_LO[i] =
        (SBOX_BYTES[0]! |
          (SBOX_BYTES[1]! << 8) |
          (SBOX_BYTES[2]! << 16) |
          (SBOX_BYTES[3]! << 24)) >>>
        0;
      SBOX_HI[i] =
        (SBOX_BYTES[4]! |
          (SBOX_BYTES[5]! << 8) |
          (SBOX_BYTES[6]! << 16) |
          (SBOX_BYTES[7]! << 24)) >>>
        0;
    }
    for (let i = NUM_SPLIT_AND_LOOKUP; i < STATE_SIZE; i++) {
      const [nextLo, nextHi] = pow7(lo[i]!, hi[i]!);
      SBOX_LO[i] = nextLo;
      SBOX_HI[i] = nextHi;
    }
    for (let i = 0; i < STATE_SIZE; i++) {
      let accLo = 0;
      let accHi = 0;
      const row = MDS_SMALL[i]!;
      for (let j = 0; j < STATE_SIZE; j++) {
        const [prodLo, prodHi] = mulSmall(SBOX_LO[j]!, SBOX_HI[j]!, row[j]!);
        const [sumLo, sumHi] = addLimbs(accLo, accHi, prodLo, prodHi);
        accLo = sumLo;
        accHi = sumHi;
      }
      LINEAR_LO[i] = accLo;
      LINEAR_HI[i] = accHi;
    }
    const offset = round * STATE_SIZE;
    for (let i = 0; i < STATE_SIZE; i++) {
      const [nextLo, nextHi] = addLimbs(
        LINEAR_LO[i]!,
        LINEAR_HI[i]!,
        ROUND_LO[offset + i]!,
        ROUND_HI[offset + i]!,
      );
      lo[i] = nextLo;
      hi[i] = nextHi;
    }
  }
};

const loadMontgomery = (
  sponge: bigint[],
  lo: Uint32Array,
  hi: Uint32Array,
): void => {
  for (let i = 0; i < STATE_SIZE; i++) {
    const value = sponge[i]!;
    lo[i] = Number(value & 0xffffffffn);
    hi[i] = Number(value >> 32n);
  }
};

const storeMontgomery = (
  sponge: bigint[],
  lo: Uint32Array,
  hi: Uint32Array,
): void => {
  for (let i = 0; i < STATE_SIZE; i++) {
    sponge[i] = BigInt(lo[i]!) + (BigInt(hi[i]!) << 32n);
  }
};

export const permute = (sponge: bigint[]): void => {
  const lo = new Uint32Array(STATE_SIZE);
  const hi = new Uint32Array(STATE_SIZE);
  loadMontgomery(sponge, lo, hi);
  permuteLimbs(lo, hi);
  storeMontgomery(sponge, lo, hi);
};

const createInitSpongeVariable = (): bigint[] => new Array(STATE_SIZE).fill(0n);

const createInitSpongeFixed = (): bigint[] => {
  const sponge = new Array(STATE_SIZE).fill(0n);
  for (let i = 10; i < STATE_SIZE; i++) {
    sponge[i] = 4294967295n;
  }
  return sponge;
};

const tip5AbsorbSponge = (
  sponge: bigint[],
  input: bigint[],
  pad: boolean,
): void => {
  const remainder = input.length % RATE;
  const fullChunks = Math.floor(input.length / RATE);
  const lo = new Uint32Array(STATE_SIZE);
  const hi = new Uint32Array(STATE_SIZE);
  loadMontgomery(sponge, lo, hi);

  for (let chunkIdx = 0; chunkIdx < fullChunks; chunkIdx++) {
    const offset = chunkIdx * RATE;
    for (let i = 0; i < RATE; i++) {
      const mounted = montify(input[offset + i]!);
      lo[i] = Number(mounted & 0xffffffffn);
      hi[i] = Number(mounted >> 32n);
    }
    permuteLimbs(lo, hi);
  }

  if (pad) {
    for (let i = 0; i < RATE; i++) {
      sponge[i] = 0n;
    }
    const tailStart = fullChunks * RATE;
    const tailLen = input.length - tailStart;
    for (let i = 0; i < tailLen; i++) {
      sponge[i] = input[tailStart + i]!;
    }
    sponge[tailLen] = 1n;
    for (let i = 0; i < RATE; i++) {
      const mounted = montify(sponge[i]!);
      lo[i] = Number(mounted & 0xffffffffn);
      hi[i] = Number(mounted >> 32n);
    }
    permuteLimbs(lo, hi);
  } else if (remainder !== 0) {
    throw new Error('unpadded input must be multiple of RATE');
  }

  storeMontgomery(sponge, lo, hi);
};

const tip5CalcDigest = (sponge: bigint[]): bigint[] => [
  montReduction(sponge[0]!),
  montReduction(sponge[1]!),
  montReduction(sponge[2]!),
  montReduction(sponge[3]!),
  montReduction(sponge[4]!),
];

export const hashVarlen = (input: bigint[]): bigint[] => {
  const sponge = createInitSpongeVariable();
  tip5AbsorbSponge(sponge, input, true);
  return tip5CalcDigest(sponge);
};

export const hashFixed = (input: bigint[]): bigint[] => {
  const sponge = createInitSpongeFixed();
  tip5AbsorbSponge(sponge, input, false);
  return tip5CalcDigest(sponge);
};
