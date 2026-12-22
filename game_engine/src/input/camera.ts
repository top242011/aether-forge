import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { createStore } from 'zustand/vanilla';
import type { PoseMessage, SpellPose } from '../config/contracts';
// Inline, so that it inherits the page's Content-Security-Policy; see vite.config.ts.
import CameraWorker from './camera.worker?worker&inline';

type Point = readonly [number, number];
type Reply =
  | { ready: true }
  | { error: string }
  | { image: Point[] | null; hands: Point[]; message: PoseMessage };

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

/** Reads gestures from the camera in this page. Frames stay in the page. `feed` gets null when the camera stops. */
export function createCamera(feed: (message: PoseMessage | null) => void) {
  const store = createStore<CameraState>(() => OFF);
  let canvas: HTMLCanvasElement | null = null;
  let session: { stop(): void } | null = null;

  function draw(video: HTMLVideoElement, { image, hands, message }: Extract<Reply, { message: unknown }>) {
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const { width, height } = canvas;
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    g.setTransform(-1, 0, 0, 1, width, 0); // mirrored
    g.translate((width - video.videoWidth * scale) / 2, (height - video.videoHeight * scale) / 2);
    g.drawImage(video, 0, 0, video.videoWidth * scale, video.videoHeight * scale);
    const unit = video.videoHeight * scale;
    const dot = ([x, y]: Point, radius: number) => {
      g.beginPath();
      g.arc(x * unit, y * unit, radius, 0, Math.PI * 2);
    };
    g.lineWidth = 4;
    if (image && message.tracking) {
      g.strokeStyle = '#FFD978';
      g.beginPath();
      for (const [a, b] of BONES) {
        g.moveTo(image[a][0] * unit, image[a][1] * unit);
        g.lineTo(image[b][0] * unit, image[b][1] * unit);
      }
      g.stroke();
    }
    g.strokeStyle = '#78E6A0';
    for (const hand of hands) {
      dot(hand, 12);
      g.stroke();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#78E6A0';
    g.fillRect(0, height - 8, width * message.charge, 8);
  }

  function start() {
    let stream: MediaStream | undefined;
    let worker: Worker | undefined;
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    const self = {
      stop(error: string | null = null) {
        if (session !== self) return;
        session = null;
        worker?.terminate();
        stream?.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
        feed(null);
        store.setState({ ...OFF, error });
      },
    };
    session = self;
    store.setState({ ...OFF, status: 'loading' });
    const fail = (error: unknown) => {
      if (session !== self) return;
      console.warn('Camera stopped.', error);
      self.stop(reason(error));
    };

    const send = async () => {
      if (session !== self) return;
      const image = await createImageBitmap(video);
      worker!.postMessage({ image, t: performance.now() }, [image]);
    };
    // One frame at a time, so a slow computer skips frames instead of falling behind.
    const next = () => void video.requestVideoFrameCallback(() => void send().catch(fail));
    const receive = ({ data }: MessageEvent<Reply>) => {
      if (session !== self) return;
      if ('error' in data) return fail(data.error);
      if ('message' in data) {
        const { tracking, spell_pose: pose } = data.message;
        feed(data.message);
        draw(video, data);
        const shown = store.getState();
        // Still loading until the first frame: it takes seconds, because it compiles the models.
        if (shown.status !== 'on' || shown.tracking !== tracking || shown.pose !== pose) {
          store.setState({ status: 'on', tracking, pose });
        }
      }
      next();
    };

    void (async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: 30 } });
      if (session !== self) return stream.getTracks().forEach((track) => track.stop());
      stream.getVideoTracks()[0].onended = () => self.stop('The camera was disconnected');
      video.srcObject = stream;
      await video.play();
      if (session !== self) return;
      worker = new CameraWorker();
      worker.onmessage = receive;
      worker.onerror = fail;
      const absolute = (url: string) => new URL(url, document.baseURI).href;
      worker.postMessage({ files: { wasmLoaderPath: absolute(loaderUrl), wasmBinaryPath: absolute(wasmUrl) } });
    })().catch(fail);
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
