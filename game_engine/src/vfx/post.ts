// Bloom for spell cores and circles only: everything else stays below the threshold.
import {
  type Camera, HalfFloatType, type Scene, ShaderChunk, Vector2, type Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BLOOM_THRESHOLD } from './palette';

// Drawing straight to the screen blends fog in sRGB. The composer renders in linear space, which would
// make the whole distance hazier, so blend in sRGB there too and keep the approved look.
ShaderChunk.fog_pars_fragment += `
#ifdef USE_FOG
  vec3 fogEncode(vec3 c) { return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308)))); }
  vec3 fogDecode(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
#endif`;
ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(
  'mix( gl_FragColor.rgb, fogColor, fogFactor )',
  'fogDecode( mix( fogEncode( gl_FragColor.rgb ), fogEncode( fogColor ), fogFactor ) )',
);

export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const scenePass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.25, 0.2, BLOOM_THRESHOLD);
  // Threshold on the brightest channel, not luminance, so violet and blue cores bloom like yellow ones.
  bloom.materialHighPassFilter.fragmentShader = `
    uniform sampler2D tDiffuse;
    uniform float luminosityThreshold;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      float peak = max(texel.r, max(texel.g, texel.b));
      gl_FragColor = vec4(texel.rgb * smoothstep(luminosityThreshold, luminosityThreshold + 0.3, peak), 1.0);
    }`;
  const output = new OutputPass();
  composer.addPass(scenePass);
  composer.addPass(bloom);
  composer.addPass(output);

  return {
    bloom,
    resize(width: number, height: number, pixelRatio: number) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
    },
    /** `shake` displaces the camera for this frame only. */
    render(shake: Vector3) {
      camera.position.add(shake);
      composer.render();
      camera.position.sub(shake);
    },
    dispose() {
      scenePass.dispose();
      bloom.dispose();
      output.dispose();
      composer.dispose();
    },
  };
}
