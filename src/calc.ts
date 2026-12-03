import { centered, divide, intersect, packProfiles, packSheets, type ProfilePiece, type Rect, type SheetPiece } from './cut.js';
import { decimal, mm, system, valid, type Input, type Mount, type Settings } from './model.js';
import { ceilingGrid, doorUA, fastenerSteps, noniusTop, norms, wallHeightLimit } from './rules.js';

export type Unit = 'шт.' | 'м';
export interface Supply { label: string; unit: Unit; qty: number; pack?: 'tapeRoll' | 'screwPack' | 'anchorPack' | 'fittingPack' }
interface Segment { x1: number; y1: number; x2: number; y2: number; type: 'main' | 'carrier' | 'stud' | 'rail' | 'ua' }
interface Point { x: number; y: number; type: 'hanger' | 'join' | 'splice' }
export interface Result {
  input: Input; code: string; width: number; height: number; area: number; net: number; skin: number; returns: number;
  issues: string[]; notes: string[]; holes: Rect[]; sheets: SheetPiece[]; profiles: ProfilePiece[];
  lines: Segment[]; points: Point[]; supplies: Supply[]; tape?: Record<string, number>;
  stats: Record<string, number | string>;
}
const boardName = (stock: number) => 'КНАУФ-лист ГСП-А ' + stock + ' × 1200 × 12,5 мм';
const screwName = (size: number) => 'Шуруп КНАУФ TN 3,5 × ' + size + ' мм';
const anchorName = 'Анкер-клин КНАУФ 6 × 40 мм';
const ceil = (value: number) => Math.ceil(Number(value.toFixed(8)));
const squareMetres = (w: number, h: number) => w * h / 1e6;
const round = (n: number) => Number(n.toFixed(6));
const tapeName = (section: number) => 'Уплотнительная лента КНАУФ-Дихтунгсбанд ' + ({50:50,75:70,100:95}[section] ?? section) + ' мм';
const material = (input: Input, type: 'ПС' | 'ПН' | 'UA') => 'КНАУФ-профиль ' + type + ' ' + input.section + ' × ' + (type === 'ПН' || type === 'UA' ? 40 : 50) + ' × ' + (type === 'UA' ? '2' : '0,6') + ' мм';
const pp = 'КНАУФ-профиль ПП 60 × 27 × 0,6 мм';
const twoLevel = 'Двухуровневый соединитель КНАУФ ПП 60 × 27';
const coupler = 'Продольный соединитель КНАУФ ПП 60 × 27';
const bottomNonius = 'Нижняя часть нониус-подвеса КНАУФ для ПП 60 × 27';
const pin = 'Нониус-шплинт КНАУФ';
const ln = 'Шуруп КНАУФ LN 3,5 × 9 мм';
const positions = ['Пол', 'Потолок', 'Левая стена', 'Правая стена'] as const;
const mountKeys = ['floor','top','left','right'] as const;

function row(out: Result, label: string, qty: number, unit: Unit = 'шт.', pack?: Supply['pack']) {
  if (qty > 0) out.supplies.push({label, qty, unit, pack});
}
function issue(out: Result, message: string) {
  if (!out.issues.includes(message)) out.issues.push(message);
}

function profile(out: Result, name: string, stock: number, length: number, description: string) {
  if (length <= 0) return;
  if (length > stock) {
    issue(out, description + ': требуется цельный профиль длиной ' + length + ' мм. Выберите заготовку не короче этой детали или задайте отдельный проект стыка.');
    return;
  }
  out.profiles.push({owner:out.input.id,id:out.input.name+' · П'+(out.profiles.length+1)+' '+description,material:name,stock,length});
}
function board(out: Result, box: Rect, face: number, layer: number, across = false, holes = out.holes) {
  const notches = holes.map(hole => intersect(box, hole)).filter((part): part is Rect => !!part);
  if (notches.reduce((sum, part) => sum + part.w * part.h, 0) >= box.w * box.h) return;
  out.sheets.push({...box, id:out.input.name+' · Л'+(out.sheets.length + 1), owner:out.input.id, face, layer,
    stock:out.input.board, across, notches});
}
function screwLine(length: number, max: number, inset: number) {
  const span = length - 2 * inset;
  return span > 0 ? ceil(span / max) + 1 : 1;
}

