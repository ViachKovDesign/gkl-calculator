import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, purchase, validateSettings } from '../.compiled/calc.js';
import { packProfiles, packSheets } from '../.compiled/cut.js';
import { defaultSettings, makeInput } from '../.compiled/model.js';
import { buyText } from '../.compiled/render.js';
import { ceilingGrid, noniusTop } from '../.compiled/rules.js';

const build = (kind, values={}) => calculate({...makeInput(kind),...values});
const order = (...results) => purchase(results,defaultSettings);
const named = (rows, words) => rows.find(row=>row.label.includes(words));
const opening = {type:'door',x:'1,4',width:'0,9',height:'2',bottom:'0',weight:'25',returns:false};

test('С 625: направляющие, четыре линии ленты, свободный край и два шага',()=>{
  const wall=build('lining');
  assert.equal(wall.code,'С 625');
  assert.equal(wall.stats['ПН на полу и потолке (м)'],9.6);
  assert.equal(wall.stats['Оси стоек базовой сетки'],9);
  assert.equal(build('lining',{step:400}).stats['Оси стоек базовой сетки'],13);
  assert.deepEqual(Object.values(wall.tape),[4.8,4.8,2.5,2.5]);
  assert.equal(named(order(wall).rows,'Дихтунгсбанд').reserve,16.06);
  assert.equal(named(order(build('lining',{left:'free'})).rows,'Дихтунгсбанд').qty,12.1);
});
test('Перегородка: по одному или по два слоя с каждой стороны и единый каркас',()=>{
  const single=build('partition');
  const double=build('partition',{layers:2});
  assert.equal(single.skin,24);
  assert.equal(double.skin,48);
  assert.equal(single.profiles.length,double.profiles.length);
  assert.ok(order(double).rows.some(row=>row.label.includes('TN 3,5 × 35')));
});
test('Перегородка с дверью 900 × 2000: площадь, UA, вырезы и крепёж по слоям',()=>{
  const single=build('partition',{openings:[opening]});
  const double=build('partition',{layers:2,openings:[opening]});
  assert.equal(single.skin,20.4);
  assert.equal(double.skin,40.8);
  assert.equal(double.profiles.filter(part=>part.material.includes('UA')).length,2);
  assert.equal(double.stats['ПН на полу и потолке (м)'],8.7);
  assert.equal(double.stats['Шаг шурупов · слой 1 (мм)'],750);
  assert.equal(double.stats['Шаг шурупов · слой 2 (мм)'],250);
  assert.ok(double.sheets.some(piece=>piece.notches.length));
  for(const face of [1,2]) for(const layer of [1,2]){
    const pieces=double.sheets.filter(piece=>piece.face===face&&piece.layer===layer);
    const actual=pieces.reduce((sum,p)=>sum+p.w*p.h-p.notches.reduce((cut,b)=>cut+b.w*b.h,0),0);
    assert.equal(actual,4800*2485-900*1990);
  }
});
test('Равная площадь, разные направляющие; приближённый режим не строит карту',()=>{
  const first=build('lining',{length:'6',height:'2'});
  const second=build('lining',{widthMode:'area',area:'12',height:'3'});
  assert.equal(first.area,second.area);
  assert.equal(second.width,4000);
  assert.equal(first.stats['ПН на полу и потолке (м)'],12);
  assert.equal(second.stats['ПН на полу и потолке (м)'],8);
  const estimate=build('partition',{mode:'area',area:'12,0',layers:2});
  assert.equal(estimate.skin,48);
  assert.equal(estimate.profiles.length,0);
  assert.equal(order(estimate).rows.length,0);
  assert.equal(named(order(estimate).estimates,'2500').qty,16);
});
test('П 112.1, 4 × 3, опускание 470 мм, 13,4 кг/м²',()=>{
  // 4 основных линии: отступы по 100 мм и 3 пролёта по 933/934 мм.
  // По 5 подвесов: отступы по 150 мм и 4 пролёта по 925 мм.
  // Обязательные оси несущих: 100, 1000, 2500, 3500, 3900 мм.
  // Разделение пролётов длиннее 500 мм добавляет 600, 1500, 2000, 3000 мм.
  const ceiling=build('ceiling');
  assert.equal(ceiling.issues.length,0);
  assert.equal(ceiling.stats['Основные ПП (м)'],16);
  assert.equal(ceiling.stats['Несущие ПП (м)'],27);
  assert.equal(ceiling.stats['Точки подвеса'],20);
  assert.equal(ceiling.stats['Двухуровневые соединения'],36);
  assert.equal(ceiling.stats['Продольные стыки'],4);
  const {rows}=order(ceiling);
  assert.equal(named(rows,'Нониус-шплинт').qty,40);
  assert.equal(named(rows,'Анкер-клин').qty,20);
  assert.equal(named(rows,'КНАУФ 400 мм').qty,20);
  assert.equal(ceiling.stats['До верхнего уровня основного ПП (мм)'],403.5);
});
test('П 112.1, 6 × 2, неизменная площадь и иной план; подбор по диапазону',()=>{
  const ceiling=build('ceiling',{length:'6',width:'2',drop:'520'});
  assert.equal(ceiling.area,12);
  assert.equal(ceiling.stats['Основные ПП (м)'],18);
  assert.equal(ceiling.stats['Несущие ПП (м)'],26);
  assert.equal(ceiling.stats['Точки подвеса'],21);
  assert.equal(ceiling.stats['Двухуровневые соединения'],39);
  assert.equal(ceiling.stats['Продольные стыки'],6);
  assert.equal(named(order(ceiling).rows,'Анкер-клин').qty,21);
  assert.ok(!named(order(ceiling).rows,'Нониус-шплинт'));
  assert.ok(ceiling.issues.some(issue=>issue.includes('паспортный диапазон')));
  const manual=build('ceiling',{length:'6',width:'2',drop:'520',topLength:'500',topMin:'450',topMax:'550'});
  assert.equal(named(order(manual).rows,'КНАУФ 500 мм').qty,21);
  assert.equal(named(order(manual).rows,'Нониус-шплинт').qty,42);
});
test('П 112: нагрузка меняет шаг подвесов, два слоя меняют высоту',()=>{
  assert.equal(ceilingGrid(1,0).hangerStep,1050);
  assert.equal(ceilingGrid(1,10).hangerStep,800);
  assert.equal(ceilingGrid(2,10).hangerStep,700);
  assert.equal(ceilingGrid(2,50),undefined);
  assert.equal(noniusTop(470,1).clearance,403.5);
  assert.equal(noniusTop(470,2).clearance,391);
  const double=build('ceiling',{layers:2,slab:'hollow'});
  assert.equal(double.skin,24);
  assert.ok(double.issues.some(issue=>issue.includes('основания')));
  assert.ok(!named(order(double).rows,'Анкер-клин'));
});
test('Оба листа и три длины профилей, короткая стойка и допустимость сечений',()=>{
  for(const board of [2000,2500]) for(const stock of [2000,2500,3000]){
    const ceiling=build('ceiling',{board,ceilingStock:stock});
    const {sheets,profiles}=order(ceiling);
    assert.ok(sheets.every(bin=>bin.stock===board));
    assert.ok(profiles.every(bin=>bin.stock===stock&&bin.free>=0));
    assert.ok(sheets.every(bin=>bin.cuts.every(cut=>cut.box.x+cut.box.w<=1200&&cut.box.y+cut.box.h<=board)));
  }
  const short=build('partition',{stud:2000});
  assert.equal(short.stats['Для цельной стойки выбрана заготовка ПС (мм)'],2500);
  assert.ok(named(order(short).rows,'КНАУФ-профиль ПС'));
  assert.ok(build('lining',{section:50}).issues.some(issue=>issue.includes('таблице высот')));
  assert.equal(build('partition',{section:50,height:'3'}).stats['Допустимая высота по таблице (мм)'],3000);
  assert.ok(build('partition',{section:50,height:'3.001'}).issues.some(issue=>issue.includes('Высота')));
});
test('Невозможный проём и крепёж в смешанные основания',()=>{
  const result=build('partition',{openings:[{...opening,x:'4,2'}],mounts:{
    floor:{support:'wood',fixing:'gun'},top:{support:'concrete',fixing:'anchor'},
    left:{support:'solidBrick',fixing:'anchor'},right:{support:'hollow',fixing:'anchor'}
  }});
  assert.equal(result.holes.length,0);
  assert.ok(result.issues.some(issue=>issue.includes('выходит за плоскость')));
  assert.ok(result.issues.some(issue=>issue.includes('пистолета')));
  assert.ok(result.issues.some(issue=>issue.includes('Правая стена')));
  assert.ok(named(order(result).rows,'Анкер-клин'));
  assert.ok(named(order(result).rows,'Дюбель-гвоздь'));
});
test('Общие отрезки и обрезки учитываются один раз; запас добавляется к общей базе',()=>{
  const parts=['A','B','C'].map(id=>({id,owner:id,material:'ПН 75',stock:3000,length:1000}));
  assert.deepEqual(packProfiles(parts).map(bin=>[bin.cuts.length,bin.free]),[[3,0]]);
  const pieces=['A','B','C'].map(owner=>({id:owner,owner,face:1,layer:1,stock:2500,across:false,x:0,y:0,w:400,h:2400,notches:[]}));
  assert.equal(packSheets(pieces).length,1);
  const wall1=build('lining',{length:'0,6',height:'2'});
  const wall2=build('lining',{length:'0,6',height:'2'});
  const both=order(wall1,wall2);
  assert.equal(named(both.rows,'КНАУФ-лист').qty,1);
  assert.equal(named(both.rows,'КНАУФ-лист').buy,2);
  assert.equal(named(both.rows,'Дихтунгсбанд').buy,30);
  assert.equal(named(order(build('lining')).rows,'КНАУФ-профиль ПС').buy,10);
});


