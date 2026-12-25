// Faz o papel do Claude na versão offline: guarda os dados no aparelho (IndexedDB)
// e registra o service worker que deixa o app abrir sem internet.
{
const home=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
const state=window.OFFLINE={ready:false,error:false,home};
const status=()=>dispatchEvent(new Event('offline-status'));
const fail=why=>{state.error=true;state.why=why;status()};

let opening;
const open=()=>opening??=new Promise((ok,no)=>{
  const r=indexedDB.open('biblia-comentada',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('docs'); // chave: "lista/id"
  r.onsuccess=()=>ok(r.result);r.onerror=()=>{opening=null;no(r.error)};
});
const tx=async(mode,run)=>{
  const d=await open();
  return new Promise((ok,no)=>{
    const t=d.transaction('docs',mode),r=run(t.objectStore('docs'));
    t.oncomplete=()=>ok(r?.result);
    t.onerror=t.onabort=()=>no({code:t.error?.name==='QuotaExceededError'?'quota_exceeded':'unavailable',message:String(t.error)});
  });
};
const listeners=new Map();
const snap=(id,v)=>({id,exists:v!==undefined,data:()=>v});
async function all(list){
  const range=()=>IDBKeyRange.bound(list+'/',list+'/\uffff');let keys;
  const values=await tx('readonly',s=>{const k=s.getAllKeys(range());k.onsuccess=()=>keys=k.result;return s.getAll(range())});
  return{docs:values.map((v,i)=>snap(keys[i].slice(list.length+1),v)),metadata:{fromCache:false}};
}
const timers=new Map();
function changed(list){
  if(!listeners.has(list)||timers.has(list))return;
  // Junta gravações seguidas, como as de restaurar uma cópia
  timers.set(list,setTimeout(async()=>{timers.delete(list);const s=await all(list);listeners.get(list).forEach(f=>f(s))},60));
}
const collection=path=>{
  const list=path.split('/').pop();
  return{
    doc:id=>({
      get:async()=>snap(id,await tx('readonly',s=>s.get(list+'/'+id))),
      set:async v=>{await tx('readwrite',s=>s.put(v,list+'/'+id));changed(list)},
      delete:async()=>{await tx('readwrite',s=>s.delete(list+'/'+id));changed(list)}
    }),
    onSnapshot(next,fail){
      if(!listeners.has(list))listeners.set(list,new Set());
      listeners.get(list).add(next);
      all(list).then(next,e=>fail?.(e));
      return()=>listeners.get(list).delete(next);
    }
  };
};
async function save({filename,data}){
  const file=new File([data],filename,{type:'application/json'});
  if(navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file]});return}
    catch(e){if(e.name==='AbortError')throw{code:'declined'}}
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(data);a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const caps={db:{collection},user:{id:async()=>'local'},downloads:{save}};
window.claude={use:async n=>caps[n]??null};

navigator.storage?.persist?.().catch(()=>{});
if('serviceWorker'in navigator){
  const sw=navigator.serviceWorker,had=!!sw.controller;let last=Date.now();
  // Responde ao sw.js que esta página sabe se atualizar sozinha
  sw.addEventListener('message',e=>{if(e.data==='nova-versao')e.ports[0]?.postMessage('ok')});
  sw.addEventListener('controllerchange',()=>{if(had&&!state.update){state.update=true;dispatchEvent(new Event('app-update'))}});
  sw.register('sw.js',{updateViaCache:'none'}).then(async r=>{
    if(!r)throw Error('o navegador bloqueou o service worker');
    const w=r.installing;
    w?.addEventListener('statechange',()=>{if(w.state==='redundant'&&!r.active)fail('algum arquivo não baixou')});
    state.check=()=>r?.update();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-last>60000){last=Date.now();r.update().catch(()=>{})}});
    await navigator.serviceWorker.ready;state.ready=true;state.error=false;status();
  }).catch(e=>fail(e?.message||String(e)));
}else fail('o navegador não oferece service worker');
}