function fixing(out: Result, label: string, mount: Mount, points: number, overhead = false) {
  if (!points) return;
  out.stats[label + ' · точки крепления'] = points;
  if (mount.fixing === 'gun') {
    issue(out, label + ': ' + points + ' точек. Для монтажного пистолета нужны модель инструмента и гвоздя, толщина и класс основания и разрешение на применение в этом узле.');
  } else if (overhead && mount.support === 'concrete') {
    row(out, anchorName, points, 'шт.', 'anchorPack');
  } else if (!overhead && (mount.support === 'concrete' || mount.support === 'solidBrick')) {
    row(out, 'Дюбель-гвоздь КНАУФ 6 × 40 мм', points, 'шт.', 'anchorPack');
  } else {
    issue(out, label + ': ' + points + ' точек. Требуется проектный подбор крепежа по типу и толщине основания.');
  }
}

function quick(out: Result) {
  const input = out.input;
  const area = decimal(input.area);
  if (!valid(area, 0.01, 1000)) {
    issue(out, 'Введите площадь от 0,01 до 1000 м².');
    return;
  }
  out.area = out.net = area;
  out.skin = area * input.layers * (input.kind === 'partition' ? 2 : 1);
  row(out, boardName(input.board), out.skin / squareMetres(1200,input.board));
  if (input.kind === 'ceiling') {
    row(out, pp + ' · ' + input.ceilingStock + ' мм', area * 3.2 / (input.ceilingStock / 1000));
    row(out, twoLevel, area * 2.3, 'шт.', 'fittingPack');
    row(out, coupler, area * 0.6, 'шт.', 'fittingPack');
    row(out, bottomNonius, area * 1.3, 'шт.', 'fittingPack');
    row(out, pin, area * 2.6, 'шт.', 'fittingPack');
    row(out, screwName(25), area * (input.layers === 2 ? 9 : 17), 'шт.', 'screwPack');
    row(out, screwName(35), area * (input.layers === 2 ? 17 : 0), 'шт.', 'screwPack');
    out.stats['Ориентир по точкам подвеса'] = round(area * 1.3);
    out.notes.push('Нормы таблицы 16 для поверхности 10 × 10 м. Нужны длина, ширина, опускание, нагрузка и основание для раскроя, выбора анкера, верхней части нониуса и расчёта ленты.');
  } else {
    const norm = norms[out.code as keyof typeof norms];
    const standard = input.step === 600 && input.left === 'wall' && input.right === 'wall' && !!wallHeightLimit(input.kind,input.layers,input.section,input.step);
    if (standard) {
      row(out, material(input,'ПН') + ' · ' + input.guide + ' мм', area * norm.rail / (input.guide / 1000));
      row(out, material(input,'ПС') + ' · ' + input.stud + ' мм', area * norm.stud / (input.stud / 1000));
      row(out, tapeName(input.section), area * norm.tape,'м','tapeRoll');
      row(out, screwName(25), area * norm.tn25, 'шт.', 'screwPack');
      row(out, screwName(35), area * norm.tn35, 'шт.', 'screwPack');
    } else {
      issue(out, 'Нормы каркаса, ленты и крепежа относятся к базовой схеме. Для выбранного шага, сечения или свободного края нужны размеры и узел примыкания.');
    }
    out.notes.push('Нормы С 61 / С 11 для плоскости 4 × 2,75 м без проёмов. Для раскроя и крепежа нужны длина, высота, основания и координаты проёмов.');
  }
  issue(out, 'Предварительная оценка по площади. К закупке по этому ориентиру потребуется уточнение по замерам.');
}

