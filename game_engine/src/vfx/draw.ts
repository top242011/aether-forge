// Immediate-mode drawing: every frame the live effects write into a few shared batches, so the draw-call
// count does not grow with the number of effects and nothing is allocated per frame.
import {
  BufferAttribute, BufferGeometry, Color, DodecahedronGeometry, DoubleSide, DynamicDrawUsage, IcosahedronGeometry,
  InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, OctahedronGeometry, PlaneGeometry, Quaternion, type Scene,
  ShaderMaterial, SphereGeometry, type Texture, UniformsLib, Vector3,
} from 'three';
import { LAYERS } from '../config/contracts';
import { ATLAS_COLUMNS, createCircleAtlas } from './atlas';

export const SHAPE = { disc: 0, flame: 1, crescent: 2, ring: 3, star: 4, drop: 5, swirl: 6 } as const;
export type Shape = (typeof SHAPE)[keyof typeof SHAPE];
export type Solid = 'puff' | 'shard' | 'rock';

const PATH_MAX = 72;
const RIBBON_POINTS = 6000;

// Shared vertex prelude: instance colours and parameters, plus the radial fog from world/materials.ts.
const VERTEX = `
  attribute vec3 aA, aB, aC;
  attribute vec4 aP;
  varying vec3 vA, vB, vC, vNormal, vView;
  varying vec4 vP;
  varying vec2 vUv;
  #include <fog_pars_vertex>
  void main() {
    vA = aA; vB = aB; vC = aC; vP = aP; vUv = uv;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vNormal = normalMatrix * mat3(instanceMatrix) * normal;
    vView = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const HEAD = `
  varying vec3 vA, vB, vC, vNormal, vView;
  varying vec4 vP;
  varying vec2 vUv;
  uniform float uTime;
  #include <fog_pars_fragment>
  // Ordered-noise dissolve: fading without transparency sorting.
  void dissolve(float fade) {
    if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= fade) discard;
  }`;

const TAIL = `
  #include <colorspace_fragment>
  #include <fog_fragment>`;

/** Cel-shaded solid: three light bands and a dark rim, so it reads on snow and on grass. */
const SOLID = `${HEAD}
  uniform float uFlat;
  uniform vec3 uSun;
  void main() {
    dissolve(vP.y);
    vec3 v = normalize(vView);
    vec3 n = uFlat > 0.5 ? normalize(cross(dFdx(vView), dFdy(vView))) : normalize(vNormal);
    if (dot(n, v) < 0.0) n = -n;
    float light = dot(n, normalize((viewMatrix * vec4(uSun, 0.0)).xyz));
    vec3 color = light > 0.55 ? vA : light > -0.05 ? vB : mix(vB, vC, 0.65);
    if (dot(n, v) < 0.38) color = vC;
    gl_FragColor = vec4(color, 1.0);
    ${TAIL}
  }`;

/** Flat cel shapes: vC outline, vB body, vA centre. e is negative inside. */
const SPRITE = `${HEAD}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p), seed = vP.z;
    float e, edge = 0.13, core = 0.42;
    int shape = int(vP.x + 0.5);
    if (shape == 0) e = r - 1.0;
    else if (shape == 1 || shape == 5) {
      float sway = shape == 1 ? sin(p.y * 4.0 - uTime * 11.0 + seed * 9.0) * 0.16 * (p.y + 1.0) : 0.0;
      float y = p.y + 0.35;
      float w = y < 0.0 ? sqrt(max(0.0, 0.42 - y * y)) : 0.648 * (1.0 - y / 1.33);
      e = max(abs(p.x + sway) - w, max(p.y - 0.98, -1.0 - p.y));
      core = 0.34; edge = 0.12;
    } else if (shape == 2) { e = max(r - 1.0, 0.82 - length(p - vec2(0.0, -0.38))); edge = 0.07; core = 0.17; }
    else if (shape == 3) { e = abs(r - 0.84) - 0.15; edge = 0.05; core = 0.11; }
    else if (shape == 4) { e = (sqrt(abs(p.x)) + sqrt(abs(p.y)) - 1.0) * 0.6; edge = 0.07; core = 0.2; }
    else {
      float a = atan(p.y, p.x);
      e = abs(r - 0.74) - (0.07 + 0.17 * (0.5 + 0.5 * sin(3.0 * a - uTime * 9.0 + r * 9.0)));
      edge = 0.05; core = 0.11;
    }
    if (e > 0.0) discard;
    dissolve(vP.y);
    gl_FragColor = vec4(e > -edge ? vC : e > -core ? vB : vA, 1.0);
    ${TAIL}
  }`;

