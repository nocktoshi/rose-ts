import {describe, expect, it} from 'vitest';
import {digestFromBase58} from '../src/core/digest.js';
import {
  kdfOut,
  lmsI,
  lmsSeed,
  ma1Reject,
  nextUsableIdx,
  pqRoot,
  slhPkSeed,
  slhSkPrf,
  slhSkSeed,
  slotUsable,
  TC_LMS_H5_W4,
  TC_LMS_H10_W4,
  TC_SLH_128S,
} from '../src/pq/index.js';
import {
  lmsKeygen,
  lmsSign,
  lmsVerify,
  lmsSelfVerify,
  prfC,
} from '../src/pq/lms.js';
import {
  hashPqkPk,
  lockRootV2,
  firstNameOfRoot,
  pqkDigests,
} from '../src/pq/hash.js';
import {pack7, unpack7, pqBytesCanonical} from '../src/pq/pack7.js';
import {encode40, pqkMsg} from '../src/pq/message.js';
import {bytesToHex, hexToBytes} from '../src/pq/bytes.js';
import {purePqkLock} from '../src/pq/lock.js';
import {lockHash} from '../src/hash/index.js';
import {
  slhKeygenFromSeeds,
  slhSignDeterministic,
  slhVerify,
} from '../src/pq/slh.js';

const ABANDON = hexToBytes(
  'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
);

const limbsOf = (d: string): bigint[] => [...digestFromBase58(d)];

describe('Sige KDF KATs', () => {
  it('matches abandon-about pq_root and slot (0,0) slices', () => {
    expect(bytesToHex(pqRoot(ABANDON))).toBe(
      '44dc4b6dc62425631f8bfa49084db8576c4ff7b9e96d1d334583faa3776392b0df7cc434e608fb7aad1e3b17ef693078fb4991775b45da16d9a7cbc713b0497c',
    );
    const h5 = kdfOut(ABANDON, 0, 0, TC_LMS_H5_W4);
    expect(bytesToHex(lmsSeed(h5))).toBe(
      '6f74695ba0327a70030da3e488c0ec7942d141d21c51526a4125e494f34e3237',
    );
    expect(bytesToHex(lmsI(h5))).toBe('b2e7b3f21db457328b7b6c5f41bf9524');
    const h10 = kdfOut(ABANDON, 0, 0, TC_LMS_H10_W4);
    expect(bytesToHex(lmsSeed(h10))).toBe(
      '5299839f6e8c2b314180ae0b998f9924fa29f3acd38d65597dd0b01ef9506905',
    );
    const slh = kdfOut(ABANDON, 0, 0, TC_SLH_128S);
    expect(bytesToHex(slhSkSeed(slh))).toBe('4b2ba7bddc7120c3b7f7da71a2438c74');
    expect(bytesToHex(slhSkPrf(slh))).toBe('9664cd8f060f1b706be175c89aab964b');
    expect(bytesToHex(slhPkSeed(slh))).toBe('3172b6b22c4043f2a7988625d0538455');
    expect(slotUsable(ABANDON, 0, 0)).toBe(true);
  });
});

