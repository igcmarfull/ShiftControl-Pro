// Pruebas de la rendición de isla: node src/modules/island-cash/island-cash-calc.test.js
const assert=require('assert');
const C=require('./island-cash-calc.js');
let n=0;const ok=(name,fn)=>{fn();n++;console.log('PASS',name)};

ok('sobre y totales',()=>{
  assert.strictEqual(C.envelopeTotal({20000:'1',10000:2,1000:'2',100:'4',50:'4',500:''}),42600);
  assert.strictEqual(C.envelopeTotal({3000:5}),0);
  const t=C.totals({rendible:'1.044.100',brinks:[{amount:'300.000'},{amount:300000},{amount:'$400.000'}],env:{20000:1,10000:2,1000:2,100:4,50:4}});
  assert.deepStrictEqual(t,{rendible:1044100,brinks:1000000,envelope:42600,rendered:1042600,diff:-1500});
});
ok('texto y tono de la diferencia',()=>{
  assert.strictEqual(C.diffText(0),'Cuadra');
  assert.strictEqual(C.diffText(-1500),'Faltan $1.500');
  assert.strictEqual(C.diffText(2000),'Sobran $2.000');
  assert.deepStrictEqual([C.tone(0),C.tone(300),C.tone(-1500),C.tone(-12800)],['ok','ok','warn','bad']);
});
ok('turno que se rinde: en curso o el último que terminó',()=>{
  const W={A:[-1,23,8],B:[0,7,8],C:[0,15,8]};
  const win=(date,code)=>{const [off,h,len]=W[code];const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+off);d.setHours(h,0,0,0);return {start:d,end:new Date(d.getTime()+len*3600000)}};
  const plans=[{date:'2026-12-22',code:'C'},{date:'2026-12-23',code:'C'},{date:'2026-12-24',code:'D'},{date:'2026-12-25',code:'A'}];
  // 22:40 del 23: está en el C.
  let s=C.pickShift(plans,new Date('2026-12-23T22:40:00'),win);
  assert.deepStrictEqual([s.date,s.code],['2026-12-23','C']);
  // 23:30 del 23: el C ya terminó, igual se rinde ese.
  s=C.pickShift(plans,new Date('2026-12-23T23:30:00'),win);
  assert.deepStrictEqual([s.date,s.code],['2026-12-23','C']);
  // 23:30 del 24: empezó la noche A del 25 (fecha del día en que termina).
  s=C.pickShift(plans,new Date('2026-12-24T23:30:00'),win);
  assert.deepStrictEqual([s.date,s.code],['2026-12-25','A']);
  // Día libre a mediodía: nada.
  assert.strictEqual(C.pickShift(plans,new Date('2026-12-24T13:00:00'),win),null);
});
ok('día de la administración: quién falta, totales y surtidor repetido',()=>{
  const rows=[
    {id:'r1',employee_id:'e1',employee_name:'Demo B',shift_date:'2026-12-23',shift_code:'C',difference:-1500,brinks_total:1000000,created_at:'2026-12-23T23:06:00Z',
      data:{brinks:[{},{},{}],novedades:[{type:'fuga',amount:15000,plate:'XY·ZW·34'},{type:'surtidor',pump:'4 · Diésel',text:'lento'}]}},
    {id:'r2',employee_id:'e2',employee_name:'Demo A',shift_date:'2026-12-23',shift_code:'B',difference:2000,brinks_total:1100000,created_at:'2026-12-23T15:05:00Z',
      data:{brinks:[{}],novedades:[{type:'surtidor',pump:'Surtidor 4',text:'tarda'}]}},
    {id:'r3',employee_id:'e3',employee_name:'Demo C',shift_date:'2026-12-22',shift_code:'B',difference:-12800,brinks_total:900000,data:{novedades:[{type:'fuga',amount:30000}]}}];
  const d=C.day(rows,[{employeeId:'e1',code:'C'},{employeeId:'e2',code:'B'},{employeeId:'e4',code:'A'}],'2026-12-23');
  assert.deepStrictEqual(d.list.map(r=>r.id),['r2','r1']);
  assert.deepStrictEqual(d.missing,[{employeeId:'e4',code:'A'}]);
  assert.deepStrictEqual([d.diff,d.brinks,d.vouchers,d.expected],[500,2100000,4,3]);
  assert.deepStrictEqual(d.novedades.filter(x=>x.type==='surtidor').map(x=>x.repeated),[2,2]);
  const f=C.fugas(rows,'2026-12');
  assert.deepStrictEqual([f.count,f.amount],[2,45000]);
  assert.deepStrictEqual(C.byPerson(rows,'2026-12').map(p=>[p.name,p.short,p.shortCount]),[['Demo C',12800,1],['Demo B',1500,1],['Demo A',0,0]]);
});
console.log(`${n} pruebas OK`);
