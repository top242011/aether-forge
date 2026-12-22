import { handsNeeded, type Body, type Hands } from './gestures';

/** With fewer than two hands in view the model searches the whole picture for the other one, which is slow. */
const SEARCH_MS = 50;

/**
 * Joins the two models, which run at their own pace: each body gets the newest hands. Reading hands is the slower
 * work, so it is skipped while both arms hang and done less often while a hand is missing.
 */
export function createHandFeed() {
  let hands: Hands = [];
  let fresh = false;
  let needed = false;
  let sentAt = -Infinity;
  return {
    /** Whether to read hands from the camera frame at `t`. Always true once, because the first run prepares the model. */
    due(t: number): boolean {
      if (sentAt !== -Infinity && (!needed || (hands.length < 2 && t - sentAt < SEARCH_MS))) return false;
      sentAt = t;
      return true;
    },
    put(found: Hands) {
      if (!needed) return;
      hands = found;
      fresh = true;
    },
    take(pose: Body['pose']): { hands: Hands; repeated: boolean } {
      needed = handsNeeded(pose);
      if (!needed) hands = [];
      const repeated = needed && !fresh;
      fresh = false;
      return { hands, repeated };
    },
  };
}
