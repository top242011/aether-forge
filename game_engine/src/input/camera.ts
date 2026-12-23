import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { createStore } from 'zustand/vanilla';
import type { PoseMessage, SpellPose } from '../config/contracts';
import type { Delegate, Request, Task } from './camera.worker';
// Inline, so that it inherits the page's Content-Security-Policy; see vite.config.ts.
import CameraWorker from './camera.worker?worker&inline';
import { FINGERS, JOINTS, PALM, readFingers } from './fingers';
import { createGestures, type Body, type Frame, type Hands } from './gestures';
import { createHandFeed } from './hands';

export interface CameraState {
  status: 'off' | 'loading' | 'on';
  error: string | null;
  tracking: boolean;
  pose: SpellPose;
}

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16]] as const;
const OFF: CameraState = { status: 'off', error: null, tracking: false, pose: 'IDLE' };

const reason = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'Allow the camera in your browser, then try again';
  if (name === 'NotFoundError') return 'No camera found';
  if (name === 'NotReadableError') return 'Another app is using the camera';
  return 'The camera could not start. Try again';
};

const absolute = (url: string) => new URL(url, document.baseURI).href;

/** One model in its own worker. It takes one request at a time, so a slow computer skips frames instead of falling behind. */
function createDetector<T>(task: Task, delegate: Delegate) {
  const worker = new CameraWorker();
  let waiting: { resolve(result: T): void; reject(error: unknown): void } | null = null;
  const settle = () => {
    const current = waiting;
    waiting = null;
    return current;
  };
  worker.onmessage = ({ data }: MessageEvent<{ result: T } | { error: string }>) => {
    if ('error' in data) settle()?.reject(data.error);
    else settle()?.resolve(data.result);
  };
  worker.onerror = (event) => settle()?.reject(event.message);
  const ask = (request: Request, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
  return {
    /** True while loading too. */
    get busy() {
      return waiting !== null;
    },
    load: () => new Promise<T>((resolve, reject) => {
      waiting = { resolve, reject };
      ask({ task, delegate, files: { wasmLoaderPath: absolute(loaderUrl), wasmBinaryPath: absolute(wasmUrl) } });
    }),
    detect: (video: HTMLVideoElement, t: number) => new Promise<T>((resolve, reject) => {
      waiting = { resolve, reject };
      createImageBitmap(video).then((image) => ask({ image, t }, [image])).catch((error) => settle()?.reject(error));
    }),
    dispose: () => worker.terminate(),
  };
}

/**
 * Reads gestures from the camera in this page. Frames stay in the page. `feed` gets every frame read, and null when the camera stops.
 * The body model runs on the CPU: on the GPU it takes long to compile and competes with the game's drawing.
 */
export function createCamera(feed: (message: PoseMessage | null, frame?: Frame) => void, bodyOn: Delegate = 'CPU') {
  const store = createStore<CameraState>(() => OFF);
  let canvas: HTMLCanvasElement | null = null;
  let session: { stop(error?: string | null): void } | null = null;
  // Kept when the camera closes, so that opening it again is immediate.
  let models: { body: ReturnType<typeof createDetector<Body>>; hands: ReturnType<typeof createDetector<Hands>> } | null = null;

  function fail(error: unknown) {
    console.warn('Camera stopped.', error);
    models?.body.dispose();
    models?.hands.dispose();
    models = null;
    session?.stop(reason(error));
  }

  function loadModels() {
    if (models) return models;
    const loading = { body: createDetector<Body>('body', bodyOn), hands: createDetector<Hands>('hands', 'CPU') };
    models = loading;
    void Promise.all([loading.body.load(), loading.hands.load()]).catch((error) => {
      if (models === loading) fail(error);
    });
    return loading;
  }

  function draw(video: HTMLVideoElement, bones: Body['image'], hands: Hands, charge: number) {
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const { width, height } = canvas;
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    g.setTransform(-1, 0, 0, 1, width, 0); // mirrored
    g.translate((width - video.videoWidth * scale) / 2, (height - video.videoHeight * scale) / 2);
    g.drawImage(video, 0, 0, video.videoWidth * scale, video.videoHeight * scale);
    const unit = video.videoHeight * scale;
    g.lineWidth = 4;
    if (bones) {
      g.strokeStyle = '#FFD978';
      g.beginPath();
      for (const [a, b] of BONES) {
        g.moveTo(bones[a][0] * unit, bones[a][1] * unit);
        g.lineTo(bones[b][0] * unit, bones[b][1] * unit);
      }
      g.stroke();
    }
    for (const { image, points } of hands) {
      const state = readFingers(points);
      const line = (ids: readonly number[]) => {
        g.beginPath();
        for (const i of ids) g.lineTo(image[i][0] * unit, image[i][1] * unit);
      };
      g.lineWidth = 2;
      g.strokeStyle = '#F8F5EE';
      line(PALM);
      g.closePath();
      g.stroke();
      // Straight fingers are thick and green, bent ones thin and orange.
      for (const finger of FINGERS) {
        g.lineWidth = state?.[finger] ? 5 : 2;
        g.strokeStyle = g.fillStyle = state?.[finger] ? '#78E6A0' : '#FF9A5C';
        line(JOINTS[finger]);
        g.stroke();
        for (const i of JOINTS[finger]) {
          g.beginPath();
          g.arc(image[i][0] * unit, image[i][1] * unit, 3, 0, Math.PI * 2);
          g.fill();
        }
      }
      if (state?.pinch) {
        g.lineWidth = 3;
        g.strokeStyle = '#6EC8FF';
        g.beginPath();
        g.arc(((image[4][0] + image[8][0]) / 2) * unit, ((image[4][1] + image[8][1]) / 2) * unit, 12, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#78E6A0';
    g.fillRect(0, height - 8, width * charge, 8);
  }

  function start() {
    let stream: MediaStream | undefined;
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    const self = {
      stop(error: string | null = null) {
        if (session !== self) return;
        session = null;
        stream?.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
        feed(null);
        store.setState({ ...OFF, error });
      },
    };
    session = self;
    store.setState({ ...OFF, status: 'loading' });
    const failed = (error: unknown) => {
      if (session === self) fail(error);
    };

    const { body, hands } = loadModels();
    const gestures = createGestures();
    const handFeed = createHandFeed();
    let bones: Body['image'] = null;
    let shownHands: Hands = [];
    let charge = 0;

    const readBody = async (t: number) => {
      const { pose, image } = await body.detect(video, t);
      if (session !== self) return;
      const joined = handFeed.take(pose);
      const frame: Frame = { t, pose, image, ...joined };
      const message = gestures(frame);
      const { tracking, spell_pose } = message;
      bones = tracking ? image : null;
      shownHands = joined.hands;
      charge = message.charge;
      feed(message, frame);
      const shown = store.getState();
      // Still loading until the first result: it can take seconds, because it prepares the model.
      if (shown.status !== 'on' || shown.tracking !== tracking || shown.pose !== spell_pose) {
        store.setState({ status: 'on', tracking, pose: spell_pose });
      }
    };
    const readHands = async (t: number) => {
      const found = await hands.detect(video, t);
      if (session === self) handFeed.put(found);
    };
    // The picture follows the camera, however long the models take.
    const onFrame = () => {
      if (session !== self) return;
      video.requestVideoFrameCallback(onFrame);
      const t = performance.now();
      if (!body.busy) void readBody(t).catch(failed);
      if (!hands.busy && handFeed.due(t)) void readHands(t).catch(failed);
      draw(video, bones, shownHands, charge);
    };

    void (async () => {
      const opened = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: 30 } });
      if (session !== self) return opened.getTracks().forEach((track) => track.stop());
      stream = opened;
      stream.getVideoTracks()[0].onended = () => self.stop('The camera was disconnected');
      video.srcObject = stream;
      video.requestVideoFrameCallback(onFrame);
      await video.play();
    })().catch(failed);
  }

  return {
    store,
    toggle() {
      if (session) session.stop();
      else start();
    },
    /** The canvas that shows the camera. */
    attach(target: HTMLCanvasElement | null) {
      canvas = target;
    },
  };
}

export type Camera = ReturnType<typeof createCamera>;
