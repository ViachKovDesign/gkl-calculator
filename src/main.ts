import { calculate, purchase } from './calc.js';
import { defaultSettings, kinds, makeInput, system, type Input, type Kind, type OpeningInput, type Settings } from './model.js';
import { buyText, cuts, esc, renderResult, table } from './render.js';
import { sources } from './rules.js';

const storageKey='gkl-project-v1';
interface State { items: Input[]; active: string; settings: Settings }
function initial():State {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as State | null;
    if (saved && Array.isArray(saved.items)) return {...saved,settings:{...defaultSettings,...saved.settings}};
  } catch { /* an unavailable storage preserves the running session */ }
  const first=makeInput('lining');
  return {items:[first],active:first.id,settings:{...defaultSettings}};
}
const state=initial();
let selection='1:1';
const element = (id:string)=>document.getElementById(id)!;
const editor=element('editor'), shopping=element('shopping'), result=element('result');
const chooser=element('typeChooser');
const supportOptions=[['concrete','Монолитный бетон'],['solidBrick','Полнотелый кирпич'],
  ['hollow','Пустотное основание / газобетон'],['wood','Дерево'],['unknown','Уточню позже']];
const fixOptions=[['anchor','Анкер / дюбель'],['gun','Гвоздь для пистолета']];
const options=(values: readonly (string | number)[])=>values.map(value=>[value,value]);
const lengths=options([2000,2500,3000,4000]);
const studLengths=options([2000,2500,3000,3500,4000]);
const hangerChoices=[['auto','Автоподбор'],['nonius','Нониус'],['direct','Прямой подвес']];
const current=()=>state.items.find(input=>input.id===state.active);
function persist() {
  try { localStorage.setItem(storageKey,JSON.stringify(state)); }
  catch {element('saveStatus').textContent='Хранилище недоступно. Замеры доступны до закрытия страницы.';}
}
function field(key:string,label:string,value:unknown,inputMode='decimal') {
  return '<label>'+esc(label)+'<input data-key="'+key+'" inputmode="'+inputMode+'" value="'+esc(value)+'" autocomplete="off"></label>';
}
function select(key:string,label:string,value:unknown,choices:readonly (readonly unknown[])[]) {
  return '<label>'+esc(label)+'<select data-key="'+key+'">'+choices.map(([v,l])=>'<option value="'+esc(v)+'"'+(String(value)===String(v)?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
}
function button(action:string,label:string,value='',pressed?:boolean,style='') {
  return '<button type="button" class="button '+style+'" data-action="'+action+'" data-value="'+esc(value)+'"'+(pressed===undefined?'':' aria-pressed="'+pressed+'"')+'>'+esc(label)+'</button>';
}
function fields(...contents:string[]){return '<div class="fields">'+contents.join('')+'</div>';}
function detail(label:string,html:string){return '<details class="details-block"><summary>'+label+'</summary>'+html+'</details>';}

function openingEditor(input:Input) {
  return input.openings.map((opening,index)=>{
    const prefix='opening.'+index+'.';
    return '<div class="opening"><div class="editor-head"><h3>Проём '+(index+1)+'</h3>'+button('remove-opening','Удалить проём',String(index))+'</div>'
      +fields(select(prefix+'type','Тип',opening.type,[['door','Дверь'],['window','Окно']]),
        field(prefix+'x','От левого края, м',opening.x),field(prefix+'width','Ширина, м',opening.width),field(prefix+'height','Высота, м',opening.height),
        opening.type==='window'?field(prefix+'bottom','От пола до низа окна, м',opening.bottom):field(prefix+'weight','Масса полотна, кг',opening.weight),
        '<label class="check"><input type="checkbox" data-key="'+prefix+'returns"'+(opening.returns?' checked':'')+'>Учесть площадь откосов</label>')
      +'</div>';
  }).join('')+'<div class="actions" style="margin-top:10px">'+button('add-opening','＋ Добавить проём')+'</div>';
}

function opened(root:HTMLElement){return [...root.querySelectorAll('details')].filter(d=>d.open).map(d=>d.querySelector('summary')?.textContent?.split(' · ')[0]);}
function reopen(root:HTMLElement,openedNames:(string|undefined)[]) {
  for(const item of root.querySelectorAll('details')) item.open=openedNames.includes(item.querySelector('summary')?.textContent?.split(' · ')[0]);
}
function sidebar(){
  element('items').innerHTML=state.items.map(input=>'<button type="button" class="item" data-action="select" data-value="'+esc(input.id)+'" aria-current="'+(input.id===state.active)+'">'+esc(input.name)+'<small>'+esc(system(input))+' · '+esc(kinds[input.kind])+'</small></button>').join('');
}
chooser.innerHTML=Object.entries(kinds).map(([key,label])=>button('new',label,key)).join('');

function renderEditor(){
  const input=current();
  const details=opened(editor);
  if(!input){editor.innerHTML='<p class="note">Добавьте облицовку стены, перегородку или потолок.</p>';return;}
  const flat=input.kind==='ceiling';
  const areaLabel=input.kind==='partition'?'Площадь одной стороны перегородки, м²':'Площадь конструкции, м²';
  const modeArea=input.mode==='area';
  const modes='<div class="switch">'+button('mode','Расчёт по замерам','measure',!modeArea)+button('mode','Быстрая оценка по площади','area',modeArea)+'</div>';
  const width=input.widthMode==='area';
  const hanger=select('hanger','Подвес',input.hanger??'auto',hangerChoices);
  const dimensions=modeArea?flat
    ?fields(field('area',areaLabel,input.area),field('drop','Опускание до готового потолка, мм',input.drop),
      field('perimeter','Периметр потолка, м',input.perimeter??''),select('slab','Перекрытие',input.slab,supportOptions),hanger,
      field('extra','Доп. распределённая нагрузка, кг/м²',input.extra))
    :field('area',areaLabel,input.area):flat
    ?fields(field('length','Длина помещения, м',input.length),field('width','Ширина помещения, м',input.width),field('drop','Опускание потолка, мм',input.drop),field('extra','Доп. распределённая нагрузка, кг/м²',input.extra),select('slab','Перекрытие',input.slab,supportOptions),hanger)
    :fields(select('widthMode','Исходные замеры',input.widthMode,[['length','Длина и высота'],['area','Площадь до вычета и высота']]),
      width?field('area',areaLabel,input.area):field('length','Длина, м',input.length),field('height','Высота, м',input.height));
  const layerLabels=flat?['1 слой · П 112.1','2 слоя · П 112.2']:input.kind==='partition'
    ?['По 1 слою с каждой стороны','По 2 слоя с каждой стороны']:['1 слой с одной стороны','2 слоя с одной стороны'];
  const layers='<h3>Обшивка</h3><div class="switch">'+layerLabels.map((label,i)=>button('layer',label,String(i+1),input.layers===i+1)).join('')+'</div>';
  const stock=fields(select('board','Размер листа, мм',input.board,[2000,2500,2700,3000].map(size=>[size,size+' × 1200 мм'])),
    ...(flat?[select('ceilingStock','Длина заготовки ПП, мм',input.ceilingStock,lengths)]:[
      select('section','Ширина ПС / ПН, мм',input.section,options([50,75,100])),
      select('step','Шаг стоек, мм',input.step,options([300,400,600])),
      select('steel','Толщина стали ПС, мм',input.steel??0.6,[[0.6,'0,6'],[0.7,'0,7']]),
      select('boardType','Тип листа 12,5 мм',input.boardType??'standard',[['standard','ГСП-А'],['sapphire','Сапфир']]),
      select('guide','Длина заготовки ПН, мм',input.guide,lengths),
      select('stud','Длина заготовки ПС, мм',input.stud,studLengths)]));
  const sideOptions=[['wall','Примыкание к стене'],['free','Свободный край']];
  const joints=fields(select('left','Левый край',input.left,sideOptions),select('right','Правый край',input.right,sideOptions));
  const mounts=Object.entries({floor:'Пол',top:'Потолок',left:'Левая стена',right:'Правая стена'}).map(([key,label])=>{
    const mount=input.mounts[key as keyof Input['mounts']];
    return '<p class="muted">'+esc(label)+'</p>'+fields(select('mount.'+key+'.support','Основание',mount.support,supportOptions),
      select('mount.'+key+'.fixing','Крепёж профиля',mount.fixing,fixOptions));
  }).join('');
  const top=detail('Размер верхней части нониуса',
    '<p class="note">Автоподбор проверяет прямой универсальный подвес и документированный диапазон нониуса 400 мм. Для другой верхней детали КНАУФ (200–1000 мм, шаг 100 мм) задайте длину и документированный рабочий диапазон до верхнего уровня каркаса.</p>'
    +fields(field('topLength','Длина верхней детали, мм',input.topLength),field('topMin','Нижняя граница, мм',input.topMin),field('topMax','Верхняя граница, мм',input.topMax)));
  editor.innerHTML='<div class="editor-head"><div><h2>'+esc(flat?'Подвесной потолок П 112':kinds[input.kind])+'</h2><span class="badge">КНАУФ '+esc(system(input))+'</span></div><div class="actions">'
    +button('duplicate','Дублировать')+button('remove','Удалить','',undefined,'danger')+'</div></div>'
    +'<div class="fields">'+field('name','Название конструкции',input.name,'text')+'</div>'+modes+dimensions
    +(flat&&!modeArea?'<p class="note">Опускание измеряется от нижней поверхности перекрытия до лицевой поверхности готового потолка.</p>':'')
    +'<div class="details-block">'+layers+stock+'</div>'
    +(flat?top:joints+(modeArea?'':detail('Двери и окна'+(input.openings.length?' · '+input.openings.length:''),openingEditor(input))+detail('Основания и крепления',mounts)));
  reopen(editor,details);
}

const packLabels:Record<keyof Settings,string>={tapeRoll:'Длина рулона, м',screwPack:'Шурупов в упаковке, шт.',anchorPack:'Анкеров / дюбелей в упаковке, шт.',fittingPack:'Соединителей / деталей в упаковке, шт.'};
function settingsMarkup(){
  return detail('Рулоны и упаковки',fields(...Object.entries(packLabels).map(([key,label])=>field('settings.'+key,label,state.settings[key as keyof Settings]))));
}
shopping.innerHTML='<div class="section-head"><h2>Общая закупка</h2><div class="actions">'+button('copy','Скопировать список закупки','',undefined,'primary')+button('print','Печать / PDF')+'</div></div>'
  +settingsMarkup()+'<div id="purchaseRows"></div>';

function assess(){
  const results=state.items.map(calculate);
  return {results,data:purchase(results,state.settings)};
}
function renderResults(){
  const {results,data}=assess();
  const selected=results.find(item=>item.input.id===state.active);
  const resultOpen=opened(result), rowsRoot=element('purchaseRows'), rowsOpen=opened(rowsRoot);
  result.innerHTML=selected?renderResult(selected,state.settings,selection)+'<p class="note">Карта ниже показывает заготовки из общего раскроя объекта, включая совместное использование остатков. Таблица выше — самостоятельный заказ этой конструкции.</p>'+cuts(data,selected.input.id):'<p class="note">Добавьте конструкцию, чтобы получить схему и ведомость.</p>';
  rowsRoot.innerHTML=(data.partial?'<p class="notice">Ведомость объекта частичная. Проверьте замечания в расчётах конструкций.</p>':'')
    +table(data.rows)
    +(data.estimates.length?'<h3>Ориентир по конструкциям без замеров</h3>'+table(data.estimates):'')
    +(results.length?'<p class="note">Запас 10% добавляется к общей базе. Карта раскроя объединяет совместимые остатки. Ведомости по отдельным конструкциям рассчитаны как самостоятельные заказы.</p>':'')
    +cuts(data)
    +(results.length?detail('Ведомости по конструкциям',results.map(item=>'<h3>'+esc(item.input.name)+'</h3>'+table(item.input.mode==='area'?purchase([item],state.settings).estimates:purchase([item],state.settings).rows)).join('')):'');
  reopen(result,resultOpen);reopen(rowsRoot,rowsOpen);
}

element('sources').innerHTML='<p class="note">Таблицы КНАУФ задают расход в быстрой оценке и ограничения выбранной системы. При замерах материал считается по геометрии и карте раскроя. Запас 10% и упаковки относятся к закупке.</p>'
  +'<ul>'+Object.values(sources).map(([name,url])=>'<li><a href="'+esc(url)+'" target="_blank" rel="noreferrer">'+esc(name)+'</a></li>').join('')+'</ul>';

function updateValue(target:HTMLInputElement|HTMLSelectElement){
  const key=target.dataset.key;
  if(!key) return;
  const [zone,index,property]=key.split('.');
  const input=current();
  if(zone==='settings') state.settings[index as keyof Settings]=target.value;
  else if(input&&zone==='mount') Object.assign(input.mounts[index as keyof Input['mounts']],{[property]:target.value});
  else if(input&&zone==='opening') {
    const opening=input.openings[Number(index)];
    if(opening) Object.assign(opening,{[property]:target instanceof HTMLInputElement&&target.type==='checkbox'?target.checked:target.value});
  } else if(input){
    const numeric=['board','section','step','guide','stud','ceilingStock','steel'].includes(key);
    Object.assign(input,{[key]:numeric?Number(target.value):target.value});
  }
  persist();
  if(key==='name') sidebar();
  if(key==='widthMode'||key.endsWith('.type')) renderEditor();
  renderResults();
}
document.addEventListener('input',event=>{
  if(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)updateValue(event.target);
});
let toastTimer=0;
function tell(message:string){
  const box=element('actionStatus');
  box.textContent=message;box.hidden=false;
  clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>box.hidden=true,4200);
}
async function copy(){
  const {data}=assess();
  const lines=(rows:typeof data.rows)=>rows.map(row=>row.label+' — '+buyText(row));
  const text=[data.partial?'Калькулятор гипсокартона · частичная ведомость':'Калькулятор гипсокартона · список закупки',
    ...lines(data.rows),...(data.estimates.length?['Ориентировочная оценка по площади',...lines(data.estimates)]:[])].join('\n');
  try {
    if(!data.rows.length&&!data.estimates.length){tell('Добавьте материалы для копирования.');return;}
    await navigator.clipboard.writeText(text);
    tell('Список скопирован');
  } catch {
    const area=document.createElement('textarea');area.value=text;area.setAttribute('aria-label','Список для копирования');
    element('purchaseRows').prepend(area);area.focus();area.select();
    tell('Выделенный текст можно скопировать вручную');
  }
}
const defaultOpening=():OpeningInput=>({type:'door',x:'1,4',width:'0,9',height:'2',bottom:'0,9',weight:'25',returns:false});
function showPrint(){
  const nodes=[...document.querySelectorAll('details')].filter(item=>!item.open);
  nodes.forEach(item=>item.open=true);
  window.print();
  nodes.forEach(item=>item.open=false);
}
document.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  const act=button?.dataset.action, value=button?.dataset.value??'';
  if(!act) return;
  const input=current();
  if(act==='add'){chooser.hidden=!chooser.hidden;return;}
  if(act==='copy'){void copy();return;}
  if(act==='print'){showPrint();return;}
  if(act==='new'){
    const added=makeInput(value as Kind);
    state.items.push(added);state.active=added.id;chooser.hidden=true;selection='1:1';
  } else if(act==='select'){
    state.active=value;selection='1:1';
  } else if(act==='duplicate'&&input){
    const created={...structuredClone(input),id:crypto.randomUUID(),name:input.name+' (копия)'};
    state.items.push(created);state.active=created.id;
  } else if(act==='remove'&&input){
    if(!window.confirm('Удалить конструкцию «'+input.name+'»?'))return;
    const index=state.items.indexOf(input);
    state.items.splice(index,1);state.active=state.items[Math.min(index,state.items.length-1)]?.id??'';
  } else if(act==='mode'&&input)input.mode=value as Input['mode'];
  else if(act==='layer'&&input)input.layers=Number(value);
  else if(act==='alternative'&&input){
    const choice=calculate(input).alternative;
    if(choice)Object.assign(input,{section:choice.section,step:choice.step,steel:choice.steel,boardType:choice.boardType,layers:choice.layers});
  }
  else if(act==='add-opening'&&input)input.openings.push(defaultOpening());
  else if(act==='remove-opening'&&input)input.openings.splice(Number(value),1);
  else if(act==='plan'){selection=value;renderResults();return;}
  persist();sidebar();renderEditor();renderResults();
  if(act==='add-opening') editor.querySelectorAll<HTMLDetailsElement>('details')[0]?.setAttribute('open','');
});
sidebar();renderEditor();renderResults();
