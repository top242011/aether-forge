/** Low-poly building blocks with baked vertex colour, glow and outline offsets. */
import { BufferAttribute, BufferGeometry, type Color, IcosahedronGeometry, Vector3 } from 'three';

export type V3 = [number, number, number];

export interface Style {
  sides?: number;
  /** Squash across `face`, for plates, membranes and ears. */
  flat?: number;
  face?: V3;
  /** Colour at the far end. */
  tip?: Color;
  glow?: number;
}

export interface Shape { positions: number[]; colors: number[]; glow: number }

const a = new Vector3();
const b = new Vector3();
const c = new Vector3();

function push(shape: Shape, p: Vector3, color: Color): void {
  shape.positions.push(p.x, p.y, p.z);
  shape.colors.push(color.r, color.g, color.b);
}

/** A tapered tube bent along `points`. A radius of 0 makes a point. */
export function tube(points: V3[], radii: number[], color: Color, style: Style = {}): Shape {
  const { sides = 6, flat = 1, face = [0, 1, 0], tip, glow = 0 } = style;
  const shape: Shape = { positions: [], colors: [], glow };
  const path = points.map((p) => new Vector3(...p));
  const tangent = new Vector3();
  const u = new Vector3();
  const v = new Vector3();
  const rings = path.map((p, i) => {
    tangent.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
    u.set(...face);
    if (Math.abs(u.dot(tangent)) > 0.95) u.set(0, 0, 1);
    u.addScaledVector(tangent, -u.dot(tangent)).normalize();
    v.crossVectors(tangent, u);
    return Array.from({ length: sides }, (_, k) => {
      const angle = ((k + 0.5) / sides) * Math.PI * 2;
      return p.clone()
        .addScaledVector(u, Math.cos(angle) * radii[i] * flat)
        .addScaledVector(v, Math.sin(angle) * radii[i]);
    });
  });
  const shades = path.map((_, i) => (tip ? color.clone().lerp(tip, (i / (path.length - 1)) ** 1.6) : color));
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      for (const [r, j] of [[i, k], [i, n], [i + 1, k], [i, n], [i + 1, n], [i + 1, k]]) push(shape, rings[r][j], shades[r]);
    }
  }
  const last = path.length - 1;
  for (const [end, ring, flip] of [[0, rings[0], true], [last, rings[last], false]] as const) {
    if (radii[end] <= 0) continue;
    for (let k = 1; k < sides - 1; k++) {
      for (const p of flip ? [ring[0], ring[k + 1], ring[k]] : [ring[0], ring[k], ring[k + 1]]) push(shape, p, shades[end]);
    }
  }
  return shape;
}

/** A faceted ellipsoid; `jitter` turns it into a rock. */
export function ball(at: V3, size: V3, color: Color, style: { detail?: number; jitter?: number; glow?: number } = {}): Shape {
  const { detail = 1, jitter = 0, glow = 0 } = style;
  const shape: Shape = { positions: [], colors: [], glow };
  const source = new IcosahedronGeometry(1, detail);
  const position = source.getAttribute('position');
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    // Depends only on direction and place, so shared corners stay welded.
    const bump = 1 + jitter * Math.sin(p.x * 7 + p.y * 3 + at[0] * 5) * Math.sin(p.z * 6 - p.y * 5 + at[2] * 3 + 1);
    p.multiplyScalar(bump);
    p.set(at[0] + p.x * size[0], at[1] + p.y * size[1], at[2] + p.z * size[2]);
    push(shape, p, color);
  }
  source.dispose();
  return shape;
}

/** A thin polygon with both faces, fanned from its first point. */
export function membrane(points: V3[], color: Color, thickness = 0.02): Shape {
  const shape: Shape = { positions: [], colors: [], glow: 0 };
  const corners = points.map((p) => new Vector3(...p));
  for (let i = 1; i < corners.length - 1; i++) {
    a.subVectors(corners[i], corners[0]);
    b.subVectors(corners[i + 1], corners[0]);
    const offset = c.crossVectors(a, b).normalize().multiplyScalar(thickness / 2).clone();
    for (const p of [corners[0], corners[i], corners[i + 1]]) push(shape, p.clone().add(offset), color);
    for (const p of [corners[0], corners[i + 1], corners[i]]) push(shape, p.clone().sub(offset), color);
  }
  return shape;
}

export function scaleShape(shape: Shape, s: number, mirror: boolean): Shape {
  const positions = shape.positions.map((v, i) => v * (mirror && i % 3 === 0 ? -s : s));
  const colors = shape.colors.slice();
  if (mirror) {
    // Reflection reverses the winding; swap two corners to face outwards again.
    for (let t = 0; t < positions.length; t += 9) {
      for (let k = 0; k < 3; k++) {
        [positions[t + 3 + k], positions[t + 6 + k]] = [positions[t + 6 + k], positions[t + 3 + k]];
        [colors[t + 3 + k], colors[t + 6 + k]] = [colors[t + 6 + k], colors[t + 3 + k]];
      }
    }
  }
  return { positions, colors, glow: shape.glow };
}

/** Flat normals for the toon facets, plus a welded `edge` offset that the outline hull is pushed along. */
export function toGeometry(shapes: Shape[], outline: number): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const glow: number[] = [];
  const edge: number[] = [];
  for (const shape of shapes) {
    const welded = new Map<string, Vector3>();
    const keys: string[] = [];
    const p = shape.positions;
    for (let t = 0; t < p.length; t += 9) {
      a.set(p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]);
      b.set(p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]);
      c.crossVectors(a, b).normalize();
      for (let v = 0; v < 3; v++) {
        const i = t + v * 3;
        const key = `${p[i].toFixed(3)},${p[i + 1].toFixed(3)},${p[i + 2].toFixed(3)}`;
        keys.push(key);
        const sum = welded.get(key);
        if (sum) sum.add(c);
        else welded.set(key, c.clone());
      }
    }
    for (const key of keys) {
      a.copy(welded.get(key)!).normalize();
      edge.push(a.x * outline, a.y * outline, a.z * outline);
      glow.push(shape.glow);
    }
    for (const v of p) positions.push(v);
    for (const v of shape.colors) colors.push(v);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  g.setAttribute('glow', new BufferAttribute(new Float32Array(glow), 1));
  g.setAttribute('edge', new BufferAttribute(new Float32Array(edge), 3));
  g.computeVertexNormals();
  return g;
}
