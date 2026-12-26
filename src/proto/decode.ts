import type {
  Digest,
  LockPrimitive,
  LockTim,
  Pkh,
  SpendCondition,
  TimelockRange,
} from '../types.js';
import {digestFromProtobuf} from './digest.js';

const required = <T>(value: T | null | undefined, field: string): T => {
  if (value === null || value === undefined) {
    throw new Error(`missing required field: ${field}`);
  }
  return value;
};

const timelockRangeFromPb = (pb: {
  min?: {value?: string} | null;
  max?: {value?: string} | null;
}): TimelockRange => ({
  min: pb.min?.value != null ? Number(pb.min.value) : null,
  max: pb.max?.value != null ? Number(pb.max.value) : null,
});

const lockTimFromPb = (pb: {
  rel?: {min?: {value?: string} | null; max?: {value?: string} | null};
  abs?: {min?: {value?: string} | null; max?: {value?: string} | null};
}): LockTim => ({
  rel: timelockRangeFromPb(pb.rel ?? {}),
  abs: timelockRangeFromPb(pb.abs ?? {}),
});

const digestFromPbField = (value: unknown): Digest => {
  if (typeof value === 'string') return value as Digest;
  if (value && typeof value === 'object' && 'belt_1' in value) {
    return digestFromProtobuf(
      value as Parameters<typeof digestFromProtobuf>[0],
    );
  }
  throw new Error('invalid digest in lock primitive');
};

const pkhFromPb = (pb: {m: number | string; hashes: unknown[]}): Pkh => ({
  m: Number(pb.m),
  hashes: pb.hashes.map(digestFromPbField) as Pkh['hashes'],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const lockPrimitiveFromProtobuf = (pb: {
  primitive?: unknown;
  pkh?: unknown;
  pqk?: unknown;
  tim?: unknown;
  hax?: unknown;
  burn?: unknown;
}): LockPrimitive => {
  const prim = required(pb.primitive, 'LockPrimitive.primitive');
  // protobufjs / wasm: { primitive: { Pkh: ... } }
  // proto-loader oneofs: { primitive: "pkh", pkh: ... }
  // ts-proto: { primitive: { $case: "pkh", pkh: ... } }
  if (isRecord(prim)) {
    if ('Pkh' in prim) {
      return {
        tag: 'pkh',
        ...pkhFromPb(prim['Pkh'] as {m: number; hashes: string[]}),
      };
    }
    if ('Pqk' in prim) {
      return {
        tag: 'pqk',
        ...pkhFromPb(prim['Pqk'] as {m: number; hashes: string[]}),
      };
    }
    if ('Tim' in prim) {
      return {
        tag: 'tim',
        ...lockTimFromPb(prim['Tim'] as Parameters<typeof lockTimFromPb>[0]),
      };
    }
    if ('Hax' in prim) {
      const hax = prim['Hax'] as {hashes: unknown[]};
      return {tag: 'hax', preimages: hax.hashes.map(digestFromPbField)};
    }
    if ('Burn' in prim) {
      return {tag: 'brn'};
    }
    if (prim['$case'] === 'pkh') {
      return {
        tag: 'pkh',
        ...pkhFromPb(prim['pkh'] as {m: number; hashes: string[]}),
      };
    }
    if (prim['$case'] === 'pqk') {
      return {
        tag: 'pqk',
        ...pkhFromPb(prim['pqk'] as {m: number; hashes: string[]}),
      };
    }
    if (prim['$case'] === 'tim') {
      return {
        tag: 'tim',
        ...lockTimFromPb(prim['tim'] as Parameters<typeof lockTimFromPb>[0]),
      };
    }
    if (prim['$case'] === 'hax') {
      const hax = prim['hax'] as {hashes: unknown[]};
      return {tag: 'hax', preimages: hax.hashes.map(digestFromPbField)};
    }
    if (prim['$case'] === 'burn') {
      return {tag: 'brn'};
    }
  }
  if (prim === 'pkh' || pb.pkh) {
    return {
      tag: 'pkh',
      ...pkhFromPb(
        required(pb.pkh, 'LockPrimitive.pkh') as {m: number; hashes: string[]},
      ),
    };
  }
  if (prim === 'pqk' || pb.pqk) {
    return {
      tag: 'pqk',
      ...pkhFromPb(
        required(pb.pqk, 'LockPrimitive.pqk') as {m: number; hashes: string[]},
      ),
    };
  }
  if (prim === 'tim' || pb.tim) {
    return {
      tag: 'tim',
      ...lockTimFromPb(
        required(pb.tim, 'LockPrimitive.tim') as Parameters<
          typeof lockTimFromPb
        >[0],
      ),
    };
  }
  if (prim === 'hax' || pb.hax) {
    const hax = required(pb.hax, 'LockPrimitive.hax') as {hashes: unknown[]};
    return {tag: 'hax', preimages: hax.hashes.map(digestFromPbField)};
  }
  if (prim === 'burn' || pb.burn) {
    return {tag: 'brn'};
  }
  throw new Error('unsupported lock primitive');
};

export const spendConditionFromProtobuf = (pb: {
  primitives?: {primitive?: Record<string, unknown>}[];
}): SpendCondition => {
  const primitives = pb.primitives ?? [];
  return primitives.map(p => lockPrimitiveFromProtobuf(p));
};
