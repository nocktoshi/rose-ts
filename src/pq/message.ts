/**
 * Sige signed messages (CAMERA-READY Part II §2.5).
 * encode40 is five big-endian u64 limbs — not digestToMessageBytes (LE).
 */
import {PRIME} from '../core/belt.js';
import {digestFromBase58, type DigestBelts} from '../core/digest.js';
import type {Digest} from '../types.js';
import {concatBytes, u64be, utf8} from './bytes.js';

export const PQK_TAG_V1 = utf8('nockchain-pqk-v1');
export const PQK_TAG_T1 = utf8('nockchain-pqk-t1');

export const encode40 = (limbs: DigestBelts): Uint8Array => {
  for (const limb of limbs) {
    if (limb < 0n || limb >= PRIME) {
      throw new Error('non-canonical Tip5 limb');
    }
  }
  return concatBytes(
    u64be(limbs[0]),
    u64be(limbs[1]),
    u64be(limbs[2]),
    u64be(limbs[3]),
    u64be(limbs[4]),
  );
};

export const encode40FromDigest = (digest: Digest | string): Uint8Array =>
  encode40(digestFromBase58(digest));

const frame = (digest: Digest | string, tag: Uint8Array): Uint8Array => {
  const msg = concatBytes(encode40FromDigest(digest), tag);
  if (msg.length !== 56) throw new Error('pqk message must be 56 bytes');
  return msg;
};

/** Per-input spend message: encode40(sig-hash) ‖ "nockchain-pqk-v1". */
export const pqkMsg = (sigHash: Digest | string): Uint8Array =>
  frame(sigHash, PQK_TAG_V1);

/** Optional tx-wide message. Wallets sign per-input unless consensus requires this. */
export const pqkTxMsg = (txSigHash: Digest | string): Uint8Array =>
  frame(txSigHash, PQK_TAG_T1);

export const isPqkSpendMessage = (msg: Uint8Array): boolean => {
  if (msg.length !== 56) return false;
  for (let i = 0; i < 16; i++) {
    if (msg[40 + i] !== PQK_TAG_V1[i]) return false;
  }
  return true;
};
