import type { Root } from '../input/weaveTypes';

export const ROOT_NAMES: Record<Root, string> = {
  stone: 'Stone', needle: 'Needle', fork: 'Fork', wave: 'Wave', leaf: 'Leaf', thread: 'Thread', horns: 'Horns', link: 'Link',
};

/*
 * A right hand as the player sees their own in the mirrored camera: thumb on the left.
 * One palm, four fingers of one width, and a few thumbs.
 */
const KNUCKLES = 13;
const LEFT = 6.2;
const FINGER_WIDTH = 3.9;
const PALM = `M${LEFT} ${KNUCKLES}v4c0 2 1.8 3.5 3.3 5h9c1.5-1.5 3.3-3 3.3-5v-4`;
/** Tip height of each straight finger, index to little. */
const TIPS = [3.6, 2.6, 3.6, 5.4];
const TIP_FOLDED = 12;

function finger(i: number, up: boolean) {
  const r = FINGER_WIDTH / 2;
  return `M${LEFT + i * FINGER_WIDTH} ${KNUCKLES}V${up ? TIPS[i] : TIP_FOLDED}a${r} ${r} 0 0 1 ${FINGER_WIDTH} 0V${KNUCKLES}`;
}

const THUMBS = {
  /** Across the palm, under the folded fingers. */
  folded: `M${LEFT} 15.5c2 1.5 4.5 2 7.8 1`,
  /** Out to the side. */
  out: `M${LEFT} 13.5 3.8 10.6a1.6 1.6 0 0 0-2.5 2l4.9 6.6`,
};
/** Thumb and index bent into a ring, tips touching; it takes the index finger's place. */
const PINCH = 'M10.1 13c0-4.5-1.6-6.2-4.1-6.2a4.2 4.2 0 0 0 0 8.4h.2';

/** Which of index, middle, ring and little are straight, and what the thumb does. */
const SHAPES: Record<Root, { up: string; thumb: keyof typeof THUMBS | 'pinch' }> = {
  stone: { up: '0000', thumb: 'folded' },
  needle: { up: '1000', thumb: 'folded' },
  fork: { up: '1100', thumb: 'folded' },
  wave: { up: '1110', thumb: 'folded' },
  leaf: { up: '1111', thumb: 'out' },
  thread: { up: '0111', thumb: 'pinch' },
  horns: { up: '1001', thumb: 'folded' },
  link: { up: '0001', thumb: 'out' },
};

export function rootPath(root: Root): string {
  const { up, thumb } = SHAPES[root];
  const fingers = [...up].map((u, i) => (thumb === 'pinch' && i === 0 ? '' : finger(i, u === '1'))).join('');
  return PALM + fingers + (thumb === 'pinch' ? PINCH : THUMBS[thumb]);
}

export function RootIcon({ root, mirrored }: { root: Root; mirrored?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={rootPath(root)} transform={mirrored ? 'matrix(-1 0 0 1 24 0)' : undefined} />
    </svg>
  );
}
