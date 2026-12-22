import { Color } from 'three';
import { ELEMENTS, type ElementId } from '../config/elements';

/** Linear brightness a channel must pass to bloom. Lit snow peaks near 1.4, so scenery stays below. */
export const BLOOM_THRESHOLD = 1.6;
const HOT = 2.3;

export interface Palette {
  core: Color;
  primary: Color;
  edge: Color;
  circle: Color;
  /** Tinted core pushed past the bloom threshold. Only spell cores and circle highlights use it. */
  hot: Color;
}

function palette(id: ElementId): Palette {
  const { core, primary, edge, circle } = ELEMENTS[id];
  const hot = new Color(primary).lerp(new Color(core), 0.55);
  hot.multiplyScalar(HOT / Math.max(hot.r, hot.g, hot.b));
  return { core: new Color(core), primary: new Color(primary), edge: new Color(edge), circle: new Color(circle), hot };
}

export const ELEMENT_IDS = Object.keys(ELEMENTS) as ElementId[];

export const PALETTE = Object.fromEntries(ELEMENT_IDS.map((id) => [id, palette(id)])) as Record<ElementId, Palette>;
