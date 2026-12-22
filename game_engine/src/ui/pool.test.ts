import { expect, test, vi } from 'vitest';
import { createPool } from './pool';

test('never creates more than its size and recycles the oldest', () => {
  const create = vi.fn((id: number) => ({ id }));
  const pool = createPool(3, create);
  const ids = Array.from({ length: 7 }, () => pool.acquire().id);
  expect(ids).toEqual([0, 1, 2, 0, 1, 2, 0]);
  expect(create).toHaveBeenCalledTimes(3);
});