const CIRCLE = `${HEAD}
  uniform sampler2D uAtlas;
  void main() {
    float cell = floor(vP.x + 0.5);
    vec2 at = vec2(mod(cell, ${ATLAS_COLUMNS}.0), floor(cell / ${ATLAS_COLUMNS}.0));
    vec4 t = texture2D(uAtlas, (at + vec2(vUv.x, 1.0 - vUv.y)) / ${ATLAS_COLUMNS}.0);
    if (t.a < 0.5) discard;
    dissolve(vP.y);
    gl_FragColor = vec4(mix(mix(vC, vB, t.r), vA, t.g), 1.0);
    ${TAIL}
  }`;

/** Curved hexagon shield: dark-lined cells, a ripple from the centre and a bright fresnel rim. */
const BARRIER = `${HEAD}
  float hexEdge(vec2 p) {
    vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(p, s) - s * 0.5, b = mod(p - s * 0.5, s) - s * 0.5;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    g = abs(g);
    return 0.5 - max(g.x, dot(g, s * 0.5));
  }
  void main() {
    vec2 p = (vUv - 0.5) * vec2(2.0, 1.5);
    float border = min(min(vUv.x, 1.0 - vUv.x) * 2.0, min(vUv.y, 1.0 - vUv.y) * 1.5);
    // Rounded outline with a gently scalloped hex silhouette.
    float shell = max(abs(p.x) - 0.98, abs(p.x) * 0.45 + abs(p.y) - 0.86);
    if (shell > 0.0) discard;
    border = min(border, -shell);
    float d = hexEdge(p * 6.5);
    float wave = abs(length(p) - fract(vP.z) * 1.5);
    float ripple = step(wave, 0.14);
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.0);
    vec3 color = vB;
    float alpha = 0.16 + 0.45 * fresnel + 0.3 * ripple;
    if (d < 0.11) { color = vC; alpha = 0.85; }
    if (d < 0.045) { color = ripple > 0.5 ? vA : vB; alpha = 1.0; }
    if (border < 0.09) { color = vC; alpha = 1.0; }
    if (border < 0.055) { color = vB; }
    gl_FragColor = vec4(color, alpha * vP.y);
    ${TAIL}
  }`;

function material(vertexShader: string, fragmentShader: string, extra: Record<string, { value: unknown }>) {
  return new ShaderMaterial({
    vertexShader, fragmentShader, fog: true, side: DoubleSide,
    uniforms: { ...structuredClone(UniformsLib.fog), ...extra },
  });
}

const matrix = new Matrix4();

class Batch {
  readonly mesh: InstancedMesh;
  private count = 0;
  private readonly attributes: InstancedBufferAttribute[];

  constructor(geometry: BufferGeometry, shader: ShaderMaterial, readonly capacity: number) {
    this.mesh = new InstancedMesh(geometry, shader, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.attributes = (['aA', 'aB', 'aC', 'aP'] as const).map((name) => {
      const size = name === 'aP' ? 4 : 3;
      const attribute = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
  }

  add(p: Vector3, q: Quaternion, s: Vector3, a: Color, b: Color, c: Color, x: number, y: number, z: number) {
    const i = this.count;
    if (i >= this.capacity || y <= 0) return;
    this.count++;
    this.mesh.setMatrixAt(i, matrix.compose(p, q, s));
    const [aa, ab, ac, ap] = this.attributes;
    aa.setXYZ(i, a.r, a.g, a.b);
    ab.setXYZ(i, b.r, b.g, b.b);
    ac.setXYZ(i, c.r, c.g, c.b);
    ap.setXYZW(i, x, y, z, 0);
  }

  begin() {
    this.count = 0;
  }

  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const attribute of this.attributes) attribute.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.dispose();
  }
}

/** All ribbons (beams, bolts, trails, strings) share one camera-facing triangle mesh. */
class Ribbons {
  readonly mesh: Mesh;
  private points = 0;
  private indices = 0;
  private length = 0;
  private readonly path = Array.from({ length: PATH_MAX }, () => new Vector3());
  private readonly widths = new Float32Array(PATH_MAX);
  private readonly position = new BufferAttribute(new Float32Array(RIBBON_POINTS * 6), 3);
  private readonly side = new BufferAttribute(new Float32Array(RIBBON_POINTS * 2), 1);
  private readonly colors = [0, 1, 2].map(() => new BufferAttribute(new Float32Array(RIBBON_POINTS * 6), 3));
  private readonly params = new BufferAttribute(new Float32Array(RIBBON_POINTS * 4), 2);
  private readonly index = new BufferAttribute(new Uint16Array(RIBBON_POINTS * 6), 1);
  private readonly tangent = new Vector3();
  private readonly across = new Vector3();
  private readonly toCamera = new Vector3();
  private readonly vertex = new Vector3();

