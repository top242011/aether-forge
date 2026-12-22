// Glow for spell cores and circles only. The scene is drawn straight to the screen, as without any glow, and the
// effects are drawn once more into a small target that is blurred and laid over it. Sending the whole frame through
// an HDR target instead halves the frame rate at 2x pixel ratio on an Apple M3.
import {
  type Camera, CustomBlending, HalfFloatType, MeshBasicMaterial, type Object3D, OneFactor, OneMinusDstColorFactor, type Scene,
  ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { LAYERS } from '../config/contracts';
import { BLOOM_THRESHOLD } from './palette';

export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.5, 0.25, BLOOM_THRESHOLD);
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
  const depthOnly = new MeshBasicMaterial({ colorWrite: false, fog: false });
  // Screen blending, so glow over a bright sky does not burn out.
  const overlay = new FullScreenQuad(new ShaderMaterial({
    uniforms: { glow: { value: bloom.renderTargetsHorizontal[0].texture } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D glow;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(clamp(texture2D(glow, vUv).rgb, 0.0, 1.0), 1.0);
        #include <colorspace_fragment>
      }`,
    blending: CustomBlending, blendSrc: OneMinusDstColorFactor, blendDst: OneFactor,
    depthTest: false, depthWrite: false,
  }));

  /** Effects alone, hidden where terrain, props or monsters stand in front. */
  function drawGlow() {
    const { layers } = camera;
    const mask = layers.mask;
    const { autoClear } = renderer;
    // Whatever casts a shadow is solid. Newly streamed chunks and monsters are picked up here.
    scene.traverse((o) => {
      if (o.castShadow) o.layers.enable(LAYERS.occluder);
    });
    renderer.shadowMap.autoUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.autoClear = false;
    layers.set(LAYERS.occluder);
    scene.overrideMaterial = depthOnly;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    layers.set(LAYERS.glow);
    renderer.render(scene, camera);
    layers.mask = mask;
    scene.matrixWorldAutoUpdate = true;
    renderer.shadowMap.autoUpdate = true;
    bloom.render(renderer, target, target, 0, false);
    renderer.setRenderTarget(null);
    overlay.render(renderer);
    renderer.autoClear = autoClear;
  }

  /** `shake` displaces the camera for this frame only. Without `glow` nothing is drawn twice. */
  function render(shake: Vector3, glow: boolean) {
    camera.position.add(shake);
    renderer.render(scene, camera);
    if (glow) drawGlow();
    camera.position.sub(shake);
  }

  return {
    render,
    /** Compiles every shader now, hidden meshes included, so the first cast does not stall. */
    warmUp() {
      const hidden: Object3D[] = [];
      scene.traverse((o) => {
        if (!o.visible) hidden.push(o);
      });
      for (const o of hidden) o.visible = true;
      render(new Vector3(), true);
      for (const o of hidden) o.visible = false;
    },
    resize(width: number, height: number) {
      // Half resolution: the result is blurred anyway.
      target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
      bloom.setSize(target.width, target.height);
    },
    dispose() {
      target.dispose();
      bloom.dispose();
      depthOnly.dispose();
      (overlay.material as ShaderMaterial).dispose();
      overlay.dispose();
    },
  };
}
