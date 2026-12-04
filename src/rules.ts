import { decimal, type Input } from './model.js';

export const sources = {
  facing: ['С 61 · 21.03.2024', 'https://www.knauf.ru/upload/iblock/b9d/yben0d1xz643kgvl7hsbhlwp120q2rcq/15_IL_C61_Oblitsovka_sten_KNAUF_listami_21_03_2024_v01_Preview.pdf'],
  facingNodes: ['Альбом облицовок · 26.02.2025, таблица высот и узлы С 625 / С 626', 'https://www.knauf.ru/upload/iblock/89e/mwppvvllfaoda9tf2601ng1cyyjdbwgx/102_0007-Albom-RCH-_Oblitsovka-poelementnoy-sborki-iz-KNAUF_listov_-_26_02_2025_-v01-Preview.pdf'],
  partition: ['Альбом перегородок 102-0004 · 20.02.2025, табл. 13, стр. 11, и узел удлинения, стр. 33', 'https://www.knauf.ru/upload/iblock/63f/936zv4qrby4y3up0sxm600rjtgu8c7uo/102_0004-Albom-RCH-_Peregorodki-iz-KNAUF_listov_-_20_02_2025_-v01-Preview.pdf#page=13'],
  splice: ['Перегородки · удлинение стоек, 1.031.9-2.07.2-3, стр. 33', 'https://www.knauf.ru/upload/iblock/63f/936zv4qrby4y3up0sxm600rjtgu8c7uo/102_0004-Albom-RCH-_Peregorodki-iz-KNAUF_listov_-_20_02_2025_-v01-Preview.pdf#page=35'],
  direct: ['Прямой универсальный подвес · карточка КНАУФ', 'https://www.knauf.ru/catalog/komplektuyushchie/podvesy-soediniteli-udliniteli/podvesy/podves-pryamoy/kanuf-podves-pryamoy-universalnyy/'],
  ceiling: ['Альбом потолков · 18.02.2025, табл. 16, листы П 112.1 и П 112.2', 'https://www.knauf.ru/upload/iblock/16e/8h7c3z35upmxuw098s9cc2f9lnxpedfg/102_0003-Albom-RCH-_Potolki-iz-KNAUF_listov-i-KNAUF_superlistov_-_18_02_2025_-v01-Preview.pdf#page=32'],
  catalog: ['Облицовки С 61 · Комплектные системы, 07.04.2025, страница PDF 53', 'https://www.knauf.ru/upload/iblock/dad/6az63tnycolnyrldufi2uzm96e2teyxy/Katalog-KS-KNAUF-_07_04_2025_-v02-Preview.pdf#page=53'],
  partitionNorm: ['Перегородки С 11 · Комплектные системы, 07.04.2025, страница PDF 81', 'https://www.knauf.ru/upload/iblock/dad/6az63tnycolnyrldufi2uzm96e2teyxy/Katalog-KS-KNAUF-_07_04_2025_-v02-Preview.pdf#page=81'],
  nonius: ['Верхняя часть нониус-подвеса · карточка КНАУФ, диапазон регулировки', 'https://www.knauf.ru/catalog/komplektuyushchie/podvesy-soediniteli-udliniteli/podvesy/nonius-podves/knauf-nonius-podves-verkhnyaya-chast/'],
  anchor: ['Анкер-клин · карточка КНАУФ, 6×40 и основания', 'https://www.knauf.ru/catalog/krepyezhnye-izdeliya/ankery/knauf-anker-klin/']
} as const;


// П 112.1 / П 112.2, листы 1.045.9-2.08.1-2/3, стр. 30 и 34.
// Каждый ряд: шаг основных ПП и три допустимых шага подвеса по классу нагрузки.
const ceilingRows = [[800,1050,800,700],[900,1000,800,0],[1000,950,750,0],
  [1100,900,750,0],[1200,900,0,0],[700,1100,850,700],[600,1150,900,750],[500,1200,950,800]];

export function ceilingGrids(layers: number, extra: number) {
  const mass=3.2 + 10.2*layers + extra;
  const loadClass=mass<=15?1:mass<=30?2:mass<=50?3:0;
  return loadClass ? ceilingRows.flatMap(([mainStep,...steps]) => {
    const hangerStep=steps[loadClass-1];
    return hangerStep ? [{mass, mainStep, carrierStep:500, hangerStep, mainEdge:100, carrierEdge:100, hangerEdge:150}] : [];
  }) : [];
}
export const ceilingGrid = (layers:number, extra:number) => ceilingGrids(layers,extra)[0];

export const noniusLengths = [200,300,400,500,600,700,800,900,1000] as const;
export function noniusTop(drop: number, layers: number, verifiedLength = 0, min = 0, max = 0) {
  const clearance = drop - 2 * 27 - 12.5 * layers;
  const verified = noniusLengths.some(value=>value===verifiedLength) && min > 0 && max >= min;
  if (verified && clearance >= min && clearance <= max) return {clearance,length:verifiedLength,min,max};
  return {clearance,length:clearance >= 350 && clearance <= 450 ? 400 : 0,min:350,max:450};
}

