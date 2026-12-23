import { DELIVERIES, type DeliveryId } from '../config/contracts';
import { ROOTS, ROOT_ELEMENT, ROOT_KNOT } from '../input/weaveTypes';
import { ELEMENTS } from '../config/elements';
import { DELIVERY_NAMES, ELEMENT_NAMES, ElementIcon, MODIFIER_NAMES } from './labels';
import { ROOT_NAMES, RootIcon } from './rootShapes';
import './weave.css';

const RELEASES: Record<DeliveryId, string> = {
  ARROW: 'Draw a bow, let go',
  BEAM: 'Push right palm ahead',
  SHATTER: 'Both hands up, slam down',
  BARRIER: 'Palms ahead, close together',
  LANCE: 'Punch right fist ahead',
  ORB: 'Throw overhand',
  RAIN: 'Hold right arm up',
  NOVA: 'Cross arms, fling wide',
  MINE: 'Hands up, then join low',
};

/** The eight roots and nine releases, for learning. The caller places and toggles it. */
export function RootGuide() {
  return (
    <section aria-label="Hand guide" className="glass guide rounded-xl">
      <table className="guide-roots">
        <thead>
          <tr className="title">
            <th><span className="sr-only">Shape</span></th>
            <th>Left</th>
            <th>Right</th>
          </tr>
        </thead>
        <tbody>
          {ROOTS.map((root) => {
            const element = ROOT_ELEMENT[root];
            return (
              <tr key={root}>
                <td>
                  <span className="guide-hand" role="img" aria-label={ROOT_NAMES[root]} title={ROOT_NAMES[root]}>
                    <RootIcon root={root} />
                  </span>
                </td>
                <td>
                  {element ? (
                    <span className="flex items-center gap-1.5">
                      <span className="icon size-4 shrink-0" style={{ color: ELEMENTS[element].circle }}>
                        <ElementIcon element={element} />
                      </span>
                      {ELEMENT_NAMES[element]}
                    </span>
                  ) : '–'}
                </td>
                <td>{MODIFIER_NAMES[ROOT_KNOT[root]]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div>
        <h2 className="title guide-heading">Release</h2>
        <dl className="guide-releases">
        {DELIVERIES.map((id) => (
          <div key={id} className="contents">
            <dt className="title">{DELIVERY_NAMES[id]}</dt>
            <dd>{RELEASES[id]}</dd>
          </div>
        ))}
        </dl>
      </div>
    </section>
  );
}
