import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, purchase } from '../.compiled/calc.js';
import { packProfiles, packSheets } from '../.compiled/cut.js';
import { defaultSettings, makeInput } from '../.compiled/model.js';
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
  // 5 основных линий на ширине 3 м, по 5 подвесов на длине 4 м.
  // Обязательные оси несущих: 100, 1000, 2500, 3500, 3900 мм.
  // Разделение пролётов длиннее 500 мм добавляет 600, 1500, 2000, 3000 мм.
  const ceiling=build('ceiling');
  assert.equal(ceiling.issues.length,0);
  assert.equal(ceiling.stats['Основные ПП (м)'],20);
  assert.equal(ceiling.stats['Несущие ПП (м)'],27);
  assert.equal(ceiling.stats['Точки подвеса'],25);
  assert.equal(ceiling.stats['Двухуровневые соединения'],45);
  assert.equal(ceiling.stats['Продольные стыки'],5);
  const {rows}=order(ceiling);
  assert.equal(named(rows,'Нониус-шплинт').qty,50);
  assert.equal(named(rows,'Анкер-клин').qty,25);
  assert.equal(named(rows,'КНАУФ 400 мм').qty,25);
  assert.equal(ceiling.stats['До верха основного ПП (мм)'],403.5);
});
test('П 112.1, 6 × 2, неизменная площадь и иной план; подбор по диапазону',()=>{
  const ceiling=build('ceiling',{length:'6',width:'2',drop:'520'});
  assert.equal(ceiling.area,12);
  assert.equal(ceiling.stats['Основные ПП (м)'],24);
  assert.equal(ceiling.stats['Несущие ПП (м)'],26);
  assert.equal(ceiling.stats['Точки подвеса'],28);
  assert.equal(ceiling.stats['Двухуровневые соединения'],52);
  assert.equal(ceiling.stats['Продольные стыки'],8);
  assert.equal(named(order(ceiling).rows,'Анкер-клин').qty,28);
  assert.equal(named(order(ceiling).rows,'Нониус-шплинт').qty,56);
  assert.ok(ceiling.issues.some(issue=>issue.includes('Верхняя часть')));
  const manual=build('ceiling',{length:'6',width:'2',drop:'520',topLength:'500',topMin:'450',topMax:'550'});
  assert.equal(named(order(manual).rows,'КНАУФ 500 мм').qty,28);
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
  assert.ok(short.issues.some(issue=>issue.includes('2490')));
  assert.ok(!named(order(short).rows,'КНАУФ-профиль ПС'));
  assert.ok(build('lining',{section:50}).issues.some(issue=>issue.includes('С 625')));
  assert.ok(build('partition',{section:50,height:'3'}).issues.some(issue=>issue.includes('Высота')));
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