  constructor(uniforms: Record<string, { value: unknown }>) {
    const geometry = new BufferGeometry();
    const attributes: [string, BufferAttribute][] = [
      ['position', this.position], ['aSide', this.side], ['aA', this.colors[0]], ['aB', this.colors[1]],
      ['aC', this.colors[2]], ['aP', this.params],
    ];
    for (const [name, attribute] of attributes) geometry.setAttribute(name, attribute.setUsage(DynamicDrawUsage));
    geometry.setIndex(this.index.setUsage(DynamicDrawUsage));
    const shader = material(
      `attribute float aSide;
       attribute vec3 aA, aB, aC;
       attribute vec2 aP;
       varying float vSide;
       varying vec2 vRibbon;
       varying vec3 vA, vB, vC;
       #include <fog_pars_vertex>
       void main() {
         vSide = aSide; vA = aA; vB = aB; vC = aC; vRibbon = aP;
         vec4 mvPosition = viewMatrix * vec4(position, 1.0);
         gl_Position = projectionMatrix * mvPosition;
         #include <fog_vertex>
       }`,
      `varying float vSide;
       varying vec2 vRibbon;
       varying vec3 vA, vB, vC;
       #include <fog_pars_fragment>
       void main() {
         if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= vRibbon.y) discard;
         float s = abs(vSide);
         gl_FragColor = vec4(s < vRibbon.x ? vA : s < 0.7 ? vB : vC, 1.0);
         ${TAIL}
       }`,
      uniforms,
    );
    this.mesh = new Mesh(geometry, shader);
    this.mesh.frustumCulled = false;
  }

  point(p: Vector3, width: number) {
    if (this.length >= PATH_MAX) return;
    this.path[this.length].copy(p);
    this.widths[this.length++] = width;
  }

  /** Strokes the points added since the last call. `core` is the share of the width drawn in colour a. */
  stroke(camera: Vector3, a: Color, b: Color, c: Color, core: number, fade: number) {
    const n = this.length;
    this.length = 0;
    if (n < 2 || fade <= 0 || this.points + n > RIBBON_POINTS) return;
    const first = this.points * 2;
    for (let i = 0; i < n; i++) {
      const p = this.path[i];
      this.tangent.subVectors(this.path[Math.min(n - 1, i + 1)], this.path[Math.max(0, i - 1)]);
      this.across.crossVectors(this.tangent, this.toCamera.subVectors(camera, p)).normalize();
      for (let s = 0; s < 2; s++) {
        const v = first + i * 2 + s;
        this.vertex.copy(p).addScaledVector(this.across, (s ? 0.5 : -0.5) * this.widths[i]);
        this.position.setXYZ(v, this.vertex.x, this.vertex.y, this.vertex.z);
        this.side.setX(v, s ? 1 : -1);
        this.colors[0].setXYZ(v, a.r, a.g, a.b);
        this.colors[1].setXYZ(v, b.r, b.g, b.b);
        this.colors[2].setXYZ(v, c.r, c.g, c.b);
        this.params.setXY(v, core, fade);
      }
      if (i === n - 1) break;
      const v = first + i * 2;
      for (const o of QUAD) this.index.setX(this.indices++, v + o);
    }
    this.points += n;
  }

  begin() {
    this.points = this.indices = this.length = 0;
  }

