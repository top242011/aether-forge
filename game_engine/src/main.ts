import RAPIER from '@dimforge/rapier3d-compat';
import { Color, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import './style.css';

await RAPIER.init();
const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new WebGLRenderer({ canvas, antialias: true });
const scene = new Scene();
scene.background = new Color('#A9D6EE');
const camera = new PerspectiveCamera(60, 1, 0.1, 200);

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => {
  physics.step();
  renderer.render(scene, camera);
});
