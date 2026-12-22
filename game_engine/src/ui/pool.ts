/** A fixed set of items, reused oldest first once all are busy. */
export function createPool<T>(size: number, create: (index: number) => T) {
  const items = Array.from({ length: size }, (_, i) => create(i));
  let next = 0;
  return {
    items: items as readonly T[],
    acquire(): T {
      const item = items[next];
      next = (next + 1) % size;
      return item;
    },
  };
}
