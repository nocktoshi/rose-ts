import {cue as cueTree} from '../src/noun/cue.js';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {verifyStarkProof} from '../src/stark/verify.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, 'fixtures', 'heard-block.jam');
const hasFixture = existsSync(fixture);

describe.skipIf(!hasFixture)('native STARK verifier', () => {
  it('accepts the real mainnet proof', () => {
    const body = readFileSync(fixture);
    const noun = cueTree(body);
    if (!noun || noun.tag === 'atom') throw new Error('fixture is not a cell');
    const page = noun.tail;
    if (page.tag === 'atom') throw new Error('fixture page is not a cell');
    const pow = page.tail.tail.head;
    if (pow.tag === 'atom') throw new Error('fixture proof is missing');
    expect(verifyStarkProof(pow.tail)).toBe(true);
  });
});