describe('MA-1 KATs', () => {
  const row = (hex: string, rej: boolean) => {
    expect(ma1Reject(hexToBytes(hex))).toBe(rej);
  };
  it('matches boundary vectors at p_max=83', () => {
    row('000007ff0000aaaaaaaaaaaaaaaaaaaa', true);
    row('000007ff0042aaaaaaaaaaaaaaaaaaaa', true);
    row('000007ff0043aaaaaaaaaaaaaaaaaaaa', true);
    row('000007ff0052aaaaaaaaaaaaaaaaaaaa', true);
    row('000007ff0053aaaaaaaaaaaaaaaaaaaa', false);
    row('000007ff8080aaaaaaaaaaaaaaaaaaaa', true);
    row('000007ff8384aaaaaaaaaaaaaaaaaaaa', false);
    row(
      '000007ffaaaaaaaaaaaaaaaaaaaaaaaa'.slice(0, 0) +
        '000007fffffdaaaaaaaaaaaaaaaaaaaa',
      true,
    );
    row('000008000000aaaaaaaaaaaaaaaaaaaa', false);
    row('000000000000aaaaaaaaaaaaaaaaaaaa', true);
    row('ffffffff0000aaaaaaaaaaaaaaaaaaaa', false);
    row('ffffffffffffffffffffffffffffffff', false);
  });
  it('does not wrap past 2^32-1', () => {
    expect(nextUsableIdx(ABANDON, 0, 2 ** 32, 3)).toBe(null);
    expect(slotUsable(ABANDON, 0, 2 ** 32 - 1)).toBe(true);
    expect(nextUsableIdx(ABANDON, 0, 2 ** 32 - 1, 3)).toBe(2 ** 32 - 1);
  });
});

describe('pq-bytes and messages', () => {
  it('pack7/unpack7 round-trip and reject non-canonical padding', () => {
    const b = Uint8Array.from({length: 56}, (_, i) => i);
    const dat = pack7(b);
    expect(unpack7(56, dat)).toEqual(b);
    expect(pqBytesCanonical(56, dat, 56)).toBe(true);
    expect(pqBytesCanonical(55, dat, 56)).toBe(false);
  });
  it('encode40 is big-endian limbs', () => {
    const bytes = encode40([0x0102030405060708n, 2n, 3n, 4n, 5n]);
    expect(bytesToHex(bytes)).toBe(
      '01020304050607080000000000000002000000000000000300000000000000040000000000000005',
    );
    expect(pqkMsg.length).toBeDefined();
  });
});

describe('PqkDigest PIN limbs', () => {
  it('matches lean-wallets PIN_H_LMS / PIN_ROOT / PIN_FIRST', () => {
    const lmsB = Uint8Array.from({length: 56}, (_, i) => i);
    const slhB = Uint8Array.from({length: 32}, (_, i) => 0x40 + i);
    const hLms = hashPqkPk('lms-sha', lmsB);
    const hSlh = hashPqkPk('slh-sha', slhB);
    expect(limbsOf(hLms)).toEqual([
      1656961979937018760n,
      3031919314063144154n,
      5474697032163957383n,
      6137490739318957406n,
      15457414816550093243n,
    ]);
    expect(limbsOf(hSlh)).toEqual([
      15261738224368908191n,
      9173303993668713037n,
      2017106274788018985n,
      385252920011929496n,
      14867444709058957823n,
    ]);
    const root = lockRootV2(hLms, hSlh);
    expect(limbsOf(root)).toEqual([
      4443503953974219489n,
      15911400482849101721n,
      16448535046102577909n,
      8933374495691316966n,
      7216559251117545587n,
    ]);
    expect(limbsOf(firstNameOfRoot(root))).toEqual([
      15380448960531375744n,
      15052795580017079040n,
      12330668890013960455n,
      13378881564451051895n,
      42012050480501178n,
    ]);
    const lock = purePqkLock(hLms, hSlh);
    expect(lockHash(lock)).toBe(root);
    const swapped = lockRootV2(hSlh, hLms);
    expect(swapped).not.toBe(root);
    const flipped = Uint8Array.from(lmsB);
    flipped[0] ^= 1;
    expect(hashPqkPk('lms-sha', flipped)).not.toBe(hLms);
    expect(() => hashPqkPk('lms-sha', lmsB.subarray(0, 55))).toThrow();
    void pqkDigests;
  });
});

