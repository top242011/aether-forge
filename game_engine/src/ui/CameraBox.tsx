import { useEffect, useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import type { SpellPose } from '../config/contracts';
import type { Camera } from '../input/camera';
import type { WeaveState } from '../input/weaveTypes';
import { RootGuide } from './RootGuide';
import { WeaveBar } from './WeaveBar';

const POSE_NAMES: Record<SpellPose, string> = {
  IDLE: 'Ready', BOW_DRAWING: 'Drawing bow', BOW_RELEASE: 'Arrow', ZOLTRAAK_BEAM: 'Beam',
  EARTH_SHATTER: 'Shatter', BARRIER_SHIELD: 'Barrier', LANCE_THRUST: 'Lance',
  ORB_THROW: 'Orb', RAIN_CALL: 'Rain', NOVA_BURST: 'Nova', MINE_PLANT: 'Mine',
};

export function CameraBox({ camera, weave }: { camera: Camera; weave: StoreApi<WeaveState> }) {
  const { status, error, tracking, pose } = useStore(camera.store);
  const [guide, setGuide] = useState(false);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.code === 'KeyH' && !e.repeat && !e.metaKey && !e.ctrlKey) setGuide((open) => !open);
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
  const label = status === 'loading' ? 'Loading' : tracking ? POSE_NAMES[pose] : 'Show both shoulders';
  return (
    <>
      {status !== 'off' && <WeaveBar weave={weave} />}
      <section aria-label="Camera" className="absolute top-4 left-4 grid w-56 grid-cols-1 justify-items-start gap-1.5">
        {status !== 'off' && (
          <div className="glass w-full overflow-hidden rounded-xl">
            <canvas ref={camera.attach} width={448} height={336} className="block aspect-4/3 w-full" role="img" aria-label="Camera view" />
            <p role="status" className={`title py-1 text-center text-sm ${tracking && pose !== 'IDLE' ? 'casting' : ''}`}>{label}</p>
          </div>
        )}
        <div className="flex w-max gap-1.5">
          <button type="button" className="glass camera pointer-events-auto rounded-full px-3 py-1 text-sm"
            onClick={(e) => {
              e.currentTarget.blur(); // or Space would press it instead of jumping
              camera.toggle();
            }}>
            <kbd>C</kbd> {status === 'off' ? 'Open camera' : 'Close camera'}
          </button>
          {status !== 'off' && (
            <button type="button" className="glass camera pointer-events-auto rounded-full px-3 py-1 text-sm" aria-expanded={guide}
              onClick={(e) => {
                e.currentTarget.blur();
                setGuide(!guide);
              }}>
              <kbd>H</kbd> Hand signs
            </button>
          )}
        </div>
        {status !== 'off' && guide && <RootGuide />}
        {error && <p role="alert" className="glass rounded-xl px-3 py-1.5 text-sm">{error}</p>}
      </section>
    </>
  );
}