function readOpenings(out: Result) {
  const { input, width, height } = out;
  return input.openings.flatMap((opening, index) => {
    const box = {x:mm(opening.x),y:opening.type === 'door' ? 0 : mm(opening.bottom),w:mm(opening.width),h:mm(opening.height)};
    const label = (opening.type === 'door' ? 'Дверь' : 'Окно') + ' ' + (index + 1);
    if (!valid(box.x,1,width) || !valid(box.y,opening.type === 'door' ? 0 : 1,height)
      || !valid(box.w,100,width) || !valid(box.h,100,height)
      || box.x+box.w >= width || box.y+box.h >= height || out.holes.some(hole => intersect(box,hole))) {
      issue(out, label + ': проём выходит за плоскость, пересекается с другим проёмом или размеры неверны.');
      return [];
    }
    out.holes.push(box);
    return [{opening, box, label}];
  });
}

function seamPositions(total: number, interval: number, offset: number, holes: Rect[], horizontal = false) {
  const desired = divide(total, interval, offset);
  const edges = holes.flatMap(hole => horizontal ? [hole.y,hole.y+hole.h] : [hole.x,hole.x+hole.w]).filter(edge=>edge>0);
  const allowed = (value:number) => edges.every(edge=>Math.abs(edge-value)>=150);
  if (desired.slice(1,-1).every(allowed)) return desired;
  const coordinates = new Set([0,total,...desired.filter(allowed)]);
  for (const edge of edges) for(const value of [edge-150,edge+150]) {
    if(value>0&&value<total&&allowed(value)) coordinates.add(value);
  }
  // Кандидаты на сетке помогают заполнить избыточный пролёт, если
  // штатный шов сместился от угла проёма.
  for(let value=100;value<total;value+=100) if(allowed(value)) coordinates.add(value);
  const sorted=[...coordinates].sort((a,b)=>a-b);
  const path=new Map<number,{cost:number;prev:number}>([[0,{cost:0,prev:0}]]);
  for(let i=1;i<sorted.length;i++){
    const x=sorted[i];
    const nearest=Math.min(...desired.map(value=>Math.abs(x-value)));
    for(let j=i-1;j>=0;j--){
      const from=sorted[j], length=x-from;
      if(length>interval)break;
      const previous=path.get(from);
      if(!previous||length<75)continue;
      const cost=previous.cost+10000+nearest+(length<200?300:0);
      if(cost<(path.get(x)?.cost??Infinity))path.set(x,{cost,prev:from});
    }
  }
  if(!path.has(total))return desired;
  const seams=[total];
  while(seams.at(-1)!>0)seams.push(path.get(seams.at(-1)!)!.prev);
  return seams.reverse();
}

