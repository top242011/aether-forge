export const ELEMENTS = {
  earth: { core: '#FFF3D1', primary: '#B88655', edge: '#4F3828', circle: '#D9A05B' },
  water: { core: '#E6FFFF', primary: '#3BA3D0', edge: '#1B4965', circle: '#7CE8FF' },
  wind: { core: '#F2FFF8', primary: '#7ED6A8', edge: '#316B5A', circle: '#B2F7D4' },
  fire: { core: '#FFF7C2', primary: '#FF7A29', edge: '#9E2A2B', circle: '#FFB347' },
  ice: { core: '#F5FCFF', primary: '#80D8FF', edge: '#3B6E8C', circle: '#BFEFFF' },
  lightning: { core: '#FFFFF0', primary: '#B565FF', edge: '#3C1E6E', circle: '#E0AAFF' },
  gravity: { core: '#FFE5EC', primary: '#6D3B9E', edge: '#1E1633', circle: '#A663CC' },
} as const;

export type ElementId = keyof typeof ELEMENTS;
