import { centered, divide, intersect, packProfiles, packSheets, type ProfilePiece, type Rect, type SheetPiece } from './cut.js';
import { decimal, mm, system, valid, type Input, type Mount, type Settings } from './model.js';
import { ceilingGrids, doorUA, fastenerSteps, noniusLengths, norms, suspension, wallAlternative, wallRule } from './rules.js';

export type Unit = 'шт.' | 'м' | 'м²';
export interface Supply { label: string; unit: Unit; qty: number; pack?: 'tapeRoll' | 'screwPack' | 'anchorPack' | 'fittingPack' }
interface Segment { x1: number; y1: number; x2: number; y2: number; type: 'main' | 'carrier' | 'stud' | 'rail' | 'ua' }
interface Point { x: number; y: number; type: 'hanger' | 'join' | 'splice' }
export interface Result {
  input: Input; code: string; width: number; height: number; area: number; net: number; skin: number; returns: number;
  issues: string[]; notes: string[]; holes: Rect[]; sheets: SheetPiece[]; profiles: ProfilePiece[];
  lines: Segment[]; points: Point[]; supplies: Supply[]; tape?: Record<string, number>;
  alternative?: {section:number;step:number;steel:number;boardType:string;layers:number;label:string};
  stats: Record<string, number | string>;
}
const boardName = (stock: number, type?: string) => (type==='sapphire'?'КНАУФ-лист Сапфир ':'КНАУФ-лист ГСП-А ') + stock + ' × 1200 × 12,5 мм';
const screwName = (size: number) => 'Шуруп КНАУФ TN 3,5 × ' + size + ' мм';
const anchorName = 'Анкер-клин КНАУФ 6 × 40 мм';
const ceil = (value: number) => Math.ceil(Number(value.toFixed(8)));
const squareMetres = (w: number, h: number) => w * h / 1e6;
const round = (n: number) => Number(n.toFixed(6));
const tapeName = (section: number) => 'Уплотнительная лента КНАУФ-Дихтунгсбанд ' + ({50:50,75:70,100:95}[section] ?? section) + ' мм';
const material = (input: Input, type: 'ПС' | 'ПН' | 'UA') => 'КНАУФ-профиль ' + type + ' ' + input.section + ' × ' + (type === 'ПН' || type === 'UA' ? 40 : 50) + ' × ' + (type === 'UA' ? '2' : type==='ПС'&&input.steel===0.7?'0,7':'0,6') + ' мм';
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
    stock:out.input.board, material:out.input.boardType==='sapphire'?'sapphire':undefined, across, notches});
}
function screwLine(length: number, max: number, inset: number) {
  const span = length - 2 * inset;
  return span > 0 ? ceil(span / max) + 1 : 1;
}

