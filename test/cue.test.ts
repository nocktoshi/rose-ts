import {describe, expect, it} from 'vitest';
import {UBig} from '../src/core/ubig.js';
import {atom, cons} from '../src/noun/types.js';
import {cue} from '../src/noun/cue.js';
import {jam} from '../src/noun/jam.js';

const same = (
  a: ReturnType<typeof cue>,
  b: ReturnType<typeof cue>,
): boolean => {
  if (!a || !b) return a === b;
  if (a.tag !== b.tag) return false;
  if (a.tag === 'atom' && b.tag === 'atom')
    return a.value.value === b.value.value;
  if (a.tag === 'cell' && b.tag === 'cell') {
    return same(a.head, b.head) && same(a.tail, b.tail);
  }
  return false;
};

describe('cue', () => {
  it('round-trips small atoms and cells', () => {
    const noun = cons(atom(UBig.from(1n)), atom(UBig.from(1n << 80n)));
    const decoded = cue(jam(noun));
    expect(decoded).not.toBeNull();
    expect(same(decoded, noun)).toBe(true);
  });

  it('round-trips a multi-kilobyte atom', () => {
    const bytes = new Uint8Array(4096);
    bytes[0] = 1;
    bytes[4095] = 0xab;
    const noun = atom(UBig.fromLeBytes(bytes));
    const decoded = cue(jam(noun));
    expect(decoded?.tag).toBe('atom');
    if (decoded?.tag === 'atom') {
      expect(decoded.value.value).toBe(noun.value.value);
    }
  });
});

describe('UBig.fromLeBytes', () => {
  it('matches the little-endian integer for a large buffer', () => {
    const bytes = new Uint8Array(64);
    bytes[0] = 0xff;
    bytes[63] = 0x80;
    let expected = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) {
      expected = (expected << 8n) | BigInt(bytes[i]!);
    }
    expect(UBig.fromLeBytes(bytes).value).toBe(expected);
  });
});
