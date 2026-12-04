import { type PurchaseRow, type Result, purchase } from './calc.js';
import { format, type Settings } from './model.js';

export const esc = (value: unknown) => String(value).replace(/[&<>"']/g, character => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[character] ?? character));
const fmt = (n:number) => esc(format(n));

export function table(rows: PurchaseRow[]) {
  if (!rows.length) return '<p class="note">Здесь появятся материалы после ввода замеров.</p>';
  return '<div class="table-wrap" role="region" tabindex="0" aria-label="Ведомость материалов"><table><thead><tr><th>Материал</th><th>База</th><th>С запасом 10%</th><th>К покупке</th></tr></thead><tbody>'
    + rows.map(row => '<tr><td>'+esc(row.label)+'</td><td>'+fmt(row.qty)+' '+row.unit+'</td><td>'+fmt(row.reserve)+' '+row.unit+'</td><td><strong'+(row.invalidPack?' class="cell-error"':'')+'>'+esc(buyText(row))+'</strong></td></tr>').join('')
    + '</tbody></table></div>';
}
export function buyText(row: PurchaseRow) {
  if (row.invalidPack) return 'Уточните упаковку (нужно ' + format(row.needed) + ' ' + row.unit + ')';
  const total = format(row.buy) + ' ' + row.unit;
  if (row.pack === 'tapeRoll') return format(row.boxes) + ' рул. × ' + format(row.size) + ' м';
  return row.size === 1 ? total : format(row.boxes) + ' уп. × ' + format(row.size) + ' шт. (' + total + ')';
}

function metric(label:string, value:number) {
  return '<div class="metric"><span>'+label+'</span><strong>'+fmt(value)+' м²</strong></div>';
}
function stats(result: Result) {
  const entries = Object.entries(result.stats);
  if (!entries.length && !result.tape) return '';
  const metrics = [...entries,...(result.tape ? Object.entries(result.tape).map(([place,value]) => ['Лента · '+place,format(value)+' м'] as const) : [])];
  return '<details class="details-block"><summary>Каркас, крепёж и примыкания</summary><div class="table-wrap" role="region" tabindex="0" aria-label="Каркас, крепёж и примыкания"><table><tbody>'
    + metrics.map(([key,value])=>'<tr><td>'+esc(key)+'</td><td>'+ (typeof value === 'number'?fmt(value):esc(value)) +'</td></tr>').join('')
    + '</tbody></table></div></details>';
}
const lineColor = {main:'#136b5b',carrier:'#375f97',stud:'#136b5b',rail:'#496551',ua:'#99542a'};
const pointColor = {hanger:'#a73f23',join:'#375f97',splice:'#802a83'};

function plan(result: Result, selection: string) {
  const {width,height}=result;
  if (!width || !height || !result.lines.length) return '';
  const size=Math.max(width,height),stroke=Math.max(8,size/330);
  const upright=result.input.kind!=='ceiling';
  const vertical=(y:number)=>upright?height-y:y;
  const rectY=(y:number,h:number)=>upright?height-y-h:y;
  const show=result.sheets.filter(piece=>piece.face+':'+piece.layer===selection);
  const maskId='open-'+result.input.id.replace(/[^a-z0-9_-]/gi,'');
  const parts=show.map((piece,i)=>{
    const label=piece.id.split(' · ').at(-1) ?? '';
    const text=piece.w>size/13&&piece.h>size/13
      ? '<text x="'+(piece.x+piece.w/2)+'" y="'+(rectY(piece.y,piece.h)+piece.h/2)+'" font-size="'+(size/50)+'" text-anchor="middle" dominant-baseline="central" fill="#1b422f">'+esc(label)+'</text>' : '';
    return '<rect x="'+piece.x+'" y="'+rectY(piece.y,piece.h)+'" width="'+piece.w+'" height="'+piece.h+'" fill="'+(i%2?'#dcebd6':'#e9f2e4')+'" stroke="#769081" stroke-width="'+stroke+'"/>'+text;
  }).join('');
  const holes=result.holes.map(hole=>'<rect x="'+hole.x+'" y="'+rectY(hole.y,hole.h)+'" width="'+hole.w+'" height="'+hole.h+'" fill="black"/>').join('');
  const marks = result.points.map(point => '<circle cx="'+point.x+'" cy="'+vertical(point.y)+'" r="'+stroke*(point.type==='hanger'?3.5:2.1)+'" fill="'+pointColor[point.type]+'"/>').join('');
  const choices=[...new Set(result.sheets.map(piece=>piece.face+':'+piece.layer))];
  const choose=choices.length?'<div class="switch" aria-label="Сторона и слой схемы"><button type="button" class="button" data-action="plan" data-value="frame" aria-pressed="'+(selection==='frame')+'">Каркас</button>'
    +choices.map(choice=>{const [side,layer]=choice.split(':');return '<button type="button" class="button" data-action="plan" data-value="'+choice+'" aria-pressed="'+(selection===choice)+'">'+(upright?'Сторона '+side+' · ':'')+'Слой '+layer+'</button>';}).join('')+'</div>':'';
  const lines=result.lines.map(line=>'<line x1="'+line.x1+'" y1="'+vertical(line.y1)+'" x2="'+line.x2+'" y2="'+vertical(line.y2)+'" stroke="'+lineColor[line.type]+'" opacity="'+(show.length?.48:.95)+'" stroke-width="'+stroke*1.5+'"/>').join('');
  return '<details class="details-block diagram"><summary>'+(upright?'Схема каркаса и листов':'План потолка')+'</summary>'+choose
    +'<div class="drawing"><svg viewBox="'+[-stroke*2,-stroke*2,width+stroke*4,height+stroke*4].join(' ')+'" role="img" aria-label="Схема в масштабе '+width+' на '+height+' миллиметров">'
    +(holes?'<defs><mask id="'+maskId+'" maskUnits="userSpaceOnUse" x="0" y="0" width="'+width+'" height="'+height+'"><rect width="'+width+'" height="'+height+'" fill="white"/>'+holes+'</mask></defs>':'')
    +'<rect width="'+width+'" height="'+height+'" fill="#f2f6ed" stroke="#496551" stroke-width="'+stroke+'"/>'
    +(holes?'<g mask="url(#'+maskId+')">':'<g>')+parts+'</g>'+lines+marks+'</svg></div>'
    +'<div class="legend"><b>'+fmt(width)+' × '+fmt(height)+' мм</b>'
    +(upright?'<span><i class="swatch" style="background:#136b5b"></i>стойки</span><span><i class="swatch" style="background:#99542a"></i>UA</span><span><i class="swatch" style="background:#802a83"></i>стыки ПС</span><span>Контур листа и вырез показаны на слое</span>'
      :'<span><i class="swatch" style="background:#136b5b"></i>основные ПП</span><span><i class="swatch" style="background:#375f97"></i>несущие ПП и пересечения</span><span><i class="swatch" style="background:#a73f23"></i>подвесы</span><span><i class="swatch" style="background:#802a83"></i>стыки ПП</span>')
    +'</div></details>';
}

export function cuts(data: ReturnType<typeof purchase>, owner?: string) {
  const sheets = data.sheets.filter(sheet=>!owner||sheet.cuts.some(cut=>cut.piece.owner===owner));
  const profiles = data.profiles.filter(bin=>!owner||bin.cuts.some(cut=>cut.owner===owner));
  if (!sheets.length&&!profiles.length) return '';
  const head='<div class="table-wrap" role="region" tabindex="0" aria-label="Карта раскроя"><table class="cut-table"><thead><tr><th>Заготовка</th><th>Детали</th><th>Остатки</th></tr></thead><tbody>';
  const tail='</tbody></table></div>';
  const item=(id:string,description:string,remainder:string)=>'<tr><td>'+id+'</td><td><ul>'+description+'</ul></td><td>'+remainder+'</td></tr>';
  const dims=(w:number,h:number)=>esc(w+' × '+h+' мм');
  const list=(parts:string[])=>parts.map(part=>'<li>'+part+'</li>').join('');
  let content='<details class="details-block"><summary>Карта раскроя · '+sheets.length+' листов / '+profiles.length+' профилей</summary>';
  if (sheets.length) content+='<h3>Листы</h3><p class="note">Координаты на заготовке даны от левого верхнего угла. Резаные стыки требуют подготовки кромок по узлу.</p>'+head
    +sheets.map(sheet=>item('#'+sheet.number+' · '+sheet.stock+' мм',list(sheet.cuts.map(cut=>{
      const {piece,box}=cut;
      return esc(piece.id)+' · сторона '+piece.face+', слой '+piece.layer+' · '+dims(box.w,box.h)
        +' · X '+box.x+', Y '+box.y+(piece.notches.length?' · вырезы '+piece.notches.map(notch=>dims(notch.w,notch.h)+' у X '+(notch.x-piece.x)+', Y '+(notch.y-piece.y)).join('; '):'')
        +(cut.factory.length?' · заводская кромка '+cut.factory.join(' и '):' · резаные кромки');
    })),sheet.free.length?sheet.free.map(free=>dims(free.w,free.h)+' @ '+free.x+', '+free.y).join('<br>'):'—')).join('')+tail;
  if (profiles.length) content+='<h3>Профили</h3>'+head
    +profiles.map(bin=>item('#'+bin.number+' · '+bin.stock+' мм',list(bin.cuts.map(cut=>esc(cut.id)+' · '+cut.length+' мм')),bin.free+' мм')).join('')+tail;
  return content+'</details>';
}

export function renderResult(result: Result, settings: Settings, selection: string) {
  const own=purchase([result],settings);
  const rows=result.input.mode==='area'?own.estimates:own.rows;
  const hardError=!result.area && result.issues.length>0;
  const notices=result.issues.length ? '<div class="notice'+(hardError?' error':'')+'"'+(hardError?' role="alert"':'')+'><strong>'
    +(hardError?'Ошибка в исходных данных':result.input.mode==='area'?'Ориентировочная оценка':'Ведомость частичная')+'</strong><ul>'
    +result.issues.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul></div>':'';
  const packNotice=own.settingIssues.length && rows.some(row=>row.invalidPack)
    ? '<div class="notice error" role="alert"><strong>Некорректные настройки упаковок</strong><ul>'
      +own.settingIssues.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul></div>'
    : '';
  return '<div class="section-head"><div><h2>'+esc(result.input.name)+'</h2><span class="badge">КНАУФ '+esc(result.code)+'</span></div></div>'
    +(result.area?'<div class="metrics">'+metric('Площадь конструкции',result.area)+metric('После вычета проёмов',result.net)+metric('Обшивка всех сторон и слоёв',result.skin)+'</div>':'')
    +(result.width?'<p class="note">Размер плоскости '+fmt(result.width/1000)+' × '+fmt(result.height/1000)+' м'+(result.returns?' · откосы '+fmt(result.returns)+' м²':'')+'</p>':'')
    +notices+(result.alternative?'<p class="note">Табличный вариант: '+esc(result.alternative.label)
    +'</p><button class="button" type="button" data-action="alternative">Пересчитать по табличной конфигурации</button>':'')
    +result.notes.map(text=>'<p class="note">'+esc(text)+'</p>').join('')
    +plan(result,selection)+stats(result)+packNotice+table(rows);
}
