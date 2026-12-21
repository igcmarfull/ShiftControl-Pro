// Pruebas de rounds-calc.js con datos ficticios.
// Uso: node src/modules/rounds/rounds-calc.test.js
const assert=require('assert');
const C=require('./rounds-calc.js');
let n=0;const t=(name,fn)=>{fn();n++;console.log('ok -',name)};
const at=(date,hm)=>new Date(`${date}T${hm}:00`).toISOString();

t('horas de ronda, también cruzando la medianoche',()=>{
  assert.deepStrictEqual(C.slots({start_time:'07:00',end_time:'10:00',every_minutes:60}).map(s=>s.label),['07:00','08:00','09:00']);
  assert.deepStrictEqual(C.slots({start_time:'22:00',end_time:'01:00',every_minutes:60}).map(s=>s.label),['22:00','23:00','00:00']);
  assert.strictEqual(C.slots({start_time:'07:00',end_time:'23:00',every_minutes:30}).length,32);
  assert.deepStrictEqual(C.slots({start_time:'x',end_time:'10:00',every_minutes:60}),[]);
});

t('a tiempo, atrasada, no hecha, ahora y pendiente',()=>{
  const p={id:'b',start_time:'07:00',end_time:'12:00',every_minutes:60};
  const d='2026-12-20';
  const scans=[{point_id:'b',scanned_at:at(d,'06:50'),status:'ok'},{point_id:'b',scanned_at:at(d,'08:35'),status:'papel'},{point_id:'x',scanned_at:at(d,'09:00'),status:'ok'}];
  const r=C.grade(p,d,scans,10*60+50);
  assert.deepStrictEqual(r.map(x=>x.status),['ok','late','miss','miss','now']);
  assert.strictEqual(C.grade(p,d,scans,9*60+50).pop().status,'next');
  assert.strictEqual(r[1].late,35);
  const s=C.day([p],d,scans,10*60+50);
  assert.deepStrictEqual([s.done,s.due,s.ok,s.late,s.miss,s.total],[2,4,1,1,2,5]);
  assert.strictEqual(s.onTime,0.5);
  assert.strictEqual(s.reports.length,1);
  assert.strictEqual(s.reports[0].point.id,'b');
  assert.deepStrictEqual(s.hours,[7,8,9,10,11]);
});

t('un escaneo cumple una sola ronda y el día cerrado marca lo que faltó',()=>{
  const p={id:'c',start_time:'07:00',end_time:'09:00',every_minutes:30};
  const d='2026-12-20';
  const r=C.grade(p,d,[{point_id:'c',scanned_at:at(d,'07:05'),status:'ok'}],null);
  assert.deepStrictEqual(r.map(x=>x.status),['ok','miss','miss','miss']);
});

t('ronda de noche: el escaneo después de medianoche cuenta para el día',()=>{
  const p={id:'n',start_time:'23:00',end_time:'02:00',every_minutes:60};
  const d='2026-12-20';
  const r=C.grade(p,d,[{point_id:'n',scanned_at:at('2026-12-21','00:10'),status:'ok'}],null);
  assert.deepStrictEqual(r.map(x=>x.status),['miss','ok','miss']);
});

t('punto apagado no cuenta',()=>{
  const s=C.day([{id:'a',start_time:'07:00',end_time:'09:00',every_minutes:60,active:false}],'2026-12-20',[],null);
  assert.strictEqual(s.total,0);assert.strictEqual(s.onTime,null);
});

t('dirección del código y lectura del código',()=>{
  const tk='0123456789abcdef0123456789abcdef';
  const url=C.codeUrl('https://demo.example/',tk);
  assert.strictEqual(url,`https://demo.example/?ronda=${tk}`);
  assert.strictEqual(C.tokenFrom(url),tk);
  assert.strictEqual(C.tokenFrom(tk.toUpperCase()),tk);
  assert.strictEqual(C.tokenFrom('https://demo.example/?ronda=abc'),'');
  assert.strictEqual(C.nextAfter({start_time:'07:00',end_time:'12:00',every_minutes:60},8*60+30),'09:00');
  assert.strictEqual(C.nextAfter({start_time:'07:00',end_time:'12:00',every_minutes:60},8*60+50),'10:00');
});

console.log(`${n} pruebas OK`);