export function suspension(input:Input, drop:number) {
  const top=noniusTop(drop,input.layers,decimal(input.topLength),decimal(input.topMin),decimal(input.topMax));
  const mode=input.hanger ?? 'auto';
  if(mode!=='nonius'&&top.clearance>=5&&top.clearance<=100)
    return {...top,kind:'direct' as const,min:5,max:100};
  if(mode!=='direct'&&top.length)
    return {...top,kind:'nonius' as const};
  return {...top,kind:'unknown' as const};
}

type WallCode = 'С 111'|'С 112'|'С 625'|'С 626';
interface HeightRow {
  code:WallCode; section:number; step:number; steel:0.6|0.7; boardType:'standard'|'sapphire';
  limit:number; source:string; studs:1; baseFixing:0; insulation:number;
}
// 102-0004, 20.02.2025, стр. 11, табл. 13. Одинарный ПС, несейсмические районы.
// Строки: шаг 600/400/300 для каждого сечения. Столбцы: ГСП/Сапфир при 0,6/0,7 мм.
const partitions = {
  'С 111': [[3,3.2,3.5,4],[3.85,4,4.2,4.5],[4.25,4.5,5,5.25],
    [4,4.5,4.75,5],[5,5.5,6,6.5],[6,6.5,7,7.25],[5,5.5,6,6.5],[6,6.5,7,7.5],[7,7.5,8,8.5]],
  'С 112': [[4,4.25,4.5,4.75],[5,5.25,5.5,5.75],[5.75,6,6.25,6.5],
    [5,5.5,6,6.5],[6,6.5,7,7.5],[7,7.5,8,8.5],[6.5,7,7.5,8],[7.5,8,8.5,9],[8.5,9,9.5,10]]
} as const;
// 102-0007, 26.02.2025, стр. 8–9, табл. 13. ПС 0,6 мм, ГСП-А 12,5 мм.
const linings = {
  'С 625': [0,0,0,4.8,5.7,6,6,6.3,6.9],
  'С 626': [3.3,3.9,4.5,4.8,5.7,6.3,6,6.6,7.2]
} as const;
const sections=[50,75,100], steps=[600,400,300];
const acoustics:Record<string,number[]>={'С 111':[50,50,75,50,75,50,75,100,50],
  'С 112':[50,50,75,50,75,50,50,75,100]};

const partitionRows:HeightRow[]=Object.entries(partitions).flatMap(([code,rows]) =>
  rows.flatMap((limits,i)=>limits.map((limit,j)=>({code:code as WallCode,section:sections[Math.floor(i/3)],
    step:steps[i%3],steel:j<2?0.6:0.7,boardType:j%2?'sapphire':'standard',limit:limit*1000,
    source:'102-0004, 20.02.2025, стр. 11, табл. 13',studs:1,baseFixing:0,insulation:acoustics[code][i]}))));
const liningRows:HeightRow[]=Object.entries(linings).flatMap(([code,limits]) =>
  limits.flatMap((limit,i)=>limit?[{code:code as WallCode,section:sections[Math.floor(i/3)],step:steps[i%3],
    steel:0.6,boardType:'standard',limit:limit*1000,source:'102-0007, 26.02.2025, стр. 8–9, табл. 13',
    studs:1,baseFixing:0,insulation:0}]:[]));
export const heightRows=[...partitionRows,...liningRows];

export function wallRule(input:Pick<Input,'kind'|'layers'|'section'|'step'|'steel'|'boardType'>) {
  const code:WallCode=input.kind==='partition'?(input.layers===2?'С 112':'С 111'):(input.layers===2?'С 626':'С 625');
  return heightRows.find(row=>row.code===code&&row.section===input.section&&row.step===input.step
    &&row.steel===(input.steel??0.6)&&row.boardType===(input.boardType??'standard'));
}
export function wallAlternative(input:Input,height:number) {
  const codes=input.kind==='partition'?['С 111','С 112']:['С 625','С 626'];
  const score=(row:HeightRow)=>Number(row.code!==codes[input.layers-1])*10
    +Number(row.boardType!==(input.boardType??'standard'))*4+Number(row.steel!==(input.steel??0.6))*3
    +Number(row.section!==input.section)*2+Number(row.step!==input.step);
  return heightRows.filter(row=>codes.includes(row.code)&&row.limit>=height).sort((a,b)=>score(a)-score(b)||a.limit-b.limit)[0];
}

export function doorUA(width: number, weight: number, section: number) {
  if (weight <= 0 || width > 1510) return undefined;
  const limits = width <= 1010 ? [50,75,100] : width <= 1260 ? [50,60,80] : [50,50,65];
  return weight <= limits[[50,75,100].indexOf(section)];
}

export const fastenerSteps = { wallFinal: 250, wallFirst: 750, ceilingFinal: 150, ceilingFirst: 500, boundary: 1000 };
export const norms = {
  'С 625': { board: 1, rail: 0.7, stud: 2, tape: 1.2, tn25: 14, tn35: 0 },
  'С 626': { board: 2, rail: 0.7, stud: 2, tape: 1.2, tn25: 6, tn35: 14 },
  'С 111': { board: 2, rail: 0.7, stud: 2, tape: 1.2, tn25: 29, tn35: 0 },
  'С 112': { board: 4, rail: 0.7, stud: 2, tape: 1.2, tn25: 13, tn35: 29 }
};
