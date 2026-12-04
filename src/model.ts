export type Kind = 'lining' | 'partition' | 'ceiling';
export type Support = 'concrete' | 'solidBrick' | 'hollow' | 'wood' | 'unknown';
export type Hanger = 'auto' | 'nonius' | 'direct';
export type Fixing = 'anchor' | 'gun';
export interface Mount { support: Support; fixing: Fixing }
export interface OpeningInput { type: 'door' | 'window'; x: string; bottom: string; width: string; height: string; weight: string; returns: boolean }
export interface Input {
  id: string; name: string; kind: Kind; mode: 'measure' | 'area'; widthMode: 'length' | 'area';
  length: string; height: string; width: string; area: string; layers: number;
  board: number; guide: number; stud: number; ceilingStock: number; section: number; step: number;
  steel?: 0.6 | 0.7; boardType?: 'standard' | 'sapphire'; hanger?: Hanger; perimeter?: string;
  left: string; right: string; openings: OpeningInput[];
  mounts: Record<'floor' | 'top' | 'left' | 'right', Mount>;
  slab: Support; drop: string; extra: string; topLength: string; topMin: string; topMax: string;
}
export interface Settings { tapeRoll: string; screwPack: string; anchorPack: string; fittingPack: string }
export const defaultSettings: Settings = { tapeRoll: '30', screwPack: '100', anchorPack: '50', fittingPack: '1' };
export const kinds = { lining: 'Облицовка стены', partition: 'Перегородка', ceiling: 'Подвесной потолок' };
export function makeInput(kind: Kind, id = globalThis.crypto.randomUUID() as string): Input {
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
  const normalized = value.trim().replace(',', '.');
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized) ? Number(normalized) : NaN;
}
export const mm = (value: string) => Math.round(decimal(value) * 1000);
export const valid = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
export const format = (value: number, digits = 2) => value.toLocaleString('ru-RU', {maximumFractionDigits: digits});
