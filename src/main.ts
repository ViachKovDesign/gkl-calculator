import { calculate, purchase, validateSettings } from './calc.js';
import {
  boardTypeValues,
  boardValues,
  decimal,
  edgeValues,
  fixingValues,
  hangerValues,
  isOneOf,
  kindValues,
  kinds,
  layerValues,
  makeId,
  makeInput,
  mm,
  modeValues,
  mountKeys,
  openingTypeValues,
  profileLengthValues,
  sectionValues,
  settingKeys,
  steelValues,
  stepValues,
  studLengthValues,
  supportValues,
  system,
  valid,
  widthModeValues,
  type Input,
  type OpeningInput,
  type Settings
} from './model.js';
import { buyText, cuts, esc, renderResult, table } from './render.js';
import { noniusLengths, sources } from './rules.js';
import { createProjectStore } from './storage.js';

const store = createProjectStore();
const state = store.state;
let selection = '1:1';
let backupFailed = false;
let noticeKey = '';
const element = (id:string)=>document.getElementById(id)!;
const editor=element('editor'), shopping=element('shopping'), result=element('result');
const chooser=element('typeChooser'), storageNotice=element('storageNotice');
const addButton=document.querySelector<HTMLButtonElement>('button[data-action="add"]')!;
function setChooserOpen(open:boolean){
  chooser.hidden=!open;
  addButton.setAttribute('aria-expanded',String(open));
}
const supportOptions=[['concrete','Монолитный бетон'],['solidBrick','Полнотелый кирпич'],
  ['hollow','Пустотное основание / газобетон'],['wood','Дерево'],['unknown','Уточню позже']];
