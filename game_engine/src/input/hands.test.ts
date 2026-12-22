import { expect, test } from 'vitest';
import type { Body, Hands } from './gestures';
import { createHandFeed } from './hands';

/** Shoulders level at 0, both wrists at `y` metres (down is positive). */
const pose = (y: number): Body['pose'] => Array.from({ length: 33 }, (_, i) =>
  [i === 11 ? 0.19 : i === 12 ? -0.19 : 0, i === 15 || i === 16 ? y : 0, 0, 1] as const);
const UP = pose(0);
const DOWN = pose(0.6);
const hands = (count: number): Hands => Array.from({ length: count }, () => ({ at: [0, 0] as const, points: [] }));

test('the first frame is read to prepare the model, then none while the arms hang', () => {
  const feed = createHandFeed();
  expect(feed.due(0)).toBe(true);
  feed.take(DOWN);
  expect(feed.due(1000)).toBe(false);
  feed.take(UP);
  expect(feed.due(1033)).toBe(true);
});

test('reads every frame with both hands in view, and fewer while one is missing', () => {
  const reads = (count: number) => {
    const feed = createHandFeed();
    let total = 0;
    for (let i = 0; i < 30; i++) {
      feed.take(UP);
      if (!feed.due(i * 33)) continue;
      total++;
      feed.put(hands(count));
    }
    return total;
  };
  expect(reads(2)).toBe(30);
  expect(reads(1)).toBe(15);
});

test('hands are kept between readings and marked as repeated', () => {
  const feed = createHandFeed();
  expect(feed.take(UP)).toEqual({ hands: [], repeated: true }); // nothing read yet
  feed.put(hands(1));
  expect(feed.take(UP)).toEqual({ hands: hands(1), repeated: false });
  expect(feed.take(UP)).toEqual({ hands: hands(1), repeated: true });
});

test('lowering the arms forgets the hands, including a reading that arrives late', () => {
  const feed = createHandFeed();
  feed.take(UP);
  feed.put(hands(2));
  expect(feed.take(DOWN)).toEqual({ hands: [], repeated: false });
  feed.put(hands(2));
  expect(feed.take(UP)).toEqual({ hands: [], repeated: true });
});
