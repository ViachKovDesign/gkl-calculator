export const kindValues = ['lining', 'partition', 'ceiling'] as const;
export const modeValues = ['measure', 'area'] as const;
export const widthModeValues = ['length', 'area'] as const;
export const supportValues = ['concrete', 'solidBrick', 'hollow', 'wood', 'unknown'] as const;
export const hangerValues = ['auto', 'nonius', 'direct'] as const;
export const fixingValues = ['anchor', 'gun'] as const;
export const edgeValues = ['wall', 'free'] as const;
export const openingTypeValues = ['door', 'window'] as const;
export const mountKeys = ['floor', 'top', 'left', 'right'] as const;
export const layerValues = [1, 2] as const;
export const boardValues = [2000, 2500, 2700, 3000] as const;
export const profileLengthValues = [2000, 2500, 3000, 4000] as const;
export const studLengthValues = [2000, 2500, 3000, 3500, 4000] as const;
export const sectionValues = [50, 75, 100] as const;
export const stepValues = [300, 400, 600] as const;
export const steelValues = [0.6, 0.7] as const;
export const boardTypeValues = ['standard', 'sapphire'] as const;
export const settingKeys = ['tapeRoll', 'screwPack', 'anchorPack', 'fittingPack'] as const;

export type Kind = (typeof kindValues)[number];
export type Support = (typeof supportValues)[number];
export type Hanger = (typeof hangerValues)[number];
export type Fixing = (typeof fixingValues)[number];
export type Edge = (typeof edgeValues)[number];
export type OpeningType = (typeof openingTypeValues)[number];
export type MountKey = (typeof mountKeys)[number];
export interface Mount { support: Support; fixing: Fixing }
export interface OpeningInput { type: OpeningType; x: string; bottom: string; width: string; height: string; weight: string; returns: boolean }
export interface Input {
  id: string; name: string; kind: Kind; mode: (typeof modeValues)[number]; widthMode: (typeof widthModeValues)[number];
  length: string; height: string; width: string; area: string; layers: number;
  board: number; guide: number; stud: number; ceilingStock: number; section: number; step: number;
  steel?: (typeof steelValues)[number]; boardType?: (typeof boardTypeValues)[number]; hanger?: Hanger; perimeter?: string;
  left: Edge | string; right: Edge | string; openings: OpeningInput[];
  mounts: Record<MountKey, Mount>;
  slab: Support; drop: string; extra: string; topLength: string; topMin: string; topMax: string;
}
export interface Settings { tapeRoll: string; screwPack: string; anchorPack: string; fittingPack: string }
export const defaultSettings: Settings = { tapeRoll: '30', screwPack: '100', anchorPack: '50', fittingPack: '1' };
export const kinds: Record<Kind, string> = { lining: 'Облицовка стены', partition: 'Перегородка', ceiling: 'Подвесной потолок' };
export function isOneOf<const T extends readonly unknown[]>(value: unknown, allowed: T): value is T[number] {
  return (allowed as readonly unknown[]).includes(value);
}
export function makeId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
export function makeInput(kind: Kind, id = makeId()): Input {
  const mount: Mount = { support: 'concrete', fixing: 'anchor' };
  return { id, name: kinds[kind], kind, mode: 'measure', widthMode: 'length',
    length: kind === 'ceiling' ? '4' : '4,8', height: '2,5', width: '3', area: '12',
    layers: 1, board: 2500, guide: 3000, stud: 3000, ceilingStock: 3000,
    section: 75, step: 600, left: 'wall', right: 'wall', openings: [],
    mounts: { floor: {...mount}, top: {...mount}, left: {...mount}, right: {...mount} },
    steel:0.6, boardType:'standard', hanger:'auto', perimeter:'',
    slab: 'concrete', drop: '470', extra: '0', topLength: '', topMin: '', topMax: '' };
}
export const system = (input: Input) => input.kind === 'ceiling'
  ? (input.layers === 2 ? 'П 112.2' : 'П 112.1')
  : input.kind === 'partition' ? (input.layers === 2 ? 'С 112' : 'С 111')
  : input.layers === 2 ? 'С 626' : 'С 625';
export function decimal(value: string) {
  if (typeof value !== 'string') return NaN;
  const normalized = value.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized) ? Number(normalized) : NaN;
}
export const mm = (value: string) => Math.round(decimal(value) * 1000);
export const valid = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
export const format = (value: number, digits = 2) => value.toLocaleString('ru-RU', {maximumFractionDigits: digits});
