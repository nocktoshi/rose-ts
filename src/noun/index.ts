import {cue as cueInternal} from './cue.js';
import {jam as jamInternal} from './jam.js';
import {
  atomToBelts as atomToBeltsInternal,
  beltsToAtom as beltsToAtomInternal,
  tas as tasInternal,
  tasBelts as tasBeltsInternal,
  untas as untasInternal,
} from './belts.js';
import {digestFromBelts, type DigestBelts} from '../core/digest.js';
import {fromWire, toWire} from './types.js';
import type {NounTree, NounWire} from './types.js';

export type Noun = NounWire;

export const jam = (noun: Noun): Uint8Array => jamInternal(fromWire(noun));

export const cue = (jamBytes: Uint8Array): Noun => {
  const tree = cueInternal(jamBytes);
  if (!tree) throw new Error('unable to parse jam');
  return toWire(tree);
};

export const tas = (s: string): Noun => toWire(tasInternal(s));

export const untas = (noun: Noun): string => untasInternal(fromWire(noun));

export const atomToBelts = (noun: Noun): Noun =>
  toWire(atomToBeltsInternal(fromWire(noun)));

export const beltsToAtom = (noun: Noun): Noun =>
  toWire(beltsToAtomInternal(fromWire(noun)));

export const tasBelts = (s: string): Noun => toWire(tasBeltsInternal(s));

export const asAtom = (n: NounTree): bigint => {
  if (n.tag !== 'atom') throw new TypeError('expected atom, got cell');
  return n.value.value;
};

export const asCell = (n: NounTree): readonly [NounTree, NounTree] => {
  if (n.tag === 'atom') throw new TypeError('expected cell, got atom');
  return [n.head, n.tail];
};

export const cord = (s: string): bigint => {
  let v = 0n;
  for (let i = s.length - 1; i >= 0; i--)
    v = (v << 8n) | BigInt(s.charCodeAt(i));
  return v;
};

export const isNil = (n: NounTree): boolean =>
  n.tag === 'atom' && n.value.value === 0n;

export const listItems = (n: NounTree): NounTree[] => {
  const out: NounTree[] = [];
  let cur = n;
  while (!isNil(cur)) {
    const [head, tail] = asCell(cur);
    out.push(head);
    cur = tail;
  }
  return out;
};

export const readDigest = (n: NounTree): DigestBelts => {
  const belts: bigint[] = [];
  let cur = n;
  for (let i = 0; i < 4; i++) {
    const [head, tail] = asCell(cur);
    belts.push(asAtom(head));
    cur = tail;
  }
  belts.push(asAtom(cur));
  return digestFromBelts(belts);
};

export const digestEq = (a: DigestBelts, b: DigestBelts): boolean =>
  a[0] === b[0] &&
  a[1] === b[1] &&
  a[2] === b[2] &&
  a[3] === b[3] &&
  a[4] === b[4];

/** Walk a Hoon map noun `~` | `[[key value] left right]`. */
export const mapEntries = (n: NounTree): [NounTree, NounTree][] => {
  const out: [NounTree, NounTree][] = [];
  const walk = (node: NounTree): void => {
    if (isNil(node)) return;
    const [pair, rest] = asCell(node);
    const [key, value] = asCell(pair);
    const [left, right] = asCell(rest);
    walk(left);
    out.push([key, value]);
    walk(right);
  };
  walk(n);
  return out;
};

export const atomKey = (n: NounTree): string => asAtom(n).toString();