function wall(out: Result) {
  const {input, width:w, height:h} = out;
  const openings = readOpenings(out);
  const sides = input.kind === 'partition' ? 2 : 1;
  out.net = out.area - out.holes.reduce((sum,b) => sum + squareMetres(b.w,b.h),0);
  out.skin = out.net * input.layers * sides;
  const limit = wallHeightLimit(input.kind,input.layers,input.section,input.step);
  if (!limit || h > limit) {
    issue(out, limit ? 'Высота превышает предел поддерживаемой схемы с выбранным ПС (' + limit + ' мм).' : 'Для С 625 выберите ПС/ПН 75 или 100 мм по альбому облицовок.');
    return;
  }
  const ps = material(input,'ПС'), pn = material(input,'ПН');
  const jambs = new Set(out.holes.flatMap(b => [b.x,b.x+b.w]));
  const baseAxes = divide(w,input.step);
  const studAxes = new Set([...baseAxes,...jambs]);
  const backing = new Map<number, [number,number][]>();
  for (let side=1; side<=sides; side++) {
    for (let layer=1; layer<=input.layers; layer++) {
      const phase = ((side - 1) + (layer - 1)) % 2;
      const xs = seamPositions(w,1200,phase ? input.step : 0,out.holes);
      const horizontal = new Map<number, [number,number][]>();
      const firstPiece = out.sheets.length;
      for (let col=0; col<xs.length-1; col++) {
        const x = xs[col], width = xs[col+1]-x;
        if (width > 1200) {
          issue(out, 'Смещение шва у проёма требует индивидуальной раскладки. Увеличьте расстояние до примыкания или проверьте расположение проёма.');
          continue;
        }
        studAxes.add(x);
        const shift = h > input.board && (col + phase) % 2 ? h - Math.ceil(h/input.board - 1)*input.board : 0;
        const ys = seamPositions(h,input.board,shift,out.holes,true);
        // Над проёмом цельная Г-образная деталь сохраняет угол, когда
        // вертикальный шов проходит внутри проёма, а не по его стойке.
        for (let i=0; i<ys.length-1; i++) {
          const y=ys[i], height=ys[i+1]-y;
          if (height > input.board) {
            issue(out, 'У проёма нужен индивидуальный раскрой листа по высоте.');
            continue;
          }
          const bottom = i === 0 ? 10 : 0;
          const top = i === ys.length-2 ? 5 : 0;
          if (height > bottom + top) board(out,{x,y:y+bottom,w:width,h:height-bottom-top},side,layer);
          if (i > 0) {
            const intervals = horizontal.get(y) ?? [];
            intervals.push([x,x+width]);
            horizontal.set(y,intervals);
          }
        }
      }
      for (const [y, runs] of horizontal) backing.set(y,[...(backing.get(y) ?? []),...runs]);
      const screwStep = layer < input.layers ? fastenerSteps.wallFirst : fastenerSteps.wallFinal;
      // Оси уточняются по всем сторонам и слоям после построения плит.
      out.stats['Сторона '+side+' · слой '+layer+' · деталей'] = out.sheets.length-firstPiece;
      out.stats['Шаг шурупов · слой '+layer+' (мм)'] = screwStep;
    }
  }
  const axes = [...studAxes].sort((a,b)=>a-b);
  out.stats['Оси стоек базовой сетки'] = baseAxes.length;
  out.stats['Оси с учётом швов и проёмов'] = axes.length;
  out.stats['Длина цельной стойки (мм)'] = h-10;
  const doorHoles = openings.filter(({opening})=>opening.type==='door').map(({box})=>box);
  const floors: [number,number][] = [];
  let start = 0;
  for (const hole of [...doorHoles].sort((a,b)=>a.x-b.x)) {
    floors.push([start,hole.x]); start=hole.x+hole.w;
  }
  floors.push([start,w]);
  const floorLength = floors.reduce((sum,[a,b])=>sum+b-a,0);
  out.tape = {Пол:floorLength/1000,Потолок:w/1000,'Левая стена':input.left==='wall'?h/1000:0,'Правая стена':input.right==='wall'?h/1000:0};
  out.stats['ПН на полу и потолке (м)'] = (floorLength+w)/1000;
  row(out,tapeName(input.section),Object.values(out.tape).reduce((sum,len)=>sum+len,0),'м','tapeRoll');
  const railRuns = [...floors.map(([a,b])=>[a,b,0] as const),[0,w,h] as const];
  const railAnchors = [0,0];
  for (const [a,b,y] of railRuns) {
    if (a===b) continue;
    const xs=divide(b-a,input.guide);
    for (let i=1;i<xs.length;i++) {
      const part=xs[i]-xs[i-1];
      profile(out,pn,input.guide,part,y?'ПН потолок':'ПН пол');
      railAnchors[y?1:0]+=Math.max(3,screwLine(part,fastenerSteps.boundary,50));
    }
    out.lines.push({x1:a,y1:y,x2:b,y2:y,type:'rail'});
  }
  const edges = [input.left === 'wall',input.right === 'wall'];
  const points = [...railAnchors,...edges.map(edge=>edge?Math.max(3,screwLine(h,fastenerSteps.boundary,50)):0)];
  mountKeys.forEach((key,i)=>fixing(out,positions[i],input.mounts[key],points[i],i===1));
  if (!edges.every(Boolean)) issue(out,'Свободный торец: крайняя стойка и площадь плоскости посчитаны. Усиление свободного края и торцевая зашивка требуют отдельного узла.');

  for (const {opening,box,label} of openings) {
    const door = opening.type === 'door';
    const allowUA = door && input.kind === 'partition' && doorUA(box.w,decimal(opening.weight),input.section);
    if (allowUA) {
      for (const x of [box.x,box.x+box.w]) out.lines.push({x1:x,y1:0,x2:x,y2:h,type:'ua'});
      for (let j=0;j<2;j++) profile(out,material(input,'UA'),3000,h-10,label+' стойка UA');
      row(out,'Уголок крепления КНАУФ UA '+input.section+' мм',4,'шт.','fittingPack');
      row(out,'Болт М8 × 25 с шайбой и гайкой для уголка UA',4,'шт.','fittingPack');
      if ([input.mounts.floor,input.mounts.top].every(mount=>mount.support==='concrete'&&mount.fixing==='anchor')) {
        row(out,anchorName,8,'шт.','anchorPack');
      } else issue(out,label+': подобрать 8 креплений уголков UA к основаниям.');
    } else {
      issue(out,label+': требуется подтвердить опорные стойки и крепёж. Для двери в перегородке укажите допустимую массу полотна и сечение UA.');
    }
    const head=box.y+box.h;
    profile(out,pn,input.guide,box.w+300,label+' верхняя перемычка, отгибы по 150 мм');
    out.lines.push({x1:box.x,y1:head,x2:box.x+box.w,y2:head,type:'rail'});
    if (!door) {
      profile(out,pn,input.guide,box.w+300,label+' нижняя перемычка, отгибы по 150 мм');
      out.lines.push({x1:box.x,y1:box.y,x2:box.x+box.w,y2:box.y,type:'rail'});
    }
    if (opening.returns) {
      const depth=input.section + (sides * input.layers * 12.5);
      const lengths=[box.h,box.h,box.w,...(door?[]:[box.w])];
      out.returns+=lengths.reduce((sum,length)=>sum+squareMetres(length,depth),0);
      issue(out,label+': площадь откосов рассчитана по толщине облицовки/перегородки. Требуется узел крепления, прежде чем добавлять детали откосов в закупку.');
    }
  }
  const uaAxes = new Set(openings.filter(({opening,box})=>opening.type==='door'&&input.kind==='partition'
    && doorUA(box.w,decimal(opening.weight),input.section)).flatMap(({box})=>[box.x,box.x+box.w]));
  const supports: Segment[]=[];
  for (const x of axes) {
    const voids = out.holes.filter(b=>x>b.x&&x<b.x+b.w).sort((a,b)=>a.y-b.y);
    let lower=0;
    for (const hole of [...voids,{y:h,h:0}]) {
      if (hole.y > lower) {
        const type=uaAxes.has(x)?'ua':'stud';
        if (type==='stud') profile(out,ps,input.stud,Math.max(1,hole.y-lower-10),'стойка по оси '+x+' мм');
        supports.push({x1:x,y1:lower,x2:x,y2:hole.y,type});
      }
      lower=hole.y+hole.h;
    }
  }
  out.lines.push(...supports.filter(s=>s.type==='stud'));
  for (const [y, runs] of backing) {
    for (let j=1;j<axes.length;j++) {
      const a=axes[j-1],b=axes[j];
      if (!runs.some(([start,end])=>a>=start&&b<=end) || out.holes.some(hole=>intersect({x:a,y,w:b-a,h:1},hole))) continue;
      profile(out,pn,input.guide,b-a,'опора горизонтального стыка');
      out.lines.push({x1:a,y1:y,x2:b,y2:y,type:'rail'});
    }
  }
  for (const piece of out.sheets) {
    const step=piece.layer<input.layers?fastenerSteps.wallFirst:fastenerSteps.wallFinal;
    let total=0, ua=0;
    for (const line of supports) {
      const x=line.x1;
      if (x<piece.x||x>piece.x+piece.w) continue;
      const start=Math.max(line.y1,piece.y), end=Math.min(line.y2,piece.y+piece.h);
      const extent=end-start;
      if (extent<=0) continue;
      if (line.type==='ua') ua+=screwLine(extent,step,15); else total+=screwLine(extent,step,15);
    }
    for (const line of out.lines) {
      if (line.type!=='rail'||line.y1===0||line.y1===h||line.y1<piece.y||line.y1>piece.y+piece.h) continue;
      const extent=Math.min(line.x2,piece.x+piece.w)-Math.max(line.x1,piece.x);
      if(extent>0) total+=screwLine(extent,step,15);
    }
    row(out,screwName(piece.layer===1?25:35),total,'шт.','screwPack');
    row(out,'Шуруп КНАУФ TB 3,5 × '+(piece.layer===1?25:35)+' мм',ua,'шт.','screwPack');
  }
  out.notes.push('Обшивка вертикальная. Размеры обшивки учитывают монтажные зазоры 10 мм от пола и 5 мм от потолка. Площади выше показаны по геометрии. Стыки стоек в этой версии требуют отдельного узла.');
  if (backing.size) issue(out,'Для опор поперечных стыков уточните соединение металла по рабочему узлу.');
  if (openings.length) issue(out,'Перед монтажом проверьте отгибы и крепление перемычек и смещение швов в углах проёмов по рабочему узлу.');
}

