import type { BiomeId, DeliveryId, ModifierId } from '../config/contracts';
import type { ElementId } from '../config/elements';

export const BIOME_NAMES: Record<BiomeId, string> = {
  sunlit_meadow: 'Sunlit Meadow', ancient_ruins: 'Ancient Ruins', frost_plains: 'Frost Plains',
};
export const DELIVERY_NAMES: Record<DeliveryId, string> = {
  ARROW: 'Arrow', BEAM: 'Beam', SHATTER: 'Shatter', BARRIER: 'Barrier', ORB: 'Orb',
  LANCE: 'Lance', NOVA: 'Nova', RAIN: 'Rain', MINE: 'Mine',
};
export const MODIFIER_NAMES: Record<ModifierId, string> = {
  SPLIT_3: 'Split', BOUNCE_2: 'Bounce', PIERCE_ARMOR: 'Pierce', DELAY_NOVA: 'Delay',
  HOMING_ARC: 'Homing', GRAVITY_VORTEX: 'Vortex', CHAIN_CATALYST: 'Chain', GIGANTIFY: 'Gigantify',
};
export const ELEMENT_NAMES: Record<ElementId, string> = {
  earth: 'Earth', water: 'Water', wind: 'Wind', fire: 'Fire', ice: 'Ice', lightning: 'Lightning', gravity: 'Gravity',
};

/** 24×24 line icons, so elements differ by shape and not only by colour. */
export const ELEMENT_PATHS: Record<ElementId, string> = {
  earth: 'M3 19 9 7l4 7 3-4 5 9Z',
  water: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11Z',
  wind: 'M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h6',
  fire: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 1-4 3-6 0 2 1 3 2 3 1-3 0-5 1-8Z',
  ice: 'M12 3v18M4 7.5l16 9M4 16.5l16-9M9 4l3 3 3-3M9 20l3-3 3 3',
  lightning: 'M13 2 5 14h6l-1 8 9-13h-6Z',
  gravity: 'M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2.5 12a9.5 4.5-30 1 0 19 0 9.5 4.5-30 1 0-19 0',
};

export function ElementIcon({ element }: { element: ElementId }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ELEMENT_PATHS[element]} />
    </svg>
  );
}