test('Вся зона перекрытия горизонтальных швов выдерживает смещение 400 мм',()=>{
  for(const height of ['2.7','6','8','10']){
    const result=build('partition',{length:'2',height,layers:2,section:100,step:300,steel:0.7,boardType:'sapphire',stud:4000});
    for(const a of result.sheets.filter(piece=>piece.layer===1&&piece.y>10)){
      for(const b of result.sheets.filter(piece=>piece.layer===2&&piece.y>10&&piece.face===a.face)){
        if(a.x<b.x+b.w&&b.x<a.x+a.w)assert.ok(Math.abs(a.y-b.y)>=400);
      }
    }
  }
});
test('Вставки ПН есть у однослойных стен с поперечным стыком',()=>{
  for(const kind of ['partition','lining']){
    const base={length:'4',height:'2.75'};
    assert.ok(build(kind,base).stats['Вставки ПН, шт.']>0);
    assert.equal(build(kind,{...base,layers:2}).stats['Вставки ПН, шт.'],0);
    assert.equal(build(kind,{...base,board:3000}).stats['Вставки ПН, шт.'],0);
  }
});
test('Опускание 120–900 мм: прямой, нониус и непроверенные рабочие диапазоны',()=>{
  const results=[120,200,300,500,600,900].map(drop=>build('ceiling',{drop:String(drop)}));
  assert.deepEqual(results.map(result=>result.stats['До верхнего уровня основного ПП (мм)']),[53.5,133.5,233.5,433.5,533.5,833.5]);
  assert.ok(named(order(results[0]).rows,'Подвес прямой универсальный'));
  assert.ok(named(order(results[3]).rows,'КНАУФ 400 мм'));
  for(const i of [1,2,4,5])assert.ok(results[i].issues.some(issue=>issue.includes('паспортный диапазон')));
  assert.ok(build('ceiling',{drop:'120',hanger:'nonius'}).issues.length);
  assert.ok(build('ceiling',{drop:'500',hanger:'direct'}).issues.length);
  const quick=build('ceiling',{mode:'area',area:'100',perimeter:'40',drop:'500'});
  const {estimates}=order(quick);
  assert.equal(named(estimates,'Анкер-клин').qty,130);
  assert.equal(named(estimates,'КНАУФ 400 мм').qty,130);
  assert.equal(named(estimates,'Нониус-шплинт').qty,260);
  assert.equal(named(estimates,'Лента разделительная').qty,40);
  assert.equal(named(order(build('lining',{mode:'area',area:'11'})).estimates,'Дюбель-гвоздь').qty,17.6);
});
test('Высоты, предложение альтернативы и материалы насадки ПС',()=>{
  const options={length:'2.4',layers:2,section:100,step:300,steel:0.7,boardType:'sapphire',stud:4000};
  for(const height of ['3.2','4','6','8','10']){
    const r=build('partition',{...options,height});
    const studs=r.profiles.filter(part=>part.material.includes('ПС'));
    assert.equal(r.issues.length,0);
    assert.equal(r.stats['Допустимая высота по таблице (мм)'],10000);
    const axes=r.stats['Оси с учётом швов и проёмов'];
    assert.equal(axes,9);
    assert.equal(studs.reduce((sum,part)=>sum+part.length,0),axes*(Number(height)*1000-10)+1000*r.points.length);
    const counts=new Map();
    for(const point of r.points)counts.set(point.y,(counts.get(point.y)??0)+1);
    assert.ok([...counts.values()].every(count=>count<=Math.floor(axes/5)));
    if(Number(height)>4)assert.ok(r.points.length>=axes);
    else assert.equal(r.points.length,0);
  }
  const tall=build('partition',{height:'10'});
  assert.equal(tall.alternative.boardType,'sapphire');
  assert.ok(tall.sheets.length);
  assert.ok(!tall.profiles.length);
  const lining=build('lining',{height:'10'});
  assert.ok(lining.issues.some(issue=>issue.includes('С 623')));
});
test('П 112.1 на 100 м²: метраж, заготовки, проверка каждой карты реза',()=>{
  for(const [stock,quantity,joints] of [[3000,116,93],[4000,88,62]]){
    const r=build('ceiling',{length:'10',width:'10',drop:'500',ceilingStock:stock});
    const p=order(r);
    assert.equal(r.issues.length,0);
    assert.equal(r.stats['Полезный метраж ПП (м)'],310);
    assert.equal(r.stats['Точки подвеса'],120);
    assert.equal(r.stats['Двухуровневые соединения'],210);
    assert.equal(r.stats['Продольные стыки'],joints);
    assert.equal(p.profiles.length,quantity);
    assert.equal(p.profiles.flatMap(bin=>bin.cuts).length,r.profiles.length);
    for(const bin of p.profiles)assert.equal(bin.cuts.reduce((sum,part)=>sum+part.length,0)+bin.free,stock);
  }
});
test('Геометрия комнаты и закупка по четырём вариантам',()=>{
  for(const [layers,lined,expected] of [[1,false,24],[2,false,35],[1,true,49],[2,true,58]]){
    const ceiling=build('ceiling',{length:'7.5',width:'5',drop:'500'});
    const partitions=Array.from({length:2},()=>build('partition',{length:'2',height:'2.7',right:'free',layers}));
    const walls=lined?[5,7.5,5,7.5].map(length=>build('lining',{length:String(length),height:'2.7'})):[];
    assert.equal(ceiling.area,37.5);
    assert.equal(partitions.reduce((sum,wall)=>sum+wall.skin,0),layers===1?21.6:43.2);
    assert.equal(walls.reduce((sum,wall)=>sum+wall.area,0),lined?67.5:0);
    assert.equal(named(order(ceiling,...partitions,...walls).rows,'КНАУФ-лист').buy,expected);
  }
});
test('Некорректные упаковки не подменяются молча на 1 и явно помечают закупку ошибкой',()=>{
  const wall=build('lining');
  const bad={tapeRoll:'0',screwPack:'12,5',anchorPack:'-5',fittingPack:'abc'};
  const errors=validateSettings(bad);
  assert.ok(errors.tapeRoll);
  assert.ok(errors.screwPack);
  assert.ok(errors.anchorPack);
  assert.ok(errors.fittingPack);
  const res=purchase([wall],bad);
  assert.equal(res.partial,true);
  assert.equal(res.settingIssues.length,4);
  const tape=named(res.rows,'Дихтунгсбанд');
  assert.equal(tape.invalidPack,true);
  assert.equal(tape.buy,0);
  assert.ok(buyText(tape).includes('Уточните упаковку'));
  const screw=named(res.rows,'Шуруп');
  assert.equal(screw.invalidPack,true);
  assert.ok(buyText(screw).includes('Уточните упаковку'));
  // Независимые от упаковок позиции (листы, профили) остаются рассчитанными
  const board=named(res.rows,'КНАУФ-лист');
  assert.equal(board.invalidPack,false);
  assert.ok(board.buy>0);
});
test('Некорректные значения размеров, нагрузки, периметра и диапазона нониуса дают явные ошибки',()=>{
  for(const badLength of ['','0','-2','abc','50']){
    const r=build('lining',{length:badLength});
    assert.equal(r.area,0);
    assert.equal(r.supplies.length,0);
    assert.ok(r.issues.length>0);
  }
  const badCeilingArea=build('ceiling',{mode:'area',area:'20',extra:'-5',perimeter:'abc',drop:'470'});
  assert.ok(badCeilingArea.issues.some(msg=>msg.includes('нагрузку')));
  assert.ok(badCeilingArea.issues.some(msg=>msg.includes('периметр')));
  const badManualTop=build('ceiling',{drop:'470',topLength:'450',topMin:'500',topMax:'400'});
  assert.ok(badManualTop.issues.some(msg=>msg.includes('верхней части нониуса')));
});
