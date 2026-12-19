/** Derive a usable Sige slot and both public keys from a BIP-39 seed. */
import {mnemonicToSeedSync} from '@scure/bip39';
import {
  kdfOut,
  lmsI,
  lmsSeed,
  lmsTc8,
  slhPkSeed,
  slhSkPrf,
  slhSkSeed,
  TC_SLH_128S,
  type LmsHeight,
} from './kdf.js';
import {nextUsableIdx} from './ma1.js';
import {lmsKeygen, type LmsKey} from './lms.js';
import {slhKeygenFromSeeds, type SlhKey} from './slh.js';
import {pqkDigests} from './hash.js';
import type {Digest} from '../types.js';

export interface PqSlot {
  acct: number;
  idx: number;
  height: LmsHeight;
  lms: LmsKey;
  slh: SlhKey;
  hLms: Digest;
  hSlh: Digest;
  lockRoot: Digest;
  firstName: Digest;
}

const lmsCache = new Map<string, LmsKey>();

const cacheKey = (
  seed64: Uint8Array,
  acct: number,
  idx: number,
  height: LmsHeight,
): string =>
  `${acct}:${idx}:${height}:${Array.from(seed64.subarray(0, 8)).join(',')}`;

export const derivePqSlot = (
  seed64: Uint8Array,
  acct: number,
  requestedIdx: number,
  height: LmsHeight = 10,
): PqSlot => {
  const idx = nextUsableIdx(seed64, acct, requestedIdx);
  if (idx === null) throw new Error('no usable MA-1 slot in 64 tries');
  const lmsOut = kdfOut(seed64, acct, idx, lmsTc8(height));
  const ck = cacheKey(seed64, acct, idx, height);
  let lms = lmsCache.get(ck);
  if (!lms) {
    lms = lmsKeygen(lmsSeed(lmsOut), lmsI(lmsOut), height);
    lmsCache.set(ck, lms);
  }
  const slhOut = kdfOut(seed64, acct, idx, TC_SLH_128S);
  const slh = slhKeygenFromSeeds(
    slhSkSeed(slhOut),
    slhSkPrf(slhOut),
    slhPkSeed(slhOut),
  );
  const d = pqkDigests(lms.publicKey, slh.publicKey);
  return {
    acct,
    idx,
    height,
    lms,
    slh,
    hLms: d.hLms,
    hSlh: d.hSlh,
    lockRoot: d.root,
    firstName: d.firstName,
  };
};

export const derivePqSlotFromMnemonic = (
  mnemonic: string,
  acct: number,
  requestedIdx: number,
  height: LmsHeight = 10,
  passphrase = '',
): PqSlot =>
  derivePqSlot(
    mnemonicToSeedSync(mnemonic, passphrase),
    acct,
    requestedIdx,
    height,
  );

export const clearLmsKeyCache = (): void => {
  lmsCache.clear();
};