function screwCoordinates(start:number,end:number,step:number) {
  const length=end-start;
  if(length<30)return [];
  const span=length-30, intervals=ceil(span/step);
  if(!intervals)return [start+15];
  return Array.from({length:intervals+1},(_,i)=>start+15+Math.round(span*i/intervals));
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

function hangerKit(out:Result,points:number,note?:string){
  const input=out.input,drop=decimal(input.drop);
  if(!valid(drop,5,10000)){
    issue(out,'Укажите опускание от перекрытия до готовой поверхности для подбора подвеса.');
    return;
  }
  const hasManualTop = [input.topLength, input.topMin, input.topMax].some(value => value.trim() !== '');
  if (hasManualTop) {
    const topLength = decimal(input.topLength), topMin = decimal(input.topMin), topMax = decimal(input.topMax);
    const validLength = noniusLengths.some(value => value === topLength);
    if (!validLength || !valid(topMin, 1, 10000) || !valid(topMax, 1, 10000) || topMax < topMin) {
      issue(out, 'Проверьте параметры верхней части нониуса: длина 200–1000 мм с шагом 100 мм и рабочий диапазон (нижняя граница не больше верхней).');
    }
  }
  const kit=suspension(input,drop);
  out.stats['До верхнего уровня основного ПП (мм)']=kit.clearance;
  out.stats['Рабочий диапазон выбранного подвеса (мм)']=kit.kind==='unknown'?'Не подтверждён':kit.min+'–'+kit.max;
  if(kit.kind==='unknown'){
    const options=input.hanger==='direct'? 'Прямой универсальный подвес работает при 5–100 мм до верхнего уровня ПП.'
      :kit.clearance>1000?'Свыше 1000 мм нужен подтверждённый узел с нониус-удлинителем, соединителем и фиксаторами.'
      :'Для нониуса подтверждена деталь 400 мм на 350–450 мм. Укажите паспортный диапазон подходящей детали из ряда 200–1000 мм.';
    issue(out,options+' Точек подвеса '+round(points)+'.');
    if(input.slab==='concrete')row(out,anchorName,points,'шт.','anchorPack');
    return;
  }
  if(kit.kind==='direct'){
    row(out,'Подвес прямой универсальный КНАУФ, 305 × 30 × 0,9 мм',points,'шт.','fittingPack');
    out.stats['Комплект на точку']='Прямой подвес 1 · LN 2 · крепёж к основанию';
  } else {
    row(out,bottomNonius,points,'шт.','fittingPack');
    row(out,pin,2*points,'шт.','fittingPack');
    row(out,'Верхняя часть нониус-подвеса КНАУФ '+kit.length+' мм',points,'шт.','fittingPack');
    out.stats['Комплект на точку']='Нониус верх '+kit.length+' мм 1 · низ 1 · шплинт 2 · LN 2 · анкер 1 для бетона';
  }
  row(out,ln,2*points,'шт.','screwPack');
  if(kit.kind==='direct'&&input.slab==='wood'){
    row(out,'Шуруп КНАУФ TN(W) 3,9 × 35 мм в основание',2*points,'шт.','screwPack');
  } else fixing(out,'Подвесы к перекрытию',{support:input.slab,fixing:'anchor'},points,true);
  if(note)issue(out,note);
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
  row(out, boardName(input.board,input.boardType), out.skin / squareMetres(1200,input.board));
  if (input.kind === 'ceiling') {
    row(out, pp + ' · ' + input.ceilingStock + ' мм', area * 3.2 / (input.ceilingStock / 1000));
    row(out, twoLevel, area * 2.3, 'шт.', 'fittingPack');
    row(out, coupler, area * 0.6, 'шт.', 'fittingPack');
    const extra=decimal(input.extra);
    if (!valid(extra,0,50)) {
      issue(out,'Укажите доп. распределённую нагрузку от 0 до 50 кг/м².');
    }
    hangerKit(out, area*1.3, valid(extra,0,50) && extra>0 ? 'Норма 1,3 шт./м² применена только как ориентир. Введите размеры для проверки шага по нагрузке.' : undefined);
    const perimeterRaw=(input.perimeter??'').trim();
    const perimeter=decimal(perimeterRaw);
    if(valid(perimeter,0.1,1000))row(out,'Лента разделительная КНАУФ 50 мм',perimeter,'м','tapeRoll');
    else if(perimeterRaw)issue(out,'Проверьте периметр потолка: допустимо от 0,1 до 1000 м.');
    else issue(out,'Для разделительной ленты укажите периметр потолка, м.');
    row(out, screwName(25), area * (input.layers === 2 ? 9 : 17), 'шт.', 'screwPack');
    row(out, screwName(35), area * (input.layers === 2 ? 17 : 0), 'шт.', 'screwPack');
    out.stats['Ориентир по точкам подвеса'] = round(area * 1.3);
    out.notes.push('Эталон таблицы 16 — потолок 10 × 10 м: ПП 3,2 м/м² и 1,3 точки подвеса на м² до раскроя и запаса. Точный шаг и расход определяются по замерам и нагрузке.');
  } else {
    const norm = norms[out.code as keyof typeof norms];
    const standard = input.step === 600 && input.left === 'wall' && input.right === 'wall' && !!wallRule(input) && input.boardType!=='sapphire' && input.steel!==0.7;
    if (standard) {
      row(out, material(input,'ПН') + ' · ' + input.guide + ' мм', area * norm.rail / (input.guide / 1000));
      row(out, material(input,'ПС') + ' · ' + input.stud + ' мм', area * norm.stud / (input.stud / 1000));
      row(out, tapeName(input.section), area * norm.tape,'м','tapeRoll');
      row(out,'Дюбель-гвоздь 6 × 40 мм по норме примыканий',area*1.6,'шт.','anchorPack');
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

function studCuts(length:number,stock:number,overlap:number,base:number,previous:number[],
  usage:Map<number,number>,maxAtLevel:number) {
  if(stock<=overlap||maxAtLevel<1)return undefined;
  const clear=100;
  const paths=new Map<number,{count:number;from:number}>([[0,{count:0,from:0}]]);
  const candidates=[0,...Array.from({length:Math.floor((length-overlap-clear)/25)},(_,i)=>(i+1)*25)
    .filter(at=>at>=clear&&previous.every(old=>Math.abs(old-base-at)>=clear)&&(usage.get(base+at)??0)<maxAtLevel),length];
  for(let i=1;i<candidates.length;i++){
    const to=candidates[i];
    for(let j=i-1;j>=0;j--){
      const from=candidates[j], effective=to-from;
      if(effective>stock)break;
      const part=effective+(to===length?0:overlap);
      const path=paths.get(from);
      if(!path||part>stock||effective<clear||(from>0&&effective<overlap))continue;
      if(path.count+1<(paths.get(to)?.count??Infinity))paths.set(to,{count:path.count+1,from});
    }
  }
  if(!paths.has(length))return undefined;
  const joins:number[]=[],cuts:number[]=[];
  for(let to=length;to>0;){
    const from=paths.get(to)!.from;
    cuts.unshift(to-from+(to===length?0:overlap));
    if(from)joins.unshift(base+from);
    to=from;
  }
  return {cuts,joins};
}

function wall(out: Result) {
  const {input, width:w, height:h} = out;
  const openings = readOpenings(out);
  const sides = input.kind === 'partition' ? 2 : 1;
  out.net = out.area - out.holes.reduce((sum,b) => sum + squareMetres(b.w,b.h),0);
  out.skin = out.net * input.layers * sides;
  const rule=wallRule(input), frameOK=!!rule&&h<=rule.limit;
  if(rule)out.stats['Допустимая высота по таблице (мм)']=rule.limit;
  if(!frameOK){
    issue(out,rule?'Высота '+h+' мм выше предела выбранной комплектации '+rule.limit+' мм.'
      :'Для выбранных ПС, шага и типа листа строка в таблице высот отсутствует.');
    const alternative=wallAlternative(input,h);
    if(alternative){
      const layers=['С 112','С 626'].includes(alternative.code)?2:1;
      out.alternative={...alternative,layers,label:alternative.code+' · ПС '+alternative.section
        +' × '+alternative.steel+' мм · шаг '+alternative.step+' мм · '+(alternative.boardType==='sapphire'?'Сапфир':'ГСП-А')};
    } else {
      issue(out,input.kind==='lining'
        ? 'С 625 и С 626 на такую высоту не подтверждены. Для высоты до 10 м в табл. 13 есть С 623 с ПП 60 × 27 и прямыми подвесами с шагом до 1500 мм. Для этой схемы нужна отдельная ведомость.'
        : 'В табл. 13 КНАУФ нет подходящей комплектации С 111 / С 112 для этой высоты.');
    }
  } else if(rule)out.notes.push('Предел высоты проверен по '+rule.source+'. Табличный предел относится к указанной комплектации в несейсмических условиях. Для стыкованных стоек соблюдайте узел, основание и примыкания.');
  const ps = material(input,'ПС'), pn = material(input,'ПН');
  const jambs = new Set(out.holes.flatMap(b => [b.x,b.x+b.w]));
  const baseAxes = divide(w,input.step);
  const studAxes = new Set([...baseAxes,...jambs]);
  const backing = new Map<number, [number,number][]>();
  const seamChecks:{side:number;layer:number;left:number;right:number;y:number}[]=[];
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
        const offset=(col+side-1)%2*400+(layer-1)*800;
        const sheetHeight=h-15;
        const shift=offset?input.board-offset:0;
        const cuts=sheetHeight<=input.board?[0,sheetHeight]:seamPositions(sheetHeight,input.board,shift,
          out.holes.map(hole=>({...hole,y:hole.y-10})),true);
        const ys=cuts.map(y=>y+10);
        for(const y of ys.slice(1,-1)){
          const collision=seamChecks.some(seam=>seam.side===side&&Math.abs(seam.y-y)<400
            && (seam.layer===layer ? seam.right===x||seam.left===x+width : seam.left<x+width&&seam.right>x));
          if(collision)issue(out,'Проём или короткий край требуют ручной разбежки горизонтальных швов не менее 400 мм.');
          seamChecks.push({side,layer,left:x,right:x+width,y});
        }
        // Над проёмом цельная Г-образная деталь сохраняет угол, когда
        // вертикальный шов проходит внутри проёма, а не по его стойке.
        for (let i=0; i<ys.length-1; i++) {
          const y=ys[i], height=ys[i+1]-y;
          if (height > input.board) {
            issue(out, 'У проёма нужен индивидуальный раскрой листа по высоте.');
            continue;
          }
          board(out,{x,y,w:width,h:height},side,layer);
          if (i > 0) {
            const intervals = horizontal.get(y) ?? [];
            intervals.push([x,x+width]);
            horizontal.set(y,intervals);
          }
        }
      }
      if(input.layers===1)for (const [y, runs] of horizontal) backing.set(y,[...(backing.get(y) ?? []),...runs]);
      const screwStep = layer < input.layers ? fastenerSteps.wallFirst : fastenerSteps.wallFinal;
      // Оси уточняются по всем сторонам и слоям после построения плит.
      out.stats['Сторона '+side+' · слой '+layer+' · деталей'] = out.sheets.length-firstPiece;
      out.stats['Шаг шурупов · слой '+layer+' (мм)'] = screwStep;
    }
  }
  const axes = [...studAxes].sort((a,b)=>a-b);
  out.stats['Оси стоек базовой сетки'] = baseAxes.length;
  out.stats['Оси с учётом швов и проёмов'] = axes.length;
  out.stats['Монтажная длина стойки (мм)'] = h-10;
  for(const label of ['Вставки ПН, шт.','Вставки ПН, м','Крепёж вставок, шт.'])out.stats[label]=0;
  if(!frameOK)return;
  if(input.kind==='partition'&&rule){
    const insulation=rule.insulation;
    row(out,'Минеральная вата 15–17 кг/м³ · '+(insulation===100?'2 слоя по 50':insulation)+' мм',
      out.net*(insulation===100?2:1),'м²');
  }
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
  const elevations=new Map<number,number>();
  let adjacent:number[]=[];
  for (const x of axes) {
    let thisAxis:number[]=[];
    const voids = out.holes.filter(b=>x>b.x&&x<b.x+b.w).sort((a,b)=>a.y-b.y);
    let lower=0;
    for (const hole of [...voids,{y:h,h:0}]) {
      if (hole.y > lower) {
        const type=uaAxes.has(x)?'ua':'stud';
        if (type==='stud'){
          const length=Math.max(1,hole.y-lower-10);
          const usedStock=length<=input.stud?input.stud:[2500,3000,3500,4000].find(stock=>stock>=length);
          const description='ПС по оси '+x+' мм';
          if(usedStock){
            profile(out,ps,usedStock,length,description+' · цельная');
            if(usedStock!==input.stud)out.stats['Для цельной стойки выбрана заготовка ПС (мм)']=usedStock;
          }
          else {
            const overlap=input.section*10;
            const lap=studCuts(length,input.stud,overlap,lower,adjacent,elevations,
              Math.floor(axes.length/5));
            if(!lap)issue(out,'Ось '+x+' мм: нет раскладки нахлёстов с разбежкой для ПС '+input.stud+' мм. Выберите более длинную заготовку.');
            else {
              lap.cuts.forEach((part,i)=>profile(out,ps,input.stud,part,description+' · отрезок '+(i+1)+'/'+lap.cuts.length
                +' · нахлёст '+overlap+' мм · стыки на '+lap.joins.join(', ')+' мм'));
              for(const y of lap.joins){
                elevations.set(y,(elevations.get(y)??0)+1);
                out.points.push({x,y,type:'splice'});
              }
              thisAxis=[...thisAxis,...lap.joins];
              row(out,ln,2*lap.joins.length,'шт.','screwPack');
            }
          }
        }
        supports.push({x1:x,y1:lower,x2:x,y2:hole.y,type});
      }
      lower=hole.y+hole.h;
    }
    adjacent=thisAxis;
  }
  if(out.points.length){
    out.stats['Стыки ПС методом насадки']=out.points.length;
    out.stats['Длина нахлёста ПС (мм)']=input.section*10;
    out.stats['Шурупы LN по отметкам узла ПС']=out.points.length*2;
    out.notes.push('На схеме отмечены нижние границы зон нахлёста. В ведомости по две точки LN на стык по чертежу; окончательную комплектацию крепежа сверяют с рабочим узлом.');
  }
  out.lines.push(...supports.filter(s=>s.type==='stud'));
  for (const [y, runs] of backing) {
    for (let j=1;j<axes.length;j++) {
      const a=axes[j-1],b=axes[j];
      if (!runs.some(([start,end])=>a>=start&&b<=end) || out.holes.some(hole=>intersect({x:a,y,w:b-a,h:1},hole))) continue;
      profile(out,pn,input.guide,b-a,'опора горизонтального стыка');
      out.stats['Вставки ПН, шт.']=Number(out.stats['Вставки ПН, шт.']??0)+1;
      out.stats['Вставки ПН, м']=round(Number(out.stats['Вставки ПН, м']??0)+(b-a)/1000);
      out.lines.push({x1:a,y1:y,x2:b,y2:y,type:'rail'});
    }
  }
  const screwsByPosition=new Map<string,{piece:SheetPiece;ua:boolean}>();
  for (const piece of out.sheets) {
    const step=piece.layer<input.layers?fastenerSteps.wallFirst:fastenerSteps.wallFinal;
    const place=(x:number,y:number,ua:boolean)=>{
      const key=[piece.face,piece.layer,x,y].join('/');
      if(!screwsByPosition.has(key))screwsByPosition.set(key,{piece,ua});
    };
    for (const line of supports) {
      const x=line.x1;
      if (x<piece.x||x>piece.x+piece.w) continue;
      const start=Math.max(line.y1,piece.y), end=Math.min(line.y2,piece.y+piece.h);
      const extent=end-start;
      if (extent<=0) continue;
      const screwX=x===piece.x?x+15:x===piece.x+piece.w?x-15:x;
      // Отрезаем пустоты окон/дверей. На стыке двух листов остаются
      // два раздельных ряда на полке стойки.
      const notches=piece.notches.filter(hole=>screwX>hole.x&&screwX<hole.x+hole.w).sort((a,b)=>a.y-b.y);
      let cursor=start;
      for(const hole of notches){
        const endOfSolid=Math.min(end,hole.y);
        for(const y of screwCoordinates(cursor,endOfSolid,step))place(screwX,y,line.type==='ua');
        cursor=Math.max(cursor,hole.y+hole.h);
      }
      for(const y of screwCoordinates(cursor,end,step))place(screwX,y,line.type==='ua');
    }
    for (const line of out.lines) {
      if (line.type!=='rail'||line.y1===0||line.y1===h||line.y1<piece.y||line.y1>piece.y+piece.h) continue;
      const start=Math.max(line.x1,piece.x),end=Math.min(line.x2,piece.x+piece.w);
      const y=line.y1===piece.y?line.y1+15:line.y1===piece.y+piece.h?line.y1-15:line.y1;
      for(const x of screwCoordinates(start,end,step)){
        if(!piece.notches.some(hole=>x>hole.x&&x<hole.x+hole.w&&y>hole.y&&y<hole.y+hole.h))place(x,y,false);
      }
    }
  }
  const screwCounts=new Map<number,{total:number;ua:number}>();
  for(const screw of screwsByPosition.values()){
    const counts=screwCounts.get(screw.piece.layer)??{total:0,ua:0};
    if(screw.ua)counts.ua++;else counts.total++;
    screwCounts.set(screw.piece.layer,counts);
  }
  for(const [layer,{total,ua}] of screwCounts){
    const fastener=input.boardType==='sapphire'?'Шуруп КНАУФ XTN 3,9 × '+(layer===1?23:38)+' мм':screwName(layer===1?25:35);
    row(out,fastener,total,'шт.','screwPack');
    const key='Саморезы обшивки, слой '+layer+' (шт.)';
    out.stats[key]=Number(out.stats[key]??0)+total+ua;
    row(out,'Шуруп КНАУФ TB 3,5 × '+(layer===1?25:35)+' мм',ua,'шт.','screwPack');
  }
  out.notes.push('Обшивка вертикальная. Размеры обшивки учитывают монтажные зазоры 10 мм от пола и 5 мм от потолка. Площади выше показаны по геометрии.');
  if (backing.size) out.notes.push('Вставки ПН рассчитаны для однослойной обшивки. Соединение металла по принятому узлу выполняют просекателем; шурупы для вставок в эту закупку не включены.');
  if (openings.length) issue(out,'Перед монтажом проверьте отгибы и крепление перемычек и смещение швов в углах проёмов по рабочему узлу.');
}

function cutRun(out: Result, length: number, fixed: number, main: boolean, odd: boolean, avoid: number[], previous: number[]) {
  const stock=out.input.ceilingStock;
  const minPiece=200, clear=80;
  const target=odd?stock-250:stock;
  if(length<=stock){profile(out,pp,stock,length,main?'основной ПП':'несущий ПП');return [];}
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
      const cost=prev.cost+1e8+Math.min(Math.pow(distance-target,2),Math.pow(distance-(stock-target||stock/2),2));
      if(cost<(paths.get(to)?.cost??Infinity))paths.set(to,{cost,from});
    }
  }
  let cuts=[length];
  if(!paths.has(length)){
    issue(out,'Для одного или нескольких ПП не найдена безопасная позиция стыка по выбранной сетке. Подберите другую длину или покажите план монтажнику.');
    return [];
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
  if (!valid(extra,0,50) || !valid(drop,5,10000)) {
    issue(out,'Укажите нагрузку от 0 кг/м² и опускание от 5 до 10 000 мм.');
    return;
  }
  const grids=ceilingGrids(input.layers,extra);
  if (!grids.length) {
    issue(out,'Полная нагрузка выше 50 кг/м². Требуется проектный расчёт каркаса и узла подвеса.');
    return;
  }
  const grid=grids[0];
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
  const layouts=grids.map(grid=> {
    const plan:Result={...out,issues:[],profiles:[],lines:[],points:[],stats:{}};
    const main=centered(h,grid.mainStep,grid.mainEdge);
    const hang=centered(w,grid.hangerStep,grid.hangerEdge);
    const splices=ceilingFrame(plan,main,hang,carry,w,h);
    return {plan,grid,main,hang,splices,count:packProfiles(plan.profiles).length};
  });
  layouts.sort((a,b)=>a.plan.issues.length-b.plan.issues.length||a.count-b.count
    ||a.main.length*a.hang.length-b.main.length*b.hang.length||a.splices-b.splices);
  const choice=layouts[0], {main,hang,splices}=choice, selected=choice.grid;
  out.lines.push(...choice.plan.lines);out.points.push(...choice.plan.points);
  out.profiles.push(...choice.plan.profiles);
  choice.plan.issues.forEach(message=>issue(out,message));
  const useful=(main.length*w+carry.length*h)/1000, purchased=choice.count*input.ceilingStock/1000;
  out.notes.push('Сравнены '+layouts.length+' сочетаний из таблицы П 112 для нагрузки. Выбран вариант с меньшей потребностью в заготовках, при равенстве — с меньшим количеством подвесов.');
  const hangers=main.length*hang.length;
  out.stats={'Расчётная масса (кг/м²)':round(selected.mass),'Основные ПП (линий)':main.length,'Основные ПП (м)':round(main.length*w/1000),
    'Несущие ПП (линий)':carry.length,'Несущие ПП (м)':round(carry.length*h/1000),
    'Точки подвеса':hangers,'Полезный метраж ПП (м)':round(useful),'Закупленный метраж ПП до запаса, отдельный потолок (м)':round(purchased),
    'Остатки ПП (м)':round(purchased-useful),'Использование ПП (%)':round(100*useful/purchased),
    'ПП к покупке с запасом, отдельный потолок (шт.)':ceil(choice.count*1.1),
    'ПП до запаса (м/м²)':round(useful/out.area),'Подвесы до запаса (шт./м²)':round(hangers/out.area),
    'Шаг основных / несущих / подвесов, до (мм)':selected.mainStep+' / '+selected.carrierStep+' / '+selected.hangerStep,
    'Двухуровневые соединения':main.length*carry.length,'Продольные стыки':splices};
  row(out,twoLevel,main.length*carry.length,'шт.','fittingPack');
  row(out,coupler,splices,'шт.','fittingPack');
  hangerKit(out,hangers);
  row(out,'Лента разделительная КНАУФ 50 мм',2*(w+h)/1000,'м','tapeRoll');
  for (const piece of out.sheets) {
    const lines=carry.filter(x=>x>=piece.x&&x<=piece.x+piece.w).length;
    const step=piece.layer<input.layers?fastenerSteps.ceilingFirst:fastenerSteps.ceilingFinal;
    row(out,screwName(piece.layer===1?25:35),lines*screwLine(piece.h,step,15),'шт.','screwPack');
  }
  out.notes.push('Монтаж без периметрального ПН, с разделительной лентой. ГСП-А укладывается поперёк несущих ПП. На плане показаны оси профилей. Точные зазоры сверяют при разметке.');
}

