// Cliente de Supabase falso para el portal de trabajadoras (lo usan las pruebas en navegador).
// Simula worker_portal_data y las RPC del portal; window.__WP_RPC[nombre] responde otras RPC; window.__calls registra lo llamado.
(function(){
  const USER={id:'u-w0',email:'camila.r@correo.cl'};
  const EMP=window.__WORKER_EMP||'e0';
  const pad=n=>String(n).padStart(2,'0');
  const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const add=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return iso(d)};
  function seed(){try{return JSON.parse(localStorage.getItem('shiftcontrol_pro_v2_all_replacement_candidates'))}catch(e){return null}}
  window.__wpRequests=window.__wpRequests||null;
  // Simula worker_portal_data: recorta el estado igual que la función SQL.
  function portalData(){
    const s=seed()||{};const t=iso(new Date());
    const emp=(s.employees||[]).find(e=>e.id===EMP);
    const area=x=>/tienda/i.test(x||'')?'TIENDA':'ISLA';
    if(!window.__wpRequests)window.__wpRequests=(s.requests||[]).filter(r=>r.employeeId===EMP).concat([
      {id:'r1',employeeId:EMP,type:'Vacaciones',from:add(t,23),to:add(t,27),status:'aprobada',requestedAt:add(t,-8)+'T10:00:00Z',decidedAt:add(t,-2)+'T15:00:00Z'},
      {id:'r2',employeeId:EMP,type:'Cambio de turno',from:add(t,5),to:add(t,5),swapWithId:'e1',status:'pendiente',requestedAt:add(t,-1)+'T21:00:00Z',note:'Tengo control médico en la mañana'},
      {id:'r3',employeeId:EMP,type:'Permiso',from:add(t,-20),to:add(t,-20),status:'rechazada',requestedAt:add(t,-25)+'T10:00:00Z',decidedAt:add(t,-22)+'T10:00:00Z',decisionNote:'Ese día falta gente'}
    ]);
    const m0=new Date(t.slice(0,7)+'-01T12:00:00');const RF=add(iso(m0),-7)<add(t,-14)?add(iso(m0),-7):add(t,-14);const RT=add(iso(new Date(m0.getFullYear(),m0.getMonth()+2,1,12)),6);
    const names=Object.fromEntries((s.employees||[]).map(e=>[e.id,e.name]));
    const absences=(s.absences||[]).filter(a=>a.employeeId===EMP).concat([{employeeId:EMP,type:'Vacaciones',start:add(t,23),end:add(t,27)}]);
    return {today:t,company:s.settings?.company||'Estación Demo',shifts:{A:s.settings?.A,B:s.settings?.B,C:s.settings?.C},
      employee:{id:emp.id,name:emp.name,area:emp.area,shift:emp.shift,position:emp.role,start:emp.start,vacationOpening:emp.vacationOpening},
      plans:(s.plans||[]).filter(p=>p.employeeId===EMP&&p.date>=RF&&p.date<=RT).map(p=>({date:p.date,code:p.code})),
      range:window.__WP_OLD?undefined:{from:RF,to:RT},
      crew:window.__WP_OLD?undefined:(()=>{const out={};(s.plans||[]).filter(p=>p.employeeId===EMP&&/[ABC]/.test(p.code||'')&&p.date>=RF&&p.date<=RT).forEach(p=>{const n=(s.plans||[]).filter(o=>o.date===p.date&&o.code===p.code&&o.employeeId!==EMP).map(o=>(s.employees||[]).find(e=>e.id===o.employeeId)).filter(e=>e&&e.active!==false&&area(e.area)===area(emp.area)).map(e=>e.name);if(n.length)out[p.date]=n});return out})(),
      requests:window.__wpRequests.map(r=>({...r,swapWith:r.swapWithId?names[r.swapWithId]:undefined})).sort((a,b)=>String(b.requestedAt).localeCompare(String(a.requestedAt))),
      absences,holidays:s.holidays||[],
      offers:window.__WP_OFFERS||[],swapStatus:window.__WP_SWAPST||{},
      teammates:(s.employees||[]).filter(o=>o.id!==EMP&&o.active!==false&&area(o.area)===area(emp.area)).map(o=>({id:o.id,name:o.name}))};
  }
  // Simula worker_portal_my_month: solo lo suyo, evaluaciones aprobadas, faltantes sin rechazados ni notas.
  function myMonth(){
    const s=seed()||{};
    return {evaluations:(s.evaluations||[]).filter(e=>e.employeeId===EMP&&e.status==='approved').map(e=>({period:e.period,evaluator:e.evaluator,scores:e.scores,strengths:e.strengths,improvements:e.improvements,goal:e.goal})),
      shortages:(s.cashShortages||[]).filter(x=>x.employeeId===EMP&&x.status!=='Rechazado').map(x=>({id:x.id,date:x.date,shift:x.shift,amount:Math.abs(x.amount),status:x.status||'Pendiente',reason:x.reason}))};
  }
  function result(table,state){
    const one=state.single;let data=null,error=null;
    const rpcName=table.startsWith('rpc:')?table.slice(4):'';
    if(rpcName&&window.__WP_RPC&&window.__WP_RPC[rpcName]){try{data=window.__WP_RPC[rpcName](state.args||{})}catch(e){error={message:e.message,code:e.code}}}
    else if(table==='profiles')data={id:USER.id,display_name:'Camila Rojas',active:true};
    else if(table==='company_memberships')data=[];
    else if(table==='rpc:worker_portal_me')data=window.__WP_OFF?null:{company_id:'c1',company_name:'Estación Demo',employee_id:EMP,display_name:'Camila Rojas',email:USER.email};
    else if(table==='rpc:worker_portal_data'){if(window.__WP_FAIL)error={message:'Failed to fetch'};else data=portalData()}
    else if(table==='rpc:worker_portal_request'){const r={...state.args.p_request,id:'n'+Date.now(),employeeId:EMP,status:'pendiente',requestedAt:new Date().toISOString(),source:'portal'};window.__wpRequests.push(r);window.__lastReq=r;data=r}
    else if(table==='rpc:worker_portal_swap_answer'){window.__swapAns=state.args;(window.__WP_OFFERS||[]).forEach(o=>{if(o.id===state.args.p_id)o.peerStatus=state.args.p_accept?'aceptado':'rechazado'});window.__WP_OFFERS=(window.__WP_OFFERS||[]).filter(o=>o.peerStatus!=='rechazado');data={ok:true}}
    else if(table==='rpc:worker_portal_open_shifts'){if(window.__WP_OLD)error={code:'PGRST202',message:'Could not find the function public.worker_portal_open_shifts'};else data={shifts:(window.__WP_OPEN||[]).map(o=>({...o}))}}
    else if(table==='rpc:worker_portal_take_shift'){window.__takeArgs=state.args;const o=(window.__WP_OPEN||[]).find(x=>x.id===state.args.p_id);if(!o)error={message:'Ese turno no está disponible para ti.'};else if(state.args.p_take&&o.reason)error={code:'22023',message:o.reason};else{o.mine=!!state.args.p_take;o.takers=Math.max(0,(o.takers||0)+(state.args.p_take?1:-1));data={...o}}}
    else if(table==='rpc:worker_portal_sign_docs'){if(window.__WP_OLD)error={code:'PGRST202',message:'Could not find the function public.worker_portal_sign_docs'};else data={docs:(window.__WP_SIGN||[]).map(d=>({...d}))}}
    else if(table==='rpc:worker_portal_sign_doc'){window.__signArgs=state.args;const d=(window.__WP_SIGN||[]).find(x=>x.id===state.args.p_id);if(!d)error={message:'No encontré ese documento.'};else{d.signed_at=d.signed_at||'2026-12-20T13:05:00Z';data={signed_at:d.signed_at,already:false}}}
    else if(table==='rpc:worker_portal_quick_count'){if(window.__WP_OLD||!window.__WP_QC)error={code:'PGRST202',message:'Could not find the function public.worker_portal_quick_count'};else data=JSON.parse(JSON.stringify(window.__WP_QC))}
    else if(table==='rpc:worker_portal_quick_count_submit'){(window.__qcSent=window.__qcSent||[]).push(state.args);data={id:'q1',counted_at:new Date().toISOString(),slot:window.__WP_QC&&window.__WP_QC.slot,already:false}}
    else if(table==='rpc:worker_portal_my_month'){if(window.__WP_OLD)error={code:'PGRST202',message:'Could not find the function public.worker_portal_my_month'};else data=myMonth()}
    else if(table==='rpc:worker_portal_cancel_request'){if(window.__WP_OLD)error={code:'PGRST202',message:'Could not find the function public.worker_portal_cancel_request'};else{window.__wpRequests=window.__wpRequests.filter(r=>r.id!==state.args.p_id);data=true}}
    else data=one?null:[];
    if(one&&Array.isArray(data))data=data[0]||null;
    return {data,error,status:200};
  }
  function builder(table,args){
    const st={single:false,args};
    const b=new Proxy(function(){},{get(_t,prop){
      if(prop==='then')return (res,rej)=>Promise.resolve(result(table,st)).then(res,rej);
      if(prop==='single'||prop==='maybeSingle')return ()=>{st.single=true;return b};
      return ()=>b;}});
    return b;
  }
  window.__calls=[];
  const client={
    auth:{getSession:async()=>({data:{session:{user:USER,access_token:'x'}},error:null}),getUser:async()=>({data:{user:USER},error:null}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>{window.__signedOut=true;return {error:null}},
      signInWithPassword:async()=>({data:{user:USER,session:{user:USER}},error:null}),refreshSession:async()=>({data:{session:{user:USER}},error:null})},
    from:t=>{window.__calls.push('from:'+t);return builder(t)},
    rpc:(name,args)=>{window.__calls.push('rpc:'+name);return builder('rpc:'+name,args)},
    storage:{from:b=>({createSignedUrl:async p=>{window.__pdfPath=p;return {data:{signedUrl:'about:blank#'+p},error:null}},upload:async(p,blob,o)=>{(window.__uploads=window.__uploads||[]).push({bucket:b,path:p,type:o&&o.contentType,size:blob&&blob.size});return {data:{path:p},error:null}}})},functions:{invoke:async(n,o)=>{window.__calls.push('fn:'+n+':'+(o&&o.body&&o.body.event));return {data:null,error:null}}},
    channel:()=>({on(){return this},subscribe(){return this},unsubscribe(){}}),removeChannel(){}
  };
  window.supabase={createClient:()=>client};
})();