function cutRun(out: Result, length: number, fixed: number, main: boolean, odd: boolean, avoid: number[], previous: number[]) {
  const stock=out.input.ceilingStock;
  const minPiece=200, clear=80;
  const candidates=[0,...Array.from({length:Math.floor(length/25)},(_,i)=>(i+1)*25),length]
    .filter((point)=>point===0||point===length||(avoid.every(item=>Math.abs(item-point)>=clear)
      &&previous.every(item=>Math.abs(item-point)>=150)));
  const paths=new Map<number,{cost:number;from:number}>([[0,{cost:0,from:0}]]);
  for(let i=1;i<candidates.length;i++) {
    const to=candidates[i];
    for(let j=i-1;j>=0;j--) {
      const from=candidates[j], distance=to-from;
      if(distance>stock)break;
      const prev=paths.get(from);
      if(!prev||distance<minPiece)continue;
      // Сначала минимизируем количество стыков, затем уводим их от
      // длинных свесов и чередуем позиции на соседних профилях.
      const cost=prev.cost+1e8+Math.pow(distance-(odd?stock*0.7:stock*0.65),2);
      if(cost<(paths.get(to)?.cost??Infinity))paths.set(to,{cost,from});
    }
  }
  let cuts=[length];
  if(!paths.has(length)){
    issue(out,'Для одного или нескольких ПП не найдена безопасная позиция стыка по выбранной сетке. Подберите другую длину или покажите план монтажнику.');
    cuts=divide(length,stock);
  } else {
    while(cuts.at(-1)!>0)cuts.push(paths.get(cuts.at(-1)!)!.from);
    cuts.reverse();
  }
  for(let i=1;i<cuts.length;i++)profile(out,pp,stock,cuts[i]-cuts[i-1],main?'основной ПП':'несущий ПП');
  const joins=cuts.slice(1,-1);
  for(const at of joins)out.points.push({x:main?at:fixed,y:main?fixed:at,type:'splice'});
  return joins;
}

