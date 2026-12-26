/**
 * Encode a v1 raw transaction as the consensus noun `[%1 id spends]`.
 * Spends are a z-map of note name to `[%0 signature seeds fee]` or
 * `[%1 witness seeds fee]`.
 */

import {buildZTree} from '../core/zbase.js';
import {lockRootHash} from '../hash/index.js';
import type {
  Name,
  RawTxV1,
  SeedV1,
  Signature,
  Source,
  SpendV1,
} from '../types.js';
import {isWitnessSpend} from '../types.js';
import {
  encodeNoteData,
  encodePubkeyNoun,
  encodeSignatureNoun,
  encodeWitness,
  encodeZTree,
} from './codec.js';
import {
  encodeAtomU64,
  encodeDigest,
  encodeName,
  encodeTuple,
} from './encode.js';
import {cons, type NounTree} from './types.js';

const encodeOutputSource = (source: Source | null | undefined): NounTree => {
  if (source == null || !('hash' in source)) return encodeAtomU64(0n);
  return encodeTuple([
    encodeAtomU64(0n),
    encodeTuple([
      encodeDigest(source.hash),
      encodeAtomU64(source.is_coinbase ? 0n : 1n),
    ]),
  ]);
};

const encodeSeed = (seed: SeedV1): NounTree =>
  encodeTuple([
    encodeOutputSource(seed.output_source),
    encodeDigest(lockRootHash(seed.lock_root)),
    encodeNoteData(seed.note_data ?? []),
    encodeAtomU64(BigInt(seed.gift)),
    encodeDigest(seed.parent_hash),
  ]);

const encodeSeeds = (seeds: readonly SeedV1[]): NounTree => {
  const tree = buildZTree([...seeds], seed => seed, encodeSeed);
  return encodeZTree(tree, encodeSeed);
};

const encodeLegacySignature = (signature: unknown): NounTree => {
  const entries = Array.isArray(signature)
    ? (signature as [string, Signature][])
    : [];
  if (entries.length === 0) return encodeAtomU64(0n);
  const tree = buildZTree(
    entries.map(([pubkey, sig]) => ({pubkey, sig})),
    entry => entry.pubkey,
    encodePubkeyNoun,
  );
  return encodeZTree(tree, entry =>
    encodeTuple([
      encodePubkeyNoun(entry.pubkey),
      encodeSignatureNoun(entry.sig),
    ]),
  );
};

const encodeSpend = (spend: SpendV1): NounTree => {
  if (spend.tag === 0) {
    return cons(
      encodeAtomU64(0n),
      encodeTuple([
        encodeLegacySignature(spend.signature),
        encodeSeeds(spend.seeds),
        encodeAtomU64(BigInt(spend.fee)),
      ]),
    );
  }
  if (!isWitnessSpend(spend)) {
    throw new Error(`unsupported spend tag ${String((spend as SpendV1).tag)}`);
  }
  return cons(
    encodeAtomU64(1n),
    encodeTuple([
      encodeWitness(spend.witness),
      encodeSeeds(spend.seeds),
      encodeAtomU64(BigInt(spend.fee)),
    ]),
  );
};

const encodeSpends = (spends: RawTxV1['spends']): NounTree => {
  const tree = buildZTree(
    spends.map(([name, spend]) => ({name, spend})),
    entry => entry.name,
    (name: Name) => encodeName(name),
  );
  return encodeZTree(tree, entry =>
    encodeTuple([encodeName(entry.name), encodeSpend(entry.spend)]),
  );
};

/** Consensus noun for a v1 raw transaction. */
export const rawTxV1ToNoun = (raw: RawTxV1): NounTree =>
  encodeTuple([
    encodeAtomU64(1n),
    encodeDigest(raw.id),
    encodeSpends(raw.spends),
  ]);
