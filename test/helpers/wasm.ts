/** Lazily loaded wasm oracle (initialized in test/setup.ts). */
export const getWasm = async () => import('@nockbox/iris-wasm');

/**
 * Structural hash-noun for a hax preimage jam.
 * iris-wasm hashes based nouns with `basedNounHash` (iris-rs #25), matching
 * node `hash-noun:hax`. `hashNoun` is the whole-noun varlen hash.
 */
export const wasmHashPreimage = (
  wasm: Awaited<ReturnType<typeof getWasm>>,
  jam: Uint8Array,
): string => wasm.basedNounHash(wasm.basedNounFromNoun(wasm.cue(jam)));