function ceiling(out: Result) {
  const {input,width:w,height:h}=out;
  const extra=decimal(input.extra),drop=decimal(input.drop);
  out.skin=out.area*input.layers;
  if (!valid(extra,0,50) || !valid(drop,100,10000)) {
    issue(out,'Укажите нагрузку от 0 кг/м² и опускание от 100 до 10 000 мм.');
    return;
  }
  const grid=ceilingGrid(input.layers,extra);
  if (!grid) {
    issue(out,'Полная нагрузка выше 50 кг/м². Требуется проектный расчёт каркаса и узла подвеса.');
    return;
  }
  const topLength=decimal(input.topLength),topMin=decimal(input.topMin),topMax=decimal(input.topMax);
  const top=noniusTop(drop,input.layers,topLength,topMin,topMax);
  const main=centered(h,grid.mainStep,grid.mainEdge);
  const hang=centered(w,grid.hangerStep,grid.hangerEdge);
  const carrier=new Set([Math.min(grid.carrierEdge,Math.round(w/2)),Math.max(w-grid.carrierEdge,Math.round(w/2))]);
  const sheetSeams:Array<{ys:number[];seed:number}>=[];
  for(let layer=1;layer<=input.layers;layer++) {
    const ys=divide(h,1200,layer===2?600:0);
    sheetSeams.push({ys,seed:layer===2?1:0});
    for(let strip=0;strip<ys.length-1;strip++) {
      const xs=divide(w,input.board,(strip+layer)%2===0?1000:0);
      for(const x of xs.slice(1,-1)) carrier.add(x);
      for(let i=1;i<xs.length;i++) board(out,{x:xs[i-1],y:ys[strip],w:xs[i]-xs[i-1],h:ys[strip+1]-ys[strip]},1,layer,true,[]);
    }
  }
  // Заполняем интервалы между обязательными опорами торцевых швов.
  const required=[...carrier].sort((a,b)=>a-b);
  for(let i=1;i<required.length;i++) {
    const a=required[i-1], b=required[i];
    for(const coordinate of divide(b-a,grid.carrierStep).slice(1,-1)) carrier.add(a+coordinate);
  }
  const carry=[...carrier].sort((a,b)=>a-b);
  let splices=0, previous: number[]=[];
  main.forEach((y,i)=>{
    out.lines.push({x1:0,y1:y,x2:w,y2:y,type:'main'});
    for(const x of hang) out.points.push({x,y,type:'hanger'});
    previous=cutRun(out,w,y,true,i%2===1,[...carry,...hang],previous);
    splices+=previous.length;
  });
  previous=[];
  carry.forEach((x,i)=>{
    out.lines.push({x1:x,y1:0,x2:x,y2:h,type:'carrier'});
    for(const y of main) out.points.push({x,y,type:'join'});
    previous=cutRun(out,h,x,false,i%2===1,main,previous);
    splices+=previous.length;
  });
  const hangers=main.length*hang.length;
  out.stats={'Расчётная масса (кг/м²)':round(grid.mass),'Основные ПП (линий)':main.length,'Основные ПП (м)':round(main.length*w/1000),
    'Несущие ПП (линий)':carry.length,'Несущие ПП (м)':round(carry.length*h/1000),
    'Точки подвеса':hangers,'До верха основного ПП (мм)':top.clearance,
    'Шаг основных / несущих / подвесов, до (мм)':grid.mainStep+' / '+grid.carrierStep+' / '+grid.hangerStep,
    'Двухуровневые соединения':main.length*carry.length,'Продольные стыки':splices};
  row(out,twoLevel,main.length*carry.length,'шт.','fittingPack');
  row(out,coupler,splices,'шт.','fittingPack');
  row(out,bottomNonius,hangers,'шт.','fittingPack');
  row(out,pin,2*hangers,'шт.','fittingPack');
  row(out,ln,2*hangers,'шт.','screwPack');
  if (top.length) row(out,'Верхняя часть нониус-подвеса КНАУФ '+top.length+' мм',hangers,'шт.','fittingPack');
  else issue(out,'Верхняя часть нониуса: требуется диапазон конкретной детали на высоту до верхнего ПП '+top.clearance+' мм. Для удлинения требуется подбор удлинителя, соединителя и фиксаторов по рабочему узлу.');
  fixing(out,'Подвесы к перекрытию',{support:input.slab,fixing:'anchor'},hangers,true);
  row(out,'Лента разделительная КНАУФ 50 мм',2*(w+h)/1000,'м','tapeRoll');
  for (const piece of out.sheets) {
    const lines=carry.filter(x=>x>=piece.x&&x<=piece.x+piece.w).length;
    const step=piece.layer<input.layers?fastenerSteps.ceilingFirst:fastenerSteps.ceilingFinal;
    row(out,screwName(piece.layer===1?25:35),lines*screwLine(piece.h,step,15),'шт.','screwPack');
  }
  out.notes.push('Выбран узел примыкания с разделительной лентой без периметрального ПН. ГСП-А монтируется поперёк несущих ПП. Концы и стыки профилей показаны по осям. Подгоночные зазоры уточняются при разметке.');
}