function ceilingFrame(out:Result,main:number[],hang:number[],carry:number[],w:number,h:number){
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
  return splices;
}

export function calculate(input: Input): Result {
  const out: Result = {input,code:system(input),width:0,height:0,area:0,net:0,skin:0,returns:0,
    issues:[],notes:[],holes:[],sheets:[],profiles:[],lines:[],points:[],supplies:[],stats:{}};
  if (![1,2].includes(input.layers)||![2000,2500,2700,3000].includes(input.board)||![300,400,600].includes(input.step)
    ||![50,75,100].includes(input.section)||![input.guide,input.ceilingStock].every(n=>[2000,2500,3000,4000].includes(n))||![2000,2500,3000,3500,4000].includes(input.stud)) {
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
export type SettingErrors = Partial<Record<keyof Settings, string>>;

export function validateSettings(settings: Settings): SettingErrors {
  const errors: SettingErrors = {};
  const tape = decimal(settings.tapeRoll);
  if (!valid(tape, 0.1, 100000)) {
    errors.tapeRoll = 'Длина рулона: укажите число от 0,1 до 100 000 м.';
  }
  const intFields: Array<[Exclude<keyof Settings, 'tapeRoll'>, string]> = [
    ['screwPack', 'Шурупов в упаковке: укажите целое число от 1 до 100 000.'],
    ['anchorPack', 'Анкеров / дюбелей в упаковке: укажите целое число от 1 до 100 000.'],
    ['fittingPack', 'Соединителей / деталей в упаковке: укажите целое число от 1 до 100 000.']
  ];
  for (const [key, message] of intFields) {
    const value = decimal(settings[key]);
    if (!valid(value, 1, 100000) || !Number.isInteger(value)) {
      errors[key] = message;
    }
  }
  return errors;
}

export function purchase(results:Result[], settings:Settings) {
  const sheets=packSheets(results.flatMap(result=>result.sheets));
  const profiles=packProfiles(results.flatMap(result=>result.profiles));
  const settingErrors=validateSettings(settings);
  const invalidPacks=Object.keys(settingErrors) as (keyof Settings)[];
  const settingIssues=invalidPacks.map(key=>settingErrors[key]!).filter(Boolean);
  const exact=combine([...results.filter(result=>result.input.mode==='measure').flatMap(result=>result.supplies),
    ...sheets.map(sheet=>({label:boardName(sheet.stock,sheet.material),qty:1,unit:'шт.' as const})),
    ...profiles.map(piece=>({label:piece.material+' · '+piece.stock+' мм',qty:1,unit:'шт.' as const}))]);
  const estimate=combine(results.filter(result=>result.input.mode==='area').flatMap(result=>result.supplies));
  function totals(items:Supply[]) {
    return items.map(item=>{
      const reserve=round(item.qty*1.1);
      const needed=item.unit==='шт.'?ceil(reserve):reserve;
      if (item.pack && settingErrors[item.pack]) {
        return {...item,qty:round(item.qty),reserve,needed,size:0,boxes:0,buy:0,invalidPack:true};
      }
      const size=item.pack?decimal(settings[item.pack]):1;
      return {...item,qty:round(item.qty),reserve,needed,size,boxes:ceil(needed/size),buy:round(ceil(needed/size)*size),invalidPack:false};
    });
  }
  return {
    sheets,
    profiles,
    rows:totals(exact),
    estimates:totals(estimate),
    partial:results.some(result=>result.issues.length>0)||settingIssues.length>0,
    settingErrors,
    settingIssues,
    invalidPacks
  };
}
export type PurchaseRow = ReturnType<typeof purchase>['rows'][number];
