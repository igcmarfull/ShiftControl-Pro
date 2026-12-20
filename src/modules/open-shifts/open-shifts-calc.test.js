'use strict';
// node src/modules/open-shifts/open-shifts-calc.test.js
// Mismos casos que supabase/tests/turnos_disponibles_local.sql.
const assert=require('assert');
const C=require('./open-shifts-calc.js');

const mon='2027-03-08';   // lunes
const add=C.addDays;
const plan=(e,d,c)=>({id:`${e}-${d}`,employeeId:e,date:d,code:c});
const sundays=['2027-05-02','2027-05-09','2027-05-16','2027-05-23','2027-05-30'];
const state={
  settings:{},
  employees:[
    {id:'e1',name:'Ana Demo',area:'Isla'},
    {id:'e2',name:'Bea Demo',area:'Isla'},
    {id:'e3',name:'Cata Demo',area:'Tienda'},
    {id:'e4',name:'Dani Demo',area:'Isla',weeklyHours:20},
    {id:'e5',name:'Eli Demo',area:'Isla',weeklyHours:45}
  ],
  plans:[
    plan('e1',mon,'B'),plan('e1',add(mon,1),'B'),plan('e1',add(mon,3),'A'),
    ...[0,1,3,4,5].map(k=>plan('e2',add(mon,k),'B')),
    ...[-4,-3,-2,-1,0,1].map(k=>plan('e5',add(mon,k),'B')),
    ...sundays.filter(s=>s!==sundays[2]).map(s=>plan('e2',s,'B'))
  ],
  absences:[{id:'ab1',employeeId:'e5',type:'Licencia',start:sundays[2],end:sundays[2]}]
};
const wed=add(mon,2);
let n=0;
const t=(name,fn)=>{fn();n++;console.log('PASS',name)};

t('descanso de 12 horas',()=>assert.strictEqual(C.check(state,'e1',wed,'B'),'Quedarías con menos de 12 horas de descanso entre turnos.'));
t('jornada semanal',()=>assert.strictEqual(C.check(state,'e2',wed,'B'),'Pasarías tus 42 horas semanales.'));
t('6 días seguidos',()=>assert.strictEqual(C.check(state,'e5',wed,'B'),'Serían más de 6 días seguidos sin descanso.'));
t('puede',()=>assert.strictEqual(C.check(state,'e4',wed,'B'),null));
t('mismo día',()=>assert.strictEqual(C.check(state,'e1',mon,'C'),'Ese día ya tienes turno.'));
t('domingos libres',()=>assert.strictEqual(C.check(state,'e2',sundays[2],'B'),'Te quedarías con menos de 2 domingos libres este mes.'));
t('domingo con libres',()=>assert.strictEqual(C.check(state,'e1',sundays[2],'B'),null));
t('20 horas no cuenta domingos',()=>assert.strictEqual(C.check({...state,employees:state.employees.map(e=>e.id==='e2'?{...e,weeklyHours:20}:e)},'e2',sundays[2],'B'),null));
t('ausencia',()=>assert.strictEqual(C.check(state,'e5',sundays[2],'B'),'Ese día tienes una ausencia registrada.'));
t('área',()=>assert.strictEqual(C.check(state,'e3',wed,'B','ISLA'),'Es de otra área.'));
t('reemplazo cuenta como turno',()=>{
  const s={...state,executions:[{id:'x1',employeeId:'e1',date:wed,replacementId:'e4',plannedShift:'B'}]};
  assert.strictEqual(C.check(s,'e4',wed,'C'),'Ese día ya tienes turno.');
});
t('noche: descanso con el día siguiente',()=>{
  // C el martes termina a las 23:00 y la noche A del miércoles empieza a las 23:00 del martes.
  const s={...state,plans:[plan('e4',add(mon,1),'C')]};
  assert.strictEqual(C.check(s,'e4',wed,'A'),'Quedarías con menos de 12 horas de descanso entre turnos.');
  assert.strictEqual(C.check(s,'e4',add(mon,3),'A'),null);
});
t('candidatos: primero los que pueden',()=>{
  const list=C.candidates(state,{date:wed,code:'B',area:'ISLA'});
  assert.deepStrictEqual(list.map(x=>x.employee.id),['e4','e1','e2','e5']);
  assert.strictEqual(list[0].reason,null);
});
t('resumen',()=>{
  const s=C.summary([{status:'abierto',date:'2027-03-10',takers:[{id:'e4'}]},{date:'2027-03-11'},{status:'asignado',date:'2027-03-12'},{status:'abierto',date:'2027-03-01'}],'2027-03-09');
  assert.deepStrictEqual(s,{open:2,withTakers:1,assigned:1,expired:1});
});
console.log(`${n} pruebas OK`);
