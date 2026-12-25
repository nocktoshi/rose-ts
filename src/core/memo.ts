/** Small LRU for repeated hash/encode work during transaction decode. */
export const createLru = <K, V>(limit: number) => {
  const values = new Map<K, V>();
  return (key: K, compute: () => V): V => {
    const cached = values.get(key);
    if (cached !== undefined) {
      values.delete(key);
      values.set(key, cached);
      return cached;
    }
    const value = compute();
    values.set(key, value);
    if (values.size > limit) {
      const oldest = values.keys().next().value;
      if (oldest !== undefined) values.delete(oldest);
    }
    return value;
  };
};
