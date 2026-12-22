import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useStore } from 'zustand';
import {
  DELIVERIES, MODIFIERS, type DeliveryId, type ModifierId, type SpellInfo, type SpellSpec,
} from '../config/contracts';
import { ELEMENTS, type ElementId } from '../config/elements';
import { addModifier, placeModifier, remaining, removeModifier, swapSlots, type Slots } from '../store/forge';
import type { HudStore } from '../store/store';
import { DELIVERY_NAMES, ELEMENT_NAMES, ElementIcon, MODIFIER_NAMES } from './labels';
import { drawMagicCircle } from './magicCircle';

const ELEMENT_IDS = Object.keys(ELEMENTS) as ElementId[];
const DRAG_DISTANCE = 6;

export interface ForgeActions {
  describe(spec: SpellSpec): SpellInfo;
  testFire(): void;
  setElement(element: ElementId): void;
  setDelivery(delivery: DeliveryId): void;
  setSlots(slots: Slots): void;
  close(): void;
}

/** Position of item `i` on a ring, `radius` in percent of the circle's width. */
function onRing(i: number, count: number, radius: number, offset = 0) {
  const a = (i / count) * Math.PI * 2 + offset;
  return { left: `${50 + radius * Math.sin(a)}%`, top: `${50 - radius * Math.cos(a)}%` };
}

function Circle({ spec }: { spec: SpellSpec }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    const draw = (now: number) => {
      drawMagicCircle(canvas.current!, spec, still ? 0 : now / 1000);
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [spec]);
  return <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden="true" />;
}

