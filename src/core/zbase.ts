import {
  digestBeltsToBytes,
  digestFromBase58,
  digestFromBelts,
  digestToBase58,
  type DigestBelts,
} from './digest.js';
import {hashPair, hashU64} from './hashable.js';
import {encodeDigest} from '../noun/encode.js';
import {hashNounWholeBelts} from '../hash/structural.js';
import type {NounTree} from '../noun/types.js';

export interface ZNode<E> {
  entry: E;
  left: ZNode<E> | null;
  right: ZNode<E> | null;
}

const compareBytes = (a: Uint8Array, b: Uint8Array): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
};

interface OrderKey {
  readonly digest: string;
  readonly order: Uint8Array;
  readonly mor: Uint8Array;
}

const orderKey = <K>(key: K, keyNoun: (k: K) => NounTree): OrderKey => {
  const belts = digestFromBelts(hashNounWholeBelts(keyNoun(key)));
  return {
    digest: digestToBase58(belts),
    order: digestBeltsToBytes(belts),
    mor: digestBeltsToBytes(hashPair(belts, belts)),
  };
};

const put = <K, E>(
  node: ZNode<E> | null,
  entry: E,
  key: OrderKey,
  getKey: (e: E) => K,
  keys: Map<E, OrderKey>,
  keyNoun: (k: K) => NounTree,
): [ZNode<E>, boolean] => {
  if (!node) {
    return [{entry, left: null, right: null}, true];
  }
  const nodeKey = keys.get(node.entry) ?? orderKey(getKey(node.entry), keyNoun);
  if (key.digest === nodeKey.digest) {
    return [node, false];
  }
  if (compareBytes(key.order, nodeKey.order) < 0) {
    const [newLeft, inserted] = put(
      node.left,
      entry,
      key,
      getKey,
      keys,
      keyNoun,
    );
    let n: ZNode<E> = {...node, left: newLeft};
    const leftKey = n.left ? keys.get(n.left.entry) : undefined;
    if (n.left && leftKey && compareBytes(nodeKey.mor, leftKey.mor) >= 0) {
      const pivot = n.left;
      n = {
        entry: pivot.entry,
        left: pivot.left,
        right: {...n, left: pivot.right},
      };
    }
    return [n, inserted];
  }
  const [newRight, inserted] = put(
    node.right,
    entry,
    key,
    getKey,
    keys,
    keyNoun,
  );
  let n: ZNode<E> = {...node, right: newRight};
  const rightKey = n.right ? keys.get(n.right.entry) : undefined;
  if (n.right && rightKey && compareBytes(nodeKey.mor, rightKey.mor) >= 0) {
    const pivot = n.right;
    n = {
      entry: pivot.entry,
      left: {...n, right: pivot.left},
      right: pivot.right,
    };
  }
  return [n, inserted];
};

export const buildZTree = <K, E>(
  entries: E[],
  getKey: (e: E) => K,
  keyNoun: (k: K) => NounTree,
): ZNode<E> | null => {
  const keys = new Map<E, OrderKey>();
  let root: ZNode<E> | null = null;
  for (const entry of entries) {
    const key = orderKey(getKey(entry), keyNoun);
    keys.set(entry, key);
    [root] = put(root, entry, key, getKey, keys, keyNoun);
  }
  return root;
};

/** ZSet / ZMap empty-tree hash for a single entry (no left/right children). */
export const hashZSetSingleton = <E>(
  entry: E,
  entryHash: (e: E) => DigestBelts,
): DigestBelts => {
  const empty = hashU64(0n);
  return hashPair(entryHash(entry), hashPair(empty, empty));
};

export const hashZNode = <E>(
  node: ZNode<E> | null,
  entryHash: (e: E) => DigestBelts,
): DigestBelts => {
  if (!node) return hashU64(0n);
  const left = hashZNode(node.left, entryHash);
  const right = hashZNode(node.right, entryHash);
  const entry = entryHash(node.entry);
  return hashPair(entry, hashPair(left, right));
};

/**
 * Hash a `ZSet<Digest>` (e.g. pkh `hashes`, hax `preimages`) as a treap.
 *
 * The set is built deterministically from the digest keys (treap ordering by
 * `key.to_noun().hash()`), so insertion order is irrelevant. The entry hash is
 * the digest identity, matching `ZSetEntry::hashable_pair == &key`.
 */
export const hashZSetDigests = (digests: readonly string[]): DigestBelts => {
  const tree = buildZTree(
    digests.map(key => ({key})),
    e => e.key,
    encodeDigest,
  );
  return hashZNode(tree, e => digestFromBase58(e.key));
};
