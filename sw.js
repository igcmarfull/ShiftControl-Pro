/* Avisos al celular de ShiftControl Pro.
   Solo muestra las notificaciones push y abre la app al tocarlas. A propósito NO tiene manejador
   "fetch": no guarda nada en caché ni intercepta la carga de la app, así que nunca puede dejar una
   versión vieja pegada. Se registra únicamente cuando alguien activa los avisos en su equipo. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

self.addEventListener('push',event=>{
  let data={};
  try{data=event.data?event.data.json():{}}catch(_error){data={body:event.data?event.data.text():''}}
  const title=String(data.title||'ShiftControl Pro').slice(0,120);
  const options={
    body:String(data.body||'').slice(0,400),
    icon:'src/assets/app/icon-192.png',
    badge:'src/assets/app/icon-192.png',
    tag:data.tag?String(data.tag).slice(0,80):undefined,
    renotify:!!data.tag,
    silent:!!data.silent,
    data:{url:typeof data.url==='string'?data.url:'./'}
  };
  event.waitUntil(self.registration.showNotification(title,options));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.url||'./',self.registration.scope);
  // Solo direcciones de la propia app.
  const url=target.origin===self.location.origin?target.href:self.registration.scope;
  event.waitUntil((async()=>{
    const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const open=list.find(c=>c.url.startsWith(self.registration.scope));
    if(open){
      open.postMessage({type:'shiftcontrol-open',url});
      return open.focus();
    }
    return self.clients.openWindow(url);
  })());
});
