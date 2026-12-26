// Cliente de Supabase falso para administración y jefas (lo usan las pruebas en navegador).
// window.__RPC[nombre] responde RPC, window.__FN[nombre] Edge Functions, window.__APPSTATE simula app_state,
// window.__MISSING_TABLES simula tablas que faltan, channel() simula Realtime (window.__CHANNELS). window.__CALLS registra lo llamado.
(function(){
  const USER={id:'u-demo',email:'demo@example.com'};
  window.__CALLS=[];
  function result(table,state){
    const one=state.single;
    let data=null;
    if(table==='profiles')data={id:USER.id,display_name:'Admin Demo',active:true};
    else if(table==='company_memberships')data=[{company_id:'c1',user_id:USER.id,role:window.__ROLE||'ADMIN',area:window.__AREA||null,active:true}];
    else if(table==='companies')data={id:'c1',name:'Estación Demo',active:true};
    else if(table==='app_state'&&window.__APPSTATE)data=[window.__APPSTATE];
    else if(window.__TABLES&&window.__TABLES[table])data=window.__TABLES[table];
    else if(table.startsWith('rpc:'))data=null;else data=one?null:[];
    if(one&&Array.isArray(data))data=data[0]||null;
    return {data,error:null,count:Array.isArray(data)?data.length:0,status:200};
  }
  function builder(table,args){
    const st={single:false};
    const run=async()=>{
      if(table.startsWith('rpc:')){
        const name=table.slice(4);window.__CALLS.push({rpc:name,args});
        const h=window.__RPC&&window.__RPC[name];
        if(h){try{const r=await h(args||{});return {data:r===undefined?null:r,error:null}}catch(e){return {data:null,error:{message:e.message,code:e.code||'P0001'}}}}
        if(window.__RPC_MISSING)return {data:null,error:{code:'PGRST202',message:'Could not find the function'}};
      }
      // window.__MISSING_TABLES: tablas que la base aún no tiene (migración sin aplicar).
      if((window.__MISSING_TABLES||[]).includes(table))return {data:null,error:{code:'PGRST205',message:'Could not find the table in the schema cache'}};
      // window.__MISSING_COLUMNS: columnas que la base aún no tiene (migración sin aplicar).
      if(st.cols&&(window.__MISSING_COLUMNS||[]).some(c=>new RegExp(`\\b${c}\\b`).test(st.cols)))return {data:null,error:{code:'42703',message:'column does not exist'}};
      // window.__QUERY(tabla, columnas): respuesta propia para una consulta (el cliente falso no filtra); undefined = la de siempre.
      if(window.__QUERY){const d=window.__QUERY(table,st.cols||'');if(d!==undefined)return {data:st.single&&Array.isArray(d)?d[0]||null:d,error:null,count:Array.isArray(d)?d.length:0,status:200}}
      return result(table,st);
    };
    const b=new Proxy(function(){}, {
      get(_t,prop){
        if(prop==='then')return (res,rej)=>run().then(res,rej);
        if(prop==='single'||prop==='maybeSingle')return ()=>{st.single=true;return b;};
        if(prop==='select')return cols=>{if(typeof cols==='string')st.cols=cols;return b;};
        return ()=>b;
      }
    });
    return b;
  }
  const storageBucket={upload:async()=>({data:{},error:null}),createSignedUrls:async paths=>({data:(paths||[]).map(p=>({path:p,signedUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='})),error:null}),createSignedUrl:async()=>({data:{signedUrl:''},error:null}),list:async()=>({data:[],error:null}),remove:async()=>({data:[],error:null}),getPublicUrl:()=>({data:{publicUrl:''}}),download:async()=>({data:null,error:null})};
  window.__CHANNELS=[];
  const client={
    auth:{
      getSession:async()=>({data:{session:{user:USER,access_token:'x'}},error:null}),
      getUser:async()=>({data:{user:USER},error:null}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      signOut:async()=>({error:null}),
      signInWithPassword:async()=>({data:{user:USER,session:{user:USER}},error:null}),
      refreshSession:async()=>({data:{session:{user:USER}},error:null})
    },
    from:t=>builder(t),
    rpc:(name,args)=>builder('rpc:'+name,args),
    storage:{from:()=>storageBucket},
    functions:{invoke:async(name,opts)=>{window.__CALLS.push({fn:name,body:opts&&opts.body});const h=window.__FN&&window.__FN[name];if(h){try{return {data:await h(opts&&opts.body),error:null}}catch(e){return {data:null,error:{message:e.message}}}}return {data:null,error:null}}},
    channel:(name,opts)=>{const ch={name,opts,handlers:[],presence:{},on(type,filter,cb){this.handlers.push({type,filter,cb});return this},subscribe(cb){window.__CHANNELS.push(this);setTimeout(()=>cb&&cb(window.__CH_STATUS||'SUBSCRIBED'),10);return this},track:async(p)=>{ch.tracked=p;return 'ok'},untrack:async()=>'ok',presenceState(){return window.__PRESENCE||{}},send:async(m)=>{window.__CALLS.push({broadcast:m});return 'ok'},unsubscribe(){}};return ch},
    removeChannel(){}
  };
  window.supabase={createClient:()=>client};
})();