const fixOptions=[['anchor','Анкер / дюбель'],['gun','Гвоздь для пистолета']];
const options=(values: readonly (string | number)[])=>values.map(value=>[value,value]);
const lengths=options(profileLengthValues);
const studLengths=options(studLengthValues);
const hangerChoices=[['auto','Автоподбор'],['nonius','Нониус'],['direct','Прямой подвес']];
const current=()=>state.items.find(input=>input.id===state.active);
function renderStorageStatus() {
  element('saveStatus').textContent = store.statusMessage;
  const shouldShow = store.autosavePaused && (store.loadStatus === 'unavailable' || store.protectedRaw !== undefined);
  const nextKey = shouldShow
    ? [store.loadStatus, String(backupFailed), String(Boolean(store.pendingState)), store.protectedRaw ?? '', store.issues.join('|')].join('::')
    : '';
  if (nextKey === noticeKey) return;
  noticeKey = nextKey;
  if (!shouldShow) {
    storageNotice.hidden = true;
    storageNotice.innerHTML = '';
    return;
  }
  storageNotice.hidden = false;
  if (store.loadStatus === 'unavailable') {
    storageNotice.innerHTML = '<strong>Не удалось прочитать хранилище браузера</strong>'
      + '<p>Автосохранение приостановлено, чтобы не перезаписать возможные ранее сохранённые данные. Изменения действуют только до закрытия страницы.</p>'
      + '<div class="actions">'
      + button('recheck-storage', 'Проверить хранилище', '', undefined, 'primary')
      + button('overwrite-raw', 'Перезаписать хранилище', '', undefined, 'danger')
      + '</div>';
    return;
  }
  if (store.loadStatus === 'conflict' && store.protectedRaw !== undefined) {
    const savedItems = store.pendingState?.items ?? [];
    const preview = savedItems.slice(0, 3).map(item => item.name).join(', ') + (savedItems.length > 3 ? '…' : '');
    const summary = savedItems.length
      ? 'В браузере найдено конструкций: ' + savedItems.length + (preview ? ' (' + preview + ')' : '') + '.'
      : 'В браузере найден сохранённый пустой проект.';
    storageNotice.innerHTML = '<strong>В хранилище найден ранее сохранённый проект</strong>'
      + '<p>' + esc(summary) + ' Выберите, какой вариант оставить, чтобы возобновить автосохранение.</p>'
      + '<div class="actions">'
      + button('load-saved', 'Загрузить сохранённый проект', '', undefined, 'primary')
      + button('save-backup', 'Сохранить текущий с резервной копией')
      + button('copy-raw', 'Скопировать сохранённую запись')
      + (backupFailed ? button('overwrite-raw', 'Перезаписать без резервной копии', '', undefined, 'danger') : '')
      + '</div>'
      + detail('Показать сохранённую запись', '<textarea readonly rows="5" aria-label="Исходная сохранённая запись">' + esc(store.protectedRaw) + '</textarea>');
    return;
  }
  if (store.protectedRaw === undefined) {
    storageNotice.hidden = true;
    storageNotice.innerHTML = '';
    return;
  }
  const heading = store.loadStatus === 'recovered'
    ? 'Сохранённый проект загружен с исправлениями'
    : 'Не удалось прочитать сохранённый проект';
  const hasPendingRecovered = store.loadStatus === 'recovered' && store.pendingState !== undefined;
  storageNotice.innerHTML = '<strong>' + esc(heading) + '</strong>'
    + '<p>Исходная запись в браузере сохранена без изменений, автосохранение приостановлено, чтобы не перезаписать её случайно.</p>'
    + (store.issues.length ? '<ul>' + store.issues.map(text => '<li>' + esc(text) + '</li>').join('') + '</ul>' : '')
    + '<div class="actions">'
    + (hasPendingRecovered ? button('load-saved', 'Загрузить восстановленный проект', '', undefined, 'primary') : '')
    + button('save-backup', 'Сохранить текущий проект с резервной копией', '', undefined, hasPendingRecovered ? '' : 'primary')
    + button('copy-raw', 'Скопировать исходную запись')
    + (backupFailed ? button('overwrite-raw', 'Перезаписать без резервной копии', '', undefined, 'danger') : '')
    + '</div>'
    + detail('Показать исходную запись', '<textarea readonly rows="5" aria-label="Исходная сохранённая запись">' + esc(store.protectedRaw) + '</textarea>');
}
function persist() {
  store.save();
  renderStorageStatus();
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
    return '<div class="opening" role="group" aria-label="Проём '+(index+1)+'"><div class="editor-head"><h3>Проём '+(index+1)+'</h3>'+button('remove-opening','Удалить проём',String(index))+'</div>'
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
    return '<fieldset class="mount-group"><legend>'+esc(label)+'</legend>'+fields(select('mount.'+key+'.support','Основание',mount.support,supportOptions),
      select('mount.'+key+'.fixing','Крепёж профиля',mount.fixing,fixOptions))+'</fieldset>';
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

function syncSettingsInputs(){
  for(const key of settingKeys){
    const control=shopping.querySelector<HTMLInputElement>('input[data-key="settings.'+key+'"]');
    if(control) control.value=state.settings[key];
  }
}
function invalidEditorKeys(input:Input|undefined):Set<string>{
  const bad=new Set<string>();
  if(!input) return bad;
  const flat=input.kind==='ceiling';
  if(input.mode==='area'){
    if(!valid(decimal(input.area),0.01,1000)) bad.add('area');
    if(flat){
      if(!valid(decimal(input.drop),5,10000)) bad.add('drop');
      if(!valid(decimal(input.extra),0,50)) bad.add('extra');
      const perim=(input.perimeter??'').trim();
      if(perim && !valid(decimal(perim),0.1,1000)) bad.add('perimeter');
    }
  } else if(flat){
    if(!valid(mm(input.length),500,14999)) bad.add('length');
    if(!valid(mm(input.width),500,14999)) bad.add('width');
    if(!valid(decimal(input.drop),5,10000)) bad.add('drop');
    if(!valid(decimal(input.extra),0,50)) bad.add('extra');
  } else {
    const h=mm(input.height);
    if(!valid(h,300,10000)) bad.add('height');
    if(input.widthMode==='area'){
      const a=decimal(input.area);
      const w=valid(h,300,10000)?Math.round(a*1e6/h):NaN;
      if(!valid(a,0.09,300)||!valid(w,300,30000)) bad.add('area');
    } else if(!valid(mm(input.length),300,30000)){
      bad.add('length');
    }
    const w=input.widthMode==='area'&&valid(h,300,10000)?Math.round(decimal(input.area)*1e6/h):mm(input.length);
    if(valid(w,300,30000)&&valid(h,300,10000)){
      input.openings.forEach((opening,idx)=>{
        const p='opening.'+idx+'.';
        const ox=mm(opening.x), oy=opening.type==='door'?0:mm(opening.bottom), ow=mm(opening.width), oh=mm(opening.height);
        if(!valid(ox,1,w)||ox+ow>=w) bad.add(p+'x');
        if(opening.type==='window'&&(!valid(oy,1,h)||oy+oh>=h)) bad.add(p+'bottom');
        if(!valid(ow,100,w)||ox+ow>=w) bad.add(p+'width');
        if(!valid(oh,100,h)||oy+oh>=h) bad.add(p+'height');
      });
    }
  }
  if(flat){
    const hasManualTop=[input.topLength,input.topMin,input.topMax].some(value=>value.trim()!=='');
    if(hasManualTop){
      const tl=decimal(input.topLength), tmin=decimal(input.topMin), tmax=decimal(input.topMax);
      if(!noniusLengths.some(value=>value===tl)) bad.add('topLength');
      if(!valid(tmin,1,10000)||(valid(tmax,1,10000)&&tmax<tmin)) bad.add('topMin');
      if(!valid(tmax,1,10000)||(valid(tmin,1,10000)&&tmax<tmin)) bad.add('topMax');
    }
  }
  return bad;
}
function syncFieldValidity(){
  const settingErrors=validateSettings(state.settings);
  for(const key of settingKeys){
    const control=shopping.querySelector<HTMLInputElement>('input[data-key="settings.'+key+'"]');
    if(!control) continue;
    if(settingErrors[key]) control.setAttribute('aria-invalid','true');
    else control.removeAttribute('aria-invalid');
  }
  const bad=invalidEditorKeys(current());
  for(const control of editor.querySelectorAll<HTMLInputElement>('input[data-key]')){
    const key=control.dataset.key??'';
    if(bad.has(key)) control.setAttribute('aria-invalid','true');
    else control.removeAttribute('aria-invalid');
  }
}
function assess(){
  const results=state.items.map(calculate);
  return {results,data:purchase(results,state.settings)};
}
function renderResults(){
  const {results,data}=assess();
  const selected=results.find(item=>item.input.id===state.active);
  const resultOpen=opened(result), rowsRoot=element('purchaseRows'), rowsOpen=opened(rowsRoot);
  result.innerHTML=selected?renderResult(selected,state.settings,selection)+'<p class="note">Карта ниже показывает заготовки из общего раскроя объекта, включая совместное использование остатков. Таблица выше — самостоятельный заказ этой конструкции.</p>'+cuts(data,selected.input.id):'<p class="note">Добавьте конструкцию, чтобы получить схему и ведомость.</p>';
  const problemNames=results.filter(item=>item.issues.length>0).map(item=>'«'+item.input.name+'»');
  const settingAlert=data.settingIssues.length
    ? '<div class="notice error" role="alert"><strong>Проверьте настройки упаковок</strong><ul>'+data.settingIssues.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul></div>'
    : '';
  const partialAlert=problemNames.length
    ? '<div class="notice" role="alert">Ведомость объекта частичная. Проверьте замечания в расчётах: '+esc(problemNames.join(', '))+'.</div>'
    : '';
  rowsRoot.innerHTML=settingAlert+partialAlert
    +table(data.rows)
    +(data.estimates.length?'<h3>Ориентир по конструкциям без замеров</h3>'+table(data.estimates):'')
    +(results.length?'<p class="note">Запас 10% добавляется к общей базе. Карта раскроя объединяет совместимые остатки. Ведомости по отдельным конструкциям рассчитаны как самостоятельные заказы.</p>':'')
    +cuts(data)
    +(results.length?detail('Ведомости по конструкциям',results.map(item=>'<h3>'+esc(item.input.name)+'</h3>'+table(item.input.mode==='area'?purchase([item],state.settings).estimates:purchase([item],state.settings).rows)).join('')):'');
  reopen(result,resultOpen);reopen(rowsRoot,rowsOpen);
  syncFieldValidity();
}

element('sources').innerHTML='<p class="note">Таблицы КНАУФ задают расход в быстрой оценке и ограничения выбранной системы. При замерах материал считается по геометрии и карте раскроя. Запас 10% и упаковки относятся к закупке.</p>'
  +'<ul>'+Object.values(sources).map(([name,url])=>'<li><a href="'+esc(url)+'" target="_blank" rel="noreferrer">'+esc(name)+'</a></li>').join('')+'</ul>';

const textInputKeys = new Set<keyof Input>([
  'name', 'length', 'height', 'width', 'area', 'drop', 'extra', 'perimeter', 'topLength', 'topMin', 'topMax'
]);
const openingTextKeys = new Set<keyof OpeningInput>(['x', 'bottom', 'width', 'height', 'weight']);

function updateValue(target:HTMLInputElement|HTMLSelectElement){
  const key=target.dataset.key;
  if(!key) return;
  const [zone,index,property]=key.split('.');
  const input=current();
  if(zone==='settings') {
    if(!isOneOf(index,settingKeys)) return;
    state.settings[index]=target.value;
  } else if(input&&zone==='mount') {
    if(!isOneOf(index,mountKeys)) return;
    if(property==='support'&&isOneOf(target.value,supportValues)) input.mounts[index].support=target.value;
    else if(property==='fixing'&&isOneOf(target.value,fixingValues)) input.mounts[index].fixing=target.value;
    else return;
  } else if(input&&zone==='opening') {
    const idx=Number(index);
    const opening=Number.isInteger(idx)?input.openings[idx]:undefined;
    if(!opening) return;
    if(property==='returns'&&target instanceof HTMLInputElement&&target.type==='checkbox') opening.returns=target.checked;
    else if(property==='type'&&isOneOf(target.value,openingTypeValues)) opening.type=target.value;
    else if(openingTextKeys.has(property as keyof OpeningInput)) opening[property as 'x'|'bottom'|'width'|'height'|'weight']=target.value;
    else return;
  } else if(input){
    const num=Number(target.value);
    if(key==='board'&&isOneOf(num,boardValues)) input.board=num;
    else if(key==='section'&&isOneOf(num,sectionValues)) input.section=num;
    else if(key==='step'&&isOneOf(num,stepValues)) input.step=num;
    else if(key==='guide'&&isOneOf(num,profileLengthValues)) input.guide=num;
    else if(key==='stud'&&isOneOf(num,studLengthValues)) input.stud=num;
    else if(key==='ceilingStock'&&isOneOf(num,profileLengthValues)) input.ceilingStock=num;
    else if(key==='steel'&&isOneOf(num,steelValues)) input.steel=num;
    else if(key==='boardType'&&isOneOf(target.value,boardTypeValues)) input.boardType=target.value;
    else if(key==='hanger'&&isOneOf(target.value,hangerValues)) input.hanger=target.value;
    else if(key==='widthMode'&&isOneOf(target.value,widthModeValues)) input.widthMode=target.value;
    else if((key==='left'||key==='right')&&isOneOf(target.value,edgeValues)) input[key]=target.value;
    else if(key==='slab'&&isOneOf(target.value,supportValues)) input.slab=target.value;
    else if(textInputKeys.has(key as keyof Input)) input[key as 'name'|'length'|'height'|'width'|'area'|'drop'|'extra'|'perimeter'|'topLength'|'topMin'|'topMax']=target.value;
    else return;
  } else return;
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
async function copyRaw(){
  const raw=store.protectedRaw;
  if(raw===undefined) return;
  try {
    await navigator.clipboard.writeText(raw);
    tell('Исходная запись скопирована');
  } catch {
    const details=storageNotice.querySelector<HTMLDetailsElement>('details');
    if(details) details.open=true;
    const area=storageNotice.querySelector<HTMLTextAreaElement>('textarea');
    if(area){area.focus();area.select();}
    tell('Исходную запись можно скопировать из поля ниже');
  }
}
async function copy(){
  const {data}=assess();
  const lines=(rows:typeof data.rows)=>rows.map(row=>row.label+' — '+buyText(row));
  const text=[data.partial?'Калькулятор гипсокартона · частичная ведомость':'Калькулятор гипсокартона · список закупки',
    ...lines(data.rows),...(data.estimates.length?['Ориентировочная оценка по площади',...lines(data.estimates)]:[])].join('\n');
  try {
    if(!data.rows.length&&!data.estimates.length){tell('Добавьте материалы для копирования.');return;}
    await navigator.clipboard.writeText(text);
    tell(data.settingIssues.length?'Список скопирован, но проверьте ошибки в настройках упаковок.':'Список скопирован');
  } catch {
    const root=element('purchaseRows');
    let box=root.querySelector<HTMLDivElement>('[data-copy-fallback]');
    if(!box){
      box=document.createElement('div');
      box.dataset.copyFallback='true';
      box.className='copy-fallback';
      const label=document.createElement('label');
      label.textContent='Список для ручного копирования';
      const area=document.createElement('textarea');
      area.readOnly=true;area.rows=6;area.setAttribute('aria-label','Список для копирования');
      label.append(area);box.append(label);root.prepend(box);
    }
    const area=box.querySelector<HTMLTextAreaElement>('textarea')!;
    area.value=text;area.focus();area.select();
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
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!chooser.hidden){
    setChooserOpen(false);
    addButton.focus();
  }
});
document.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  const act=button?.dataset.action, value=button?.dataset.value??'';
  if(!act) return;
  const input=current();
  if(act==='add'){setChooserOpen(chooser.hidden);return;}
  if(act==='copy'){void copy();return;}
  if(act==='copy-raw'){void copyRaw();return;}
  if(act==='recheck-storage'){
    const res=store.recheckStorage();
    backupFailed=false;
    renderStorageStatus();
    tell(res.ok?'Доступ к хранилищу восстановлен, проект сохранён.':res.message);
    return;
  }
  if(act==='load-saved'){
    if(store.loadFromStorage()){
      backupFailed=false;
      selection='1:1';
      syncSettingsInputs();
      renderStorageStatus();
      sidebar();renderEditor();renderResults();
      tell(store.autosavePaused?'Восстановленный проект загружен. Сохраните его вручную, чтобы возобновить автосохранение.':'Сохранённый проект загружен.');
    }
    return;
  }
  if(act==='save-backup'){
    const res=store.saveWithBackup();
    backupFailed=res.status==='backup-failed';
    renderStorageStatus();
    tell(res.ok?'Текущий проект сохранён, исходная запись перенесена в резервную копию.':res.message);
    return;
  }
  if(act==='overwrite-raw'){
    const prompt=store.loadStatus==='unavailable'
      ? 'Перезаписать хранилище текущим проектом? Если в браузере уже был сохранённый проект, он будет потерян.'
      : 'Перезаписать сохранённую запись текущим проектом без резервной копии?';
    if(!window.confirm(prompt))return;
    const res=store.overwriteWithoutBackup();
    backupFailed=false;
    renderStorageStatus();
    tell(res.ok?'Текущий проект сохранён.':res.message);
    return;
  }
  if(act==='print'){showPrint();return;}
  if(act==='new'){
    if(!isOneOf(value,kindValues)) return;
    const added=makeInput(value);
    state.items.push(added);state.active=added.id;setChooserOpen(false);selection='1:1';
  } else if(act==='select'){
    if(!state.items.some(item=>item.id===value)) return;
    state.active=value;selection='1:1';
  } else if(act==='duplicate'&&input){
    const created={...structuredClone(input),id:makeId(),name:input.name+' (копия)'};
    state.items.push(created);state.active=created.id;
  } else if(act==='remove'&&input){
    if(!window.confirm('Удалить конструкцию «'+input.name+'»?'))return;
    const index=state.items.indexOf(input);
    state.items.splice(index,1);state.active=state.items[Math.min(index,state.items.length-1)]?.id??'';
  } else if(act==='mode'&&input){
    if(!isOneOf(value,modeValues)) return;
    input.mode=value;
  } else if(act==='layer'&&input){
    const layer=Number(value);
    if(!isOneOf(layer,layerValues)) return;
    input.layers=layer;
  } else if(act==='alternative'&&input){
    const choice=calculate(input).alternative;
    if(choice&&isOneOf(choice.section,sectionValues)&&isOneOf(choice.step,stepValues)
      &&isOneOf(choice.steel,steelValues)&&isOneOf(choice.boardType,boardTypeValues)&&isOneOf(choice.layers,layerValues)) {
      Object.assign(input,{section:choice.section,step:choice.step,steel:choice.steel,boardType:choice.boardType,layers:choice.layers});
    }
  } else if(act==='add-opening'&&input) input.openings.push(defaultOpening());
  else if(act==='remove-opening'&&input){
    const idx=Number(value);
    if(!Number.isInteger(idx)||idx<0||idx>=input.openings.length) return;
    input.openings.splice(idx,1);
  } else if(act==='plan'){selection=value;renderResults();return;}
  else return;
  persist();sidebar();renderEditor();renderResults();
  if(act==='add-opening') editor.querySelectorAll<HTMLDetailsElement>('details')[0]?.setAttribute('open','');
});
renderStorageStatus();sidebar();renderEditor();renderResults();