function Dialog({ store, actions }: { store: HudStore; actions: ForgeActions }) {
  const element = useStore(store, (s) => s.element);
  const delivery = useStore(store, (s) => s.delivery);
  const slots = useStore(store, (s) => s.slots);
  const owned = useStore(store, (s) => s.owned);
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<ModifierId | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const cancelDrag = useRef<() => void>(() => {});
  const spec: SpellSpec = { element, delivery, modifiers: slots };
  const info = actions.describe(spec);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current!.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.code === 'Escape') actions.close();
    };
    addEventListener('keydown', escape);
    return () => {
      removeEventListener('keydown', escape);
      cancelDrag.current();
      before?.focus();
    };
  }, [actions]);

  // Arrows move within a ring (left, right) and between rings (up, down). Shift+Tab steps back a ring.
  const navigate = (e: KeyboardEvent) => {
    const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
    const across = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!back && !across && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const groups = [...dialog.current!.querySelectorAll<HTMLElement>('[data-group]')];
    const current = groups.findIndex((group) => group.contains(document.activeElement));
    const buttons = (group: HTMLElement) => [...group.querySelectorAll<HTMLElement>('button')];
    const wrap = <T,>(list: T[], i: number) => list[(i + list.length) % list.length];
    if (across && current >= 0) {
      const list = buttons(groups[current]);
      wrap(list, list.indexOf(document.activeElement as HTMLElement) + across).focus();
    } else {
      const next = wrap(groups, current < 0 ? 0 : current + (back ? -1 : 1));
      (next.querySelector<HTMLElement>('[aria-pressed="true"]') ?? buttons(next)[0]).focus();
    }
  };

  const startDrag = (e: PointerEvent, id: ModifierId, from: number | null) => {
    dragged.current = false;
    if (e.button !== 0) return;
    const { clientX, clientY, pointerId } = e;
    const abort = new AbortController();
    const { signal } = abort;
    const stop = () => {
      abort.abort();
      setDragging(null);
    };
    cancelDrag.current = stop;
    const follow = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      if (!dragged.current && Math.hypot(event.clientX - clientX, event.clientY - clientY) < DRAG_DISTANCE) return;
      dragged.current = true;
      setDragging(id);
      ghost.current!.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
    };
    addEventListener('pointermove', follow, { signal });
    addEventListener('pointercancel', stop, { signal });
    addEventListener('pointerup', (event) => {
      if (event.pointerId !== pointerId) return;
      stop();
      if (!dragged.current) return;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-slot]');
      const current = store.getState();
      if (target) {
        const to = Number(target.dataset.slot);
        actions.setSlots(from === null
          ? placeModifier(current.slots, to, id, current.owned)
          : swapSlots(current.slots, from, to));
      } else if (from !== null) {
        actions.setSlots(removeModifier(current.slots, from));
      }
      setSelected(null);
    }, { signal });
  };
  // A finished drag must not also count as a click. Keyboard clicks have detail 0.
  const wasDrag = (e: MouseEvent) => dragged.current && e.detail > 0;

  const clickSlot = (e: MouseEvent, i: number) => {
    if (wasDrag(e)) return;
    if (selected === i && slots[i]) actions.setSlots(removeModifier(slots, i));
    else if (selected !== null && selected !== i && (slots[selected] || slots[i])) {
      actions.setSlots(swapSlots(slots, selected, i));
    } else {
      setSelected(selected === i ? null : i);
      return;
    }
    setSelected(null);
  };
  const clickModifier = (e: MouseEvent, id: ModifierId) => {
    if (wasDrag(e)) return;
    actions.setSlots(selected === null ? addModifier(slots, id, owned) : placeModifier(slots, selected, id, owned));
    setSelected(null);
  };

  return (
    <div ref={dialog} className="scrim pointer-events-auto fixed inset-0 z-10 flex items-center justify-center gap-4"
      role="dialog" aria-modal="true" aria-label="Spell Forge" onKeyDown={navigate}
      // Keeps focus on a button when the backdrop is clicked.
      onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
      <section aria-label="Modifiers" className="glass w-44 rounded-2xl p-3">
        <h2 className="title mb-2 text-center text-sm">Modifiers</h2>
        <div data-group className="grid gap-1.5">
          {MODIFIERS.map((id) => {
            const left = remaining(slots, owned, id);
            return (
              <button key={id} type="button" className="pill pill-count touch-none"
                aria-disabled={left <= 0}
                aria-label={owned[id] ? `${MODIFIER_NAMES[id]}, ${left} left` : `${MODIFIER_NAMES[id]}, not owned`}
                onPointerDown={(e) => { if (left > 0) startDrag(e, id, null); else dragged.current = false; }}
                onClick={(e) => clickModifier(e, id)}>
                <span>{MODIFIER_NAMES[id]}</span>
                <span className="num">{owned[id] ? left : ''}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="forge relative shrink-0">
        <Circle spec={spec} />
        <div data-group role="group" aria-label="Element">
          {ELEMENT_IDS.map((id, i) => (
            <button key={id} type="button" className="element icon" title={ELEMENT_NAMES[id]}
              aria-label={ELEMENT_NAMES[id]} aria-pressed={id === element} onClick={() => actions.setElement(id)}
              style={{
                ...onRing(i, ELEMENT_IDS.length, 18.5),
                background: ELEMENTS[id].edge, color: ELEMENTS[id].core, borderColor: ELEMENTS[id].circle,
              }}>
              <ElementIcon element={id} />
            </button>
          ))}
        </div>
        <div data-group role="group" aria-label="Delivery">
          {DELIVERIES.map((id, i) => (
            <button key={id} type="button" className="pill delivery" aria-pressed={id === delivery}
              style={onRing(i, DELIVERIES.length, 32)} onClick={() => actions.setDelivery(id)}>
              {DELIVERY_NAMES[id]}
            </button>
          ))}
        </div>
        <div data-group role="group" aria-label="Modifier slots">
          {slots.map((id, i) => (
            <button key={i} type="button" data-slot={i} className={`slot touch-none ${id ? 'slot-full' : ''}`}
              style={onRing(i, 3, 41.5, Math.PI / 3)} aria-pressed={selected === i}
              aria-label={`Slot ${i + 1}: ${id ? MODIFIER_NAMES[id] : 'empty'}`}
              onPointerDown={(e) => { if (id) startDrag(e, id, i); else dragged.current = false; }}
              onClick={(e) => clickSlot(e, i)}
              onKeyDown={(e) => {
                if (e.key !== 'Delete' && e.key !== 'Backspace') return;
                actions.setSlots(removeModifier(slots, i));
                setSelected(null);
              }}>
              {id ? MODIFIER_NAMES[id] : '+'}
              {id && selected === i && <span className="remove" aria-hidden="true">×</span>}
            </button>
          ))}
        </div>
      </div>

      <section aria-label="Spell" className="glass grid w-52 gap-3 rounded-2xl p-4">
        <div aria-live="polite" className="grid gap-3">
          <h2 className="title text-center text-lg leading-tight">{info.name}</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1">
            <dt className="place">Damage</dt><dd className="num text-right">{info.damage}</dd>
            <dt className="place">Mana</dt><dd className="num text-right">{info.manaCost}</dd>
          </dl>
          {info.reactionHints.length > 0 && (
            <ul className="hairline grid gap-1 border-t pt-2">
              {info.reactionHints.map((hint) => <li key={hint} className="place">{hint}</li>)}
            </ul>
          )}
        </div>
        <div data-group className="grid gap-2">
          <button type="button" className="pill primary" onClick={actions.testFire}>Test Fire</button>
          <button type="button" className="pill" onClick={actions.close}>Close</button>
        </div>
      </section>

      <div ref={ghost} className={`ghost slot slot-full ${dragging ? '' : 'hidden'}`} aria-hidden="true">
        {dragging && MODIFIER_NAMES[dragging]}
      </div>
    </div>
  );
}

export function SpellForgeModal({ store, actions }: { store: HudStore; actions: ForgeActions }) {
  const open = useStore(store, (s) => s.forgeOpen);
  return open ? <Dialog store={store} actions={actions} /> : null;
}