export function calculate(input: Input): Result {
  const out: Result = {input,code:system(input),width:0,height:0,area:0,net:0,skin:0,returns:0,
    issues:[],notes:[],holes:[],sheets:[],profiles:[],lines:[],points:[],supplies:[],stats:{}};
  if (![1,2].includes(input.layers)||![2000,2500].includes(input.board)||![400,600].includes(input.step)
    ||![50,75,100].includes(input.section)||![input.guide,input.stud,input.ceilingStock].every(n=>[2000,2500,3000].includes(n))) {
    issue(out,'Проверьте формат листа, слои, сечение, шаг и закупочную длину профиля.');
    return out;
  }
  if (input.mode==='area') {
    quick(out);
    return out;
  }
  const flat=input.kind==='ceiling';
  const height=mm(flat?input.width:input.height);
  const width=!flat&&input.widthMode==='area' ? Math.round(decimal(input.area)*1e6/height):mm(input.length);
  if (!valid(height,flat?500:300,flat?14999:10000)||!valid(width,flat?500:300,flat?14999:30000)) {
    issue(out,flat?'Введите длину и ширину от 0,5 до 14,999 м. На большей длине требуется узел деформационного шва.':'Проверьте замеры: длина 0,3–30 м, высота 0,3–10 м. При вводе по площади используйте значение до вычета проёмов.');
    return out;
  }
  out.width=width;out.height=height;out.net=out.area=squareMetres(width,height);
  if (flat) ceiling(out); else wall(out);
  return out;
}

