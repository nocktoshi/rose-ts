import {describe, expect, it} from 'vitest';
import {
  PrivateKey,
  TxBuilder,
  deriveMasterKeyFromMnemonic,
  hashPublicKey,
  hashU64,
  lockFromList,
  noteFromProtobuf,
  noteToProtobuf,
  pkhSingle,
  nockchainTxToRawTx,
  rawTxFromProtobuf,
  rawTxToProtobuf,
  rawTxV1CalcId,
  rawTxV1ToNoun,
  spendConditionNewPkh,
  txEngineSettingsV1BythosDefault,
} from '../src/index.js';
import {cue} from '../src/noun/cue.js';
import {jam} from '../src/noun/jam.js';

describe('raw tx noun encoding', () => {
  it('jams a signed v1 transaction as [%1 id spends]', async () => {
    const ext = deriveMasterKeyFromMnemonic(
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      '',
    );
    const payer = hashPublicKey(ext.publicKey);
    const note = noteFromProtobuf(
      noteToProtobuf({
        version: 1,
        origin_page: 0,
        name: {first: hashU64(1n), last: hashU64(1000n)},
        note_data: [],
        assets: String(600n * 65536n),
      }),
    );
    const builder = new TxBuilder(txEngineSettingsV1BythosDefault());
    builder.simpleSpend(
      [note],
      [
        {
          lock: lockFromList([spendConditionNewPkh(pkhSingle(payer))]),
          lock_sp_index: 0,
        },
      ],
      '8s29XUK8Do7QWt2MHfPdd1gDSta6db4c3bQrxP1YdJNfXpL3WPzTT5',
      String(500n * 65536n),
      null,
      payer,
      false,
    );
    await builder.sign(PrivateKey.fromBytes(ext.privateKey!));
    const raw = rawTxFromProtobuf(
      rawTxToProtobuf(nockchainTxToRawTx(builder.build())),
    );
    expect(raw.id).toBe(rawTxV1CalcId(raw));
    expect(raw.spends[0]?.[1].tag).toBe(1);
    if (raw.spends[0]?.[1].tag === 1) {
      expect(raw.spends[0][1].witness.pkh_signature.length).toBeGreaterThan(0);
    }

    const noun = rawTxV1ToNoun(raw);
    expect(noun.tag).toBe('cell');
    if (noun.tag !== 'cell' || noun.head.tag !== 'atom') {
      throw new Error('expected raw-tx cell');
    }
    expect(noun.head.value.value).toBe(1n);

    const roundTrip = cue(jam(noun));
    expect(roundTrip).not.toBeNull();
    expect(roundTrip?.tag).toBe('cell');
  });
});
