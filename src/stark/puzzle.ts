/** Puzzle Nock evaluation and tree fingerprints used by linking checks. */

import {UBig} from '../core/ubig.js';
import type {DigestBelts} from '../core/digest.js';
import {atom, cons, type NounTree} from '../noun/types.js';
import {F0, fadd, fmul, fpow, lift, type Felt} from './field.js';
import {Tip5Rng} from './rng.js';

const leafSequence = (t: NounTree): bigint[] => {
  const out: bigint[] = [];
  const walk = (n: NounTree): void => {
    if (n.tag === 'atom') {
      out.push(n.value.value);
      return;
    }
    walk(n.head);
    walk(n.tail);
  };
  walk(t);
  return out;
};

const dyck = (t: NounTree): bigint[] => {
  const out: bigint[] = [];
  const walk = (n: NounTree): void => {
    if (n.tag === 'atom') return;
    out.push(0n);
    walk(n.head);
    out.push(1n);
    walk(n.tail);
  };
  walk(t);
  return out;
};

const pushStack = (alf: Felt, items: readonly Felt[]): Felt => {
  let dat: Felt = F0;
  for (const x of items) dat = fadd(fmul(dat, alf), x);
  return dat;
};

export interface TreeData {
  readonly size: Felt;
  readonly dyck: Felt;
  readonly leaf: Felt;
  readonly noun: NounTree;
}

export const buildTreeData = (t: NounTree, alf: Felt): TreeData => {
  const leaves = leafSequence(t).map(lift);
  const word = dyck(t).map(lift);
  return {
    size: fpow(alf, BigInt(leaves.length)),
    dyck: pushStack(alf, word),
    leaf: pushStack(alf, leaves),
    noun: t,
  };
};

const genTree = (leaves: readonly bigint[]): NounTree => {
  if (leaves.length === 1) return atom(UBig.from(leaves[0]!));
  const mid = Math.floor(leaves.length / 2);
  return cons(genTree(leaves.slice(0, mid)), genTree(leaves.slice(mid)));
};

const powork = (n: bigint): NounTree => {
  const a = (v: bigint): NounTree => atom(UBig.from(v));
  let form: NounTree = cons(a(1n), a(0n));
  for (let i = 0n; i < n; i++) {
    const hed = n + i;
    form = cons(
      cons(
        a(6n),
        cons(
          cons(a(3n), cons(a(0n), a(hed))),
          cons(cons(a(0n), a(0n)), cons(a(0n), a(hed))),
        ),
      ),
      form,
    );
  }
  return form;
};

export const puzzleNock = (
  commitment: DigestBelts,
  nonce: DigestBelts,
  length: bigint,
): {subject: NounTree; formula: NounTree} => {
  const rng = new Tip5Rng();
  rng.absorbBelts([
    commitment[0],
    commitment[1],
    commitment[2],
    commitment[3],
    commitment[4],
    nonce[0],
    nonce[1],
    nonce[2],
    nonce[3],
    nonce[4],
  ]);
  const belts = rng.belts(Number(length));
  return {subject: genTree(belts), formula: powork(length)};
};