const supplyKey=(item:Supply)=>[item.label,item.unit,item.pack].join('|');
function combine(items:Supply[]) {
  const merged=new Map<string,Supply>();
  for(const item of items) {
    const key=supplyKey(item), previous=merged.get(key);
    merged.set(key,{...item,qty:(previous?.qty??0)+item.qty});
  }
  return [...merged.values()];
}
export function purchase(results:Result[], settings:Settings) {
  const sheets=packSheets(results.flatMap(result=>result.sheets));
  const profiles=packProfiles(results.flatMap(result=>result.profiles));
  const exact=combine([...results.filter(result=>result.input.mode==='measure').flatMap(result=>result.supplies),
    ...sheets.map(sheet=>({label:boardName(sheet.stock),qty:1,unit:'шт.' as const})),
    ...profiles.map(piece=>({label:piece.material+' · '+piece.stock+' мм',qty:1,unit:'шт.' as const}))]);
  const estimate=combine(results.filter(result=>result.input.mode==='area').flatMap(result=>result.supplies));
  function totals(items:Supply[]) {
    return items.map(item=>{
      const supplied=item.pack?decimal(settings[item.pack]):1;
      const size=valid(supplied,item.pack==='tapeRoll'?0.1:1,100000)
        && (item.pack==='tapeRoll'||Number.isInteger(supplied)) ? supplied : 1;
      const reserve=round(item.qty*1.1);
      const needed=item.unit==='шт.'?ceil(reserve):reserve;
      return {...item,qty:round(item.qty),reserve,needed,size,boxes:ceil(needed/size),buy:round(ceil(needed/size)*size)};
    });
  }
  return {sheets,profiles,rows:totals(exact),estimates:totals(estimate),partial:results.some(result=>result.issues.length>0)};
}
export type PurchaseRow = ReturnType<typeof purchase>['rows'][number];