describe('LMS H5 KAT', () => {
  it('matches lean-wallets H5 pubkey and det-C signatures', () => {
    const out = kdfOut(ABANDON, 0, 0, TC_LMS_H5_W4);
    const key = lmsKeygen(lmsSeed(out), lmsI(out), 5);
    expect(bytesToHex(key.publicKey)).toBe(
      '0000000500000003b2e7b3f21db457328b7b6c5f41bf95245be88d0efdfe7ad081623060c1c64cd54d1dc056bbbadc4db357ef6747b9bc73',
    );
    const msg = hexToBytes(
      '368ccc567bb420135459790281048d9610c3cbaf6b6850a35759d0ea3286eee3',
    );
    const sig0 = lmsSign(key, 0, msg);
    expect(bytesToHex(prfC(key.I, key.seed, 0))).toBe(
      '86be2b5558e627ef30416252dc99828903c9b30c2b0f68098bef4b97870a0032',
    );
    expect(lmsSelfVerify(key, 0, msg, sig0)).toBe(true);
    expect(lmsVerify(key.publicKey, sig0, msg)).toBe(true);
    const flipped = Uint8Array.from(sig0);
    flipped[40] ^= 1;
    expect(lmsVerify(key.publicKey, flipped, msg)).toBe(false);
    expect(
      lmsVerify(key.publicKey, sig0.subarray(0, sig0.length - 1), msg),
    ).toBe(false);
    const sig1 = lmsSign(key, 1, msg);
    expect(bytesToHex(sig0)).toBe(
      '000000000000000386be2b5558e627ef30416252dc99828903c9b30c2b0f68098bef4b97870a00322da97c60e111df2d543ec4e6a0af3799679939f83d113125a28040e03d535391a0777a4e8dad7cc1e885af22cd443548123830c7a9db4773b3a59752dd6c6662143e874669662a36b53ee97aaeac1f736f01a2a065816acfe79969f31e320143659995505f1296299aac88519b6b4dfb6548626f578bc32896c76812d788d607d2d75d75233109a1210925aef38727e7890fcc8a39d5690bdd1f0795c768df6bfbe4847543727c1ea986c6ad366febbe94c9dc2a0efef9423fa0efc891f4c2753edf7d5c4d45eae373742c6cdf86c828fa254b21a054df4497063c1c70f3a733e3f46ee630e9b90f40c8643fbe9865d359dde2734c525f38bcfbe9e513c0d800ea7802a3bb2af7298a68b9354b7c1581355f367744e1eb8cc0f4b4ae5a2cb73f01516a1c44e6cf43fe021ce85baf9b283ccffeb61a69f45efac7f6cf279b1560683604352b80f28515529d052b1308311dd6165fd47e9db4e71ba7b0f8c5dc9021be14b0897daf4f253aecfb00ce49d673c793c3c7795fb27f68aa6ad39054b4009cd5dfed540747923635737ada834976d56ee1de424d80f6d198624cc53f6b626e50b2b631c7270981865514cbcf3f4930135c9340ae39c67336ffa6ed22ebf93966485e04c528097524cc34fe0a8006256a6242681ee9dfe615a3a226a361f7df8a55d911c8fcaed0ff3764975dbd70debce6344bb3549b42dc5d5b0678c285fb66d3258a6b89461cdf234802f2b839580cfb7ca73f26b4c57db3583fad2c6028844b35a72e7f9f7e5d6b0a331b7be5fd0e76b856598a7199e06c0593fbf39f810f843b0be2c6f571ac282e81c848922b028f6d50d177528a1df209f9fc407bb518eb001866652b7ebd8d4b07eed2c02680ec47221ffa78ef0cd2a29db5821e6ae0407035e78bfe35dc98f808609e046870d3276562ea5818df5442de175afe2b3543c92265228a37e3ebabd349a636b19fed2b4f67696d8546b647d80272d6771092f5feb6193b96448161a210e9fc49a0574787c684bfebce699651d7ac5ac49cf026acb5bc85962a6c42bbaeeb1c1821ec9ca3f84bf419998c8497e583922637157f86b47b3f1c9878de4d598bd4fc01f966999fe17b27e0c7b4127d44ead8ea856ac1bb15a22d59bb27940ad81abb292c9ba5b52836983ffe28d2a67f32421b7ecec08a0c3eb453bc05fa17f56872851c55c7aaecbcc385edd1da22fd37ffde9e79be71bb863a52dfcca1ed041eb8a43d4796d7470c88ba30b4ffa85803442be55105696a9afd0fd43aae475bc6e403b765f25f7fc4014f4c0c4cdddb42f162998945c4a431e09cec2ed4b268b91d35eebe6f40482a8768302aa21138d4ffce47156cce7464d14f7d9b4b0499d43203ad0c9b4d2ff56c5eb02d505576c6a3239f6db82f980e1e284c46ec62f72ce1d56c964e01137ac4bdff1d6d258194068c8d1be4a23035f606cc941447cc25eb09a2d2ec2ac5e59fafcb4eb54105a52516d203143a02daaa8ff9d38510d4f325a34a4c070ccd4cabde06484cf82360ce7c3b0a3cb5445180f30d6823982646d3ce6f68d472e571392fc2229af1b90c674f2b2c5da822593fd695100a3443e2b86fbc93c1f256e9cbd38dcbd099ad8d465ca3fc37e1fd2e1bc8df2fe7ebfd5f49b12ce4f5d5ea81e016888a2182bf1c8ca3cd6cf7b14ee0cd5f22198d1b8398179e768a6bb8222ec7fd5bb8f76d91c4227f42e620d13d59fa3936f6d96fe6868e04ed8a02f84d4c3372bd36b8995d5e9c11e45a0ffcb5a39644125bb78fded3ac52f5cf788dc8076f05c1716593cf8190e3018ebd4cfcde06c0a83689e511e66dcfa09b620ba091132398da0c22882a63fc3252e28c195ece5ccbf1eb8885b1d805aada196cf8b9ac6847c33415edb17870c838f7706adc2ea5e6e6dd23185082b84505d8262f587a4ad240901e6ecaf64db528271ea4979b4b2f723a40e9053ff23130724f447fd3ab601b4d69be2e54030a8247c2e0ba9dee023c66aa46f1d391165744aa56d960f77011196a2c2751dde54f134bd9cb71111456e28c78d933ff0d4ae38853d4eefcbc9a261723dd44311a090c7bdb250e41417f3ff786dfc864d983ac4fa2e1217dd75152b55e04092bee3ab4ae10bec75e28055d3d8234017ca7df179c2a3e4dab5f44f982699451f7daded15508d2450f365b8412c98695ccdcaf445d0b29469a9cf2ea4b0844349fe1711fd302715e64385e3892236c87ff0f959c52b78d8333c1ffe2d364674d475f9027af60124dcdf02db32572a6ac9ebc8c4edeea64286b1e628353575c0fec2eddb5776cb59da85d10c118315df0d16261e2b42b6fb8d0c36968680fb812c562f00c1c21d5dcdc945a5b7064432940e17840887e63b7526337fef68dde42e66be58ed6ab0943689616674669ac2dfa5af4bf98286249721b56879e3f2d12feb9d3cfcd7b83ac5cb799c9b2965d2550bff8a0898a09db6af1e2c345d4eb451b347cf32472058e63580610e3a71a2dae39c28d8000f6eb8c9641c4d56830976d69a289e705560052d48c8c18e008e625a053288903397428e296348ba32df09bab8c7321b062bde420a57a321bca59f5624ff8e50307272237e4b2b276e6ccd4792536e0e2b90f9c86a774b89789f71fd18c5e6c86a166fe3ce5b4850a66f5416f04c748553ca4ead3d9947819ac105f54f7184829b26ad5fdf75b465c64cdb25b289f47cd780db93c9a6c3102947066ea865a862fe54d96e3de94b989e1d6d27770a296a64ff8425473b03fc7ee867b81ebc240ddf47875594dfbf1b184a2b3c97defcdeb5463d7f538414165882efffd83103b9d1375ae92ec0eddccf317b211e746d07d541de328446f6a2c4ee7a64d511ed155b326c102295e26489cb32a7d832a7c23bd6525f5e47da1db2869e0027ee878921a8e59a2117d361ca332701e6aa623d86906680267fcfeea0823fff7f546403f9b3a449f5b0ae653afb3fe4e7c6c030fd3a59be64cfea0f00ce7446007621337045cc146b809cebe000000057564a8c9568e7cd8921ed9e1c4a4f14885f43dc64f46d8f288699c544ab3ee29a6c400f3634bafd89e2d6abd92128d03f226eff2115854a591e5922b917a96ff0ae9a73bd1c910b80a94209e530df94a6cd01644b7d3bf9e6196e21b6c6d1e66adabc5478889614af0ba196e3e9beddafb286057e062bfaef9feb41214286d04cd955bad48a7fae069adfb14d8d2fa9fb6eb4059a7f223ac18934c1a5331add2',
    );
    expect(
      bytesToHex(sig1).startsWith('0000000100000003ee1409ced221cd75'),
    ).toBe(true);
    expect(lmsVerify(key.publicKey, sig1, msg)).toBe(true);
    // H15/W1 typecodes rejected
    const badPk = Uint8Array.from(key.publicKey);
    badPk[3] = 7; // H15 typecode
    expect(lmsVerify(badPk, sig0, msg)).toBe(false);
  });
});

