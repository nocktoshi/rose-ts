# Sige spec pin

Wallet and rose-ts PQ code is implemented against this pinned research spec.
It is **not** activated consensus.

| Field | Value |
| --- | --- |
| Repository | https://github.com/nockchain/lean-wallets |
| Commit | `7cc2c62b19461f751b478390b120d4220a51271e` |
| Document | `doc/CAMERA-READY.md` Part II |
| Status | Proposal. Not deployed. Not tested on a live node. |
| Consensus noun layout | Pending |
| `H_act` | Unpublished |

## Wallet-relevant rules (Part II)

- Pure lock: `[%2 p=~[[%pqk 1 {H(lms-pk)}]] q=~[[%pqk 1 {H(slh-pk)}]]]`
- LMS in branch `p`, SLH-DSA-SHA2-128s in branch `q`. Swapping branches changes the lock root.
- KDF tag: `nockchain-pq-v1` (15 ASCII bytes)
- `pq_root = HMAC-SHA-512(key=tag, data=seed64)`
- `out = HMAC-SHA-512(key=pq_root, data=tc8 ‖ u32(acct) ‖ u32(idx))`
- LMS H5/W4 typecodes `00000005 00000003`; H10/W4 `00000006 00000003`; SLH `SLH-128s`
- LMS: `SEED=out[0..32)`, `I=out[32..48)`
- SLH: `SK.seed=out[0..16)`, `SK.prf=out[16..32)`, `PK.seed=out[32..48)`
- MA-1: reject if `be32(PK.seed[0..4)) < 2^11` AND `be16(PK.seed[4..6))` is in `{0..82} ∪ {0x8080,0x8181,0x8282,0x8383,0xFFFD,0xFFFE,0xFFFF}`
- Slot search: start at requested idx, skip unusable slots, fuel 64, never wrap past `2^32-1`
- Deterministic LMS `C_q = SHA-256(I ‖ u32(q) ‖ u16(0xFFFD) ‖ u8(0xff) ‖ SEED)`
- Signed message: `encode40(sig-hash) ‖ "nockchain-pqk-v1"` (56 bytes). `encode40` is five big-endian u64 limbs.
- Optional tx-wide tag `nockchain-pqk-t1` is specified in the hardened ABI; consensus adoption is pending. Wallets sign per-input unless a later spec requires tx-wide.
- `H(pk) = hash [leaf+tag [leaf+len leaf+dat]]` with `%lms-sha` / `%slh-sha` and pq-bytes `pack7`
- First-name: `hash [leaf+0 hash+root]`
- Persist-before-release LMS journal; restore from seed locks LMS; recover with SLH-DSA; rotate to a new mnemonic

## Spec-diff checklist

Re-check these if the pin moves:

- [ ] KDF tag still `nockchain-pq-v1`
- [ ] MA-1 `p_max` still 83
- [ ] `C_q` domain tag still `0xFFFD`
- [ ] Message tags still `nockchain-pqk-v1` / `nockchain-pqk-t1`
- [ ] LMS whitelist still H5/H10 W4 only
- [ ] `%2` noun layout and `pqk` z-map published
- [ ] `check:pqk` typecode checks published
- [ ] `H_act` published
- [ ] Node/RPC/protobuf support for `%pqk` and `%2`

## Out of scope until specified

- Hybrid `%pkh ∧ %pqk`
- PQ HTLC layouts
- Public PQ `signMessage`
- Mainnet `%2` broadcast
