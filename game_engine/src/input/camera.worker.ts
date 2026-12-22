import { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { createGestures, handsNeeded, type Frame } from './gestures';

const MODELS = 'https://storage.googleapis.com/mediapipe-models/';

// MediaPipe loads its Wasm module through this hook, and clears ModuleFactory after each use. A module only runs once,
// so the second landmarker needs it set again.
Object.assign(self, {
  import: async (url: string) => Object.assign(self, { ModuleFactory: (await import(/* @vite-ignore */ url)).default }),
});

const post = (message: unknown) => postMessage(message);
let detect: ((image: ImageBitmap, t: number) => Frame) | undefined;
const gestures = createGestures();

type Delegate = 'GPU' | 'CPU';

async function load(files: { wasmLoaderPath: string; wasmBinaryPath: string }, bodyOn: Delegate) {
  const options = (model: string, delegate: Delegate) => ({
    baseOptions: { modelAssetPath: MODELS + model, delegate }, runningMode: 'VIDEO' as const,
  });
  const body = await PoseLandmarker.createFromOptions(files, options('pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task', bodyOn));
  // On the GPU, two visible hands take several times longer: each step waits for the game's own drawing.
  const hand = await HandLandmarker.createFromOptions(files, { ...options('hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 'CPU'), numHands: 2 });
  return (image: ImageBitmap, t: number): Frame => {
    const aspect = image.width / image.height;
    const found = body.detectForVideo(image, t);
    const pose = found.worldLandmarks[0]?.map((p) => [p.x, p.y, p.z, p.visibility] as const) ?? null;
    const hands = handsNeeded(pose) ? hand.detectForVideo(image, t) : null;
    return {
      t,
      pose,
      image: found.landmarks[0]?.map((p) => [p.x * aspect, p.y] as const) ?? null,
      hands: hands?.landmarks.map((points, i) => ({
        at: [points[0].x * aspect, points[0].y] as const,
        points: hands.worldLandmarks[i].map((p) => [p.x, p.y, p.z] as const),
      })) ?? [],
    };
  };
}

onmessage = async ({ data }: MessageEvent) => {
  try {
    if (data.files) {
      detect = await load(data.files, 'GPU').catch(() => load(data.files, 'CPU'));
      post({ ready: true });
    } else if (detect) {
      const frame = detect(data.image, data.t);
      data.image.close();
      post({ image: frame.image, hands: frame.hands.map((h) => h.at), message: gestures(frame) });
    }
  } catch (error) {
    post({ error: String(error) });
  }
};
