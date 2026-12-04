export interface Rect { x: number; y: number; w: number; h: number }
export interface SheetPiece extends Rect {
  id: string; owner: string; face: number; layer: number; stock: number; across: boolean; material?: string;
  notches: Rect[];
}
export interface ProfilePiece { id: string; owner: string; material: string; stock: number; length: number }
export interface SheetPlacement { piece: SheetPiece; box: Rect; factory: string[] }
export interface SheetBin { number: number; stock: number; material?: string; cuts: SheetPlacement[]; free: Rect[] }
export interface ProfileBin { number: number; material: string; stock: number; cuts: ProfilePiece[]; free: number }

export function divide(total: number, max: number, offset = 0): number[] {
  const cuts = [0];
  if (offset > 0 && offset < total) cuts.push(offset);
  while (cuts.at(-1)! + max < total) cuts.push(cuts.at(-1)! + max);
  cuts.push(total);
  return cuts;
}
export function centered(total: number, step: number, edge: number): number[] {
  if (total <= 2 * edge) return [total / 2];
  const span = total - 2 * edge;
  const count = Math.ceil(span / step);
  return Array.from({length: count + 1}, (_, index) => edge + Math.round(index * span / count));
}
export function intersect(a: Rect, b: Rect): Rect | undefined {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? {x,y,w,h} : undefined;
}

export function packProfiles(pieces: ProfilePiece[]) {
  const bins: ProfileBin[] = [];
  const ordered = [...pieces].sort((a,b) => b.length - a.length);
  for (const piece of ordered) {
    if (piece.length > piece.stock || piece.length <= 0) throw new RangeError(piece.id);
    let best: ProfileBin | undefined;
    for (const bin of bins) {
      if (bin.stock !== piece.stock || bin.material !== piece.material || bin.free < piece.length) continue;
      if (!best || bin.free < best.free) best = bin;
    }
    if (!best) {
      best = {number: bins.length + 1, material: piece.material, stock: piece.stock, cuts: [], free: piece.stock};
      bins.push(best);
    }
    best.cuts.push(piece);
    best.free -= piece.length;
  }
  return bins;
}

export function packSheets(pieces: SheetPiece[]) {
  const bins: SheetBin[] = [];
  const ordered = [...pieces].sort((a,b) => b.w * b.h - a.w * a.h);
  for (const piece of ordered) {
    const width = piece.across ? piece.h : piece.w;
    const height = piece.across ? piece.w : piece.h;
    if (width > 1200 || height > piece.stock) throw new RangeError(piece.id);
    let best: { bin: SheetBin; free: Rect; waste: number } | undefined;
    for (const bin of bins) {
      if (bin.stock !== piece.stock || bin.material !== piece.material) continue;
      for (const free of bin.free) {
        if (free.w < width || free.h < height) continue;
        const waste = free.w * free.h - width * height;
        if (!best || waste < best.waste) best = {bin, free, waste};
      }
    }
    if (!best) {
      const free = {x:0,y:0,w:1200,h:piece.stock};
      const bin = {number: bins.length + 1, stock: piece.stock, material:piece.material, cuts: [], free: [free]};
      bins.push(bin);
      best = {bin, free, waste: 0};
    }
    const {bin, free} = best;
    const box = {x: free.x, y: free.y, w: width, h: height};
    const factory = [box.x === 0 ? 'левая' : '', box.x + width === 1200 ? 'правая' : ''].filter(Boolean);
    bin.cuts.push({piece, box, factory});
    bin.free.splice(bin.free.indexOf(free), 1);
    if (free.w > width) bin.free.push({x:free.x + width,y:free.y,w:free.w-width,h:height});
    if (free.h > height) bin.free.push({x:free.x,y:free.y+height,w:free.w,h:free.h-height});
    // Прямоугольный вырез допускается в дальнейший раскрой лишь как
    // новый обрезок. Участки по его кромкам считаются резаными.
    for (const notch of piece.notches) {
      // Координаты листа для потолка развёрнуты на 90 градусов.
      const relativeX = notch.x - piece.x, relativeY = notch.y - piece.y;
      const spare = piece.across
        ? {x:box.x+relativeY,y:box.y+relativeX,w:notch.h,h:notch.w}
        : {x:box.x+relativeX,y:box.y+relativeY,w:notch.w,h:notch.h};
      if (spare.w >= 100 && spare.h >= 100) bin.free.push(spare);
    }
  }
  return bins;
}
