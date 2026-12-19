import {describe, expect, it} from 'vitest';
import {
  TxBuilder,
  derivePqSlot,
  firstNameOfRoot,
  hexToBytes,
  isPurePqkLock,
  isWitnessSpend,
  lmsVerify,
  lockRootV2,
  pqkMsg,
  purePqkLockFromKeys,
  slhVerify,
  spendConditionPqk,
  spendsV1ApplyWitness,
  txEngineSettingsV1BythosDefault,
  type NoteV1,
  type Nicks,
} from '../src/index.js';
import {hashSpendV1SigHash} from '../src/hash/tx.js';
import {encodeWitness} from '../src/noun/codec.js';
import {nounWords} from '../src/noun/words.js';

const ABANDON = hexToBytes(
  'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
);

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

describe('Sige %2 spends', () => {
  it('builds a pure lock, signs LMS on branch p, and counts large witness words', () => {
    const slot = derivePqSlot(ABANDON, 0, 0, 5);
    const built = purePqkLockFromKeys(slot.lms.publicKey, slot.slh.publicKey);
    expect(isPurePqkLock(built.lock)).toBe(true);
    expect(built.root).toBe(slot.lockRoot);
    expect(firstNameOfRoot(built.root)).toBe(slot.firstName);
    expect(lockRootV2(slot.hSlh, slot.hLms)).not.toBe(slot.lockRoot);

    const note = dummyNote(slot.firstName, '10000000000');
    const settings = txEngineSettingsV1BythosDefault();
    const builder = new TxBuilder(settings);
    builder.simpleSpendToLock(
      [note],
      [{lock: built.lock, lock_sp_index: 0}],
      built.root,
      '1000000' as Nicks,
      null,
      built.root,
      false,
    );
    const unsignedFee = BigInt(builder.calcFee());
    expect(unsignedFee).toBeGreaterThan(0n);
    builder.signPqk(slot, 'lms', () => 0);
    builder.validate();
    const tx = builder.build();
    const spend = spendsV1ApplyWitness(tx.spends, tx.witness_data)[0]![1];
    expect(spend.tag).toBe(2);
    expect(isWitnessSpend(spend)).toBe(true);
    if (!isWitnessSpend(spend)) throw new Error('expected witness spend');
    expect(spend.witness.pkh_signature).toEqual([]);
    expect(spend.witness.pqk_map?.length).toBe(1);
    const entry = spend.witness.pqk_map![0]![1];
    expect(entry.alg).toBe('lms-sha');
    const msg = pqkMsg(hashSpendV1SigHash(spend));
    expect(lmsVerify(slot.lms.publicKey, hexToBytes(entry.sig), msg)).toBe(
      true,
    );
    expect(nounWords(encodeWitness(spend.witness))).toBeGreaterThan(200n);
    expect(spendConditionPqk(slot.hLms)[0]?.tag).toBe('pqk');
  });

  it('signs the SLH branch and rejects a swapped p/q lock', () => {
    const slot = derivePqSlot(ABANDON, 0, 0, 5);
    const built = purePqkLockFromKeys(slot.lms.publicKey, slot.slh.publicKey);
    const note = dummyNote(slot.firstName, '10000000000');
    const settings = txEngineSettingsV1BythosDefault();
    const builder = new TxBuilder(settings);
    builder.simpleSpendToLock(
      [note],
      [{lock: built.lock, lock_sp_index: 1}],
      built.root,
      '1000000' as Nicks,
      null,
      built.root,
      false,
    );
    builder.signPqk(slot, 'slh');
    builder.validate();
    const builtTx = builder.build();
    const spend = spendsV1ApplyWitness(
      builtTx.spends,
      builtTx.witness_data,
    )[0]![1];
    if (!isWitnessSpend(spend)) throw new Error('expected witness spend');
    const entry = spend.witness.pqk_map![0]![1];
    expect(entry.alg).toBe('slh-sha');
    const msg = pqkMsg(hashSpendV1SigHash(spend));
    expect(slhVerify(slot.slh.publicKey, hexToBytes(entry.sig), msg)).toBe(
      true,
    );

    const swapped = {
      tag: 2 as const,
      p: spendConditionPqk(slot.hSlh),
      q: spendConditionPqk(slot.hLms),
    };
    const bad = new TxBuilder(settings);
    bad.simpleSpendToLock(
      [note],
      [{lock: swapped, lock_sp_index: 0}],
      built.root,
      '1000000' as Nicks,
      '5000000' as Nicks,
      built.root,
      false,
    );
    expect(() => bad.signPqk(slot, 'lms', () => 0)).toThrow(/pqk sign failed/);
  });
});
