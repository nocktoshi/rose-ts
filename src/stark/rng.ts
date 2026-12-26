/** Tip5 sponge PRNG (`tog`) used by Fiat-Shamir. */

import {montReduction, montify} from '../core/belt.js';
import type {DigestBelts} from '../core/digest.js';
import {permute} from '../core/tip5/index.js';
import {feltFromBelts, type Felt} from './field.js';

const STATE = 16;
const RATE = 10;

export class Tip5Rng {
  private sponge: bigint[];

  constructor(sponge?: bigint[]) {
    this.sponge = sponge ? [...sponge] : new Array<bigint>(STATE).fill(0n);
  }

  absorbBelts(input: readonly bigint[]): void {
    const padded = [...input];
    const r = padded.length % RATE;
    padded.push(1n);
    for (let i = 0; i < RATE - r - 1; i++) padded.push(0n);
    for (let offset = 0; offset < padded.length; offset += RATE) {
      for (let i = 0; i < RATE; i++) {
        this.sponge[i] = montify(padded[offset + i]!);
      }
      permute(this.sponge);
    }
  }

  absorbDigest(digest: DigestBelts): void {
    this.absorbBelts([digest[0], digest[1], digest[2], digest[3], digest[4]]);
  }

  squeeze(): bigint[] {
    const out = this.sponge.slice(0, RATE).map(montReduction);
    permute(this.sponge);
    return out;
  }

  belts(n: number): bigint[] {
    const out: bigint[] = [];
    while (out.length < n) out.push(...this.squeeze());
    return out.slice(0, n);
  }

  felt(): Felt {
    return feltFromBelts(this.belts(3));
  }

  felts(n: number): Felt[] {
    const belts = this.belts(n * 3);
    const out: Felt[] = [];
    for (let i = 0; i < n; i++) {
      out.push(feltFromBelts(belts.slice(i * 3, i * 3 + 3)));
    }
    return out;
  }

  index(size: number): number {
    return Number(this.belts(1)[0]! % BigInt(size));
  }

  indices(n: number, size: number, reducedSize: number): number[] {
    if (n > reducedSize) {
      throw new Error('cannot sample more indices than last codeword');
    }
    const indices: number[] = [];
    const reduced: number[] = [];
    while (indices.length < n) {
      const index = this.index(size);
      const reducedIndex = index % reducedSize;
      if (reduced.includes(reducedIndex) || indices.includes(index)) continue;
      indices.push(index);
      reduced.push(reducedIndex);
    }
    return indices;
  }
}

/**
 * `verifier-fiat-shamir`: absorb the digests of objects pulled so far.
 * Unread objects are not part of the transcript.
 */
export const fiatShamir = (hashes: readonly DigestBelts[]): Tip5Rng => {
  const rng = new Tip5Rng();
  for (const digest of hashes) rng.absorbDigest(digest);
  return rng;
};
