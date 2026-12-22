import type { Ref } from 'react';
import { useStore } from 'zustand';
import { ELEMENTS, type ElementId } from '../config/elements';
import { ratio, type HudStore } from '../store/store';
import { BIOME_NAMES, DELIVERY_NAMES, ELEMENT_NAMES, ElementIcon, MODIFIER_NAMES } from './labels';

const ELEMENT_IDS = Object.keys(ELEMENTS) as ElementId[];

function Bar({ label, value, max, color, thin }: {
  label: string; value: number; max: number; color: string; thin?: boolean;
}) {
  return (
    <div className={`bar ${thin ? 'bar-thin' : ''}`} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max, Math.max(0, value))}>
      <div style={{ transform: `scaleX(${ratio(value, max)})`, background: color }} />
    </div>
  );
}

function Vitals({ store }: { store: HudStore }) {
  const hp = useStore(store, (s) => s.hp);
  const maxHp = useStore(store, (s) => s.maxHp);
  const mana = useStore(store, (s) => s.mana);
  const maxMana = useStore(store, (s) => s.maxMana);
  const level = useStore(store, (s) => s.level);
  const xp = useStore(store, (s) => s.xp);
  const xpToNext = useStore(store, (s) => s.xpToNext);
  return (
    <section aria-label="Vitals" className="glass absolute bottom-4 left-4 grid w-68 gap-1.5 rounded-xl px-3 py-2.5">
      <div className="flex items-baseline justify-between">
        <span className="title text-sm">Level {level}</span>
        <span className="num text-xs">{xp} / {xpToNext} XP</span>
      </div>
      <Bar thin label="Experience" value={xp} max={xpToNext} color="#E6D5B8" />
      {([['HP', hp, maxHp, '#E8665A'], ['MP', mana, maxMana, '#4FA8EA']] as const).map(([name, value, max, color]) => (
        <div key={name} className="grid grid-cols-[1.6rem_1fr_3.5rem] items-center gap-2">
          <span className="num text-xs">{name}</span>
          <Bar label={name === 'HP' ? 'Health' : 'Mana'} value={value} max={max} color={color} />
          <span className="num text-right text-xs">{Math.max(0, value)}</span>
        </div>
      ))}
    </section>
  );
}

function Boss({ store }: { store: HudStore }) {
  const boss = useStore(store, (s) => s.boss);
  if (!boss) return null;
  return (
    <section aria-label="Boss" className="glass absolute top-3 left-1/2 grid w-[28rem] -translate-x-1/2 gap-1.5 rounded-xl px-3 pt-1.5 pb-2.5">
      <h2 className="title flex items-center justify-center gap-2 text-lg">
        <span className="icon size-5" style={{ color: ELEMENTS[boss.element].circle }}>
          <ElementIcon element={boss.element} />
        </span>
        {boss.name}
      </h2>
      <Bar label={`${boss.name} health`} value={boss.hp} max={boss.maxHp} color="#E8665A" />
      <Bar thin label="Break" value={boss.break} max={boss.maxBreak} color="#FFD978" />
    </section>
  );
}

function Spell({ store }: { store: HudStore }) {
  const element = useStore(store, (s) => s.element);
  const delivery = useStore(store, (s) => s.delivery);
  const slots = useStore(store, (s) => s.slots);
  return (
    <section aria-label="Spell" className="absolute right-4 bottom-4 flex items-end gap-3">
      <div className="glass grid gap-1 rounded-xl p-2">
        <span className="title text-center text-sm">{DELIVERY_NAMES[delivery]}</span>
        <ul className="flex gap-1">
          {slots.map((id, i) => (
            <li key={i} className={`chip ${id ? '' : 'chip-empty'}`} aria-label={id ? undefined : 'Empty slot'}>
              {id ? MODIFIER_NAMES[id] : ''}
            </li>
          ))}
        </ul>
      </div>
      <ul className="glass relative size-32 rounded-full" aria-label={`Element: ${ELEMENT_NAMES[element]}`}>
        {ELEMENT_IDS.map((id, i) => {
          const angle = (i / ELEMENT_IDS.length) * Math.PI * 2;
          return (
            <li key={id} className={`orb icon ${id === element ? 'orb-on' : ''}`} aria-hidden="true"
              style={{
                left: `${50 + 36 * Math.sin(angle)}%`, top: `${50 - 36 * Math.cos(angle)}%`,
                background: ELEMENTS[id].edge, color: ELEMENTS[id].core, borderColor: ELEMENTS[id].circle,
              }}>
              <ElementIcon element={id} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function HudOverlay({ store, minimap }: { store: HudStore; minimap: Ref<HTMLCanvasElement> }) {
  const biome = useStore(store, (s) => s.biome);
  const cam = useStore(store, (s) => s.cam);
  const forgeOpen = useStore(store, (s) => s.forgeOpen);
  return (
    <div className={forgeOpen ? 'invisible' : ''}>
      <Vitals store={store} />
      <Boss store={store} />
      <section aria-label="Map" className="absolute top-4 right-4 grid w-36 justify-items-center gap-1">
        <canvas ref={minimap} className="size-36 rounded-full shadow-[0_2px_14px_rgba(24,30,44,0.45)]" role="img" aria-label="Minimap" />
        <span className="glass place rounded-full px-3">{BIOME_NAMES[biome]}</span>
        <span className="glass num rounded-full px-2 text-[0.7rem]">{cam ? 'CAM ON' : 'MOUSE'}</span>
      </section>
      <Spell store={store} />
    </div>
  );
}
