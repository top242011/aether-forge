import { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Body, Hands } from './gestures';

const MODELS = 'https://storage.googleapis.com/mediapipe-models/';

/** Each worker runs one of the two models, so that they work side by side instead of in turn. */
export type Task = 'body' | 'hands';
export type Delegate = 'GPU' | 'CPU';
interface Files { wasmLoaderPath: string; wasmBinaryPath: string }
export type Request = { task: Task; files: Files; delegate: Delegate } | { image: ImageBitmap; t: number };

// MediaPipe loads its Wasm module through this hook, and clears ModuleFactory after each use. A module only runs once,
// so a second attempt needs it set again.
Object.assign(self, {
  import: async (url: string) => Object.assign(self, { ModuleFactory: (await import(/* @vite-ignore */ url)).default }),
});

let detect: ((image: ImageBitmap, t: number) => Body | Hands) | undefined;

const options = (model: string, delegate: Delegate) => ({
  baseOptions: { modelAssetPath: MODELS + model, delegate }, runningMode: 'VIDEO' as const,
});

async function loadBody(files: Files, delegate: Delegate) {
  const body = await PoseLandmarker.createFromOptions(files, options('pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task', delegate));
  return (image: ImageBitmap, t: number): Body => {
    const aspect = image.width / image.height;
    const found = body.detectForVideo(image, t);
    return {
      pose: found.worldLandmarks[0]?.map((p) => [p.x, p.y, p.z, p.visibility] as const) ?? null,
      image: found.landmarks[0]?.map((p) => [p.x * aspect, p.y] as const) ?? null,
    };
  };
}

async function loadHands(files: Files) {
  // On the GPU, two visible hands take several times longer: each step waits for the game's own drawing.
  const hand = await HandLandmarker.createFromOptions(files, { ...options('hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 'CPU'), numHands: 2 });
  return (image: ImageBitmap, t: number): Hands => {
    const aspect = image.width / image.height;
    const found = hand.detectForVideo(image, t);
    return found.landmarks.map((points, i) => ({
      image: points.map((p) => [p.x * aspect, p.y] as const),
      points: found.worldLandmarks[i].map((p) => [p.x, p.y, p.z] as const),
    }));
  };
}

// Exactly one reply per request.
onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if ('task' in data) {
      const { task, files, delegate } = data;
      detect = task === 'hands' ? await loadHands(files)
        : await loadBody(files, delegate).catch((error) => {
          if (delegate === 'CPU') throw error;
          return loadBody(files, 'CPU');
        });
      postMessage({ result: null });
    } else {
      if (!detect) throw new Error('The model is not loaded');
      const result = detect(data.image, data.t);
      data.image.close();
      postMessage({ result });
    }
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
