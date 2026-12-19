/** Sign a 56-byte Sige spend message with LMS or SLH-DSA. */
import type {Digest, PqkWitnessEntry} from '../types.js';
import {bytesToHex} from './bytes.js';
import type {PqSlot} from './derive.js';
import {lmsSelfVerify, lmsSign} from './lms.js';
import {slhSignHedged, slhVerify} from './slh.js';

export type PqkBranch = 'lms' | 'slh';

export const signPqkMessage = (
  slot: PqSlot,
  branch: PqkBranch,
  msg: Uint8Array,
  lmsQ?: number,
): {hpk: Digest; entry: PqkWitnessEntry} => {
  if (msg.length !== 56) throw new Error('pqk message must be 56 bytes');
  if (branch === 'lms') {
    if (lmsQ === undefined) throw new Error('LMS leaf index required');
    const sig = lmsSign(slot.lms, lmsQ, msg);
    if (!lmsSelfVerify(slot.lms, lmsQ, msg, sig)) {
      throw new Error('LMS self-verify failed');
    }
    return {
      hpk: slot.hLms,
      entry: {
        alg: 'lms-sha',
        pk: bytesToHex(slot.lms.publicKey),
        sig: bytesToHex(sig),
      },
    };
  }
  const sig = slhSignHedged(slot.slh.secretKey, msg);
  if (!slhVerify(slot.slh.publicKey, sig, msg)) {
    throw new Error('SLH self-verify failed');
  }
  return {
    hpk: slot.hSlh,
    entry: {
      alg: 'slh-sha',
      pk: bytesToHex(slot.slh.publicKey),
      sig: bytesToHex(sig),
    },
  };
};
