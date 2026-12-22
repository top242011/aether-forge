import { CanvasTexture, DataTexture, LinearMipmapLinearFilter, type Texture } from 'three';
import type { ElementId } from '../config/elements';
import { ELEMENT_IDS } from './palette';

export const ATLAS_COLUMNS = 5;
export const CIRCLE_LAYERS = 3;
const CELL = 384;
const TAU = Math.PI * 2;

// The canvas holds masks, not colours: red = element line, green = hot highlight, black = dark edge.
// The shader colours them from elements.ts; blue only keeps the outline mask off pure black and is ignored.
const STAR: Record<ElementId, [points: number, skip: number]> = {
  earth: [8, 2], water: [6, 2], wind: [9, 3], fire: [5, 2], ice: [12, 4], lightning: [8, 3], gravity: [7, 3],
};

function ink(c: CanvasRenderingContext2D, width: number, path: () => void) {
  for (const [color, w] of [['rgb(0,0,64)', width + 11], ['rgb(255,0,0)', width], ['rgb(255,255,0)', width * 0.3]] as const) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    path();
    c.stroke();
  }
}

const ring = (c: CanvasRenderingContext2D, r: number, width: number) => ink(c, width, () => c.arc(0, 0, r, 0, TAU));

function polygon(c: CanvasRenderingContext2D, r: number, points: number, skip: number, width: number) {
  ink(c, width, () => {
    const loops = points % skip === 0 ? skip : 1;
    for (let loop = 0; loop < loops; loop++) {
      for (let i = 0; i <= points / loops; i++) {
        const a = ((loop + i * skip) / points) * TAU - Math.PI / 2;
        c[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
    }
  });
}

/** Angular pseudo-letters: a few strokes on a 3x4 lattice. */
function rune(c: CanvasRenderingContext2D, seed: number) {
  ink(c, 4, () => {
    for (let s = 0; s < 3; s++) {
      const n = (seed * 7 + s * 13) % 12;
      const m = (seed * 5 + s * 11 + 4) % 12;
      c.moveTo(((n % 3) - 1) * 8, (Math.floor(n / 3) - 1.5) * 8);
      c.lineTo(((m % 3) - 1) * 8, (Math.floor(m / 3) - 1.5) * 8);
    }
  });
}

/** Draws the element's mark around the origin, pointing up, about 30 units tall. */
function motif(c: CanvasRenderingContext2D, element: ElementId) {
  const line = (...p: number[]) => ink(c, 6, () => {
    c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  });
  switch (element) {
    case 'fire': line(-18, 14, -12, -4, -5, 3, 0, -22, 5, 3, 12, -4, 18, 14); break;
    case 'water': ink(c, 6, () => { c.arc(-10, 0, 10, Math.PI, 0); c.arc(10, 0, 10, Math.PI, 0, true); }); break;
    case 'wind': ink(c, 6, () => { c.arc(0, 0, 18, 0.2, 4.2); }); ink(c, 5, () => { c.arc(4, 0, 9, 1.4, 5.4); }); break;
    case 'earth': line(-15, 0, 0, -18, 15, 0, 0, 18, -15, 0); break;
    case 'ice':
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI;
        line(Math.cos(a) * 20, Math.sin(a) * 20, -Math.cos(a) * 20, -Math.sin(a) * 20);
      }
      break;
    case 'lightning': line(6, -24, -9, 2, 7, -2, -6, 24); break;
    case 'gravity':
      ink(c, 6, () => {
        for (let i = 0; i <= 30; i++) {
          const a = i * 0.36;
          const r = 22 - i * 0.62;
          c[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * r, Math.sin(a) * r);
        }
      });
      break;
  }
}

function around(c: CanvasRenderingContext2D, count: number, r: number, draw: (i: number) => void) {
  for (let i = 0; i < count; i++) {
    c.save();
    c.rotate((i / count) * TAU);
    c.translate(0, -r);
    draw(i);
    c.restore();
  }
}

/** Layer 0: rune band. Layer 1: star polygon. Layer 2: element motif. */
function paint(c: CanvasRenderingContext2D, element: ElementId, layer: number) {
  const [points, skip] = STAR[element];
  if (layer === 0) {
    ring(c, 178, 9);
    ring(c, 144, 5);
    around(c, 20, 161, (i) => rune(c, i + ELEMENT_IDS.indexOf(element) * 3));
  } else if (layer === 1) {
    ring(c, 134, 4);
    polygon(c, 132, points, skip, 6);
    around(c, points, 118, () => motif(c, element));
  } else {
    ring(c, 66, 7);
    ring(c, 52, 3);
    c.scale(1.9, 1.9);
    motif(c, element);
  }
}

export function circleCell(element: ElementId, layer: number): number {
  return ELEMENT_IDS.indexOf(element) * CIRCLE_LAYERS + layer;
}

export function createCircleAtlas(): Texture {
  // Node tests have no canvas; a single empty texel stands in.
  if (typeof document === 'undefined') return new DataTexture(new Uint8Array(4), 1, 1);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * ATLAS_COLUMNS;
  const c = canvas.getContext('2d')!;
  c.lineCap = c.lineJoin = 'round';
  for (const element of ELEMENT_IDS) {
    for (let layer = 0; layer < CIRCLE_LAYERS; layer++) {
      const cell = circleCell(element, layer);
      c.save();
      c.translate((cell % ATLAS_COLUMNS + 0.5) * CELL, (Math.floor(cell / ATLAS_COLUMNS) + 0.5) * CELL);
      paint(c, element, layer);
      c.restore();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}