describe('SLH-DSA-SHA2-128s', () => {
  it('keygens from KDF seeds, deterministic sign verifies, flipped sig rejects', () => {
    const slh = kdfOut(ABANDON, 0, 0, TC_SLH_128S);
    const key = slhKeygenFromSeeds(
      slhSkSeed(slh),
      slhSkPrf(slh),
      slhPkSeed(slh),
    );
    expect(key.publicKey.length).toBe(32);
    expect(bytesToHex(key.publicKey.subarray(0, 16))).toBe(
      '3172b6b22c4043f2a7988625d0538455',
    );
    const msg = hexToBytes(
      '368ccc567bb420135459790281048d9610c3cbaf6b6850a35759d0ea3286eee3',
    );
    const sig = slhSignDeterministic(key.secretKey, msg);
    expect(sig.length).toBe(7856);
    expect(slhVerify(key.publicKey, sig, msg)).toBe(true);
    const bad = Uint8Array.from(sig);
    bad[0] ^= 1;
    expect(slhVerify(key.publicKey, bad, msg)).toBe(false);
    expect(slhVerify(key.publicKey, sig.subarray(0, 100), msg)).toBe(false);
    const wrong = Uint8Array.from(msg);
    wrong[0] ^= 1;
    expect(slhVerify(key.publicKey, sig, wrong)).toBe(false);
  });
});

describe('LMS H10 smoke', () => {
  it('keygens, signs, and rejects H15/W1 typecodes', () => {
    const out = kdfOut(ABANDON, 0, 0, TC_LMS_H10_W4);
    const key = lmsKeygen(lmsSeed(out), lmsI(out), 10);
    expect(key.publicKey.length).toBe(56);
    expect(key.publicKey[3]).toBe(6);
    const msg = hexToBytes(
      '368ccc567bb420135459790281048d9610c3cbaf6b6850a35759d0ea3286eee3',
    );
    const sig = lmsSign(key, 0, msg);
    expect(sig.length).toBe(2508);
    expect(lmsSelfVerify(key, 0, msg, sig)).toBe(true);
    expect(lmsVerify(key.publicKey, sig, msg)).toBe(true);
    const badPk = Uint8Array.from(key.publicKey);
    badPk[7] = 1; // W1 OTS typecode
    expect(lmsVerify(badPk, sig, msg)).toBe(false);
  });
});
