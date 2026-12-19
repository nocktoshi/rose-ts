/**
 * Golden Sige vectors for the apple 24-word BIP-39 seed.
 * LMS and deterministic SLH signatures are checked in. Hedged SLH is not.
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {mnemonicToSeedSync} from '@scure/bip39';
import {
  bytesToHex,
  deriveMasterKeyFromMnemonic,
  derivePqSlotFromMnemonic,
  hashPublicKey,
  hashSpendV1SigHash,
  hexToBytes,
  isWitnessSpend,
  lmsSign,
  lmsVerify,
  pqkMsg,
  purePqkLockFromKeys,
  slhSignDeterministic,
  slhSignHedged,
  slhVerify,
  spendsV1ApplyWitness,
  TxBuilder,
  txEngineSettingsV1BythosDefault,
  type NoteV1,
  type Nicks,
} from '../src/index.js';

interface SlotGolden {
  height: 5 | 10;
  acct: number;
  idx: number;
  lmsPk: string;
  slhPk: string;
  hLms: string;
  hSlh: string;
  lockRoot: string;
  firstName: string;
  katMsg: string;
  lmsQ0Sig: string;
  slhDetSig: string;
  spend: {
    noteAssets: string;
    amount: string;
    fee: string;
    sigHash: string;
    msg: string;
    lmsQ: number;
    alg: string;
    pk: string;
    sig: string;
  };
}

interface Golden {
  mnemonic: string;
  passphrase: string;
  seed64: string;
  account0Pkh: string;
  h5: SlotGolden;
  h10: SlotGolden;
}

const golden = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      'fixtures/sige-apple-golden.json',
    ),
    'utf8',
  ),
) as Golden;

const dummyNote = (first: string, assets: string): NoteV1 => ({
  version: 1,
  origin_page: 1,
  name: {
    first: first as NoteV1['name']['first'],
    last: first as NoteV1['name']['last'],
  },
  note_data: [],
  assets: assets as Nicks,
});

describe('Sige apple-seed golden', () => {
  it('rejects the checksum-invalid apple phrase and accepts the golden mnemonic', () => {
    expect(golden.mnemonic.split(' ')).toHaveLength(24);
    expect(golden.mnemonic.startsWith('apple apple apple')).toBe(true);
    expect(golden.passphrase).toBe('');
    expect(
      bytesToHex(mnemonicToSeedSync(golden.mnemonic, golden.passphrase)),
    ).toBe(golden.seed64);
    const master = deriveMasterKeyFromMnemonic(
      golden.mnemonic,
      golden.passphrase,
    );
    expect(hashPublicKey(master.publicKey)).toBe(golden.account0Pkh);
  });

  for (const slotGolden of [golden.h5, golden.h10]) {
    it(`matches H${slotGolden.height} keys, LMS/SLH KATs, and a %2 LMS spend`, () => {
      const slot = derivePqSlotFromMnemonic(
        golden.mnemonic,
        0,
        0,
        slotGolden.height,
        golden.passphrase,
      );
      expect(slot.idx).toBe(slotGolden.idx);
      expect(bytesToHex(slot.lms.publicKey)).toBe(slotGolden.lmsPk);
      expect(bytesToHex(slot.slh.publicKey)).toBe(slotGolden.slhPk);
      expect(slot.hLms).toBe(slotGolden.hLms);
      expect(slot.hSlh).toBe(slotGolden.hSlh);
      expect(slot.lockRoot).toBe(slotGolden.lockRoot);
      expect(slot.firstName).toBe(slotGolden.firstName);

      const katMsg = pqkMsg(slot.firstName);
      expect(bytesToHex(katMsg)).toBe(slotGolden.katMsg);

      const lmsSig = lmsSign(slot.lms, 0, katMsg);
      expect(bytesToHex(lmsSig)).toBe(slotGolden.lmsQ0Sig);
      expect(lmsVerify(slot.lms.publicKey, lmsSig, katMsg)).toBe(true);

      const slhDet = slhSignDeterministic(slot.slh.secretKey, katMsg);
      expect(bytesToHex(slhDet)).toBe(slotGolden.slhDetSig);
      expect(slhVerify(slot.slh.publicKey, slhDet, katMsg)).toBe(true);

      const slhHedged = slhSignHedged(slot.slh.secretKey, katMsg);
      expect(slhVerify(slot.slh.publicKey, slhHedged, katMsg)).toBe(true);
      expect(bytesToHex(slhHedged)).not.toBe(slotGolden.slhDetSig);

      const built = purePqkLockFromKeys(slot.lms.publicKey, slot.slh.publicKey);
      const builder = new TxBuilder(txEngineSettingsV1BythosDefault());
      builder.simpleSpendToLock(
        [dummyNote(slot.firstName, slotGolden.spend.noteAssets)],
        [{lock: built.lock, lock_sp_index: 0}],
        built.root,
        slotGolden.spend.amount as Nicks,
        null,
        built.root,
        false,
      );
      const unsigned = builder.allSpends()[0]!;
      expect(hashSpendV1SigHash(unsigned.spend)).toBe(slotGolden.spend.sigHash);
      expect(bytesToHex(pqkMsg(slotGolden.spend.sigHash))).toBe(
        slotGolden.spend.msg,
      );
      builder.signPqk(slot, 'lms', () => slotGolden.spend.lmsQ);
      builder.validate();
      expect(String(builder.curFee())).toBe(slotGolden.spend.fee);
      const tx = builder.build();
      const spend = spendsV1ApplyWitness(tx.spends, tx.witness_data)[0]![1];
      expect(isWitnessSpend(spend)).toBe(true);
      if (!isWitnessSpend(spend)) throw new Error('expected witness spend');
      const entry = spend.witness.pqk_map![0]![1];
      expect(entry.alg).toBe(slotGolden.spend.alg);
      expect(entry.pk).toBe(slotGolden.spend.pk);
      expect(entry.sig).toBe(slotGolden.spend.sig);
      expect(
        lmsVerify(
          slot.lms.publicKey,
          hexToBytes(entry.sig),
          pqkMsg(slotGolden.spend.sigHash),
        ),
      ).toBe(true);
    });
  }
});
