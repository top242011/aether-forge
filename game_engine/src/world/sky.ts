import {
  BackSide, BufferAttribute, BufferGeometry, Color, DataTexture, DirectionalLight, Fog, HemisphereLight, Mesh,
  Points, PointsMaterial, type Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { FOG, windTime } from './materials';
import { rng } from './noise';

const SUN = new Vector3(0.45, 0.72, 0.35).normalize();
const FLAKES = 700;
const SNOW_BOX = 36;

/** Painterly sky, sun, tinted fill light, fog and drifting snow. */
export function createSky(scene: Scene) {
  scene.background = new Color(FOG.color);
  scene.fog = new Fog(FOG.color, FOG.near, FOG.far);

  const hemisphere = new HemisphereLight('#D6E9FF', '#9CAAD6', 1.9);
  const sun = new DirectionalLight('#FFF0CF', 1.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const view = sun.shadow.camera;
  view.left = view.bottom = -36;
  view.right = view.top = 36;
  view.near = 1;
  view.far = 120;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(hemisphere, sun, sun.target);

  const sky = new Mesh(
    new SphereGeometry(150, 32, 20),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uTime: windTime,
        uHorizon: { value: new Color(FOG.color) },
        uMid: { value: new Color('#9CCDF2') },
        uTop: { value: new Color('#5E9BE0') },
        uCloud: { value: new Color('#FFFDF6') },
        uShade: { value: new Color('#BFD3EE') },
        uSun: { value: SUN },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uHorizon, uMid, uTop, uCloud, uShade, uSun;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.55;
          for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.1 + 7.3; a *= 0.5; }
          return v;
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 color = mix(uHorizon, uMid, smoothstep(0.03, 0.24, h));
          color = mix(color, uTop, smoothstep(0.24, 0.85, h));
          vec2 uv = d.xz / (h + 0.22) * 1.4 + vec2(uTime * 0.006, 0.0);
          float n = fbm(uv);
          float cover = smoothstep(0.52, 0.72, n) * smoothstep(0.04, 0.2, h);
          float lit = smoothstep(0.0, 0.14, n - fbm(uv + uSun.xz * 0.16) + 0.04);
          color = mix(color, mix(uShade, uCloud, lit), cover);
          color += vec3(1.0, 0.85, 0.6) * pow(max(dot(d, uSun), 0.0), 90.0) * 0.5;
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  const rand = rng(7);
  const flakes = new Float32Array(FLAKES * 3);
  for (let i = 0; i < FLAKES * 3; i++) flakes[i] = rand() * SNOW_BOX;
  const snowGeometry = new BufferGeometry();
  snowGeometry.setAttribute('position', new BufferAttribute(new Float32Array(FLAKES * 3), 3));
  // Round flakes instead of square points.
  const dot = new Uint8Array(16 * 16 * 4).fill(255);
  for (let i = 0; i < 256; i++) dot[i * 4 + 1] = Math.hypot((i % 16) - 7.5, Math.floor(i / 16) - 7.5) < 7 ? 255 : 0;
  const flakeShape = new DataTexture(dot, 16, 16);
  flakeShape.needsUpdate = true;
  const snowMaterial = new PointsMaterial({
    color: '#FFFFFF', size: 0.09, alphaMap: flakeShape, alphaTest: 0.01, transparent: true, depthWrite: false,
  });
  const snow = new Points(snowGeometry, snowMaterial);
  snow.frustumCulled = false;
  scene.add(snow);

  const wrap = (v: number, centre: number) =>
    centre - SNOW_BOX / 2 + ((((v - centre) % SNOW_BOX) + SNOW_BOX) % SNOW_BOX);

  return {
    update(dt: number, focus: Vector3, camera: Vector3, frost: number) {
      windTime.value += dt;
      sky.position.copy(camera);
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(SUN, 60);
      snow.visible = frost > 0.02;
      if (!snow.visible) return;
      snowMaterial.opacity = frost * 0.9;
      const t = windTime.value;
      const position = snowGeometry.getAttribute('position') as BufferAttribute;
      for (let i = 0; i < FLAKES; i++) {
        const k = i * 3;
        position.setXYZ(
          i,
          wrap(flakes[k] + Math.sin(t * 0.7 + i) * 0.6 + t * 0.5, focus.x),
          wrap(flakes[k + 1] - t * 1.1, focus.y + 6),
          wrap(flakes[k + 2] + Math.cos(t * 0.6 + i) * 0.6, focus.z),
        );
      }
      position.needsUpdate = true;
    },
    dispose() {
      for (const o of [hemisphere, sun, sun.target, sky, snow]) scene.remove(o);
      sun.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      snowGeometry.dispose();
      snowMaterial.dispose();
      flakeShape.dispose();
    },
  };
}
