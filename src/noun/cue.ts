import {must, mustAt} from '../core/must.js';
import {UBig} from '../core/ubig.js';
import {atom, cons, type NounTree} from './types.js';

class BitReader {
  constructor(private readonly bytes: Uint8Array) {}

  cursor = 0;

  len(): number {
    return this.bytes.length * 8;
  }

  nextBit(): boolean {
    const i = this.cursor;
    if (i >= this.len()) return false;
    this.cursor = i + 1;
    return ((mustAt(this.bytes, i >> 3) >> (i & 7)) & 1) === 1;
  }

  getSize(): number | null {
    const start = this.cursor;
    let bitsize = -1;
    for (let i = start; i < this.len(); i++) {
      if (((mustAt(this.bytes, i >> 3) >> (i & 7)) & 1) === 1) {
        bitsize = i - start;
        this.cursor = i + 1;
        break;
      }
    }
    if (bitsize < 0) {
      this.cursor = start;
      return null;
    }

    if (bitsize === 0) return 0;

    let size = 0;
    for (let i = 0; i < bitsize - 1; i++) {
      if (this.nextBit()) size |= 1 << i;
    }
    return size + (1 << (bitsize - 1));
  }

  readBits(n: number): bigint {
    let value = 0n;
    let got = 0;
    while (got < n) {
      const byteIdx = this.cursor >> 3;
      const bitIdx = this.cursor & 7;
      const take = Math.min(8 - bitIdx, n - got);
      const chunk = (mustAt(this.bytes, byteIdx) >> bitIdx) & ((1 << take) - 1);
      value |= BigInt(chunk) << BigInt(got);
      this.cursor += take;
      got += take;
    }
    return value;
  }

  rubBackref(): bigint | null {
    const size = this.getSize();
    if (size === null) return null;
    if (size === 0) return 0n;
    if (size > 64) return null;
    return this.readBits(size);
  }

  rubAtom(): UBig | null {
    const size = this.getSize();
    if (size === null) return null;
    if (size === 0) return UBig.zero();
    if (size <= 64) return UBig.from(this.readBits(size));
    const nbytes = (size + 7) >> 3;
    const bytes = new Uint8Array(nbytes);
    let remaining = size;
    let offset = 0;
    while (remaining > 0) {
      const take = Math.min(8, remaining);
      bytes[offset] = Number(this.readBits(take));
      offset += 1;
      remaining -= take;
    }
    return UBig.fromLeBytes(bytes);
  }
}

type MutableTree =
  | {tag: 'atom'; value: UBig}
  | {tag: 'cell'; head: Slot; tail: Slot};

interface Slot {
  tree: MutableTree;
}

type CueStackEntry =
  | {kind: 'dest'; slot: Slot}
  | {kind: 'backref'; backref: bigint; slot: Slot};

const makeAtomSlot = (): Slot => ({tree: {tag: 'atom', value: UBig.zero()}});

const setAtom = (slot: Slot, value: UBig): void => {
  slot.tree = {tag: 'atom', value};
};

const freeze = (m: MutableTree): NounTree => {
  if (m.tag === 'atom') return atom(m.value);
  return cons(freeze(m.head.tree), freeze(m.tail.tree));
};

export const cue = (bytes: Uint8Array): NounTree | null => {
  const reader = new BitReader(bytes);
  const backrefMap = new Map<bigint, MutableTree>();
  const rootSlot = makeAtomSlot();
  const stack: CueStackEntry[] = [{kind: 'dest', slot: rootSlot}];

  while (stack.length > 0) {
    const entry = must(stack.pop(), 'cue stack empty');

    if (entry.kind === 'backref') {
      backrefMap.set(entry.backref, entry.slot.tree);
      continue;
    }

    const slot = entry.slot;
    const startCursor = reader.cursor;

    if (reader.nextBit()) {
      if (reader.nextBit()) {
        const backref = reader.rubBackref();
        if (backref === null) return null;
        const resolved = backrefMap.get(backref);
        if (!resolved) return null;
        slot.tree = resolved;
      } else {
        const headSlot = makeAtomSlot();
        const tailSlot = makeAtomSlot();
        const cell: MutableTree = {tag: 'cell', head: headSlot, tail: tailSlot};
        slot.tree = cell;
        const backref = BigInt(startCursor);
        backrefMap.set(backref, cell);
        stack.push({kind: 'backref', backref, slot});
        stack.push({kind: 'dest', slot: tailSlot});
        stack.push({kind: 'dest', slot: headSlot});
      }
    } else {
      const a = reader.rubAtom();
      if (!a) return null;
      setAtom(slot, a);
      backrefMap.set(BigInt(startCursor), slot.tree);
    }
  }

  return freeze(rootSlot.tree);
};
