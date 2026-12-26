import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {
  digestToProtobuf,
  rawTxFromProtobuf,
  type PbCom2RawTransaction,
} from '../src/index.js';

const FIXTURE = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures/test.json'),
    'utf8',
  ),
) as PbCom2RawTransaction;

type Dict = Record<string, unknown>;

const asDict = (value: unknown): Dict => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('expected object');
  }
  return value as Dict;
};

const hashToLoader = (value: unknown): unknown => {
  if (typeof value === 'string') return digestToProtobuf(value);
  return value;
};

const primitiveToLoader = (value: unknown): unknown => {
  const prim = asDict(value);
  const inner = asDict(prim.primitive);
  if (inner.Pkh) {
    const pkh = asDict(inner.Pkh);
    return {
      primitive: 'pkh',
      pkh: {
        m: String(pkh.m),
        hashes: (pkh.hashes as unknown[]).map(hashToLoader),
      },
    };
  }
  if (inner.Tim) return {primitive: 'tim', tim: inner.Tim};
  if (inner.Hax) {
    const hax = asDict(inner.Hax);
    return {
      primitive: 'hax',
      hax: {hashes: (hax.hashes as unknown[]).map(hashToLoader)},
    };
  }
  if (inner.Burn) return {primitive: 'burn', burn: {}};
  throw new Error('unsupported fixture primitive');
};

const merkleProofToLoader = (value: unknown): unknown => {
  const proof = asDict(value);
  return {
    root: hashToLoader(proof.root),
    path: ((proof.path as unknown[]) ?? []).map(hashToLoader),
  };
};

const witnessToLoader = (value: unknown): unknown => {
  const witness = asDict(value);
  const lmp = asDict(witness.lock_merkle_proof);
  const condition = asDict(lmp.spend_condition);
  const pkhSig = asDict(witness.pkh_signature);
  return {
    ...witness,
    lock_merkle_proof: {
      ...lmp,
      spend_condition: {
        primitives: ((condition.primitives as unknown[]) ?? []).map(
          primitiveToLoader,
        ),
      },
      axis: String(lmp.axis ?? 1),
      proof: merkleProofToLoader(lmp.proof),
    },
    pkh_signature: {
      entries: ((pkhSig.entries as unknown[]) ?? []).map(entry => {
        const item = asDict(entry);
        return {...item, hash: hashToLoader(item.hash)};
      }),
    },
  };
};

const seedToLoader = (value: unknown): unknown => {
  const seed = asDict(value);
  return {
    ...seed,
    lock_root: hashToLoader(seed.lock_root),
    parent_hash: hashToLoader(seed.parent_hash),
    output_source: seed.output_source ?? null,
  };
};

const spendToLoader = (value: unknown): unknown => {
  const spend = asDict(value);
  const kind = asDict(spend.spend_kind);
  if (kind.Witness) {
    const body = asDict(kind.Witness);
    return {
      spend_kind: 'witness',
      witness: {
        witness: witnessToLoader(body.witness),
        seeds: ((body.seeds as unknown[]) ?? []).map(seedToLoader),
        fee: body.fee,
      },
    };
  }
  if (kind.Legacy) {
    const body = asDict(kind.Legacy);
    return {
      spend_kind: 'legacy',
      legacy: {
        signature: body.signature,
        seeds: ((body.seeds as unknown[]) ?? []).map(seedToLoader),
        fee: body.fee,
      },
    };
  }
  throw new Error('unsupported fixture spend');
};

const toLoaderShape = (tx: PbCom2RawTransaction): unknown => ({
  version: {value: Number(tx.version?.value ?? 1)},
  id: hashToLoader(tx.id),
  spends: tx.spends.map(entry => {
    const name = asDict(entry.name);
    return {
      name: {
        first: hashToLoader(name.first),
        last: hashToLoader(name.last),
      },
      spend: spendToLoader(entry.spend),
    };
  }),
});

const toTsProtoShape = (tx: PbCom2RawTransaction): unknown => ({
  ...tx,
  spends: tx.spends.map(entry => {
    const spend = asDict(entry.spend);
    const kind = asDict(spend.spend_kind);
    if (kind.Witness) {
      return {
        ...entry,
        spend: {spend_kind: {$case: 'witness', witness: kind.Witness}},
      };
    }
    return {
      ...entry,
      spend: {spend_kind: {$case: 'legacy', legacy: kind.Legacy}},
    };
  }),
});

describe('rawTxFromProtobuf oneof shapes', () => {
  it('decodes the wasm / protobufjs fixture', () => {
    const raw = rawTxFromProtobuf(FIXTURE);
    expect(raw.version).toBe(1);
    expect(raw.id).toBe(FIXTURE.id);
    expect(raw.spends).toHaveLength(1);
  });

  it('decodes the proto-loader oneofs shape used by rose-node', () => {
    const wasmShape = rawTxFromProtobuf(FIXTURE);
    const loaderShape = rawTxFromProtobuf(
      toLoaderShape(FIXTURE) as PbCom2RawTransaction,
    );
    expect(loaderShape).toEqual(wasmShape);
  });

  it('decodes the ts-proto $case oneof shape', () => {
    const wasmShape = rawTxFromProtobuf(FIXTURE);
    const tsProtoShape = rawTxFromProtobuf(
      toTsProtoShape(FIXTURE) as PbCom2RawTransaction,
    );
    expect(tsProtoShape).toEqual(wasmShape);
  });
});
