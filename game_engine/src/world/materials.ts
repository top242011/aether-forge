import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture,
  DodecahedronGeometry, DoubleSide, IcosahedronGeometry, MeshToonMaterial, NearestFilter,
  OctahedronGeometry, RedFormat, ShaderChunk, type Side, Vector3,
} from 'three';
import type { PartKind } from './props';

// Toon look for Phase 1. Agent C replaces it in Phase 2.

/** Radial fog: view-depth fog would reveal the loaded edge in the screen corners. */
ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace('- mvPosition.z', 'length( mvPosition.xyz )');

export const FOG = { color: '#CFE7F2', near: 24, far: 59 };

export const windTime = { value: 0 };

function ramp(): DataTexture {
  const texture = new DataTexture(new Uint8Array([80, 170, 255]), 3, 1, RedFormat);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
const gradientMap = ramp();

export function toonMaterial(
  options: { vertexColors?: boolean; side?: Side; wind?: boolean; nearFade?: boolean; color?: string } = {},
): MeshToonMaterial {
  const { wind, nearFade, ...parameters } = options;
  const material = new MeshToonMaterial({ gradientMap, ...parameters });
  material.onBeforeCompile = (shader) => {
    // Soft sky-blue rim light.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight += vec3(0.10, 0.16, 0.22) * pow(1.0 - saturate(dot(normal, geometryViewDir)), 4.0)${wind ? ' * 0.0' : ''};
       #include <opaque_fragment>`,
    );
    if (nearFade) {
      // Dither away what stands between the camera and the player, about 7 units ahead.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
         float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
         if (smoothstep(4.0, 8.0, length(vViewPosition)) <= grain) discard;`,
      );
    }
    if (!wind) return;
    shader.uniforms.uTime = windTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
       float bend = uv.y * uv.y;
       float gust = sin(uTime * 1.7 + root.x * 0.21 + root.z * 0.17) + 0.45 * sin(uTime * 3.9 + root.x * 0.9);
       transformed.x += bend * (0.14 + 0.13 * gust);
       transformed.z += bend * 0.07 * gust;`,
    );
    // Blades are double sided; keep the ground-like normal on back faces instead of flipping it.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal);',
    );
  };
  material.customProgramCacheKey = () => `toon-${wind ? 'wind' : nearFade ? 'fade' : 'solid'}`;
  return material;
}

export const grassMaterial = () => toonMaterial({ vertexColors: true, side: DoubleSide, wind: true });

/** A tuft of bent blades. Vertex colour darkens the root; uv.y drives the wind. */
export function tuftGeometry(blades: number): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = b * 2.4;
    const r = 0.07 + 0.3 * ((b * 0.618) % 1);
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const [wx, wz] = [Math.cos(a + 1.3) * 0.045, Math.sin(a + 1.3) * 0.045];
    const h = 0.34 + 0.3 * ((b * 0.37) % 1);
    const [lx, lz] = [Math.cos(a) * 0.14, Math.sin(a) * 0.14];
    const base = positions.length / 3;
    positions.push(
      x - wx, 0, z - wz, x + wx, 0, z + wz,
      x + lx * 0.35 - wx * 0.7, h * 0.6, z + lz * 0.35 - wz * 0.7,
      x + lx * 0.35 + wx * 0.7, h * 0.6, z + lz * 0.35 + wz * 0.7,
      x + lx, h, z + lz,
    );
    for (const [shade, v] of [[0.82, 0], [0.82, 0], [1.02, 0.6], [1.02, 0.6], [1.3, 1]]) {
      normals.push(0, 1, 0);
      colors.push(shade, shade, shade * 0.9);
      uvs.push(0.5, v);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(index);
  return g;
}

export function flowerGeometry(): BufferGeometry {
  const g = new ConeGeometry(0.065, 0.05, 5, 1, true);
  g.rotateX(Math.PI);
  g.translate(0, 0.42, 0);
  const count = g.getAttribute('position').count;
  g.setAttribute('color', new BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  const up = g.getAttribute('normal');
  for (let i = 0; i < count; i++) up.setXYZ(i, 0, 1, 0);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < count; i++) uv.setY(i, 0.75);
  return g;
}

/** Unit-sized geometry per prop part; instances scale them. */
export function partGeometries(): Record<PartKind, BufferGeometry> {
  const foliage = new IcosahedronGeometry(0.5, 2);
  const position = foliage.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    // Lumps depend only on the direction, so duplicated vertices stay welded.
    v.multiplyScalar(1 + 0.14 * Math.sin(v.x * 17 + v.y * 11) * Math.sin(v.z * 13 + v.y * 7));
    position.setXYZ(i, v.x, v.y, v.z);
    v.normalize();
    foliage.getAttribute('normal').setXYZ(i, v.x, v.y, v.z);
  }
  return {
    block: new BoxGeometry(1, 1, 1),
    drum: new CylinderGeometry(0.48, 0.5, 1, 10),
    trunk: new CylinderGeometry(0.32, 0.5, 1, 7),
    foliage,
    rock: new DodecahedronGeometry(0.55),
    crystal: new OctahedronGeometry(0.5),
  };
}

export const linear = (hex: string) => new Color(hex);