  end() {
    this.mesh.geometry.setDrawRange(0, this.indices);
    this.mesh.visible = this.indices > 0;
    for (const a of [this.position, this.side, this.params, this.index, ...this.colors]) a.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
const QUAD = [0, 1, 2, 1, 3, 2];

const UP = new Vector3(0, 1, 0);
const AHEAD = new Vector3(0, 0, 1);
const q = new Quaternion();
const spinQ = new Quaternion();
const s = new Vector3();
const x = new Vector3();
const y = new Vector3();
const z = new Vector3();
const basis = new Matrix4();

export function createDraw(scene: Scene) {
  const atlas: Texture = createCircleAtlas();
  const time = { value: 0 };
  const sun = { value: new Vector3(0.45, 0.72, 0.35).normalize() };
  const solid = (geometry: BufferGeometry, flat: boolean, capacity: number) =>
    new Batch(geometry, material(VERTEX, SOLID, { uTime: time, uSun: sun, uFlat: { value: flat ? 1 : 0 } }), capacity);
  const solids: Record<Solid, Batch> = {
    puff: solid(new IcosahedronGeometry(0.5, 3), false, 700),
    shard: solid(new OctahedronGeometry(0.5), true, 500),
    rock: solid(new DodecahedronGeometry(0.55), true, 500),
  };
  const sprites = new Batch(new PlaneGeometry(2, 2), material(VERTEX, SPRITE, { uTime: time }), 1400);
  const circles = new Batch(new PlaneGeometry(2, 2), material(VERTEX, CIRCLE, { uTime: time, uAtlas: { value: atlas } }), 120);
  // A patch of a unit sphere facing +z, shifted so that its centre sits at the origin.
  const shield = new SphereGeometry(1, 40, 28, Math.PI / 2 - 0.9, 1.8, Math.PI / 2 - 0.75, 1.5).translate(0, 0, -1);
  const barriers = new Batch(shield, material(VERTEX, BARRIER, { uTime: time }), 8);
  const barrierMaterial = barriers.mesh.material as ShaderMaterial;
  barrierMaterial.transparent = true;
  barrierMaterial.depthWrite = false;
  barriers.mesh.renderOrder = 1;
  const ribbons = new Ribbons({});

  const batches = [...Object.values(solids), sprites, circles, barriers];
  const meshes = [...batches.map((b) => b.mesh), ribbons.mesh];
  for (const mesh of meshes) mesh.layers.enable(LAYERS.glow);
  scene.add(...meshes);

  const camera = new Vector3();
  const facing = new Quaternion();

  return {
    camera,
    begin(t: number, cameraPosition: Vector3, cameraQuaternion: Quaternion) {
      time.value = t;
      camera.copy(cameraPosition);
      facing.copy(cameraQuaternion);
      for (const b of batches) b.begin();
      ribbons.begin();
    },
    end() {
      for (const b of batches) b.end();
      ribbons.end();
    },

    /** Camera-facing shape; `spin` rotates it on screen. */
    sprite(shape: Shape, p: Vector3, w: number, h: number, a: Color, b: Color, c: Color, spin = 0, fade = 1, seed = 0) {
      q.copy(facing).multiply(spinQ.setFromAxisAngle(AHEAD, spin));
      sprites.add(p, q, s.set(w, h, 1), a, b, c, shape, fade, seed);
    },
    /** Camera-facing shape whose top points along `axis` as seen on screen. */
    streak(shape: Shape, p: Vector3, w: number, h: number, axis: Vector3, a: Color, b: Color, c: Color, fade = 1, seed = 0) {
      z.subVectors(camera, p).normalize();
      y.copy(axis).addScaledVector(z, -axis.dot(z));
      if (y.lengthSq() < 1e-4) y.copy(UP);
      y.normalize();
      x.crossVectors(y, z).normalize();
      q.setFromRotationMatrix(basis.makeBasis(x, y, z));
      sprites.add(p, q, s.set(w, h, 1), a, b, c, shape, fade, seed);
    },
    /** Shape lying in the plane with this normal. */
    decal(shape: Shape, p: Vector3, size: number, normal: Vector3, a: Color, b: Color, c: Color, spin = 0, fade = 1) {
      q.setFromUnitVectors(AHEAD, normal).multiply(spinQ.setFromAxisAngle(AHEAD, spin));
      sprites.add(p, q, s.set(size, size, 1), a, b, c, shape, fade, 0);
    },
    /** A solid whose long (y) side points along `axis`. */
    solid(kind: Solid, p: Vector3, width: number, height: number, axis: Vector3, spin: number, a: Color, b: Color, c: Color, fade = 1) {
      q.setFromUnitVectors(UP, y.copy(axis).normalize()).multiply(spinQ.setFromAxisAngle(UP, spin));
      solids[kind].add(p, q, s.set(width, height, width), a, b, c, 0, fade, 0);
    },
    circle(cell: number, p: Vector3, radius: number, normal: Vector3, spin: number, a: Color, b: Color, c: Color, fade = 1) {
      q.setFromUnitVectors(AHEAD, y.copy(normal).normalize()).multiply(spinQ.setFromAxisAngle(AHEAD, spin));
      circles.add(p, q, s.set(radius, radius, 1), a, b, c, cell, fade, 0);
    },
    barrier(p: Vector3, radius: number, normal: Vector3, a: Color, b: Color, c: Color, fade: number, ripple: number) {
      q.setFromUnitVectors(AHEAD, y.copy(normal).normalize());
      barriers.add(p, q, s.setScalar(radius), a, b, c, 0, fade, ripple);
    },
    point(p: Vector3, width: number) {
      ribbons.point(p, width);
    },
    stroke(a: Color, b: Color, c: Color, core = 0.34, fade = 1) {
      ribbons.stroke(camera, a, b, c, core, fade);
    },

    dispose() {
      scene.remove(...meshes);
      for (const b of batches) b.dispose();
      ribbons.dispose();
      atlas.dispose();
    },
  };
}

export type Draw = ReturnType<typeof createDraw>;
