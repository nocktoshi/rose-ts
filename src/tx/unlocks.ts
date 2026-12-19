import type {
  Digest,
  MissingUnlocks,
  Spend1V1,
  SpendCondition,
  SpendV1,
  TxEngineSettings,
} from '../types.js';

const spendConditionPkh = (sc: SpendCondition) =>
  sc.filter(p => p.tag === 'pkh');

const spendConditionHax = (sc: SpendCondition) =>
  sc.filter(p => p.tag === 'hax');

const spendConditionBrn = (sc: SpendCondition): boolean =>
  sc.some(p => p.tag === 'brn');

/** rose-nockchain-types `SpendBuilder::missing_unlocks`. */
export const computeMissingUnlocks = (spend: SpendV1): MissingUnlocks[] => {
  if (spend.tag !== 1 && spend.tag !== 2) return [];
  const s = spend as Spend1V1;
  const missing: MissingUnlocks[] = [];
  const presentSigs = new Set(
    (Array.isArray(s.witness.pkh_signature) ? s.witness.pkh_signature : []).map(
      ([pkh]) => pkh,
    ),
  );
  const presentPqk = new Set(
    (Array.isArray(s.witness.pqk_map) ? s.witness.pqk_map : []).map(([h]) => h),
  );
  const sc = s.witness.lock_merkle_proof.spend_condition;

  for (const p of sc.filter(x => x.tag === 'pqk')) {
    const hashes = Array.isArray(p.hashes) ? (p.hashes as Digest[]) : [];
    const checked = hashes.filter(h => presentPqk.has(h));
    if (checked.length < p.m) {
      missing.push({
        Pqk: {
          num_sigs: p.m - checked.length,
          sig_of: hashes.filter(h => !presentPqk.has(h)),
        },
      });
    }
  }

  for (const p of spendConditionPkh(sc)) {
    const hashes = Array.isArray(p.hashes) ? (p.hashes as Digest[]) : [];
    const checked = hashes.filter(h => presentSigs.has(h));
    if (checked.length < p.m) {
      const sigOf = hashes.filter(h => !presentSigs.has(h));
      missing.push({Pkh: {num_sigs: p.m - checked.length, sig_of: sigOf}});
    }
  }

  for (const h of spendConditionHax(sc)) {
    const valid = new Set(
      Array.isArray(h.preimages) ? (h.preimages as Digest[]) : [],
    );
    const current = new Set(
      (Array.isArray(s.witness.hax_map) ? s.witness.hax_map : []).map(
        ([digest]) => digest,
      ),
    );
    const preimagesFor = [...valid].filter(d => !current.has(d));
    if (preimagesFor.length > 0) {
      missing.push({Hax: {preimages_for: preimagesFor}});
    }
  }

  if (spendConditionBrn(sc)) {
    missing.push('Brn');
  }

  return missing;
};

/** rose-nockchain-types `SpendBuilder::missing_unlocks_fee`. */
export const missingUnlocksFee = (
  spend: SpendV1,
  settings: TxEngineSettings,
): bigint => {
  let fee = 0n;
  for (const mu of computeMissingUnlocks(spend)) {
    if (typeof mu === 'object' && 'Pkh' in mu) {
      fee +=
        (BigInt(settings.cost_per_word) * 35n * BigInt(mu.Pkh.num_sigs)) /
        BigInt(settings.witness_word_div);
    }
    // SLH-DSA witnesses are ~7856 B; estimate conservatively so auto-fee
    // covers PQ unlocks before the signature is attached.
    if (typeof mu === 'object' && 'Pqk' in mu) {
      fee +=
        (BigInt(settings.cost_per_word) * 1200n * BigInt(mu.Pqk.num_sigs)) /
        BigInt(settings.witness_word_div);
    }
  }
  return fee;
};
