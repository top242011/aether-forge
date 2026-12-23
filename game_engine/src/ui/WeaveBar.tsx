import { useStore, type StoreApi } from 'zustand';
import { ELEMENTS, type ElementId } from '../config/elements';
import { ROOT_ELEMENT, ROOT_KNOT, type WeaveState } from '../input/weaveTypes';
import { ELEMENT_NAMES, ElementIcon, MODIFIER_NAMES } from './labels';
import { RootIcon } from './rootShapes';
import './weave.css';

const KNOT_SLOTS = [0, 1, 2];

function ElementSlot({ element, forming }: { element: ElementId | null; forming: WeaveState['forming']['left'] }) {
  if (forming) {
    const meaning = ROOT_ELEMENT[forming];
    const name = meaning ? ELEMENT_NAMES[meaning] : 'No element';
    return (
      <li key="forming" className="glass weave-slot weave-forming" aria-label={`Left hand forming: ${name}`}>
        <span className="weave-icon"><RootIcon root={forming} mirrored /></span>
        <span className="weave-name">{name}</span>
      </li>
    );
  }
  if (!element) {
    return <li key="empty" className="glass weave-slot weave-empty"><span className="weave-name">Element</span></li>;
  }
  const { core, edge, circle } = ELEMENTS[element];
  return (
    // Keyed by element, so a newly chosen one pops.
    <li key={element} className="weave-slot weave-solid" style={{ background: edge, borderColor: circle, color: core }}
      aria-label={`Element: ${ELEMENT_NAMES[element]}`}>
      <span className="weave-icon"><ElementIcon element={element} /></span>
      <span className="weave-name">{ELEMENT_NAMES[element]}</span>
    </li>
  );
}

/** The sentence being woven: the element, then up to three knots. Show it while the camera is on. */
export function WeaveBar({ weave }: { weave: StoreApi<WeaveState> }) {
  const { forming, element, knots, refused } = useStore(weave);
  return (
    <section aria-label="Weave" className="weave">
      <ul className="weave-row">
        <ElementSlot element={element} forming={forming.left} />
        <li className="weave-divider" aria-hidden="true" />
        {KNOT_SLOTS.map((i) => {
          const knot = knots[i];
          if (knot) {
            return (
              <li key={`${i}-${knot}`} className="weave-slot weave-knot" aria-label={`Knot: ${MODIFIER_NAMES[knot]}`}>
                <span className="weave-name">{MODIFIER_NAMES[knot]}</span>
              </li>
            );
          }
          // Only the next free slot shows what the right hand is doing.
          if (i === knots.length && refused) {
            return (
              <li key="refused" role="alert" className="glass weave-slot weave-refused">
                <span className="weave-name">{MODIFIER_NAMES[refused]}</span>
                <span className="weave-note">Not owned</span>
              </li>
            );
          }
          if (i === knots.length && forming.right) {
            const name = MODIFIER_NAMES[ROOT_KNOT[forming.right]];
            return (
              <li key="forming" className="glass weave-slot weave-forming" aria-label={`Right hand forming: ${name}`}>
                <span className="weave-icon"><RootIcon root={forming.right} /></span>
                <span className="weave-name">{name}</span>
              </li>
            );
          }
          return (
            <li key={i} className="glass weave-slot weave-empty"><span className="weave-name">Knot {i + 1}</span></li>
          );
        })}
      </ul>
    </section>
  );
}
