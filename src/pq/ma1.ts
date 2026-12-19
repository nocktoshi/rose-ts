/**
 * MA-1 slot rule (CAMERA-READY Part II §3.2), p_max = 83.
 * A slot is usable iff SLH PK.seed is not rejected. The whole slot is skipped.
 */
import {kdfOut, slhPkSeed, TC_SLH_128S} from './kdf.js';
import {readU16be, readU32be} from './bytes.js';

export const MA1_P_MAX = 83;
export const MA1_FUEL = 64;
export const U32_MAX = 0xffffffff;

const SPECIAL = new Set([
  0x8080, 0x8181, 0x8282, 0x8383, 0xfffd, 0xfffe, 0xffff,
]);

export const ma1Reject = (pkSeed: Uint8Array, pMax = MA1_P_MAX): boolean => {
  if (pkSeed.length < 6) return true;
  const hi = readU32be(pkSeed, 0);
  const lo = readU16be(pkSeed, 4);
  if (hi >= 1 << 11) return false;
  return lo < pMax || SPECIAL.has(lo);
};

export const slotUsable = (
  seed64: Uint8Array,
  acct: number,
  idx: number,
): boolean => {
  const out = kdfOut(seed64, acct, idx, TC_SLH_128S);
  return !ma1Reject(slhPkSeed(out));
};

/**
 * Start at `idx`, skip unusable slots, search at most `fuel` slots.
 * Returns null if none found or if idx would exceed 2^32-1. Never wraps.
 */
export const nextUsableIdx = (
  seed64: Uint8Array,
  acct: number,
  idx: number,
  fuel = MA1_FUEL,
): number | null => {
  if (fuel <= 0) return null;
  for (let i = 0; i < fuel; i++) {
    const cur = idx + i;
    if (cur > U32_MAX) return null;
    if (slotUsable(seed64, acct, cur)) return cur;
  }
  return null;
};
