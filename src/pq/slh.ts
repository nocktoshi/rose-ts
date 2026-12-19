/**
 * FIPS 205 SLH-DSA-SHA2-128s, pure mode, empty context.
 * Production signing is hedged (OS RNG). Deterministic opt_rand = PK.seed is KAT-only.
 *
 * Backend: @noble/post-quantum (unaudited, not constant-time). Narrow interface
 * so a later WASM/C signer can replace it.
 */
import {slh_dsa_sha2_128s} from '@noble/post-quantum/slh-dsa.js';
import {concatBytes} from './bytes.js';

export const SLH_PK_LEN = 32;
export const SLH_SIG_LEN = 7856;
export const SLH_SEED_LEN = 48;

export interface SlhKey {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export const slhKeygenFromSeeds = (
  skSeed: Uint8Array,
  skPrf: Uint8Array,
  pkSeed: Uint8Array,
): SlhKey => {
  if (skSeed.length !== 16 || skPrf.length !== 16 || pkSeed.length !== 16) {
    throw new Error('SLH seeds must be 16 bytes');
  }
  const seed = concatBytes(skSeed, skPrf, pkSeed);
  const {publicKey, secretKey} = slh_dsa_sha2_128s.keygen(seed);
  return {publicKey, secretKey};
};

export const slhSignHedged = (
  secretKey: Uint8Array,
  msg: Uint8Array,
): Uint8Array => {
  const sig = slh_dsa_sha2_128s.sign(msg, secretKey);
  if (!slhVerify(slh_dsa_sha2_128s.getPublicKey(secretKey), sig, msg)) {
    throw new Error('SLH self-verify failed');
  }
  return sig;
};

/** KAT / differential only. Production must use {@link slhSignHedged}. */
export const slhSignDeterministic = (
  secretKey: Uint8Array,
  msg: Uint8Array,
): Uint8Array => slh_dsa_sha2_128s.sign(msg, secretKey, {extraEntropy: false});

export const slhVerify = (
  publicKey: Uint8Array,
  sig: Uint8Array,
  msg: Uint8Array,
): boolean => {
  if (publicKey.length !== SLH_PK_LEN || sig.length !== SLH_SIG_LEN)
    return false;
  return slh_dsa_sha2_128s.verify(sig, msg, publicKey);
};

export const slhPublicKey = (secretKey: Uint8Array): Uint8Array =>
  slh_dsa_sha2_128s.getPublicKey(secretKey);
