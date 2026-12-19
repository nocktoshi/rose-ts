/**
 * Byte-for-byte SLH-DSA-SHA2-128s KAT against lean-wallets
 * `Wallet/PQ/Kat/Slh128s.lean` at commit
 * `7cc2c62b19461f751b478390b120d4220a51271e`.
 *
 * Lean signs with `signPureDeterministic` and `opt_rand = PK.seed`.
 * The keygen seeds are the Lean/Python primitive vector (row
 * `slh-abandon-about-a0-i0`). Wallet slots derive SLH seeds from the
 * abandon-about BIP-39 seed through the nockchain-pq-v1 KDF.
 *
 * `OrSlhMa1.lean` `seedOk` is the 16-byte PK.seed `0xFF…FF` used only as an
 * MA-1 acceptance witness. That file publishes no signature.
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {
  bytesToHex,
  hexToBytes,
  ma1Reject,
  slhKeygenFromSeeds,
  slhSignDeterministic,
  slhVerify,
} from '../src/index.js';
import {
  kdfOut,
  slhPkSeed,
  slhSkPrf,
  slhSkSeed,
  TC_SLH_128S,
} from '../src/pq/kdf.js';

interface LeanSlhKat {
  skSeed: string;
  skPrf: string;
  pkSeed: string;
  pk: string;
  msg: string;
  sig: string;
  invalidSig: string;
}

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/lean-slh128s-kat.json',
);
const kat = JSON.parse(readFileSync(FIXTURE, 'utf8')) as LeanSlhKat;

const ABANDON = hexToBytes(
  'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
);

describe('Lean SLH-DSA-SHA2-128s KAT', () => {
  it('accepts the OrSlhMa1 0xFF PK.seed', () => {
    expect(ma1Reject(Uint8Array.from({length: 16}, () => 0xff))).toBe(false);
  });

  it('matches Lean keygen, deterministic signature, and flip-sig0 reject', () => {
    const key = slhKeygenFromSeeds(
      hexToBytes(kat.skSeed),
      hexToBytes(kat.skPrf),
      hexToBytes(kat.pkSeed),
    );
    expect(bytesToHex(key.publicKey)).toBe(kat.pk);

    const msg = hexToBytes(kat.msg);
    const sig = slhSignDeterministic(key.secretKey, msg);
    expect(sig.length).toBe(7856);
    expect(bytesToHex(sig)).toBe(kat.sig);
    expect(slhVerify(key.publicKey, sig, msg)).toBe(true);
    expect(slhVerify(key.publicKey, hexToBytes(kat.sig), msg)).toBe(true);
    expect(slhVerify(key.publicKey, hexToBytes(kat.invalidSig), msg)).toBe(
      false,
    );
  });

  it('keeps the Lean primitive seeds distinct from abandon-about KDF output', () => {
    const slh = kdfOut(ABANDON, 0, 0, TC_SLH_128S);
    expect(bytesToHex(slhSkSeed(slh))).toBe('4b2ba7bddc7120c3b7f7da71a2438c74');
    expect(bytesToHex(slhSkPrf(slh))).toBe('9664cd8f060f1b706be175c89aab964b');
    expect(bytesToHex(slhPkSeed(slh))).toBe('3172b6b22c4043f2a7988625d0538455');
    expect(bytesToHex(slhSkSeed(slh))).not.toBe(kat.skSeed);
    expect(bytesToHex(slhPkSeed(slh))).not.toBe(kat.pkSeed);
  });
});
