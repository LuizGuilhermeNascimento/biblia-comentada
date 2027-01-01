{
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const OFF=!!window.OFFLINE; // versão que guarda tudo no aparelho e funciona sem internet
const COLORS={yellow:'Amarelo',green:'Verde',blue:'Azul',pink:'Rosa',orange:'Laranja'};
// Toda nota destaca seus versículos; cinza é a cor padrão. Não existe mais destaque sem nota.
const CORES={gray:'Cinza',...COLORS};
const corDe=n=>CORES[n?.cor]?n.cor:'gray';
// Traduções que vêm no app, um arquivo por livro
const BUILTIN={
  blivre:{name:'Bíblia Livre',short:'BLIVRE',dir:'biblia/',credit:'Bíblia Livre (BLIVRE), Copyright © Diego Santos, Mario Sérgio e Marco Teles, fevereiro de 2018. Licença Creative Commons Atribuição 4.0. Texto original em sites.google.com/site/biblialivre.'},
  kjv:{name:'King James Version (inglês)',short:'KJV',dir:'kjv/',credit:'King James Version, edição de 1769, em domínio público.'}
};
const mem={get(k){try{return JSON.parse(localStorage.getItem('bc.'+k))}catch{return null}},set(k,v){try{localStorage.setItem('bc.'+k,JSON.stringify(v))}catch{}}};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const plural=(n,a,b)=>n.toLocaleString('pt-BR')+' '+(n===1?a:b);
let toastT;const toast=(t,ms=4000)=>{const e=$('#toast');e.textContent=t;e.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>e.hidden=true,ms)};

// ---------- Dados ----------
const LISTS=['hl','notes','books','cites','trans'];
const data=Object.fromEntries(LISTS.map(l=>[l,new Map()])),loaded=new Set();
let db=null,base='',mode='wait',index=buildIndex([]),queue=new Map(); // mode: wait | on | off
const col=l=>db.collection(base+'/l/'+l);
// Uma gravação por vez em cada documento; se houver várias, só a última conta
function put(list,id,value){
  if(data[list]){value?data[list].set(id,value):data[list].delete(id)}
  if(mode==='off'){offline[list]??=new Map();offline[list].set(id,value);changed(list);return Promise.resolve()}
  const path=list+'/'+id,q=queue.get(path);
  if(q){q.value=value;q.more=true;changed(list);return q.p}
  const job={value,more:true};queue.set(path,job);
  job.p=(async()=>{
    try{
      while(job.more){
        job.more=false;const v=job.value,ref=col(list).doc(id),go=()=>v?ref.set(v):ref.delete();
        try{await go()}catch(e){if(e?.code!=='unavailable')throw e;await new Promise(r=>setTimeout(r,900+Math.random()*900));await go()}
      }
    }catch(e){
      toast(e?.code==='quota_exceeded'?'O espaço do app acabou. Apague um livro para continuar salvando.':'Não consegui salvar. Confira a conexão e tente de novo.',7000);throw e;
    }finally{queue.delete(path)}
  })();
  job.p.catch(()=>{});
  changed(list);
  return job.p;
}
const offline={};
async function getDoc(list,id){
  if(mode==='off')return offline[list]?.get(id);
  const s=await col(list).doc(id).get();return s.exists?s.data():undefined;
}
const canSave=()=>{if(mode==='wait'||(mode==='on'&&!LISTS.every(l=>loaded.has(l)))){toast('Suas marcações ainda estão carregando. Tente em alguns segundos.');return false}return true};
let pend=new Set(),raf=0;
function changed(list){
  pend.add(list);
  if(raf)return;
  raf=requestAnimationFrame(()=>{
    raf=0;const p=pend;pend=new Set();
    if(p.has('trans'))$('#ver').textContent=transName();
    if(p.has('cites')||p.has('books'))index=buildIndex([...data.cites.values()].filter(d=>data.books.has(d.bk)));
    if(tab==='ler')paint();else if(tab==='inicio'){if(['hl','cites','books','trans'].some(x=>p.has(x)))show()}else if(p.has(tab==='marcas'?'hl':tab==='livros'?'books':'trans')||p.has(tab==='marcas'?'notes':'cites'))show();
    if(p.has('trans')&&!BUILTIN[trans]&&data.trans.has(trans)&&!chapter.length)openChapter();
    if(sel.size&&!$('#sheet').contains(document.activeElement?.matches?.('textarea')?document.activeElement:null))drawSheet();
  });
}
function banner(t){const e=$('#note');e.textContent=t||'';e.hidden=!t}
async function connect(){
  const c=window.claude;
  const [d,u]=c?.use?await Promise.all([c.use('db').catch(()=>null),c.use('user').catch(()=>null)]):[];
  const id=d&&u?await u.id().catch(()=>null):null;
  if(!id){mode='off';banner('Sem conexão com a sua conta. O que você marcar agora some ao fechar a página.');changed('books');return}
  db=d;base='data/users/'+id;mode='on';
  const slow=setTimeout(()=>banner('Suas marcações estão demorando para carregar. A leitura funciona normalmente.'),10000);
  for(const l of LISTS)col(l).onSnapshot(s=>{
    const m=new Map(s.docs.map(x=>[x.id,x.data()]));
    for(const [p,q]of queue){const [a,b]=p.split('/');if(a===l)q.value?m.set(b,q.value):m.delete(b)}
    data[l]=m;
    if(!s.metadata.fromCache){loaded.add(l);if(LISTS.every(x=>loaded.has(x))){clearTimeout(slow);banner('');homeNote();migrarDestaques()?.finally(()=>syncNotas(true))??syncNotas(true);syncTraducoes()}}
    changed(l);
  },e=>{clearTimeout(slow);banner('Perdi a conexão com as suas marcações. Feche e abra a página para tentar de novo.')});
}

// ---------- Notas no Notion ----------
// Todas as notas, as escritas aqui e as que o Claude grava, ficam na base Notas da Bíblia do Notion.
// O app fala com um servidor (servidor/notas.js) que guarda a chave do Notion. Aqui, as notas continuam
// no aparelho, para funcionar sem internet; ao ter conexão, o app envia o que mudou e traz o que mudou lá.
// Campos extras de cada nota: np, a página no Notion; pend, mudança que ainda não foi enviada.
let sincr=null,sincEm=0,sincDe=0,sincAviso=0,testando=null;
const notaOk=x=>x&&typeof x.t==='string'&&COUNTS[x.b]?.[x.c-1]&&Array.isArray(x.v)&&x.v.length&&x.v.every(v=>Number.isInteger(v)&&v>=1&&v<=COUNTS[x.b][x.c-1]);
const serv=()=>{const u=mem.get('notasURL'),k=mem.get('notasChave');return u&&k?{u:u.replace(/\/+$/,'').replace(/\/notas$/,''),k}:null};
async function api(s,path,method='GET',body,ms=20000){
  // Sem a opção cache: no Safari ela acrescenta cabeçalhos que o CORS do servidor antigo recusava.
  // O servidor já responde com Cache-Control: no-store.
  let r;const ctl=new AbortController(),tempo=setTimeout(()=>ctl.abort(),ms);
  try{r=await fetch(s.u+path,{method,headers:{'X-App-Key':s.k,...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body),signal:ctl.signal})}
  catch(e){throw Error(navigator.onLine===false?'sem internet':e?.name==='AbortError'?'o servidor demorou mais de '+ms/1000+' segundos':'o navegador não completou o pedido ('+(e?.message||e)+'). Toque em Testar servidor')}
  finally{clearTimeout(tempo)}
  const j=await r.json().catch(()=>({}));
  if(r.status===401)throw Error('a chave do app não confere com a do servidor');
  if(!r.ok)throw Object.assign(Error(j.erro||'o servidor respondeu '+r.status),{status:r.status});
  return j;
}
const semTraco=s=>String(s||'').replace(/-/g,'');
const envio=(id,n)=>({b:n.b,c:n.c,v:n.v,t:n.t||'',d:n.d,tr:n.tr||'blivre',src:n.src||'app',app:id,ref:versesLabel(n.b,n.c,n.v),cor:corDe(n)});
const igual=(a,b)=>a.t===b.t&&a.b===b.b&&a.c===b.c&&a.v.join()===b.v.join()&&(a.tr||'blivre')===(b.tr||'blivre')&&corDe(a)===corDe(b);
function syncNotas(agora,avisar){
  const s=serv();
  if(!OFF||!s||mode!=='on'||!loaded.has('notes'))return null;
  if(sincr){if(agora)sincDe=1;if(avisar)sincAviso=1;return sincr}
  if(!agora&&Date.now()-sincEm<60000)return null;
  sincEm=Date.now();if(avisar)sincAviso=1;
  if(tab==='ajustes')setTimeout(drawSettings);
  return sincr=(async()=>{
    let novas=0,aviso='',recusadas=0;
    try{
      // 1. Apagadas aqui
      const apagar=mem.get('notasApagar')||[];
      while(apagar.length){await api(s,'/notas/'+apagar[0],'DELETE');apagar.shift();mem.set('notasApagar',apagar)}
      // 2. Novas ou editadas aqui
      for(const[id,n]of[...data.notes]){
        if(n.np&&!n.pend)continue;
        let r;
        // Um servidor antigo recusa nota sem texto; ela fica esperando e as outras seguem
        try{r=n.np?await api(s,'/notas/'+n.np,'PATCH',envio(id,n)):await api(s,'/notas','POST',envio(id,n))}
        catch(e){if(e.status===400){recusadas++;continue}throw e}
        const cur=data.notes.get(id);
        if(!cur)continue;
        // Se a nota mudou enquanto era enviada, continua pendente
        if(cur!==n)await put('notes',id,{...cur,np:r.id});else{const{pend,...x}=n;await put('notes',id,{...x,np:r.id})}
      }
      // 3. O que está no Notion
      const{notas}=await api(s,'/notas'),por=new Map([...data.notes].filter(([,n])=>n.np).map(([id,n])=>[semTraco(n.np),id])),vistas=new Set();
      for(const r of notas||[]){
        vistas.add(semTraco(r.id));
        const nota={b:r.b,c:r.c,v:r.v,t:String(r.t||'').trim(),d:r.d||Date.now(),tr:BUILTIN[r.tr]||data.trans.has(r.tr)?r.tr:'blivre',src:r.src==='claude'?'claude':'app',np:r.id};
        const id0=por.get(semTraco(r.id));
        // Servidor antigo não manda a cor: fica a do aparelho
        nota.cor=CORES[r.cor]?r.cor:corDe(id0&&data.notes.get(id0));
        if(!notaOk(nota))continue;
        const id=por.get(semTraco(r.id)),cur=id&&data.notes.get(id);
        if(!cur){await put('notes',r.app&&!data.notes.has(r.app)?r.app:'n-'+semTraco(r.id),nota);novas++}
        else if(!cur.pend&&!igual(cur,nota))await put('notes',id,{...nota,d:cur.d});
      }
      // 4. Apagadas no Notion. Se sumiram muitas de uma vez, é mais provável um erro de configuração
      const sumiu=[...data.notes].filter(([,n])=>n.np&&!n.pend&&!vistas.has(semTraco(n.np)));
      const total=[...data.notes.values()].filter(n=>n.np).length;
      if(sumiu.length>3&&sumiu.length>total/3)aviso=`O Notion não devolveu ${sumiu.length} notas que estão aqui. Não apaguei nenhuma: confira se a base certa está no servidor.`;
      else for(const[id]of sumiu)await put('notes',id,null);
      if(recusadas&&!aviso)aviso=`${plural(recusadas,'nota sem texto não subiu','notas sem texto não subiram')}: cole o código novo do servidor na Cloudflare.`;
      mem.set('notasSync',{em:Date.now(),erro:aviso});
      if(novas&&!sincAviso)toast(novas===1?'1 nota nova do Notion':novas+' notas novas do Notion');
    }catch(e){mem.set('notasSync',{...mem.get('notasSync'),erro:e?.message||String(e)})}
    finally{
      sincr=null;if(tab==='ajustes')drawSettings();
      const e=mem.get('notasSync')?.erro;
      if(sincAviso&&!sincDe){sincAviso=0;toast(e?'Não consegui sincronizar: '+e:novas?(novas===1?'Sincronizado. 1 nota nova.':'Sincronizado. '+novas+' notas novas.'):'Notas sincronizadas.',e?7000:4000)}
      else if(e&&e!==mem.get('notasErroVisto'))toast('Notas: '+e,7000);
      mem.set('notasErroVisto',e||'');
      if(sincDe){sincDe=0;syncNotas(true)}
    }
  })();
}
addEventListener('online',()=>{syncNotas(true);syncTraducoes()});
// Traduções importadas também ficam no servidor, guardadas com a chave do app, e voltam
// sozinhas num aparelho novo ou depois de reinstalar. O texto nunca vai para o site do app.
let tradSinc=null;
const tradSemServidor=e=>e?.status===404?'o servidor ainda não guarda traduções: cole o código novo na Cloudflare':e?.status===500&&/TRADUCOES/.test(e.message)?'falta criar o armazenamento TRADUCOES na Cloudflare':e?.message||String(e);
async function enviarTrad(s,id){
  const livros={};
  for(const k of Canon.ids){const d=await getDoc('bible',id+'-'+k);if(typeof d?.j==='string')livros[k]=d.j}
  if(!Object.keys(livros).length)return false;
  await api(s,'/traducoes/'+id,'PUT',{name:data.trans.get(id)?.name||'Tradução',livros},180000);
  return true;
}
function syncTraducoes(avisar){
  const s=serv();
  if(!OFF||!s||mode!=='on'||!loaded.has('trans'))return null;
  if(tradSinc)return tradSinc;
  return tradSinc=(async()=>{
    let baixadas=0,enviadas=0,erro='',n=0;
    if(tab==='ajustes')drawSettings();
    try{
      // A mesma tradução importada duas vezes tem ids diferentes: pelo nome, guarda uma só
      const nome=x=>String(x||'').trim().toLowerCase(),locais=()=>new Set([...data.trans.values()].map(t=>nome(t.name)));
      let lista=(await api(s,'/traducoes')).traducoes||[];
      // 1. Apagadas aqui: pelo id e pelo nome, para não voltar outra cópia dela
      const apagar=mem.get('tradApagar')||[];
      while(apagar.length){
        const a=typeof apagar[0]==='string'?{id:apagar[0]}:apagar[0];
        for(const t of lista.filter(t=>t.id===a.id||(a.n&&nome(t.name)===nome(a.n)&&!locais().has(nome(a.n)))))await api(s,'/traducoes/'+t.id,'DELETE');
        apagar.shift();mem.set('tradApagar',apagar);
      }
      lista=(await api(s,'/traducoes')).traducoes||[];
      const la=new Set(lista.map(t=>t.id)),noServ=new Set(lista.map(t=>nome(t.name)));
      // 2. As do servidor que faltam aqui
      for(const t of lista){
        if(data.trans.has(t.id)||locais().has(nome(t.name))||!/^[\w-]{1,60}$/.test(t.id))continue;
        const j=await api(s,'/traducoes/'+t.id,'GET',null,180000);
        const livros=Canon.ids.filter(k=>typeof j?.livros?.[k]==='string');
        if(!livros.length||typeof j.name!=='string')continue;
        for(const k of livros)await put('bible',t.id+'-'+k,{j:j.livros[k]});
        await put('trans',t.id,{name:j.name.slice(0,120)});baixadas++;
      }
      // 3. As daqui que o servidor ainda não tem
      for(const[id,t]of[...data.trans])if(!la.has(id)&&!noServ.has(nome(t.name))&&await enviarTrad(s,id)){enviadas++;la.add(id);noServ.add(nome(t.name))}
      n=la.size;
    }catch(e){erro=tradSemServidor(e)}
    finally{
      mem.set('tradSync',{em:Date.now(),erro,n});tradSinc=null;mem.set('tradErroVisto',erro);
      if(tab==='ajustes')drawSettings();
      if(baixadas)toast(baixadas===1?'1 tradução baixada do servidor':baixadas+' traduções baixadas do servidor');
      else if(avisar||(erro&&erro!==mem.get('tradErroVisto')))toast(erro?'Traduções: '+erro:enviadas?plural(enviadas,'tradução enviada ao servidor.','traduções enviadas ao servidor.'):'Traduções em dia com o servidor.',erro?7000:4000);
    }
  })();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncNotas()});
// Teste em passos, para achar onde a conexão falha sem precisar do console do Safari
async function testeServidor(){
  const s=serv(),falha=t=>toast('Teste do servidor: '+t,9000);
  if(!s){toast('Preencha o endereço e a chave primeiro.');return}
  let r;
  try{r=await fetch(s.u+'/notas')}
  catch(e){falha('não alcancei o servidor. Confira o endereço e, na Cloudflare, se ALLOWED_ORIGIN é exatamente '+location.origin+'.');return}
  try{r=await fetch(s.u+'/notas',{headers:{'X-App-Key':s.k}})}
  catch(e){falha('o navegador bloqueou o pedido com a chave. Confira ALLOWED_ORIGIN e se o código novo do servidor foi publicado.');return}
  const j=await r.json().catch(()=>({}));
  if(r.status===401){falha('a chave do app não confere com a APP_KEY do servidor.');return}
  if(!r.ok){falha((j.erro||'o servidor respondeu '+r.status)+'.');return}
  let tr='';
  try{const t=await api(s,'/traducoes');tr=' e '+plural((t.traducoes||[]).length,'tradução guardada','traduções guardadas')}
  catch(e){tr=', mas as traduções não: '+tradSemServidor(e)}
  toast('Servidor funcionando: '+plural((j.notas||[]).length,'nota','notas')+' no Notion'+tr+'.',7000);
  syncNotas(true);syncTraducoes();
}
const notasHTML=()=>{
  const url=mem.get('notasURL')||'',tem=!!mem.get('notasChave'),st=mem.get('notasSync');
  const estado=!url||!tem?'':sincr?sinal('vai','Sincronizando'):st?.erro?sinal('erro','Não consegui sincronizar: '+st.erro):st?.em?sinal('ok','Sincronizado '+(x=>x==='agora'?x:'há '+x)(ago(st.em))):'';
  const ico=(a,ic,nome,busy)=>`<button class="btn ico${busy?' busy':''}" data-a="${a}" aria-label="${nome}" title="${nome}"${busy?' aria-busy="true"':''}>${ic}</button>`;
  return`<div class="set"><div class="cab"><h3>Notas no Notion</h3>${estado}</div><label class="f">Servidor<input id="nurl" type="text" placeholder="https://….workers.dev" value="${esc(url)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label><label class="f">Chave<input id="nchave" type="password" placeholder="${tem?'••••••••':''}" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="acts"><button class="btn main" data-a="ncfg">Salvar</button>${ico('nsync',IC.sinc,'Sincronizar agora',sincr)}${ico('ntest',IC.teste,'Testar servidor',testando)}${ico('ngera',IC.chave,'Gerar chave')}</div></div>`;
};

// ---------- Texto bíblico ----------
const cache=new Map();
let trans=mem.get('trans')||'blivre';
async function bibleBook(id,tr=trans){
  const k=tr+'/'+id;
  if(!cache.has(k))cache.set(k,(async()=>{
    if(!BUILTIN[tr]){
      const d=await getDoc('bible',tr+'-'+id);
      if(!d)throw Error('sem texto');
      return JSON.parse(d.j);
    }
    const r=await fetch(BUILTIN[tr].dir+id.toLowerCase()+'.json');
    if(!r.ok)throw Error(r.status);
    return r.json();
  })());
  try{return await cache.get(k)}catch(e){cache.delete(k);throw e}
}
// Interlinear: hebraico, aramaico e grego, um arquivo por livro
const LEXV='9d74e3e1',LEX=['g0','g1','g2','g20','g3','g4','g5','g6','g7','g9','h0','h1','h2','h3','h4','h5','h6','h7','h8','h9'],files=new Map();
// No app offline o endereço leva a versão dos dados, para nunca reaproveitar uma cópia antiga
const interURL=n=>'inter/'+n+'.json'+(OFF?'?v='+LEXV:'');
const getInter=n=>{if(!files.has(n))files.set(n,fetch(interURL(n)).then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).catch(e=>{files.delete(n);throw e}));return files.get(n)};
const lexOf=k=>k[0].toLowerCase()+Math.floor(parseInt(k.slice(1))/1000);
const transName=()=>BUILTIN[trans]?.short||data.trans.get(trans)?.name||'';
const verseText=async([b,c,v],tr)=>(await bibleBook(b,tr))[c-1]?.[v-1]??'';

// ---------- Leitura ----------
let inter=!!mem.get('inter'),book=null,tab='inicio',pos=mem.get('pos'),sel=new Set(),chapter=[],loadNo=0;
if(!Array.isArray(pos)||!COUNTS[pos[0]]?.[pos[1]-1])pos=['GEN',1];
const slug=()=>pos[0].toLowerCase()+'-'+pos[1];
const fromHash=()=>{const m=location.hash.match(/^#([1-3a-z]{3})-(\d+)$/i),b=m?.[1].toUpperCase();return m&&COUNTS[b]?.[m[2]-1]?[b,+m[2]]:null};
const mark=()=>{const h='#'+(tab==='ler'?slug():tab);if(location.hash!==h)history.replaceState(null,'',h)};
async function openChapter(goTo){
  const no=++loadNo;
  sel.clear();closeSheet();mem.set('pos',pos);
  if(tab==='ler')mark();
  $('#where').textContent=Canon.name(pos[0]);$('#capnum').textContent=pos[1];$('#ver').textContent=transName();
  const lento=setTimeout(()=>{if(no===loadNo)$('#text').innerHTML='<p class="soft carregando" role="status">Carregando o capítulo…</p>'},250);
  try{
    if(!BUILTIN[trans]&&mode==='wait'){clearTimeout(lento);return}
    const[b,x]=await Promise.all([bibleBook(pos[0]),inter?getInter(pos[0].toLowerCase()):null]);
    if(no!==loadNo){clearTimeout(lento);return}
    chapter=b[pos[1]-1]||[];book=x;
  }catch{
    clearTimeout(lento);
    if(no!==loadNo)return;
    chapter=[];$('#text').innerHTML='<p>Não consegui abrir este livro. Confira a conexão.</p><div class="acts" style="margin-top:16px"><button class="btn main" data-a="retry">Tentar de novo</button>'+(inter?'<button class="btn" data-a="inter">Sair do interlinear</button>':'')+'</div>';return;
  }
  clearTimeout(lento);
  $('#text').innerHTML=inter?interHTML():'<button class="num" aria-hidden="true" tabindex="-1" data-a="chaps">'+pos[1]+'</button>'+chapter.map((t,i)=>t?`<span class="v" role="button" tabindex="0" data-v="${i+1}"><sup>${i+1}</sup>${esc(t)}</span> `:'').join('');
  paint();
  $('#main').scrollTop=0;
  if(goTo){const e=$(`#text [data-v="${goTo}"]`);e?.scrollIntoView({block:'center'});if(e){sel.add(goTo);paint();drawSheet()}}
}
// Onde a tradução corta o versículo em outro ponto que o hebraico/grego.
// {livro.capítulo.versículo: [[versículo original, palavra em que começa, [hash do início na tradução]]]}
const DIVS={"1KI.18.34":[[33,9,[481288233,662916811,2849143112,3519257679]]],"MAT.5.45":[[45,9,[3127233592]]],"MAT.9.2":[[2,8,[2784988127,3327825675]]],"MAT.15.6":[[6,10,[2636332505,3915953882]]],"LUK.6.18":[[18,10,[138670416]]],"LUK.7.15":[[15,7,[2710480717]]],"LUK.9.8":[[8,6,[815823341]]],"JHN.8.4":[[3,13,[4293464153]]],"ACT.3.20":[[20,9,[2168374958,3390978300,3518193185]]],"ACT.9.29":[[28,9,[161405407,1835352599,2090439104,3952669793]]],"ACT.10.47":[[46,9,[2396732010]]],"ACT.13.33":[[33,11,[444347457,3824919225]]],"ROM.9.12":[[12,7,[910349360,3985873992,4057997617]]],"1CO.6.10":[[9,9,[1768852284]],[9,17,[2740526065]]],"1TH.2.7":[[7,7,[855144270,1182543987,2557927040]]],"HEB.1.2":[[2,9,[705154721]]],"HEB.11.19":[[19,9,[3819192986]]],"1JN.2.14":[[14,7,[792074862,2305429145,2810184738]]],"REV.18.17":[[17,7,[1752836882,2069785640]]],"LUK.7.19":[[18,9,[1251605845,2478483559,4119582777]]],"LEV.23.12":[[11,6,[2123432029]]],"JOS.15.4":[[3,11,[2317787124]]],"JDG.16.14":[[14,8,[889048746]]],"1SA.14.37":[[36,20,[3248576075]]],"2CH.3.13":[[13,6,[3663708771]]],"2CH.5.10":[[9,13,[2551047719]]],"2CH.13.2":[[2,4,[3554319073]]],"2CH.18.8":[[7,23,[1103784196]]],"2CH.22.3":[[2,10,[3503828832]]],"2CH.24.2":[[1,9,[2850395667]]],"2CH.24.26":[[25,18,[2752097217]]],"2CH.34.13":[[12,20,[2426822151]]],"2CH.34.16":[[15,11,[1302264937]]],"EZR.2.46":[[46,2,[1561650266]]],"EZR.6.4":[[4,9,[4065006001]]],"NEH.11.12":[[11,9,[734774886]]],"JER.20.3":[[3,8,[250745598]]],"JER.52.23":[[22,15,[1022853861]]],"1CO.15.43":[[43,6,[3960853853]]],"EXO.36.26":[[26,3,[2134751251]]],"EXO.36.32":[[31,4,[2399230061]]],"JOS.19.29":[[29,7,[75622942]]],"JDG.13.4":[[3,13,[2443518448]]],"2SA.1.22":[[21,14,[3077330458]]],"1KI.7.4":[[3,8,[3814757910]]],"PRO.6.4":[[3,9,[1364804314]]],"MAT.13.4":[[3,7,[2652470597]]],"MRK.2.11":[[10,15,[136302903]]],"MRK.6.28":[[27,11,[3325374318]]],"ACT.13.39":[[39,10,[1301772796]]],"LEV.27.3":[[3,2,[1157275457]]],"JDG.6.30":[[30,4,[1797921931]]],"JDG.19.4":[[3,15,[882208953]]],"1SA.10.26":[[25,12,[3803287908]]],"1SA.15.25":[[25,5,[1817076810]]],"1SA.28.13":[[12,12,[3944189839]]],"2SA.2.32":[[32,9,[891565890]]],"1KI.16.30":[[29,13,[3125355634]]],"1CH.21.5":[[5,8,[1347355105]]],"1CH.22.4":[[4,4,[2733852722]]],"2CH.30.19":[[19,5,[3282893467]]],"ACT.10.31":[[30,21,[3723139773,4245747918]]],"2CO.2.13":[[13,14,[3000119344]]],"1TH.2.12":[[12,6,[3004942478]]],"1SA.19.2":[[1,11,[815118324]]],"JOS.4.5":[[4,10,[2644901258]]],"PSA.42.6":[[6,1,[704073701,1051500663]]],"JOB.19.15":[[15,2,[3231626530]]],"ACT.2.11":[[11,4,[740131424,1217557381,1276654278,1575863388,2114420745]]],"JDG.19.13":[[13,2,[1934561771]]],"JDG.5.32":[[31,9,[3200193449]]],"1SA.20.43":[[42,22,[159244832,2926407470,3805765650]]],"2CO.13.13":[[12,5,[721666116,3256118507]]],"2CO.13.14":[[13,0,[3491352883]]],"3JN.1.15":[[16,0,[]]]};
const vHash=s=>{let x=2166136261;for(const c of s.normalize('NFD').toLowerCase().replace(/[^a-z]/g,'').slice(0,24))x=Math.imul(x^c.charCodeAt(0),16777619)>>>0;return x};
function interRows(src,text,ref){
  const at=[0],all=[];src.forEach(w=>{all.push(...w);at.push(all.length)});
  const n=Math.max(src.length,text.length),start=Array.from({length:n},(_,i)=>{
    const t=text[i],r=DIVS[ref+'.'+(i+1)]?.find(([,,h])=>t?h.includes(vHash(t)):!h.length);
    return r?Math.min(at[Math.min(r[0]-1,src.length)]+r[1]*2,all.length):at[Math.min(i,src.length)];
  });
  return start.map((a,i)=>all.slice(a,i+1<n?start[i+1]:all.length));
}
function interHTML(){
  const heb=Canon.order[pos[0]]<39,st=!!mem.get('strong'),hv=heb?heTxt:t=>t,rows=interRows(book.v[pos[1]-1]||[],chapter,pos[0]+'.'+pos[1]);
  return rows.map((w,i)=>{
    let h='';if(!w.length&&!chapter[i])return'';
    for(let k=0;k<w.length;k+=2){const f=book.f[w[k]];h+=`<button class="w${f[5]?' x':''}" data-a="word" data-f="${w[k]}" data-g="${w[k+1]}">${st&&f[2]?`<small>${f[2]}</small>`:''}${pron()==='off'?'':`<i dir="ltr">${esc(latin(f))}</i>`}<b>${esc(hv(f[0]))}</b><span dir="ltr">${esc(book.g[w[k+1]])}</span></button>`}
    return`<section class="iv"><p><span class="v" role="button" tabindex="0" data-v="${i+1}"><sup>${i+1}</sup>${esc(chapter[i]||'')}</span></p>${h?`<div class="iw" lang="${heb?'he':'el'}" dir="${heb?'rtl':'ltr'}">${h}</div>`:''}</section>`;
  }).join('');
}
// Niqqud: desligado em Ajustes, tira os pontos de vogal e de cantilação e deixa só as consoantes (o maqaf e o sof pasuq ficam)
const NIQQUD=/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g;
const heTxt=t=>mem.get('niqqud')===false?String(t).replace(NIQQUD,''):t;
// Escrita em letras latinas: uma forma por vez, corrida (mosheh) ou em sílabas (mo-SHEH)
const pron=()=>mem.get('pron')||(mem.get('translit')===false?'off':'sil');
const latin=f=>pron()!=='txt'&&typeof f[4]==='string'&&f[4]||f[1];
const pronSeg=()=>`<div class="seg" role="group" aria-label="Escrita em letras latinas">${[['txt','mosheh'],['sil','mo-SHEH'],['off',IC.ocultar,'Ocultar escrita latina']].map(([k,n,l])=>`<button data-a="pron" data-k="${k}" aria-pressed="${pron()===k}"${l?` aria-label="${l}" title="${l}"`:''}>${n}</button>`).join('')}</div>`;
// Só os sons desta palavra que não se leem como em português
const HS=[[/ch|kh/,'ch e kh: como rr em carro'],[/sh/,'sh: como x em xícara'],[/tz/,'tz: como ts em tsunami'],[/(^|[^cks])h(?=[aeiou])/,'h: soprado, como em hello'],[/g(?=[ei])/,'g: sempre como em gato'],[/[aeiou]s(?=[aeiou])/,'s: como ss em passo'],[/.'./,'\u2019: uma breve pausa entre as vogais']];
const GS=[[/th/,'th: como em think, do inglês'],[/ch/,'ch: k soprado, perto do rr de carro'],[/ph/,'ph: como f'],[/(^|[^tcpr])h/,'h: soprado, como em hello'],[/ē/,'ē: e longo e aberto, como em pé'],[/ō/,'ō: o longo e aberto, como em pó'],[/ou/,'ou: como u em uva'],[/(^|[^aeoēō])u(?!i)/,'u: entre u e i, como o u francês'],[/g(?=[eiēu])/,'g: sempre como em gato'],[/z/,'z: como dz'],[/x/,'x: como ks em táxi'],[/[aeiouēō]s(?=[aeiouēō])/,'s: como ss em passo']];
const sounds=(t,heb)=>{const l=(heb?HS:GS).filter(x=>x[0].test(t.toLowerCase())).map(x=>`<li>${x[1].replace(/^[^:]+/,'<b>$&</b>')}</li>`);return l.length?`<ul class="small soft">${l.join('')}</ul>`:''};
// Painel da palavra: sentido aqui, gramática, traduções e onde mais aparece
let wordNo=0;
const wordDialog=e=>showWord(book,+e.dataset.f,+e.dataset.g);
// Sem versículo (src nulo), o painel mostra só o verbete do dicionário
async function showWord(src,fi,gi,key){
  const f=src?.f[fi],g=src?.g[gi],k=f?f[2]:key,heb=k?k[0]==='H':Canon.order[pos[0]]<39,no=++wordNo,lang=heb?'he':'el',hv=heb?heTxt:t=>t;
  const draw=(x,err)=>dialog(`<header><h3 class="orig" lang="${lang}">${esc(hv(f?f[0]:x?.[0]??''))}</h3>${closeBtn}</header>
  ${k?`<p class="soft">Strong ${k}</p>`:''}
  ${f||x?`<div><p class="soft small">Como se pronuncia</p><p class="big say">${esc(f?latin(f):x[1])}</p>${sounds(f?f[1]:x[1],heb)}</div>`:''}
  ${f?`<div><p class="soft small">Neste versículo</p><p class="big">${g==='–'?'Sem tradução própria em português':esc(g)}</p><p>${esc(src.m[f[3]])}</p>${f[5]?`<p class="small soft">${f[5]===2?'Só está no Texto Recebido, não nas edições críticas atuais.':'Reconstruída a partir da antiga tradução grega.'}</p>`:''}</div>`:''}
  ${x?`<div><p class="soft small">Forma de dicionário</p><p><span class="orig sm" lang="${lang}">${esc(hv(x[0]))}</span> ${esc(x[1])}</p><p class="soft small">Sentido em inglês, no léxico do STEPBible: ${esc(x[4])}</p></div>
  ${x[3].length?`<div><p class="soft small">Como a Bíblia Livre traduz</p><div class="uses">${x[3].map((t,i)=>i%2?'':`<span>${esc(t)} <b>${x[3][i+1].toLocaleString('pt-BR')}</b></span>`).join('')}</div></div>`:''}
  <button class="btn main" data-a="occ" data-k="${k}">${x[2]===1?'Só aparece aqui':`Ver onde mais aparece (${x[2].toLocaleString('pt-BR')} vezes)`}</button>`:k?`<p class="soft">${err?'Não consegui carregar o dicionário. Confira a conexão.':'Carregando o dicionário…'}</p>`:''}`);
  draw();
  if(!k)return;
  let x,err;try{x=(await getInter('lex-'+lexOf(k)))[k]}catch{err=1}
  if(no===wordNo&&dlg.open){draw(x,err);if(x?.[2]===1)dlg.querySelector('[data-a=occ]')?.remove()}
}
// Palavras em hebraico ou grego dentro de um resumo
const linkWords=(t,i)=>t.replace(/[\u0591-\u05BD\u05BF-\u05F4]{2,}|[\u0370-\u03FF\u1F00-\u1FFF]{2,}/g,w=>`<button class="lw" data-a="lemma" lang="${/[\u0590-\u05FF]/.test(w)?'he':'el'}" data-w="${w}" data-r="${i.a.join('.')}.${i.z[1]===i.a[1]?i.z[2]:i.a[2]}">${w}</button>`);
const vowels=w=>w.normalize('NFD').replace(/[\u0591-\u05AF\u05BD\u05BF\u05C0\u05C3-\u05C6]|[^\p{L}\p{M}]/gu,'');
const bare=w=>w.normalize('NFD').replace(/[^\p{L}]/gu,'').toLowerCase().replace(/ς/g,'σ');
// Acha o número Strong: primeiro nas palavras do próprio versículo, depois no dicionário
async function findWord(w,ref){
  const[b,c,v,end]=ref.split('.'),heb=/[\u0590-\u05FF]/.test(w),key=heb?vowels:bare,W=key(w),C=bare(w);
  const same=Canon.order[b]<39===heb,src=same?await getInter(b.toLowerCase()).catch(()=>null):null;
  const lexAll=async names=>Object.assign({},...await Promise.all(names.map(n=>getInter('lex-'+n))));
  const prefixed=f=>f.endsWith(C)&&/^[והבלכמש]{0,2}$/.test(f.slice(0,f.length-C.length));
  if(src){
    const words=[];
    for(let n=+v;n<=Math.min(+end,+v+4);n++){const l=src.v[c-1]?.[n-1]||[];for(let k=0;k<l.length;k+=2)words.push([l[k],l[k+1]])}
    const lex=await lexAll([...new Set(words.map(([f])=>src.f[f][2]).filter(Boolean).map(lexOf))]).catch(()=>({}));
    const lemma=([f],fn)=>{const x=lex[src.f[f][2]];return!!x&&fn(x[0])===fn(w)};
    for(const test of[x=>lemma(x,key),([f])=>key(src.f[f][0])===W,x=>lemma(x,bare),([f])=>prefixed(bare(src.f[f][0]))]){
      const hit=words.find(test);if(hit)return{src,f:hit[0],g:hit[1]};
    }
  }
  const all=Object.entries(await lexAll(LEX.filter(n=>n[0]===(heb?'h':'g'))));
  const best=test=>all.filter(([,x])=>test(x[0])).sort((a,b)=>b[1][2]-a[1][2])[0]?.[0];
  const form=test=>src?.f.find(f=>f[2]&&test(f[0]))?.[2];
  const stem=heb&&C.replace(/(ות|ים)$/,'');
  const k=best(l=>key(l)===W)||form(f=>key(f)===W)||best(l=>bare(l)===C)||form(f=>prefixed(bare(f)))||(stem&&stem!==C&&best(l=>bare(l).replace(/ם$/,'מ')===stem.replace(/ם$/,'מ')))||(heb&&/^[והבלכמש]/.test(C)&&best(l=>bare(l)===C.slice(1)));
  return k?{k}:null;
}
async function lemmaDialog(e){
  const no=++wordNo;let hit;
  try{hit=await findWord(e.dataset.w,e.dataset.r)}catch{toast('Não consegui abrir o dicionário. Confira a conexão.');return}
  if(no!==wordNo)return;
  if(!hit){toast('Não achei esta palavra no dicionário.');return}
  hit.src?showWord(hit.src,hit.f,hit.g):showWord(null,0,0,hit.k);
}
async function occDialog(k,n=30){
  const no=++wordNo;let x,o;
  if(n===30)dialog(`<header><h3>Strong ${k}</h3>${closeBtn}</header><p class="soft carregando" role="status">Procurando…</p>`);
  try{x=(await getInter('lex-'+lexOf(k)))[k];o=(await getInter('oc-'+lexOf(k)))[k]}catch{dialog(`<header><h3>Strong ${k}</h3>${closeBtn}</header><p>Não consegui carregar a lista. Confira a conexão.</p>`);return}
  const all=Object.entries(o[1]).flatMap(([b,l])=>l.map(r=>[b,Math.floor(r/1000),r%1000])),top=dlg.scrollTop;
  const t=await Promise.all(all.slice(0,n).map(r=>verseText(r).catch(()=>'')));
  if(no!==wordNo||!dlg.open)return;
  dialog(`<header><h3><span class="orig sm" lang="${k[0]==='H'?'he':'el'}">${esc(k[0]==='H'?heTxt(x[0]):x[0])}</span> ${esc(x[1])}</h3>${closeBtn}</header><p class="soft">Está em ${plural(o[0],'versículo','versículos')}.${o[0]>all.length?` A lista traz os ${all.length} primeiros.`:''}</p><div>${all.slice(0,n).map((r,i)=>`<button class="row" data-a="goto" data-r="${r.join('.')}"><span class="small soft">${esc(refLabel(r))}</span><p>${esc(t[i])}</p></button>`).join('')}</div>${n<all.length?`<button class="btn" data-a="occ" data-k="${k}" data-n="${n+40}">Mostrar mais</button>`:''}`);
  if(n>30)dlg.scrollTop=top;
}
const interBtn=()=>{const b=$('#inter');b.setAttribute('aria-checked',inter);$('#tools').classList.toggle('on',inter);$('#text').classList.toggle('inter',inter)};
// Cor de cada versículo do capítulo, tirada das notas; uma cor viva ganha do cinza
function coresDoCapitulo(b,c){
  const h={};
  const d={};
  for(const n of data.notes.values())if(n.b===b&&n.c===c){const k=corDe(n);for(const v of n.v)if(!h[v]||(h[v]==='gray'&&k!=='gray')||(k!=='gray'&&(n.d||0)>d[v])){h[v]=k;d[v]=n.d||0}}
  return h;
}
function paint(){
  const h=coresDoCapitulo(pos[0],pos[1]),noted=new Set();
  for(const n of data.notes.values())if(n.b===pos[0]&&n.c===pos[1])n.v.forEach(v=>noted.add(v));
  for(const e of document.querySelectorAll('#text .v')){
    const v=+e.dataset.v,l=index.level(keyOf(pos[0],pos[1],v)),c=['v',l,CORES[h[v]]?h[v]:'',sel.has(v)?'sel':''].filter(Boolean).join(' ');
    if(e.className!==c)e.className=c;
    const has=!!e.querySelector('.n');
    if(noted.has(v)&&!has)e.querySelector('sup').insertAdjacentHTML('afterend','<i class="n" title="Tem nota"></i>');
    if(!noted.has(v)&&has)e.querySelector('.n').remove();
  }
  const n=index.chapter.get(pos[0]+'.'+pos[1])?.length||0,b=$('#chap');
  b.hidden=!n;b.innerHTML=`<span>${n===1?'1 comentário':n+' comentários'} sobre o capítulo</span><span>Ver</span>`;
}
function step(d){
  let[b,c]=pos,i=Canon.order[b];c+=d;
  if(c<1){if(!i)return;b=Canon.ids[i-1];c=COUNTS[b].length}
  else if(c>COUNTS[b].length){if(i===65)return;b=Canon.ids[i+1];c=1}
  pos=[b,c];openChapter();
}
function goRef(r){pos=[r[0],r[1]];setTab('ler');openChapter(r[2]||0)}

// ---------- Painel do versículo ----------
function closeSheet(){$('#sheet').hidden=true;$('#sheet').classList.remove('tall');$('#app').classList.remove('open')}
function citeHTML(list){
  const by=new Map();
  for(const e of list){if(!by.has(e.bk))by.set(e.bk,[]);if(!by.get(e.bk).includes(e.it))by.get(e.bk).push(e.it)}
  return[...by].map(([bk,items])=>{
    const b=data.books.get(bk);if(!b)return'';
    items.sort((x,y)=>(x.l==='d'?0:1)-(y.l==='d'?0:1)||x.p-y.p);
    return`<section class="src"><h3>${esc(b.title)}${b.author?`<span class="soft">, ${esc(b.author)}</span>`:''}</h3>${items.map(i=>`<div class="cite"><div class="m">${i.ok?`<b>${i.l==='d'?'Discutido':'Citado'}</b>`:''}<span>${esc(i.r)}${i.i?' (deduzida)':''}</span><span>${esc(place(b,i))}</span></div>${i.t?`<p>${linkWords(esc(i.t),i)}</p>`:`<p class="small">${esc(i.x)}</p>`}${i.q?`<q>${esc(i.q)}</q>`:''}${i.f?'<p class="small soft">Lido de foto. Confira no livro.</p>':''}</div>`).join('')}</section>`;
  }).join('');
}
let sheetChapter=false;
function openSheet(title,html){
  const s=$('#sheet');s.hidden=false;$('#app').classList.add('open');
  s.querySelector('h3').textContent=title;s.querySelector('.in').innerHTML=html;
  s.querySelector('[data-a=tall]').textContent=s.classList.contains('tall')?'Reduzir':'Ampliar';
}
function drawSheet(){
  if(sheetChapter){openSheet(Canon.name(pos[0])+' '+pos[1],citeHTML(index.chapter.get(pos[0]+'.'+pos[1])||[]));return}
  if(!sel.size||tab!=='ler'){closeSheet();return}
  const vs=[...sel].sort((a,b)=>a-b),notes=[...data.notes].filter(([,n])=>n.b===pos[0]&&n.c===pos[1]&&n.v.some(v=>sel.has(v)));
  const cites=vs.flatMap(v=>index.verse.get(keyOf(pos[0],pos[1],v))||[]);
  openSheet(versesLabel(pos[0],pos[1],vs),`<div class="acts"><button class="btn main" data-a="note">Anotar</button><button class="btn" data-a="copy">Copiar</button><button class="btn" data-a="compare">Comparar</button><button class="btn ico" data-a="passfrom" aria-label="Comparar com outra passagem">${IC.colunas}</button></div>
  ${destaqueHTML(vs)}
  ${notes.map(([id,n])=>deslizavel(id,`<button class="mynote" data-a="note" data-id="${esc(id)}" style="border-inline-start:6px solid var(--${corDe(n)})">${n.t?esc(n.t):'<span class="soft">Sem texto</span>'}</button>`)).join('')}
  ${cites.length?citeHTML(cites):`<p class="soft">${data.books.size?'Nenhum livro seu cita este texto.':'Adicione um livro na aba Livros para ver aqui o que ele diz sobre este texto.'}</p>`}`);
}
// Cores no painel: o destaque é uma nota sem texto. Se uma nota já cobre exatamente os versículos, muda a cor dela.
const notasSel=()=>[...data.notes].filter(([,n])=>n.b===pos[0]&&n.c===pos[1]&&n.v.some(v=>sel.has(v)));
const mesmaSel=l=>{const k=[...sel].sort((a,b)=>a-b).join();return l.find(([,n])=>[...n.v].sort((a,b)=>a-b).join()===k)};
function destaqueHTML(vs){
  const l=notasSel(),m=mesmaSel(l),h=coresDoCapitulo(pos[0],pos[1]),cs=new Set(vs.map(v=>h[v]||''));
  const cur=m?corDe(m[1]):cs.size===1?[...cs][0]:'';
  const tira=l.some(([,n])=>!n.t)||(m&&corDe(m[1])!=='gray');
  return`<div class="dots" role="group" aria-label="Cor do destaque">${colorDots('vcor',cur,'',c=>'Destacar em '+CORES[c].toLowerCase())}${tira?`<button class="dot tira" data-a="vsem" aria-label="Tirar destaque">${IC.x}</button>`:''}</div>`;
}
function apagarNota(id){const np=data.notes.get(id)?.np;if(np){const a=mem.get('notasApagar')||[];a.push(np);mem.set('notasApagar',a)}return put('notes',id,null)}
// Notas sem texto perdem os versículos escolhidos; a que fica vazia é apagada
function tirarSemTexto(l){for(const[id,n]of l){if(n.t)continue;const r=n.v.filter(v=>!sel.has(v));r.length?put('notes',id,{...n,v:r,pend:1}):apagarNota(id)}}
function destacar(cor){
  if(!canSave()||!sel.size)return;
  const l=notasSel(),m=mesmaSel(l);
  if(m)put('notes',m[0],{...m[1],cor,d:m[1].t?m[1].d:Date.now(),pend:1});
  else{tirarSemTexto(l);put('notes',uid(),{b:pos[0],c:pos[1],v:[...sel].sort((a,b)=>a-b),t:'',d:Date.now(),tr:trans,cor,pend:1})}
  ACT.close();syncNotas(true);
}
function semDestaque(){
  if(!canSave()||!sel.size)return;
  const l=notasSel(),m=mesmaSel(l);
  tirarSemTexto(l);if(m&&m[1].t)put('notes',m[0],{...m[1],cor:'gray',pend:1});
  ACT.close();syncNotas(true);
}
// Destaques antigos (lista hl, sem nota) viram notas com a mesma cor. Se uma nota já cobre
// os versículos e ainda não tem cor, ela recebe a cor do destaque; o que sobra vira nota sem texto.
let migrando=null;
function migrarDestaques(){
  if(migrando||!data.hl.size)return migrando;
  return migrando=(async()=>{
    try{
      for(const[id,doc]of[...data.hl]){
        const[b,cs]=id.split('-'),c=+cs,grupos=[];let last;
        for(const v of Object.keys(doc.v||{}).map(Number).filter(v=>v>0).sort((x,y)=>x-y)){
          const cor=doc.v[v],[d=0,tr]=doc.m?.[v]||[];
          if(!COLORS[cor]||!COUNTS[b]?.[c-1]||v>COUNTS[b][c-1])continue;
          if(last&&v===last.v.at(-1)+1&&cor===last.cor)last.v.push(v);else grupos.push(last={v:[v],cor,d,tr});
        }
        for(const g of grupos){
          const cobertos=new Set();
          for(const[nid,n]of[...data.notes]){
            if(n.b!==b||n.c!==c||!n.v.some(v=>g.v.includes(v)))continue;
            n.v.forEach(v=>g.v.includes(v)&&cobertos.add(v));
            if(!n.cor)await put('notes',nid,{...n,cor:g.cor,pend:1});
          }
          const resto=g.v.filter(v=>!cobertos.has(v)),nid='h-'+b+'-'+c+'-'+resto[0]+'-'+g.cor;
          if(resto.length&&!data.notes.has(nid))await put('notes',nid,{b,c,v:resto,t:'',d:g.d||Date.now(),tr:BUILTIN[g.tr]||data.trans.has(g.tr)?g.tr:'blivre',cor:g.cor,pend:1});
        }
        await put('hl',id,null);
      }
    }finally{migrando=null}
  })();
}
async function copyVerses(){
  const vs=[...sel].sort((a,b)=>a-b),t=vs.map(v=>chapter[v-1]).join(' ')+'\n'+versesLabel(pos[0],pos[1],vs)+' ('+transName()+')';
  try{await navigator.clipboard.writeText(t);toast('Copiado')}catch{toast('O navegador não deixou copiar.')}
}

// ---------- Ferramentas da leitura ----------
const closeMenu=()=>{$('#menu').hidden=true;$('#tools').setAttribute('aria-expanded',false)};
const chapterList=()=>[...data.notes].filter(([,n])=>n.b===pos[0]&&n.c===pos[1]).sort((a,b)=>Math.min(...a[1].v)-Math.min(...b[1].v)||a[1].d-b[1].d);
function openMenu(){
  const t=$('#tools'),p=$('#menu .pop'),r=t.getBoundingClientRect();
  $('#nnotes').textContent=chapterList().length;
  p.style.top=r.bottom+6+'px';p.style.right=Math.max(8,document.documentElement.clientWidth-r.right-40)+'px';
  $('#menu').hidden=false;t.setAttribute('aria-expanded',true);
}
function chapterNotes(){
  const l=chapterList();
  dialog(`<header><h3>Anotações de ${esc(Canon.name(pos[0]))} ${pos[1]}</h3>${closeBtn}</header>`+(l.length?`<div>${l.map(notaCard).join('')}</div>`:'<p class="soft">Nenhuma anotação neste capítulo. Toque em um versículo e escolha Anotar.</p>'));
  fillCards(dlg);
}

// ---------- Comparar: hebraico, grego e latim ----------
const CMPV='d30256bf',cmps=new Map(),cmpURL=n=>'cmp/'+n+'.json'+(OFF?'?v='+CMPV:'');
const getCmp=n=>{if(!cmps.has(n))cmps.set(n,fetch(cmpURL(n)).then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).catch(e=>{cmps.delete(n);throw e}));return cmps.get(n)};
// Capítulos em que a Septuaginta muda a ordem do texto: ali o par calculado merece aviso
const MOVED={EXO:[35,40],'1KI':[2,11],JER:[25,51],PRO:[24,31]};
let cmpNo=0;
// As traduções escolhidas ficam guardadas neste aparelho e voltam na próxima comparação
const cmpList=()=>{const l=mem.get('cmpTr');return Array.isArray(l)?l:[]};
const cmpSet=l=>{mem.set('cmpTr',l);compareDialog()};
async function compareDialog(){
  const b=pos[0],c=pos[1],vs=[...sel].sort((a,b)=>a-b);if(!vs.length)return;
  const no=++cmpNo,ot=Canon.order[b]<39,head=`<header data-cmp="${no}"><h3>${esc(versesLabel(b,c,vs))}</h3>${closeBtn}</header>`;
  const mine=()=>dlg.open&&dlg.querySelector(`[data-cmp="${no}"]`),shown=dlg.open&&dlg.querySelector('[data-cmp]');
  // Ao somar ou tirar uma tradução, a janela continua como está até o texto chegar
  if(shown)shown.dataset.cmp=no;else dialog(head+'<p class="soft carregando" role="status">Carregando…</p>');
  let x,y;
  try{[x,y]=await Promise.all([getInter(b.toLowerCase()),getCmp(b.toLowerCase())])}
  catch{if(mine())dialog(head+'<p class="soft">Não consegui carregar os textos. Confira a conexão e tente de novo.</p>');return}
  const exists=id=>id!==trans&&(BUILTIN[id]||data.trans.has(id)),label=id=>BUILTIN[id]?.short||data.trans.get(id).name;
  const extras=await Promise.all(cmpList().filter(exists).map(async id=>[id,await Promise.all(vs.map(v=>verseText([b,c,v],id))).catch(()=>null)]));
  if(!mine())return;
  const many=vs.length>1,num=t=>many?`<sup>${t}</sup>`:'';
  const others=[...Object.keys(BUILTIN),...data.trans.keys()].filter(id=>exists(id)&&!extras.some(e=>e[0]===id));
  const trBlock=extras.map(([id,t])=>`<section class="cmp"><h4>${esc(label(id))}<button data-a="cmpdel" data-id="${esc(id)}" aria-label="Tirar ${esc(label(id))} da comparação">Remover</button></h4>${!t?'<p class="soft">Não consegui carregar esta tradução.</p>':t.some(Boolean)?`<p class="tx">${vs.map((v,i)=>t[i]?num(v)+esc(t[i]):'').join(' ')}</p>`:'<p class="soft">Este versículo não está nesta tradução.</p>'}</section>`).join('')
    +(others.length?`<details class="addtr"><summary>+ Comparar com outra tradução</summary><div class="acts">${others.map(id=>`<button class="btn" data-a="cmpadd" data-id="${esc(id)}">${esc(label(id))}</button>`).join('')}</div></details>`:'');
  // Palavras entre colchetes são as que o hebraico recebido não tem
  const orig=vs.map(v=>{const p=x.v[c-1]?.[v-1]||[],w=[];for(let k=0;k<p.length;k+=2){const f=x.f[p[k]];const h=ot?heTxt(f[0]):f[0];w.push(ot&&f[5]?'['+h+']':h.replace(/¶/g,''))}return w.length?num(v)+esc(w.join(' ').replace(/־ /g,'־')):''}).filter(Boolean).join(' ');
  const version=(key,lang,name)=>{
    const seen=new Set(),main=[],extra=[];
    for(const v of vs)for(const e of y[c+':'+v]?.[key]||[])if(!seen.has(e[0])){seen.add(e[0]);(e[2]?extra:main).push(e)}
    const own=vs.map(v=>c+':'+v),moved=main.some(e=>!own.includes(e[0]));
    const p=l=>l.map(([ref,t])=>`${moved||many||!own.includes(ref)?`<sup>${own.includes(ref)?ref.split(':')[1]:ref}</sup>`:''}${esc(t)}`).join(' ');
    return`${moved?`<p class="small soft">Nesta edição a numeração é ${main.map(e=>e[0]).join(', ')}.</p>`:''}${main.length?`<p class="tx" lang="${lang}">${p(main)}</p>`:`<p class="soft">Sem versículo correspondente ${name}.</p>`}${extra.length?`<details><summary>Trecho que não está no hebraico (${extra.length})</summary><p class="tx" lang="${lang}">${p(extra)}</p></details>`:''}`;
  };
  const at=c*1000+vs[0],aram=b==='DAN'?at>=2004&&at<=7028:b==='EZR'&&(at>=4008&&at<=6018||at>=7012&&at<=7026);
  const sec=(t,h)=>`<section class="cmp"><h4>${t}</h4>${h}</section>`,far=ot&&MOVED[b]&&c>=MOVED[b][0]&&c<=MOVED[b][1];
  dialog(head
    +sec(esc(transName()),`<p class="tx">${vs.map(v=>num(v)+esc(chapter[v-1]||'')).join(' ')}</p>`)
    +trBlock
    +(ot?sec(aram?'Aramaico':'Hebraico',`<p class="orig" lang="he" dir="rtl">${orig}</p>`)+sec('Grego (Septuaginta)',(far?'<p class="small soft">Neste trecho o grego segue outra ordem. O par foi calculado e pode estar errado.</p>':'')+version('g','el','no grego'))
      :sec('Grego',orig?`<p class="orig" lang="el">${orig}</p>`:'<p class="soft">Sem texto grego para este versículo.</p>'))
    +sec('Latim (Vulgata Clementina)',version('l','la','no latim'))
    +`<p class="small soft">Os versículos foram pareados automaticamente pelo conteúdo, e um par pode falhar. ${ot?'Grego: Septuaginta de Swete, digitalização de <a href="https://github.com/eliranwong/LXX-Swete-1930" target="_blank" rel="noopener">eliranwong/LXX-Swete-1930</a> (<a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">GPL-3.0</a>). ':''}Latim: Clementina, domínio público.</p>`);
}

// ---------- Comparar passagens: trechos diferentes lado a lado ou um embaixo do outro ----------
// Cada trecho guarda {a:[livro,cap,vers],z:[livro,cap,vers],tr}. A lista e o arranjo ficam neste aparelho.
const PMAX=4,PVMAX=200;
let passEd=-1,passNo=0; // passEd: índice do trecho em edição, 'new' para o campo de um trecho novo
const okRef=r=>Array.isArray(r)&&!!COUNTS[r[0]]?.[r[1]-1]&&r[2]>=1&&r[2]<=COUNTS[r[0]][r[1]-1];
const passList=()=>{const l=mem.get('passes');return Array.isArray(l)?l.filter(p=>okRef(p?.a)&&okRef(p?.z)&&p.a[0]===p.z[0]).slice(0,PMAX):[]};
const passLay=()=>mem.get('passLay')==='rows'?'rows':'cols';
const trExists=id=>!!(BUILTIN[id]||data.trans.has(id));
const trShort=id=>BUILTIN[id]?.short||data.trans.get(id)?.name||id;
function passLabel({a,z}){
  const[b,c,v]=a,last=COUNTS[b][z[1]-1];
  if(c!==z[1])return Canon.name(b)+' '+c+':'+v+'-'+z[1]+':'+z[2];
  if(v===1&&z[2]===last)return Canon.name(b)+' '+c;
  return Canon.name(b)+' '+c+':'+v+(z[2]>v?'-'+z[2]:'');
}
// Aceita "Lc 6:20-23", "Lucas 6", "Mt 5.3", "Gn 1:1-2:3" e o nome do livro sozinho
function parsePass(q){
  q=String(q||'').trim().replace(/\s+/g,' ');if(!q)return null;
  const cap=q.replace(/^((?:[1-3]\s*)?)(\p{L})/u,(_,x,y)=>x+y.toUpperCase());
  const m=Parser.mentions(cap,'pt')[0];let a,z;
  if(m&&m.a[0]===m.z[0]){a=[...m.a];z=[...m.z]}
  else{
    const k=q.match(/^(.*?[^\d\s])\s*(\d+)?(?:\s*[:.,]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/),nm=k&&plain(k[1]).replace(/\s+/g,'');
    const bk=nm&&(BOOKS.find(x=>plain(x[1]).replace(/\s+/g,'')===nm||plain(x[2]).replace(/\s+/g,'')===nm)||BOOKS.find(x=>plain(x[1]).replace(/\s+/g,'').startsWith(nm)));
    if(!bk)return null;
    const c=+(k[2]||1),v=+(k[3]||0);a=[bk[0],c,v];z=[bk[0],c,+(k[4]||v)];
  }
  const b=a[0],n=COUNTS[b];if(!n?.[a[1]-1])return null;
  if(!(z[1]>=a[1]&&n[z[1]-1]))z=[b,a[1],z[1]===a[1]?z[2]:a[2]];
  if(!a[2]){a[2]=1;if(!z[2])z[2]=n[z[1]-1]}
  if(!z[2])z[2]=n[z[1]-1];
  a[2]=Math.min(a[2],n[a[1]-1]);z[2]=Math.min(z[2],n[z[1]-1]);
  if(z[1]===a[1]&&z[2]<a[2])z[2]=a[2];
  // Trecho grande demais fica nos primeiros versículos
  let k=0,c=a[1],v=a[2];
  for(;;){if(++k>=PVMAX||(c===z[1]&&v===z[2]))break;if(v<n[c-1])v++;else{c++;v=1}}
  return{a,z:[b,c,v],cut:c!==z[1]||v!==z[2]};
}
function passVerses({a,z}){
  const b=a[0],out=[];
  for(let c=a[1];c<=z[1];c++)for(let v=c===a[1]?a[2]:1;v<=(c===z[1]?z[2]:COUNTS[b][c-1])&&out.length<PVMAX;v++)out.push([c,v]);
  return out;
}
async function passDialog(){
  const no=++passNo,l=passList(),lay=passLay();
  if(passEd!=='new'&&(passEd<0||passEd>=l.length))passEd=l.length<2&&l.length<PMAX?'new':-1;
  const mine=()=>dlg.open&&dlg.querySelector(`[data-pass="${no}"]`);
  const head=`<header data-pass="${no}"><h3>Comparar</h3><div class="seg" role="group" aria-label="Arranjo">${[['cols',IC.colunas,'Lado a lado'],['rows',IC.pilha,'Um embaixo do outro']].map(([k,i,t])=>`<button data-a="play" data-k="${k}" aria-pressed="${lay===k}" aria-label="${t}">${i}</button>`).join('')}</div>${l.length<PMAX&&passEd!=='new'?`<button class="btn ico" data-a="padd" aria-label="Somar outra passagem">${IC.mais}</button>`:''}${closeBtn}</header>`;
  const shown=dlg.open&&dlg.querySelector('[data-pass]');
  // Ao trocar um trecho, a janela continua como está até o texto chegar
  if(shown)shown.dataset.pass=no;else{dialog(head+'<p class="soft carregando" role="status">Carregando…</p>');dlg.classList.add('pass')}
  const texts=await Promise.all(l.map(async p=>{
    try{const bk=await bibleBook(p.a[0],trExists(p.tr)?p.tr:trans);return passVerses(p).map(([c,v])=>[c,v,bk[c-1]?.[v-1]||''])}catch{return null}
  }));
  if(!mine())return;
  const trs=[...Object.keys(BUILTIN),...data.trans.keys()];
  const editor=(i,val)=>`<div class="pnew"><input type="text" class="pq" data-i="${i}" value="${esc(val)}" placeholder="Ex.: Lc 6:20-23" aria-label="Passagem" autocomplete="off" autocapitalize="words" enterkeyhint="go"><button class="btn ico main" data-a="pok" data-i="${i}" aria-label="Mostrar">${IC.check}</button>${l.length>1?`<button class="btn ico" data-a="pcancel" aria-label="Cancelar">${IC.x}</button>`:''}${i!=='new'?`<button class="btn ico bad" data-a="pdel" data-i="${i}" aria-label="Tirar da comparação">${IC.lixo}</button>`:''}</div>`;
  const body=(t,a)=>{
    if(!t)return'<p class="soft">Não consegui abrir este livro. Confira a conexão.</p>';
    if(!t.some(x=>x[2]))return'<p class="soft">Este trecho não está nesta tradução.</p>';
    const one=t.length===1;
    return`<p class="ptx">${t.map(([c,v,x])=>x?(one?'':`<sup>${c!==a[1]&&v===1||(c===a[1]&&v===a[2]&&c!==t.at(-1)[0])?c+':'+v:v}</sup>`)+esc(x):'').join(' ')}</p>`;
  };
  const panes=l.map((p,i)=>{
    const tr=trExists(p.tr)?p.tr:trans;
    return`<section class="pane">${passEd===i?editor(i,passLabel(p)):`<button class="pref" data-a="pedit" data-i="${i}" aria-label="Trocar ${esc(passLabel(p))}">${esc(passLabel(p))}</button>`}
    <div class="pbar"><select class="ptr" data-i="${i}" aria-label="Tradução">${trs.map(id=>`<option value="${esc(id)}" ${id===tr?'selected':''}>${esc(trShort(id))}</option>`).join('')}</select><button class="pico" data-a="pgo" data-i="${i}" aria-label="Abrir no leitor">${IC.livro}</button></div>
    ${body(texts[i],p.a)}</section>`;
  }).join('')+(passEd==='new'?`<section class="pane">${editor('new','')}</section>`:'');
  const top=shown?dlg.scrollTop:0,left=shown?dlg.querySelector('.pgrid')?.scrollLeft||0:0;
  dialog(head+`<div class="pgrid ${lay}">${panes}</div>`);dlg.classList.add('pass');dlg.scrollTop=top;dlg.querySelector('.pgrid').scrollLeft=left;
  const q=dlg.querySelector('.pq');if(q){q.focus();q.select()}
}
function passApply(i){
  const e=dlg.querySelector(`.pq[data-i="${i}"]`),p=parsePass(e?.value);
  if(!p){toast('Não reconheci a passagem. Escreva, por exemplo, Lc 6:20-23.');e?.focus();return}
  if(p.cut)toast('Mostrando os primeiros '+PVMAX+' versículos.');
  const l=passList(),it={a:p.a,z:p.z};
  if(i==='new')l.push({...it,tr:l.at(-1)?.tr||trans});else l[+i]={...it,tr:l[+i]?.tr||trans};
  mem.set('passes',l.slice(0,PMAX));passEd=-1;return passDialog();
}

// ---------- Deslizar para apagar uma anotação, como no Despertador do iPhone ----------
const SWW=84;
const deslizavel=(id,html)=>`<div class="sw"><button class="sw-del" data-a="swdel" data-id="${esc(id)}" aria-label="Apagar anotação" tabindex="-1">${IC.lixo}</button><div class="sw-in">${html}</div></div>`;
let swT=null,swAberto=null,swFim=0;
const swPos=(el,x)=>{el.style.transform=x?`translateX(${x}px)`:''};
function swFecha(w){if(!w)return;w.classList.remove('open');swPos(w.querySelector('.sw-in'),0);if(swAberto===w)swAberto=null}
function swApaga(id,w){if(!data.notes.has(id))return;apagarNota(id);if(w&&dlg.contains(w))w.remove();toast('Anotação apagada');syncNotas(true)}
document.addEventListener('touchstart',ev=>{
  const w=ev.target.closest('.sw');
  if(swAberto&&swAberto!==w)swFecha(swAberto);
  if(!w||ev.target.closest('.sw-del')||ev.touches.length>1){swT=null;return}
  const t=ev.touches[0];swT={w,el:w.querySelector('.sw-in'),x:t.clientX,y:t.clientY,base:w.classList.contains('open')?-SWW:0,drag:false,at:0};
},{passive:true});
document.addEventListener('touchmove',ev=>{
  const g=swT;if(!g)return;
  const t=ev.touches[0],dx=t.clientX-g.x,dy=t.clientY-g.y;
  if(!g.drag){if(Math.abs(dy)>Math.abs(dx)){if(Math.abs(dy)>6)swT=null;return}if(Math.abs(dx)<8)return;g.drag=true;g.w.classList.add('drag')}
  ev.preventDefault();
  let x=Math.min(0,g.base+dx);if(x<-SWW)x=-SWW-(-SWW-x)*.25;g.at=x;swPos(g.el,x);
},{passive:false});
const swSolta=ev=>{
  const g=swT;swT=null;if(!g?.drag)return;
  swFim=Date.now();g.w.classList.remove('drag');
  // Deslizar nunca apaga: só mostra a lixeira, que apaga quando tocada
  if(ev.type!=='touchcancel'&&g.at<-SWW/2){g.w.classList.add('open');swPos(g.el,-SWW);swAberto=g.w}else swFecha(g.w);
};
document.addEventListener('touchend',swSolta);document.addEventListener('touchcancel',swSolta);
// Toque logo depois de deslizar, ou numa anotação aberta, só fecha
document.addEventListener('click',ev=>{
  const w=ev.target.closest('.sw');if(!w||ev.target.closest('.sw-del'))return;
  if(Date.now()-swFim<450||w.classList.contains('open')){ev.preventDefault();ev.stopPropagation();swFecha(w)}
},true);
// ---------- Janelas ----------
const dlg=$('#dlg');let draft=null;
const dialog=html=>{dlg.classList.remove('gloss','pass','srch');dlg.querySelector('.in').innerHTML=html;// Sem isto o navegador foca a alça de arrastar e desenha o contorno de foco no topo do painel
  if(!dlg.open){dlg.showModal();dlg.focus()}dlg.scrollTop=0};
const closeBtn='<button class="btn x" data-a="dclose">Fechar</button>';
// ---------- Glossário de hebraico ----------
const he=t=>`<span class="orig" lang="he" dir="rtl">${t}</span>`;
const gTable=(head,rows,cls='')=>`<table class="gt ${cls}"><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const ALEFBET=[
 ['א','Álef','’','Sem som próprio, só sustenta a vogal.',1],
 ['ב','Bet','b, v','“b” com ponto (בּ) e “v” sem ponto.',2],
 ['ג','Guímel','g','Como em “gato”.',3],
 ['ד','Dálet','d','Como em “dado”, sem virar “dj”.',4],
 ['ה','He','h','“h” soprado do inglês “house”. Mudo no fim da palavra.',5],
 ['ו','Vav','v, o, u','“v”. Também serve de vogal “o” (וֹ) e “u” (וּ).',6],
 ['ז','Záyin','z','Como em “zebra”.',7],
 ['ח','Chet','ch','Raspado na garganta, perto do “rr” carioca. Não é o “ch” de “chave”.',8],
 ['ט','Tet','t','Como em “tatu”, sem virar “tch”.',9],
 ['י','Yod','y, i','“i” de “iate”. Também serve de vogal.',10],
 ['כ ך','Kaf','k, kh','“k” com ponto (כּ). Sem ponto, raspado como o chet.',20],
 ['ל','Lámed','l','“l” de “lata”, também no fim da sílaba (não vira “u”).',30],
 ['מ ם','Mem','m','No fim da sílaba, feche os lábios, sem anasalar.',40],
 ['נ ן','Nun','n','No fim da sílaba, encoste a língua no céu da boca, sem anasalar.',50],
 ['ס','Sámekh','s','Como em “sapo”.',60],
 ['ע','Áyin','’','Gutural na origem. Hoje quase sempre soa como o álef.',70],
 ['פ ף','Pe','p, f','“p” com ponto (פּ) e “f” sem ponto.',80],
 ['צ ץ','Tsádi','tz','“ts” de “pizza”.',90],
 ['ק','Qof','k','“k”. Antigamente soava mais ao fundo da boca.',100],
 ['ר','Resh','r','Hoje na garganta, como no francês. Em leituras tradicionais, o “r” de “caro”.',200],
 ['ש','Shin, Sin','sh, s','Ponto à direita (שׁ) soa como o “ch” de “chave”. À esquerda (שׂ), “s”.',300],
 ['ת','Tav','t','Como em “tatu”.',400]];
const GLOSS={
 ab:['Alfabeto',()=>`<p class="small soft">22 letras, todas consoantes, lidas da direita para a esquerda. Quando aparecem duas formas, a segunda é a usada no fim da palavra.</p>`+
  gTable(['Letra','Nome e som','Latim','Valor'],ALEFBET.map(([l,n,t,d,v])=>[he(l),`<b>${n}</b><br><span class="soft">${d}</span>`,t,v]),'ab')+
  `<p class="small soft">“Latim” é a escrita usada no interlinear do app. Como número, 15 se escreve ${he('טו')} e 16 ${he('טז')}, para não formar parte do nome divino.</p><h4>Letras que se confundem</h4>`+
  gTable(['Par','Diferença'],[
   [he('ב כ'),'O bet tem um canto reto embaixo, à direita. O kaf é arredondado.'],
   [he('ד ר'),'O dálet tem o canto com ponta. O resh é arredondado.'],
   [he('ה ח ת'),'He tem a perna esquerda solta, chet é fechado em cima, tav tem um pé para fora.'],
   [he('ו ז ן'),'Vav é uma haste, záyin tem a cabeça para os dois lados, nun final desce abaixo da linha.'],
   [he('ם ס'),'Mem final é quadrado. Sámekh é redondo.'],
   [he('ג נ'),'O guímel tem um pezinho solto. O nun tem base reta.']],'par')],
 nq:['Niqqud',()=>`<p class="small soft">Pontos e traços que marcam as vogais. Os exemplos usam a letra mem (${he('מ')}).</p>`+
  gTable(['Sinal','Nome','Som'],[
   [he('מָ'),'Qamats','a (ma)'],[he('מַ'),'Patach','a (ma)'],
   [he('מֵ'),'Tsere','ê (mê)'],[he('מֶ'),'Segol','é (mé)'],
   [he('מִ'),'Chiriq','i (mi)'],[he('מִי'),'Chiriq com yod','i (mi)'],
   [he('מֹ'),'Cholam','o (mo)'],[he('מוֹ'),'Cholam com vav','o (mo)'],
   [he('מֻ'),'Qubuts','u (mu)'],[he('מוּ'),'Shuruq','u (mu)'],
   [he('מְ'),'Sheva','“e” muito curto ou mudo']],'nq')+
  `<p class="small soft">No hebraico falado em Israel hoje, tsere e segol soam quase iguais, assim como qamats e patach.</p><h4>Vogais muito breves (chataf)</h4><p class="small soft">Aparecem sobretudo sob as guturais, aqui o álef.</p>`+
  gTable(['Sinal','Nome','Som'],[[he('אֲ'),'Chataf patach','a breve'],[he('אֱ'),'Chataf segol','e breve'],[he('אֳ'),'Chataf qamats','o breve']],'nq')+
  `<h4>Pontos que não são vogais</h4>`+
  gTable(['Sinal','Nome','O que faz'],[[he('בּ'),'Dagesh','Endurece ou dobra a consoante.'],[he('הּ'),'Mappiq','No he final, manda pronunciar o “h”.'],[he('שׁ'),'Ponto do shin','Soa “sh”.'],[he('שׂ'),'Ponto do sin','Soa “s”.']],'nq')],
 le:['Leitura',()=>`<h4>Ordem</h4><p>Leia a consoante e depois a vogal dela. ${he('דָּ')} é “da”.</p>
  <h4>Dagesh</h4><p><b>Leve.</b> Aparece em ${he('ב ג ד כ פ ת')} no começo da palavra ou depois de sílaba fechada. Hoje só muda o som de ${he('ב כ פ')} (b, k, p em vez de v, kh, f).</p><p><b>Forte.</b> Depois de uma vogal, dobra a consoante, como em ${he('הַשָּׁמַיִם')} (hashamayim, “os céus”). Guturais e resh não o recebem.</p>
  <h4>Sheva</h4><p>Soa no começo da palavra, como em ${he('בְּרֵאשִׁית')} (bereshit), no segundo de dois sheva seguidos e sob dagesh forte. É mudo quando fecha uma sílaba e no fim da palavra. Há exceções.</p>
  <h4>Qamats qatan</h4><p>Em sílaba fechada e sem acento, o qamats soa “o”: ${he('כָּל')} (kol, “todo”), ${he('חָכְמָה')} (chokhmah, “sabedoria”).</p>
  <h4>Patach furtivo</h4><p>Sob ${he('ח ע הּ')} no fim da palavra, o “a” é lido antes da consoante: ${he('רוּחַ')} é “ruach”, não “rucha”.</p>
  <h4>Letras que viram vogal</h4><p>${he('א ה ו י')} muitas vezes não soam como consoante, só acompanham a vogal.</p>
  <h4>Acento</h4><p>A maioria das palavras é oxítona. No interlinear, o modo “mo-SHEH” mostra a sílaba tônica em maiúsculas.</p>
  <h4>Nome divino</h4><p>${he('יהוה')} não é lido como está escrito. A leitura tradicional diz “Adonai” (Senhor), ou “Elohim” quando Adonai vem ao lado.</p>
  <h4>Sinais do texto massorético</h4>`+
  gTable(['Sinal','Nome','O que faz'],[[he('־'),'Maqaf','Une duas palavras.'],[he('׃'),'Sof pasuq','Fim do versículo.'],[he('מ֑'),'Atnach','Principal pausa no meio do versículo.'],[he('מֽ'),'Meteg','Acento secundário.'],[he('׀'),'Paseq','Pequena separação.']],'nq')],
 gr:['Prefixos',()=>`<h4>Prefixos</h4><p class="small soft">Vêm grudados na palavra. A vogal pode mudar conforme a letra seguinte.</p>`+
  gTable(['Prefixo','Latim','Sentido'],[[he('הַ'),'ha','o, a, os, as'],[he('וְ'),'ve','e'],[he('בְּ'),'be','em, com'],[he('לְ'),'le','para, a'],[he('כְּ'),'ke','como'],[he('מִ'),'mi','de, desde'],[he('שֶׁ'),'she','que']],'nq')+
  `<p class="small soft">${he('וְ')} vira ${he('וּ')} (u) antes de ${he('ב מ פ')} ou de letra com sheva.</p><h4>Sufixos de posse</h4><p class="small soft">Exemplo com ${he('סוּס')} (sus, “cavalo”).</p>`+
  gTable(['Forma','Latim','Sentido'],[[he('סוּסִי'),'susi','meu'],[he('סוּסְךָ'),'suskha','teu (de homem)'],[he('סוּסֵךְ'),'susekh','teu (de mulher)'],[he('סוּסוֹ'),'suso','dele'],[he('סוּסָהּ'),'susah','dela'],[he('סוּסֵנוּ'),'susenu','nosso'],[he('סוּסְכֶם'),'suskhem','vosso'],[he('סוּסָם'),'susam','deles']],'nq')+
  `<h4>Gênero e número</h4>`+
  gTable(['Forma','Latim','Sentido'],[[he('סוּסָה'),'susah','égua (feminino, sem mappiq)'],[he('סוּסִים'),'susim','cavalos (plural masculino)'],[he('סוּסוֹת'),'susot','éguas (plural feminino)'],[he('יָדַיִם'),'yadayim','duas mãos (dual)']],'nq')]};
let glossTab='ab';
function glossary(k){
  glossTab=GLOSS[k]?k:glossTab;
  dialog(`<header><h3>Hebraico</h3>${closeBtn}</header><div class="seg" role="group" aria-label="Seção do glossário">${Object.entries(GLOSS).map(([id,[n]])=>`<button data-a="gloss" data-k="${id}" aria-pressed="${glossTab===id}">${n}</button>`).join('')}</div>`+GLOSS[glossTab][1]());
  dlg.classList.add('gloss');
}

// Arrastar para baixo fecha o painel; na alça do painel do versículo, arrastar para cima amplia
function dismiss(el){
  if(el!==dlg){ACT.close();return true}
  if(dlg.querySelector('#tick'))return false;
  const n=dlg.querySelector('#ntext');
  if(n&&draft&&n.value!==draft.t){toast('A nota mudou. Toque em Salvar ou Cancelar.');return false}
  dlg.close();return true;
}
function swipe(el,scroller){
  let s=null;
  const back=()=>{el.style.transition='transform .2s';el.style.transform='';setTimeout(()=>el.style.transition='',220)};
  el.addEventListener('touchstart',ev=>{
    s=null;if(ev.touches.length>1||ev.target.closest('input,textarea,select'))return;
    const t=ev.touches[0];s={x:t.clientX,y:t.clientY,at:ev.timeStamp,head:!!ev.target.closest('.grab,header'),dy:0,drag:false};
  },{passive:true});
  el.addEventListener('touchmove',ev=>{
    if(!s)return;
    const t=ev.touches[0],dx=t.clientX-s.x,dy=t.clientY-s.y;
    if(!s.drag){
      if(Math.abs(dx)>Math.abs(dy)){if(Math.abs(dx)>8)s=null;return}
      if(dy<0){if(s.head&&el!==dlg&&dy<-30){el.classList.add('tall');drawSheet();s=null}else if(s.head)ev.preventDefault();else s=null;return}
      if(!s.head&&scroller().scrollTop>0){s=null;return}
      ev.preventDefault();if(dy<8)return;s.drag=true;
    }
    ev.preventDefault();s.dy=Math.max(0,dy);el.style.transform=`translateY(${s.dy}px)`;
  },{passive:false});
  const end=ev=>{
    const g=s;s=null;if(!g?.drag)return;
    const far=g.dy>Math.min(120,el.offsetHeight/4)||(g.dy>30&&g.dy/(ev.timeStamp-g.at)>.5);
    if(ev.type==='touchcancel'||!far){back();return}
    el.style.transition='transform .18s';el.style.transform='translateY(100%)';
    setTimeout(()=>{el.style.transition='';const ok=dismiss(el);ok?el.style.transform='':back()},180);
  };
  el.addEventListener('touchend',end);el.addEventListener('touchcancel',end);
}
swipe(dlg,()=>dlg);swipe($('#sheet'),()=>$('#sheet .in'));
dlg.addEventListener('close',()=>{draft=null;passEd=-1});
function noteDialog(d){
  draft={...d,cor:corDe(d)};
  dialog(`<header><h3>${esc(versesLabel(d.b,d.c,d.v))}</h3><button class="btn" data-a="dclose">Cancelar</button></header><textarea id="ntext" rows="8" aria-label="Nota" placeholder="Escreva sua nota">${esc(d.t)}</textarea><div class="dots" role="group" aria-label="Cor do destaque">${colorDots('ncor',draft.cor,'',c=>'Destaque '+CORES[c].toLowerCase())}</div><div class="acts"><button class="btn main" data-a="nsave">Salvar</button>${d.id?'<button class="btn bad" data-a="ndel">Apagar anotação</button>':''}</div>`);
  $('#ntext').focus();
}
const chapGrid=(b,back)=>dialog(`<header><h3>${Canon.name(b)}</h3>${back}</header><div class="grid">${COUNTS[b].map((_,i)=>`<button data-a="goto" data-r="${b}.${i+1}.0"${b===pos[0]&&i+1===pos[1]?' aria-current="true"':''}>${i+1}</button>`).join('')}</div>`);
function pickDialog(){
  const list=(a,z)=>BOOKS.slice(a,z).map(b=>`<button data-a="pbook" data-b="${b[0]}">${b[1]}</button>`).join('');
  dialog(`<header><h3>Ir para</h3>${closeBtn}</header><input id="q" type="text" placeholder="Livro, passagem ou palavra" aria-label="Buscar" autocomplete="off"><div id="found" style="display:grid;gap:8px"></div><div id="all" style="display:grid;gap:10px"><h3>Antigo Testamento</h3><div class="names">${list(0,39)}</div><h3>Novo Testamento</h3><div class="names">${list(39,66)}</div></div>`);
}
const plain=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
function pickInput(q){
  $('#all').hidden=!!q;
  if(!q){$('#found').innerHTML='';return}
  const cap=q.replace(/^((?:[1-3]\s*)?)(\p{L})/u,(_,a,b)=>a+b.toUpperCase()),m=Parser.mentions(cap,'pt')[0],r=m&&Vers.valid(m.a,'common')?m.a:null;
  $('#found').innerHTML=(r?`<button class="btn main" data-a="goto" data-r="${r.join('.')}">Abrir ${esc(refLabel(r))}</button>`:'')+BOOKS.filter(b=>plain(b[1]).includes(plain(q))).map(b=>`<button class="btn" data-a="pbook" data-b="${b[0]}">${b[1]}</button>`).join('')+(q.length>2&&!r?'<button class="btn" data-a="words">Procurar na Bíblia inteira</button>':'')+'<div id="hits"></div>';
}
async function words(){
  const q=plain($('#q').value.trim()),box=$('#hits');let n=0,html='';
  for(const[i,b]of Canon.ids.entries()){
    if(!box.isConnected)return;
    if(i%6===0)box.textContent=`Procurando… ${Math.round(i/66*100)}%`;
    let t;try{t=await bibleBook(b)}catch{box.textContent='A busca parou por falta de conexão.';return}
    t.forEach((c,ci)=>c.forEach((v,vi)=>{if(plain(v).includes(q)&&++n<=150)html+=`<button class="row" data-a="goto" data-r="${b}.${ci+1}.${vi+1}"><span class="small soft">${esc(refLabel([b,ci+1,vi+1]))}</span><p>${esc(v)}</p></button>`}));
  }
  if(box.isConnected)box.innerHTML=`<p class="soft">${n?plural(n,'versículo','versículos')+(n>150?'. Mostrando os 150 primeiros.':''):'Nada encontrado.'}</p>`+html;
}
const ask=(title,text,action,label)=>dialog(`<header><h3>${esc(title)}</h3></header><p>${esc(text)}</p><div class="acts"><button class="btn bad" ${action}>${esc(label)}</button><button class="btn" data-a="dclose">Cancelar</button></div>`);

// ---------- Início ----------
const chevron='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.5L16 12l-6.5 6.5"/></svg>';
// Céu e montes, com quatro horas do dia que se revezam
const SKY=[['#1c1411','#c2521f','#4a2819','#2e1a12','#170f0c'],['#141414','#7a3a1c','#3a2318','#251812','#141010'],['#2a1912','#e2793c','#6b3a22','#452618','#22150f'],['#1d1915','#a8653a','#4f382a','#33261c','#1b1510']];
const scene=n=>{const[a,b,c,d,e]=SKY[n%4],x=70+n*53%230;return`<svg viewBox="0 0 360 430" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".85" stop-color="${b}"/></linearGradient></defs><path fill="url(#sky)" d="M0 0h360v430H0z"/><circle cx="${x}" cy="290" r="26" fill="#fff" opacity=".5"/><path fill="${c}" d="M0 318c50-34 88-28 130-4s80 6 120-14 76-20 110 2v128H0z"/><path fill="${d}" d="M0 352c60-26 110-6 160 6s120-30 200-14v86H0z"/><path fill="${e}" d="M0 394c70-26 130-20 190-6s110 2 170-14v56H0z"/></svg>`};
const counts=x=>[x.d&&plural(x.d,'discutido','discutidos'),x.q&&plural(x.q,'citado','citados'),x.h&&plural(x.h,'destaque','destaques')].filter(Boolean).join(', ');
let homeDay=0;
// Pesquisar, no menu de ferramentas da leitura: versículos com todas as palavras, em qualquer ordem, sem ligar para acentos
let hq='',hres=null,hmax=100,hno=0,htimer=0;
const hnorm=new Map(); // texto sem acento de cada livro, por tradução
const hsearchHTML=()=>`<div class="busca hbusca" role="search"><div class="campo"><input id="hbusca" type="search" value="${esc(hq)}" placeholder="Buscar na Bíblia" aria-label="Buscar versículos por palavras" autocomplete="off" enterkeyhint="search"><button class="limpa" data-a="hlimpa" aria-label="Limpar a busca" ${hq?'':'hidden'}>×</button></div></div><div id="hres"></div>`;
async function homeSearch(){
  const q=hq.trim(),no=++hno,termos=termosDe(q);
  const cap=q.replace(/^((?:[1-3]\s*)?)(\p{L})/u,(_,a,b)=>a+b.toUpperCase()),m=/\d/.test(q)&&Parser.mentions(cap,'pt')[0],r=m&&Vers.valid(m.a,'common')?m.a:null;
  if(!termos.length||(q.length<3&&!r)){hres=null;drawHomeRes();return}
  hres={q,tr:trans,termos,r,hits:[],p:0,done:false,erro:false};hmax=100;
  const res=hres;drawHomeRes();
  // Uma referência como "Jo 3:16" só oferece abrir o texto
  if(r&&/^[1-3]?\s*\p{L}+\.?\s*\d+([:.]\d+)?([-–]\d+)?$/u.test(q)){res.done=true;drawHomeRes();return}
  for(const[i,b]of Canon.ids.entries()){
    let t,n;
    try{t=await bibleBook(b,res.tr)}catch{if(no===hno){res.erro=true;res.done=true;drawHomeRes()}return}
    if(no!==hno)return;
    const k=res.tr+'/'+b;if(!hnorm.has(k))hnorm.set(k,t.map(c=>c.map(v=>semAcento(v||''))));n=hnorm.get(k);
    n.forEach((c,ci)=>c.forEach((v,vi)=>{if(termos.every(x=>v.includes(x)))res.hits.push([b,ci+1,vi+1,t[ci][vi]])}));
    res.p=Math.round((i+1)/66*100);
    if(i%8===7)drawHomeRes();
  }
  res.done=true;drawHomeRes();
}
function searchDialog(){
  dialog(`<header><h3>Pesquisar</h3>${closeBtn}</header>${hsearchHTML()}`);dlg.classList.add('srch');
  if(hres&&hres.tr!==trans)homeSearch();else drawHomeRes();
  const e=$('#hbusca');e.focus();e.select();
}
function drawHomeRes(){
  const box=$('#hres');if(!box)return;
  const r=hres;if(!r){box.innerHTML='';return}
  const abrir=r.r?`<button class="btn main" data-a="goto" data-r="${r.r.join('.')}">Abrir ${esc(refLabel(r.r))}</button>`:'';
  const n=r.hits.length;
  box.innerHTML=abrir+(r.done&&!n&&r.r&&!r.erro&&!r.p?'':`<p class="soft small ${r.done?'':'carregando'}" role="status">${r.erro?'A busca parou por falta de conexão.':!r.done?(n?plural(n,'versículo','versículos')+' até agora':'Procurando…')+' '+r.p+'%':n?plural(n,'versículo','versículos')+' em '+esc(transName()):'Nenhum versículo com '+(r.termos.length>1?'essas palavras':'essa palavra')+'.'}</p>`)
    +r.hits.slice(0,hmax).map(([b,c,v,t])=>`<button class="row" data-a="goto" data-r="${b}.${c}.${v}"><span class="small soft">${esc(refLabel([b,c,v]))}</span><p>${realce(t,r.termos)}</p></button>`).join('')
    +(n>hmax?`<button class="btn" data-a="hmais" style="margin-top:14px">Mostrar mais ${Math.min(100,n-hmax)}</button>`:'');
}
function drawHome(){
  const now=new Date(),h=now.getHours(),v=dailyVerse(now),label=versesLabel(v.b,v.c,v.v);homeDay=v.day;
  const said=new Set(v.v.flatMap(x=>index.verse.get(keyOf(v.b,v.c,x))||[]).map(e=>e.bk)).size;
  const list=suggestions([...data.cites.values()].filter(d=>data.books.has(d.bk)),marcasDasNotas()).slice(0,6);
  const busy=mode==='wait'||(mode==='on'&&!['hl','cites','books'].every(l=>loaded.has(l)));
  $('#v-inicio').innerHTML=`<div class="hi"><h2>${h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite'}</h2><p class="soft">${now.toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'}).replace(/^./,c=>c.toUpperCase())}</p></div>
  <article class="day">${scene(v.day)}<p>Versículo do dia</p><h3>${esc(label)}</h3><blockquote id="dtext"></blockquote><div class="acts"><button class="btn" data-a="goto" data-r="${v.b}.${v.c}.${v.v[0]}">Ler no contexto</button><button class="btn" data-a="dcopy">Copiar</button></div>${said?`<p class="small" style="margin-top:12px">${said===1?'Um livro seu comenta':said+' livros seus comentam'} este texto.</p>`:''}</article>
  <button class="tip" data-a="resume"><span class="go"><span><span class="soft">Continuar lendo</span><b>${esc(Canon.name(pos[0])+' '+pos[1])}</b></span>${chevron}</span></button>
  <h3 style="margin-top:14px;font-size:22px">Sugestões para olhar</h3>
  ${list.length?`<p class="soft" style="margin-top:-8px">Os livros da Bíblia com mais comentários e destaques seus.</p>`+list.map(x=>`<div class="tip"><button class="go" data-a="sug" data-b="${x.b}"><span><b>${esc(Canon.name(x.b))}</b><span class="soft">${counts(x)}</span></span>${chevron}</button><div class="refs">${x.ch.slice(0,4).map(c=>`<button data-a="goto" data-r="${x.b}.${c.c}.0" ${c.d?'style="color:var(--key)"':''}>Capítulo ${c.c}</button>`).join('')}</div></div>`).join(''):busy?'<p class="soft">Carregando suas marcações…</p>':'<div class="tip"><p>Quando você destacar versículos ou adicionar um livro, os livros da Bíblia mais marcados aparecem aqui.</p><div class="acts"><button class="btn main" data-tab="livros">Adicionar livro</button></div></div>'}`;
  const el=$('#dtext');
  Promise.all(v.v.map(x=>verseText([v.b,v.c,x]))).then(t=>{const s=standalone(t.join(' ').trim()||' ',v.b);el.style.fontSize=(s.length>230?18:s.length>130?21:26)+'px';el.textContent=s},()=>{el.textContent='Não consegui carregar o texto. Confira a conexão.'});
}
function suggestDialog(b){
  const x=suggestions([...data.cites.values()].filter(d=>data.books.has(d.bk)),marcasDasNotas()).find(y=>y.b===b);
  if(x)dialog(`<header><h3>${esc(Canon.name(b))}</h3>${closeBtn}</header><p class="soft">Capítulos com mais comentários e destaques primeiro.</p><div>${x.ch.map(c=>`<button class="row go" data-a="goto" data-r="${b}.${c.c}.0"><span><strong>Capítulo ${c.c}</strong><br><span class="soft">${counts(c)}</span></span>${chevron}</button>`).join('')}</div>`);
}

// ---------- Marcações ----------
// No formato que a tela inicial usa para contar versículos marcados: "LIVRO-capítulo" → {v:{versículo:cor}}
function marcasDasNotas(){
  const m=new Map();
  for(const n of data.notes.values()){const k=n.b+'-'+n.c;if(!m.has(k))m.set(k,{v:{}});for(const v of n.v)m.get(k).v[v]=corDe(n)}
  return m;
}
let filter='',noteBook='',busca='',buscaTags=[],buscaModo='todas';
const ago=d=>{const m=(Date.now()-d)/6e4,day=m/1440;return m<1?'agora':m<60?Math.floor(m)+' min':day<1?Math.floor(m/60)+' h':day<7?Math.floor(day)+'d':day<30?Math.floor(day/7)+' sem':day<365?Math.floor(day/30)+(day<60?' mês':' meses'):Math.floor(day/365)+(day<730?' ano':' anos')};
// Cartões: referência, versículo na tradução em que foi marcado e, no destaque, a cor
const trOf=t=>t&&(BUILTIN[t]||data.trans.has(t))?t:trans;
const bookSelect=(books,cur)=>`<select id="mbook" aria-label="Livro"><option value="">Todos os livros</option>${books.map(b=>`<option value="${b}" ${b===cur?'selected':''}>${esc(Canon.name(b))}</option>`).join('')}</select>`;
function card({b,c,v,d,tr},{key,color,extra='',edit,refHtml}){
  const ref=refHtml||esc(versesLabel(b,c,v)),r=`${b}.${c}.${v[0]}`,short=BUILTIN[tr]?.short||data.trans.get(tr)?.name||'';
  return`<article class="ncard"><header><button class="nref" data-a="goto" data-r="${r}">${ref}</button>${d?`<time class="small soft">${ago(d)}</time>`:''}</header><button class="nquote" data-a="goto" data-r="${r}"${color&&color!=='gray'?` style="--c:var(--${color})"`:''}><span data-q="${r}|${v.join(',')}" data-tr="${esc(tr)}" data-color="${color||''}"></span><b>${ref} ${esc(short)}</b></button>${extra}<button class="nmore" ${edit} aria-label="Editar ou apagar ${key}">•••</button></article>`;
}
function fillCards(el){
  for(const e of el.querySelectorAll('[data-q]')){
    const[r,list]=e.dataset.q.split('|'),[bk,c]=toRef(r),vs=list.split(',').map(Number),color=e.dataset.color;
    Promise.all(vs.map(v=>verseText([bk,c,v],e.dataset.tr))).then(t=>{const h=t.map((x,i)=>`<sup>${vs[i]}</sup>${esc(x)}`).join(' ');e.innerHTML=color?`<span class="mark" style="background:var(--${color})">${h}</span>`:h},()=>e.textContent='Não consegui carregar o texto.');
  }
}
// Busca: sem diferenciar acentos nem maiúsculas. Cada termo precisa aparecer no texto ou na referência.
const semAcento=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const termosDe=q=>[...new Set(semAcento(q).split(/\s+/).filter(Boolean))];
// Normaliza guardando, para cada letra, onde ela começa e termina no texto original
function semAcentoMapa(s){
  let n='';const ini=[],fim=[];
  for(let i=0;i<s.length;){const ch=String.fromCodePoint(s.codePointAt(i)),k=ch.length;for(const c of semAcento(ch)){n+=c;ini.push(i);fim.push(i+k)}i+=k}
  return{n,ini,fim};
}
function realce(s,termos){
  s=String(s??'');if(!termos.length)return esc(s);
  const{n,ini,fim}=semAcentoMapa(s),r=[];
  for(const t of termos)for(let i=n.indexOf(t);i>=0;i=n.indexOf(t,i+1))r.push([ini[i],fim[i+t.length-1]]);
  if(!r.length)return esc(s);
  r.sort((a,b)=>a[0]-b[0]);const m=[r[0]];for(const x of r.slice(1)){const l=m.at(-1);if(x[0]<=l[1])l[1]=Math.max(l[1],x[1]);else m.push(x)}
  let out='',at=0;for(const[a,b]of m){out+=esc(s.slice(at,a))+'<mark class="achado">'+esc(s.slice(a,b))+'</mark>';at=b}
  return out+esc(s.slice(at));
}
const notaBate=(n,termos)=>{if(!termos.length)return true;const h=semAcento(n.t||'')+'\n'+semAcento(versesLabel(n.b,n.c,[...n.v].sort((a,b)=>a-b))+' '+Canon.name(n.b));return buscaModo==='qualquer'?termos.some(t=>h.includes(t)):termos.every(t=>h.includes(t))};
const notaCard=([id,n],termos=[])=>{const v=[...n.v].sort((a,b)=>a-b);if(!Array.isArray(termos))termos=[];return deslizavel(id,card({...n,v,tr:trOf(n.tr)},{key:'a anotação',color:corDe(n),refHtml:termos.length?realce(versesLabel(n.b,n.c,v),termos):'',extra:`<button class="nbody" data-a="note" data-id="${esc(id)}">${n.t?realce(n.t,termos.filter(t=>t.length>1)):'<span class="soft">Sem texto. Toque para escrever.</span>'}</button>`,edit:`data-a="note" data-id="${esc(id)}"`}))};
function drawMarks(){
  const el=$('#v-marcas'),head='<h2>Anotações</h2>';
  const all=[...data.notes].sort((a,b)=>b[1].d-a[1].d),books=Canon.ids.filter(b=>all.some(([,n])=>n.b===b));
  if(!all.length){el.innerHTML=head+'<p class="soft">Toque em um ou mais versículos na leitura e escolha Anotar. A nota destaca os versículos em cinza, e você pode trocar a cor.</p>';return}
  if(!books.includes(noteBook))noteBook='';
  el.innerHTML=head+`<div class="busca"><div class="campo"><input id="nbusca" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Buscar nas anotações" aria-label="Buscar nas anotações. Espaço ou vírgula guarda a palavra." value="${esc(busca)}"><button class="limpa" data-a="limpabusca" aria-label="Limpar a busca" ${busca||buscaTags.length?'':'hidden'}>×</button></div><div id="ntags" class="tags"></div><div id="nmodo"></div></div><div class="dots" style="margin-bottom:12px"><button class="btn" data-a="filter" data-c="" aria-pressed="${!filter}">Todas</button>${colorDots('filter',filter,'',c=>'Só '+CORES[c].toLowerCase())}</div>`+bookSelect(books,noteBook)+'<div id="nlista"></div>';
  $('#mbook').onchange=e=>{noteBook=e.target.value;drawMarks()};
  drawTags();drawNoteList();
}
let buscaTimer=0;
// Palavras guardadas viram etiquetas; a busca usa as etiquetas e o que está sendo digitado
const termosBusca=()=>termosDe([...buscaTags,busca].join(' '));
function drawTags(){
  const t=$('#ntags'),m=$('#nmodo'),x=document.querySelector('.busca .limpa');if(!t)return;
  t.innerHTML=buscaTags.map((w,i)=>`<button class="tag" data-a="tirartag" data-i="${i}" aria-label="Tirar ${esc(w)} da busca">${esc(w)}<span aria-hidden="true">×</span></button>`).join('');
  t.hidden=!buscaTags.length;
  const n=termosBusca().length;
  m.innerHTML=n>1?`<div class="seg modo" role="group" aria-label="Como juntar as palavras"><button data-a="modobusca" data-m="todas" aria-pressed="${buscaModo==='todas'}">Todas as palavras</button><button data-a="modobusca" data-m="qualquer" aria-pressed="${buscaModo==='qualquer'}">Qualquer uma</button></div>`:'';
  if(x)x.hidden=!(busca||buscaTags.length);
}
function guardarPalavras(texto){
  for(const w of texto.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean))if(!buscaTags.some(t=>semAcento(t)===semAcento(w)))buscaTags.push(w);
}
function drawNoteList(){
  const el=$('#nlista');if(!el)return;
  const termos=termosBusca();
  const l=[...data.notes].sort((a,b)=>b[1].d-a[1].d).filter(([,n])=>(!filter||corDe(n)===filter)&&(!noteBook||n.b===noteBook)&&notaBate(n,termos));
  const conta=termos.length?`<p class="small soft" role="status">${l.length?plural(l.length,'anotação encontrada','anotações encontradas'):'Nenhuma anotação com '+(buscaModo==='qualquer'&&termos.length>1?'alguma dessas palavras':termos.length>1?'todas essas palavras':esc('“'+[...buscaTags,busca].join(' ').trim()+'”'))+'.'}</p>`:'';
  el.innerHTML=conta+(l.slice(0,400).map(x=>notaCard(x,termos)).join('')||(termos.length?'':'<p class="soft">Nenhuma anotação com esse filtro.</p>'))+(l.length>400?'<p class="soft">Mostrando 400. Filtre por cor ou livro, ou busque uma palavra, para ver as outras.</p>':'');
  fillCards(el);
}
const colorDots=(a,cur,attrs,label)=>Object.keys(CORES).map(c=>`<button class="dot" style="background:var(--${c})" data-a="${a}" data-c="${c}" ${attrs} aria-label="${label(c)}" aria-pressed="${cur===c}"></button>`).join('');

// ---------- Livros ----------
let run=null,sample=null,limits=null;
// Capa: uma miniatura guardada no próprio livro, então vai junto na cópia de segurança
const isCover=s=>typeof s==='string'&&/^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(s);
async function coverFrom(blob){
  const img=new Image();
  img.src=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(blob)});
  await img.decode();
  const k=Math.min(1,240/img.naturalWidth),c=document.createElement('canvas'),x=c.getContext('2d');
  c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
  x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.82);
}
let coverId='';
async function setCover(file){
  try{const img=await coverFrom(file),b=data.books.get(coverId);if(b)await put('books',coverId,{...b,img})}
  catch{toast('Não consegui usar essa imagem.')}
}
const docsOf=bk=>[...data.cites].filter(([,d])=>d.bk===bk).sort((a,b)=>a[1].n-b[1].n);
function stats(bk){const s={all:0,ok:0,d:0};for(const[,x]of docsOf(bk))for(const i of x.items){s.all++;if(i.ok)s.ok++;if(i.l==='d')s.d++}return s}
let openBook='';
function drawBooks(){
  const el=$('#v-livros'),list=[...data.books].sort((a,b)=>a[1].d-b[1].d);
  const add=OFF?'<div class="acts"><button class="btn main" data-a="restore">Restaurar cópia</button><button class="btn" data-a="addfile">Adicionar PDF ou EPUB</button></div>':`<div class="acts"><button class="btn main" data-a="addfile">Adicionar PDF ou EPUB</button><button class="btn" data-a="photos">Fotografar páginas</button></div>`;
  if(!list.length){el.innerHTML=mode==='wait'||(mode==='on'&&!loaded.has('books'))?'<h2>Livros</h2><p class="soft carregando" role="status">Carregando…</p>':OFF?'<div class="empty"><h2>Traga seus livros comentados</h2><p>No app do Claude, gere os resumos, abra Ajustes e toque em Baixar cópia. Depois restaure o arquivo aqui.</p><button class="btn main" data-a="restore">Restaurar cópia</button><p class="soft">Também dá para adicionar um PDF ou EPUB aqui. Os versículos citados ficam marcados, sem resumo.</p><button class="btn" data-a="addfile">Adicionar PDF ou EPUB</button></div>':`<div class="empty"><h2>Seus livros comentam sua leitura</h2><p>Adicione um PDF ou EPUB. O app acha os versículos citados e marca cada um no texto. Depois o Claude resume o que o autor diz sobre eles.</p><button class="btn main" data-a="addfile">Adicionar PDF ou EPUB</button><button class="btn" data-a="photos">Fotografar páginas</button></div>`;return}
  el.innerHTML=`<div class="head"><h2>Livros</h2>${add}</div>`+list.map(([id,b])=>{
    const s=stats(id),mine=run?.bk===id,pc=s.all?Math.round(s.ok/s.all*100):0,left=s.all-s.ok,on=openBook===id;
    return`<article class="book"><div class="bhead">${isCover(b.img)?`<button class="cover" data-a="cover" data-id="${id}" aria-label="Trocar a capa"><img src="${b.img}" alt=""></button>`:`<button class="cover none" data-a="cover" data-id="${id}">Adicionar capa</button>`}<div><h3>${esc(b.title)}</h3><p class="soft">${b.author?esc(b.author)+'. ':''}${plural(s.all,'referência','referências')}, ${s.d.toLocaleString('pt-BR')} ${s.d===1?'discutida':'discutidas'}. ${b.num==='hebrew'?'Numeração hebraica, convertida.':'Numeração das Bíblias em português.'}</p></div></div>
    ${left?`<div class="meter" role="progressbar" aria-valuenow="${pc}" aria-valuemin="0" aria-valuemax="100" aria-label="Análise"><i style="width:${pc}%"></i></div><p class="small soft">${mine?`Analisando, ${pc}%. Mantenha esta página aberta.`:OFF?`${plural(left,'referência está','referências estão')} sem resumo. Os resumos são feitos no app do Claude.`:`Faltam resumos de ${plural(left,'referência','referências')}. Isso usa o limite do seu plano do Claude, em cerca de ${plural(calls(id),'pedido','pedidos')}.`}</p>`:''}
    <div class="acts">${left&&!OFF?mine?'<button class="btn" data-a="stop">Pausar</button>':`<button class="btn main" data-a="analyze" data-id="${id}" ${run?'disabled':''}>${s.ok?'Continuar resumos':'Gerar resumos'}</button>`:''}<button class="btn" data-a="refs" data-id="${id}" aria-expanded="${on}">${on?'Ocultar referências':'Ver referências'}</button><button class="btn" data-a="edit" data-id="${id}">Editar</button>${OFF?'':`<button class="btn" data-a="photos" data-id="${id}" ${run?'disabled':''}>Fotografar mais páginas</button>`}</div>
    ${on?refsHTML(id):''}</article>`}).join('');
}
function refsHTML(id){
  const m=new Map();
  for(const[,d]of docsOf(id))for(const i of d.items){const k=i.a.join('.');if(!m.has(k))m.set(k,{r:i.a,d:0});if(i.l==='d')m.get(k).d=1}
  const l=[...m.values()].sort((a,b)=>cmpRef(a.r,b.r));let last='';
  return'<div>'+l.slice(0,1500).map(x=>{const h=x.r[0]!==last?`${last?'</div>':''}<h3 style="margin:14px 0 8px">${Canon.name(last=x.r[0])}</h3><div class="refs">`:'';return h+`<button data-a="goto" data-r="${x.r.join('.')}" ${x.d?'style="color:var(--key)"':''}>${x.r[1]}${x.r[2]?':'+x.r[2]:''}</button>`}).join('')+'</div></div>';
}
const lib=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>no(Error('Não consegui carregar o leitor de PDF. Confira a conexão.'));document.head.append(s)});
async function pdfPages(file,tick){
  if(!window.pdfjsLib){const u=OFF?'pdfjs/':'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';await lib(u+'pdf.min.js');await lib(u+'pdf.worker.min.js')}
  let doc;
  try{doc=await pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,disableFontFace:true}).promise}
  catch(e){throw Error(e?.name==='PasswordException'?'Este PDF está protegido por senha.':'Não consegui abrir este PDF.')}
  const out=[];
  try{
    const p=await doc.getPage(1),vp=p.getViewport({scale:240/p.getViewport({scale:1}).width}),c=document.createElement('canvas');
    c.width=vp.width;c.height=vp.height;await p.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;out.img=c.toDataURL('image/jpeg',.82);
  }catch{}
  for(let n=1;n<=doc.numPages;n++){
    const p=await doc.getPage(n),c=await p.getTextContent();
    out.push({n,t:Extract.clean(c.items.map(i=>(i.str??'')+(i.hasEOL?'\n':'')).join(''))});
    p.cleanup();
    if(n%5===0){tick(n,doc.numPages);await new Promise(r=>setTimeout(r))}
  }
  doc.destroy();
  if(out.reduce((a,p)=>a+p.t.length,0)<Math.max(100,out.length*20))throw Error('Este PDF não tem texto selecionável, só imagens. Passe por um OCR antes, ou me envie na conversa.');
  return out;
}
function textPages(t){
  const out=[];let cur='';
  const push=()=>{const c=Extract.clean(cur);if(c)out.push({n:out.length+1,t:c});cur=''};
  for(const l of t.split(/\r?\n/)){if(cur.length+l.length>2500&&cur)push();cur+=l+'\n'}
  push();return out;
}
// ---------- EPUB: um zip com páginas XHTML, na ordem que o arquivo .opf indica ----------
async function unzip(file){
  const at=async(a,n)=>new DataView(await file.slice(a,a+n).arrayBuffer());
  const t0=Math.max(0,file.size-65558),t=await at(t0,65558);let e=t.byteLength-22;
  while(e>=0&&t.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error('Este arquivo não é um EPUB válido, ou está incompleto.');
  const cd=await at(t.getUint32(e+16,true),t.getUint32(e+12,true)),m=new Map(),dec=new TextDecoder();
  for(let i=0;i+46<=cd.byteLength&&cd.getUint32(i,true)===0x02014b50;){
    const n=cd.getUint16(i+28,true);
    m.set(dec.decode(new Uint8Array(cd.buffer,i+46,n)),{how:cd.getUint16(i+10,true),z:cd.getUint32(i+20,true),n:cd.getUint32(i+24,true),at:cd.getUint32(i+42,true)});
    i+=46+n+cd.getUint16(i+30,true)+cd.getUint16(i+32,true);
  }
  const bytes=async name=>{
    const f=m.get(name);if(!f)return null;
    if(f.n>3e7)throw Error('Este EPUB tem uma parte grande demais para ler no celular.');
    const h=await at(f.at,30),a=f.at+30+h.getUint16(26,true)+h.getUint16(28,true);let b=file.slice(a,a+f.z);
    if(f.how===8){if(!window.DecompressionStream)throw Error('Para abrir EPUB, atualize o iPhone para o iOS 16.4 ou mais novo.');b=b.stream().pipeThrough(new DecompressionStream('deflate-raw'))}
    else if(f.how)throw Error('Este EPUB usa uma compactação que o app não lê.');
    return new Uint8Array(await new Response(b).arrayBuffer());
  };
  const text=async name=>{
    const u=await bytes(name);if(!u)return null;
    const enc=u[0]===0xff&&u[1]===0xfe?'utf-16le':u[0]===0xfe&&u[1]===0xff?'utf-16be':/encoding=["']([\w-]+)/i.exec(dec.decode(u.slice(0,200)))?.[1]||'utf-8';
    try{return new TextDecoder(enc).decode(u)}catch{return dec.decode(u)}
  };
  return{names:m,text,bytes};
}
const ent=document.createElement('textarea');
function parseX(t){
  t=(t||'').replace(/&([a-z][a-z0-9]*);/gi,(x,n)=>/^(amp|lt|gt|quot|apos)$/.test(n)?x:(ent.innerHTML=x,ent.value));
  const d=new DOMParser().parseFromString(t.trim(),'application/xhtml+xml');
  if(!d.getElementsByTagName('parsererror').length)return d;
  return new DOMParser().parseFromString(t.replace(/<(?!(?:br|hr|img|meta|link|input|col|area|base|wbr)\b)([a-z][\w:-]*)([^<>]*)\/>/gi,'<$1$2></$1>'),'text/html');
}
const els=(d,...n)=>[...d.getElementsByTagName('*')].filter(e=>n.includes(e.localName));
const joinPath=(base,href)=>{const[f,id='']=href.split('#');let q=f;try{q=decodeURIComponent(f)}catch{}const o=[];for(const x of(q?base.replace(/[^/]*$/,'')+q:base).split('/'))x==='..'?o.pop():x&&x!=='.'&&o.push(x);return[o.join('/'),id]};
async function epubPages(file,tick){
  const zip=await unzip(file),{names,text,bytes}=zip;
  const locked=()=>{throw Error('Este EPUB tem proteção contra cópia (DRM), então o app não consegue ler o texto.')};
  if(names.has('META-INF/license.lcpl')||names.has('META-INF/sinf.xml'))locked();
  const enc=await text('META-INF/encryption.xml');
  // Só fontes embaralhadas não impedem a leitura
  if(enc&&els(parseX(enc),'EncryptedData').some(e=>!/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc/.test(els(e,'EncryptionMethod')[0]?.getAttribute('Algorithm')||'')))locked();
  const root=els(parseX(await text('META-INF/container.xml')),'rootfile')[0]?.getAttribute('full-path')||[...names.keys()].find(n=>/\.opf$/i.test(n));
  const src=root&&await text(root);if(!src)throw Error('Este arquivo não é um EPUB válido, ou está incompleto.');
  const opf=parseX(src),meta=n=>els(opf,n).map(e=>e.textContent.replace(/\s+/g,' ').trim()).filter(Boolean);
  const man=new Map(els(opf,'item').map(e=>[e.getAttribute('id'),{f:joinPath(root,e.getAttribute('href')||'')[0],t:e.getAttribute('media-type')||'',p:e.getAttribute('properties')||''}]));
  const spine=els(opf,'itemref').map(e=>man.get(e.getAttribute('idref'))).filter(x=>x&&names.has(x.f)&&!/\bnav\b/.test(x.p)&&/html|xml/.test(x.t));
  // Capa: a que o arquivo declara ou, na falta, uma imagem com "cover"/"capa" no nome
  const mc=els(opf,'meta').find(e=>e.getAttribute('name')==='cover')?.getAttribute('content'),image=x=>x&&/^image\//.test(x.t)&&names.has(x.f);
  const pic=[[...man.values()].find(x=>/\bcover-image\b/.test(x.p)),man.get(mc),[...man].find(([id,x])=>/cover|capa/i.test(id+' '+x.f)&&image(x))?.[1]].find(image);
  let img='';if(pic)try{img=await coverFrom(new Blob([await bytes(pic.f)],{type:pic.t}))}catch{}
  // Marcas: onde começa cada capítulo (sumário) e cada página impressa, quando o arquivo informa
  const marks=new Map(),put=(base,href,k,l)=>{l=(l||'').replace(/\s+/g,' ').trim();if(!href||!l)return;const[f,id]=joinPath(base,href),key=f+'#'+id;if(!marks.has(key))marks.set(key,{});marks.get(key)[k]??=l};
  const type=e=>(e.getAttribute('epub:type')||'')+' '+(e.getAttribute('role')||'');
  const nav=[...man.values()].find(x=>/\bnav\b/.test(x.p)),ncx=[...man.values()].find(x=>/dtbncx/.test(x.t))||{f:[...names.keys()].find(n=>/\.ncx$/i.test(n))};
  if(nav)for(const n of els(parseX(await text(nav.f)),'nav')){const k=/page-list/.test(type(n))?'p':/\btoc\b/.test(type(n))?'c':'';if(k)for(const a of els(n,'a'))put(nav.f,a.getAttribute('href'),k,a.textContent)}
  if(ncx.f&&names.has(ncx.f))for(const n of els(parseX(await text(ncx.f)),'navPoint','pageTarget')){const kid=q=>[...n.children].find(e=>e.localName===q);put(ncx.f,kid('content')?.getAttribute('src'),n.localName==='pageTarget'?'p':'c',kid('navLabel')?.textContent)}
  const toc=[...marks.values()].filter(m=>m.c).length>2; // sem sumário útil, valem os títulos do texto
  // Texto corrido, com as marcas no meio
  const run=[];let buf='';const flush=()=>{if(buf.trim())run.push({t:buf});buf=''};
  const hit=m=>{if(!m)return;if(m.c){flush();run.push({c:m.c})}if(m.p){flush();run.push({p:m.p})}};
  const BLOCK=/^(p|div|li|h[1-6]|blockquote|section|article|tr|dt|dd|figure|figcaption|aside|table|ul|ol|dl|pre|header|footer|hr)$/;
  const walk=(n,f)=>{
    if(n.nodeType===3||n.nodeType===4){buf+=n.data.replace(/\u00ad/g,'').replace(/\s+/g,' ');return}
    if(n.nodeType!==1)return;
    const q=n.localName,ty=type(n);if(/^(script|style|head|svg|math|rt|rp)$/.test(q))return;
    const id=n.getAttribute('id')||(q==='a'&&n.getAttribute('name')),m=id&&marks.get(f+'#'+id);
    if(/pagebreak/.test(ty)){hit({...m,p:m?.p||(n.getAttribute('title')||n.getAttribute('aria-label')||n.textContent||'').replace(/^\s*(p[áa]g(ina|e)?|page)?\W*/i,'').trim()||/(\w+)$/.exec(id||'')?.[1].replace(/^\D+(?=\d)/,'')});return}
    hit(m);
    // Número de nota colado na referência estragaria o versículo
    if((q==='sup'||/noteref/.test(ty))&&/^[\s\[(]*[\d*†‡]+[\s\])]*$/.test(n.textContent)){if(!/noteref/.test(ty)||n.textContent.length<8){for(const e of n.getElementsByTagName('*'))hit(marks.get(f+'#'+e.getAttribute('id')));buf+=' ';return}}
    if(q==='br'){buf+='\n';return}
    if(!toc&&/^h[12]$/.test(q))hit({c:n.textContent.replace(/\s+/g,' ').trim()});
    const b=BLOCK.test(q);if(b)buf+='\n';else if(q==='td'||q==='th')buf+=' ';
    for(const c of n.childNodes)walk(c,f);
    if(b){buf+='\n';if(buf.length>1200)flush()}
  };
  let k=0;
  for(const x of spine){
    tick(++k,spine.length);
    const d=parseX(await text(x.f)),body=els(d,'body')[0];if(!body)continue;
    buf+='\n';hit(marks.get(x.f+'#'));walk(body,x.f);
    if(k%8===0)await new Promise(r=>setTimeout(r));
  }
  flush();
  const paged=new Set(run.filter(x=>x.p).map(x=>x.p)).size>=5,out=[],lab=[];let cur='',chap='Início',pg='';
  const push=()=>{const c=Extract.clean(cur);cur='';if(!c||(c.length<20&&!/\d/.test(c)))return;const l=(pg?'p. '+pg:chap.length>60?chap.slice(0,57).trim()+'…':chap);out.push({n:out.length+1,t:c});if(lab.at(-1)?.[1]!==l)lab.push([out.length,l])};
  for(const x of run){
    if(x.c){if(!paged){push();chap=x.c}else if(!pg)chap=x.c}
    else if(x.p){if(paged){push();pg=x.p}}
    else{if(!paged&&cur&&cur.length+x.t.length>2800)push();cur+=x.t}
  }
  push();
  if(out.reduce((a,p)=>a+p.t.length,0)<300)throw Error('Este EPUB não tem texto, só imagens.');
  return{pages:out,lab,paged,img,title:meta('title')[0]||'',author:meta('creator').slice(0,3).join(', ')};
}
// Onde a citação está: página impressa, capítulo (EPUB) ou página do arquivo
const labs=new Map();
function place(b,i){
  if(i.f||!b.lab)return'p. '+(i.p+(i.f?0:b.off||0));
  if(!labs.has(b.lab))labs.set(b.lab,JSON.parse(b.lab));
  let l='';for(const[n,x]of labs.get(b.lab)){if(n>i.p)break;l=x}
  return l||'Início';
}
let imp=null;
async function importFile(file){
  dialog('<h3>Lendo o arquivo</h3><p id="tick" class="soft" role="status">Abrindo…</p>');
  try{
    const pdf=/\.pdf$/i.test(file.name)||file.type==='application/pdf';
    const epub=/\.epub$/i.test(file.name)||file.type==='application/epub+zip',say=w=>(n,all)=>{const t=$('#tick');if(t)t.textContent=`${w} ${n} de ${all}`};
    if(/\.(mobi|azw\d?|kfx|prc)$/i.test(file.name))throw Error('O app ainda não lê arquivos do Kindle (MOBI, AZW). Use EPUB, PDF ou TXT.');
    const ep=epub?await epubPages(file,say('Parte')):null;
    const pages=ep?ep.pages:pdf?await pdfPages(file,say('Página')):textPages(await file.text());
    const scan=Extract.read(pages);
    imp={scan,img:ep?ep.img:pages.img,pages:pages.length,title:ep?.title||file.name.replace(/\.[^.]+$/,'').replace(/_/g,' '),pdf,lab:ep&&JSON.stringify(ep.lab)};
    const e=scan.ev,n=scan.list.reduce((a,x)=>a+x.ms.length,0),eg=l=>[...new Set(l)].slice(0,3).join(', ');
    if(!n){dialog(`<header><h3>Nenhuma referência encontrada</h3>${closeBtn}</header><p>Li ${plural(pages.length,'página','páginas')} e não achei citações bíblicas no formato livro, capítulo e versículo.</p>`);return}
    dialog(`<header><h3>Adicionar livro</h3>${closeBtn}</header>
    <p>${plural(n,'referência encontrada','referências encontradas')} em ${ep&&!ep.paged?plural(ep.lab.length,'parte do livro','partes do livro'):plural(pages.length,'página','páginas')}.${ep?ep.paged?' O arquivo traz os números das páginas impressas.':' O arquivo não traz os números das páginas impressas, então o app mostra o capítulo de cada citação.':''}${scan.index?` ${plural(scan.index,'página de índice ignorada','páginas de índice ignoradas')}.`:''}${scan.empty?` ${plural(scan.empty,'página sem texto','páginas sem texto')}.`:''}</p>
    <label class="f">Título<input id="btitle" type="text" value="${esc(imp.title)}"></label><label class="f">Autor<input id="bauthor" type="text" value="${esc(ep?.author||'')}"></label>
    ${pdf?'<label class="f">Número impresso na página 1 do arquivo<input id="bfirst" type="number" value="1"><span class="small soft">Se a página 21 do PDF é a página 1 do livro, escreva -19.</span></label>':''}
    <label class="f">Numeração dos versículos no livro<select id="bnum"><option value="common">Das Bíblias em português</option><option value="hebrew" ${e.guess==='hebrew'?'selected':''}>Do texto hebraico</option></select></label>
    <p class="small soft">${esc(!e.sure?'Há poucas pistas sobre a numeração. Confira na introdução do livro. Em dúvida, deixe a das Bíblias em português.':e.guess==='hebrew'?`O livro parece seguir o texto hebraico, porque só nele existem ${eg(e.heb)}. O app converte para a sua Bíblia.`:`O livro parece seguir as Bíblias em português, porque só nelas existem ${eg(e.com)}.`)}</p>
    <button class="btn main" data-a="addbook">Adicionar</button>`);
  }catch(e){dialog(`<header><h3>Não deu certo</h3>${closeBtn}</header><p>${esc(e?.message||'Não consegui ler o arquivo.')}</p>`)}
}
async function addBook(btn){
  if(!imp||!canSave())return;
  const title=$('#btitle').value.trim();
  if(!title){$('#btitle').focus();toast('Escreva o título do livro.');return}
  btn.disabled=true;btn.textContent='Salvando…';
  const num=$('#bnum').value,id=uid(),blocks=Extract.blocks(imp.scan,num),b={title,author:$('#bauthor').value.trim(),num,off:(parseInt($('#bfirst')?.value)||1)-1,d:Date.now(),...(imp.lab?{lab:imp.lab}:{}),...(imp.img?{img:imp.img}:{})};
  try{
    for(const[n,x]of blocks.entries()){
      await put('texts',id+'-'+n,{bk:id,n,pages:x.pages});
      await put('cites',id+'-'+n,{bk:id,n,items:x.items});
      btn.textContent=`Salvando… ${Math.round((n+1)/blocks.length*100)}%`;
    }
    await put('books',id,b); // por último: livro incompleto não aparece
    imp=null;dlg.close();setTab('livros');toast('Livro adicionado. Os versículos já estão marcados.');
  }catch{btn.disabled=false;btn.textContent='Tentar de novo'}
}
// Lotes de até 40 referências, com as páginas em que elas aparecem
function batches(items){const p=items.filter(i=>!i.ok),out=[];for(let i=0;i<p.length;i+=40)out.push(p.slice(i,i+40));return out}
const calls=bk=>docsOf(bk).reduce((a,[,d])=>a+batches(d.items).length,0);
const WHY={not_granted:'Você precisa permitir que o app use o Claude. Feche e abra a página para ver o pedido de novo.',sampling_disabled:'O Claude não está disponível para esta conta.',rate_limited:'O limite de uso foi atingido por enquanto. O que já foi feito está salvo. Continue mais tarde.',session_expired:'Entre de novo na sua conta e continue.'};
async function useClaude(){sample??=await window.claude?.use?.('sample').catch(()=>null);if(!sample)toast('O Claude não está disponível nesta tela. Abra o app logado na sua conta.',7000);return sample}
async function analyze(bk){
  if(run||!canSave()||!await useClaude())return;
  const me=run={bk,ctl:new AbortController()},book=data.books.get(bk),jobs=docsOf(bk).filter(([,d])=>d.items.some(i=>!i.ok)).map(x=>x[0]);
  let bad=0,stop='';drawBooks();
  let lock;try{lock=await navigator.wakeLock?.request('screen')}catch{}
  const worker=async()=>{
    while(jobs.length&&!stop&&run===me){
      const id=jobs.shift();
      try{
        const texts=await getDoc('texts',id);
        if(!texts)throw{code:'missing'};
        const n=batches(data.cites.get(id)?.items||[]).length;
        for(let k=0;k<n&&run===me&&!stop;k++){
          const doc=data.cites.get(id);if(!doc)return;
          const batch=batches(doc.items)[0];if(!batch)break;
          const need=new Set(batch.map(i=>i.p)),pages=n===1?texts.pages:texts.pages.filter(p=>need.has(p.n));
          const ans=await sample.json(Extract.prompt(book,pages,batch),{signal:me.ctl.signal});
          const now=data.cites.get(id);if(!now||run!==me)return;
          // A lista pode ter vindo de novo do banco: casa pelo conteúdo
          const key=i=>[i.a,i.z,i.r,i.p,i.x].join('|'),pool=now.items.filter(i=>!i.ok),mine=batch.map(b=>{const at=pool.findIndex(i=>key(i)===key(b));return at<0?b:pool.splice(at,1)[0]});
          await put('cites',id,{...now,items:Extract.apply(ans,pages,mine,now.items,book.num)});
          bad=0;
        }
      }catch(e){
        if(e?.code==='cancelled')return;
        if(['invalid_json','incomplete','refused','empty_completion','missing','upstream_error'].includes(e?.code)&&++bad<3)continue;
        stop=WHY[e?.code]||'A análise parou por um erro. O que já foi feito está salvo. Toque em Continuar resumos.';
      }
    }
  };
  await Promise.all([worker(),worker()]);
  lock?.release?.().catch?.(()=>{});
  if(run!==me)return;
  run=null;if(tab==='livros')drawBooks();
  const left=calls(bk);
  toast(stop||(left?'Alguns trechos falharam. Toque em Continuar resumos para tentar de novo.':'Resumos prontos.'),8000);
}
function photoDialog(id){
  const b=data.books.get(id);
  dialog(`<header><h3>Fotografar páginas</h3>${closeBtn}</header><p>Tire uma foto por página, com boa luz e a página inteira no quadro. O Claude lê as fotos e resume o que o autor diz sobre cada versículo. As fotos não ficam guardadas.</p>
  ${b?'':'<label class="f">Título<input id="btitle" type="text"></label><label class="f">Autor<input id="bauthor" type="text"></label><label class="f">Numeração dos versículos no livro<select id="bnum"><option value="common">Das Bíblias em português</option><option value="hebrew">Do texto hebraico</option></select></label>'}
  <label class="f">Número da primeira página fotografada<input id="pfirst" type="number" min="1" value="1"></label><p class="small soft">Selecione as fotos na ordem das páginas, em sequência.</p><button class="btn main" data-a="shoot" data-id="${esc(id||'')}">Escolher ou tirar fotos</button><p id="tick" class="soft" role="status"></p>`);
}
let shoot=null;
async function readPhotos(files){
  const s=shoot;shoot=null;
  if(!s||!files.length||!canSave()||!await useClaude())return;
  const tick=t=>{const e=$('#tick');if(e)e.textContent=t},btn=dlg.querySelector('[data-a=shoot]');if(btn)btn.disabled=true;
  let first=s.first,count=0;const blur=[];
  try{
    limits??=await sample.limits().catch(()=>null);
    if(!limits?.images)throw Error('Esta tela não consegue enviar fotos ao Claude. Tente pelo Safari.');
    let id=s.id,b=data.books.get(id);
    if(!b){id=uid();b={title:s.title,author:s.author,num:s.num,off:0,d:Date.now()}}
    const size=Math.min(2,limits.images.maxCount||1);
    for(let i=0;i<files.length;i+=size){
      const part=files.slice(i,i+size);
      tick(`Lendo ${i+1} de ${files.length}. Mantenha esta janela aberta.`);
      const ans=await sample.json(Extract.photoPrompt(b,first,part.length),{images:part});
      const items=Extract.fromPhotos(ans,first,part.length,b.num);
      for(const u of Array.isArray(ans?.unreadable)?ans.unreadable:[])if(u>=1&&u<=part.length)blur.push(first+u-1);
      if(items.length){await put('cites',id+'-f'+uid(),{bk:id,n:10000+first,items});count+=items.length}
      if(!data.books.has(id)&&items.length)await put('books',id,b);
      first+=part.length;
    }
    dialog(`<header><h3>Pronto</h3>${closeBtn}</header><p>${count?plural(count,'referência adicionada','referências adicionadas')+'.':'Não achei referências bíblicas nestas páginas.'}${blur.length?' Refaça as fotos das páginas '+blur.join(', ')+', que ficaram ilegíveis.':''}</p>`);
  }catch(e){dialog(`<header><h3>A leitura parou</h3>${closeBtn}</header><p>${esc(WHY[e?.code]||(e?.code==='image_rejected'?'Uma das fotos não foi aceita. Tente outra foto.':e instanceof Error?e.message:'Não consegui ler as fotos. Tente de novo.'))}${count?` ${plural(count,'referência já foi salva','referências já foram salvas')}. Continue da página ${first}.`:''}</p>`)}
}
async function delBook(id){
  if(run?.bk===id)stopRun();
  dlg.close();toast('Apagando…');
  const docs=docsOf(id).map(x=>x[0]);
  try{await put('books',id,null);for(const d of docs){await put('cites',d,null);if(!/-f/.test(d.slice(id.length)))await put('texts',d,null)}toast('Livro apagado')}catch{}
}
function stopRun(){run?.ctl.abort();run=null;drawBooks()}

// ---------- Ajustes ----------
let downloads=null;
const offlineHTML=()=>`<div class="set"><div class="cab"><h3>Sem internet</h3>${window.OFFLINE.ready?sinal('ok','O app abre sem internet'):window.OFFLINE.error?sinal('erro','Não consegui guardar o app no aparelho: '+(window.OFFLINE.why||'motivo desconhecido')+'. Conecte à internet, feche e abra de novo.'):sinal('vai','Guardando o app no aparelho')}</div>${window.OFFLINE.home?'':'<ol><li>No Safari, Compartilhar e Adicionar à Tela de Início.</li><li>Abra pelo ícone, com internet.</li></ol>'}<div class="opt"><span>Versão ${VERSAO}</span>${window.OFFLINE.update?'<button class="btn main" data-a="reload">Atualizar</button>':`<button class="btn ico" data-a="fupd" aria-label="Procurar atualização" title="Procurar atualização">${IC.sinc}</button>`}</div></div>`;
// Versão nova: recarrega sozinho se a pessoa não estiver no meio de algo; senão, mostra um botão
const VERSAO='29/12/2026, 18';
addEventListener('app-update',()=>{
  if(!dlg.open&&!run&&!sel.size&&(document.hidden||(performance.now()<60000&&$('#main').scrollTop<40)))location.reload();
  else{$('#upd').hidden=false;if(tab==='ajustes')drawSettings()}
});
async function findUpdate(btn){
  btn.disabled=true;btn.classList.add('busy');
  try{const r=await window.OFFLINE.check?.();if(r?.installing||r?.waiting||window.OFFLINE.update)toast('Baixando a versão nova. O app recarrega sozinho ou mostra um botão no topo.',6000);else toast('Você já está na versão mais recente. Uma publicação nova pode levar até 10 minutos para chegar.',6000)}
  catch{toast('Não consegui procurar. Confira a conexão.',6000)}
  finally{btn.disabled=false;btn.classList.remove('busy')}
}
addEventListener('offline-status',()=>{if(tab==='ajustes')drawSettings();if(OFF)homeNote()});
const homeNote=()=>{if(OFF&&!window.OFFLINE.home)banner('Antes de marcar qualquer coisa, adicione o app à Tela de Início e abra pelo ícone. O que você marcar aqui no Safari pode não aparecer lá.')};
// Ícones de Ajustes (traço, 24x24). Cada botão só com ícone leva aria-label.
const IC=Object.fromEntries(Object.entries({
  corrido:'<path d="M4 6h16M4 10h16M4 14h16M4 18h10"/>',
  linhas:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="2.6"/>',
  ocultar:'<path d="M3 3l18 18"/><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5.5 0 9 7 9 7a16 16 0 0 1-2.6 3.4M6.6 6.6C4.2 8.3 3 12 3 12s3.5 7 9 7a8.8 8.8 0 0 0 4.4-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  lua:'<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sol:'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  auto:'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5z" style="fill:currentColor"/>',
  lapis:'<path d="M15.5 4.5l4 4L8 20H4v-4z"/><path d="M13.5 6.5l4 4"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x:'<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  mais:'<path d="M12 5v14M5 12h14"/>',
  nuvem:'<path d="M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.6 1.2A3.4 3.4 0 0 0 7 18.5z"/><path d="M9.5 13.5l2 2 3.5-3.5"/>',
  nuvemX:'<path d="M7 18.5h10.5a4 4 0 0 0 .6-8 6 6 0 0 0-11.6 1.2A3.4 3.4 0 0 0 7 18.5z"/><path d="M10 11.5l4 4M14 11.5l-4 4"/>',
  sinc:'<path d="M20 11a8 8 0 0 0-14.4-4.6L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.4 4.6L20 16"/><path d="M20 20v-4h-4"/>',
  chave:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14.5 8.5l2.5 2.5"/>',
  teste:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  baixar:'<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  enviar:'<path d="M12 16V5M7 9.5l5-5 5 5M5 20h14"/>',
  colunas:'<rect x="3.5" y="4.5" width="7" height="15" rx="1.8"/><rect x="13.5" y="4.5" width="7" height="15" rx="1.8"/>',
  pilha:'<rect x="4.5" y="3.5" width="15" height="7" rx="1.8"/><rect x="4.5" y="13.5" width="15" height="7" rx="1.8"/>',
  lixo:'<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  livro:'<path d="M12 6c-2-1.6-5-2-8-1.6V18c3-.4 6 0 8 1.6 2-1.6 5-2 8-1.6V4.4C17 4 14 4.4 12 6zM12 6v13.5"/>'
}).map(([k,d])=>[k,`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`]));
// Sinal de estado: toque mostra o detalhe num aviso
const sinal=(tipo,txt,ic=tipo==='ok'?IC.check:IC.x)=>tipo==='vai'?`<span class="sinal vai" role="status" aria-label="${esc(txt)}"></span>`:`<button class="sinal ${tipo}" data-a="diz" data-t="${esc(txt)}" aria-label="${esc(txt)}">${ic}</button>`;
// Em Ajustes, o botão Editar mostra o círculo vermelho para remover cada tradução importada
let editTrad=false;
const transList=apaga=>{const ed=apaga&&editTrad&&data.trans.size;return[...Object.entries(BUILTIN).map(([id,t])=>[id,t.name]),...[...data.trans].map(([id,t])=>[id,t.name])].map(([id,n])=>`<div class="opt">${ed?BUILTIN[id]?'<span class="menos vazio"></span>':`<button class="menos" data-a="deltrans" data-id="${esc(id)}" aria-label="Remover ${esc(n)}"></button>`:''}<button class="opt" data-a="trans" data-id="${esc(id)}" aria-pressed="${trans===id}"><span>${esc(n)}</span>${trans===id?`<span class="uso" aria-label="Em uso">${IC.check}</span>`:''}</button></div>`).join('')};
function drawSettings(){
  const size=mem.get('size')||20,lines=!!mem.get('lines');
  const t=mem.get('tradSync'),nuvem=OFF&&serv()?tradSinc?sinal('vai','Conferindo as traduções no servidor'):t?.erro?sinal('erro','Traduções no servidor: '+t.erro,IC.nuvemX):t?.em?sinal('ok',plural(t.n,'tradução guardada','traduções guardadas')+' no seu servidor',IC.nuvem):'':'';
  const chave=(k,on,nome)=>`<button class="opt" data-a="iopt" data-k="${k}" data-v="${on?0:1}" role="switch" aria-checked="${on}"><span>${nome}</span><i class="chave" aria-hidden="true"></i></button>`;
  $('#v-ajustes').innerHTML=`<h2>Ajustes</h2>
  <div class="set"><h3>Texto</h3><div class="acts"><button class="btn" data-a="size" data-d="-1" aria-label="Diminuir texto">A−</button><button class="btn" data-a="size" data-d="1" aria-label="Aumentar texto">A+</button><span class="soft" style="align-self:center">${size} px</span></div><div class="seg"><button data-a="lines" data-l="" aria-pressed="${!lines}" aria-label="Texto corrido">${IC.corrido}</button><button data-a="lines" data-l="1" aria-pressed="${lines}" aria-label="Um versículo por linha">${IC.linhas}</button></div></div>
  <div class="set"><h3>Interlinear</h3>${pronSeg()}${chave('niqqud',mem.get('niqqud')!==false,'Niqqud')}${chave('strong',!!mem.get('strong'),'Número de Strong')}${OFF?`<button class="opt" data-a="idown"${saved()?' aria-label="Interlinear guardado no aparelho. Toque para baixar de novo"':''}><span>Obter offline</span><span class="st">${saved()?`<span class="uso ok">${IC.check}</span>`:`${IC.baixar} 12 MB`}</span></button>`:''}</div>
  <div class="set"><h3>Aparência</h3><div class="seg">${[["dark","Escura",IC.lua],["light","Clara",IC.sol],["auto","Do aparelho",IC.auto]].map(([k,n,ic])=>`<button data-a="theme" data-t="${k}" aria-pressed="${(mem.get("theme")||"dark")===k}" aria-label="${n}" title="${n}">${ic}</button>`).join("")}</div></div>
  <div class="set"><div class="cab"><h3>Tradução</h3><span class="cab-d">${nuvem}${data.trans.size?`<button class="sinal edita" data-a="edtrad" aria-pressed="${editTrad}" aria-label="${editTrad?'Concluir':'Editar traduções'}">${editTrad?IC.check:IC.lapis}</button>`:''}</span></div>${transList(true)}<button class="btn" data-a="addbible">${IC.mais}Importar</button></div>
  ${OFF?notasHTML():''}
  ${OFF?offlineHTML():`<div class="set"><h3>Colocar na Tela de Início do iPhone</h3><ol><li>Abra o link deste app no Safari e entre na sua conta do Claude.</li><li>Toque em Compartilhar e depois em Adicionar à Tela de Início.</li><li>Deixe ligada a opção Abrir como App, se ela aparecer, e toque em Adicionar.</li></ol><claude-share></claude-share></div>`}
  <div class="set"><h3>Cópia de segurança</h3><div class="acts"><button class="btn" data-a="backup" ${downloads?'':'hidden'}>${IC.baixar}Baixar</button><button class="btn" data-a="restore">${IC.enviar}Restaurar</button></div></div>
  <div class="set"><h3>Marcas</h3><p><span class="v d">Versículo</span> livro seu discute</p><p><span class="v c">Versículo</span> só citado</p><p><span class="v"><i class="n"></i></span> sua nota</p></div>
  <p class="small soft creditos">${BUILTIN[trans]?.credit?esc(BUILTIN[trans].credit)+' ':''}Interlinear: STEPBible.org, CC BY 4.0.</p>`;
}
const saved=()=>mem.get('interSaved')===LEXV+'b'&&mem.get('cmpSaved')===CMPV;
async function saveInter(btn){
  btn.disabled=true;const t=[...[...Canon.ids.map(i=>i.toLowerCase()),...LEX.flatMap(x=>['lex-'+x,'oc-'+x])].map(interURL),...Canon.ids.map(i=>cmpURL(i.toLowerCase()))],total=t.length;let n=0;
  const say=m=>{const e=btn.querySelector('.st');if(e)e.textContent=m};
  try{
    const next=async()=>{while(t.length){const r=await fetch(t.shift());if(!r.ok)throw 0;await r.arrayBuffer();say(`${Math.round(++n/total*100)}%`)}};
    await Promise.all([next(),next(),next()]);
    mem.set('interSaved',LEXV+'b');mem.set('cmpSaved',CMPV);if(tab==='ajustes')drawSettings();toast('Textos guardados no aparelho');
  }catch{t.length=0;say('');btn.querySelector('.st').innerHTML=IC.baixar+' 12 MB';toast('O download parou. Confira a conexão e tente de novo. O que já baixou está guardado.',7000);btn.disabled=false}
}
async function importBible(file){
  if(!canSave())return;
  dialog('<h3>Importando tradução</h3><p id="tick" class="soft" role="status">Lendo o arquivo…</p>');
  await new Promise(r=>setTimeout(r,50));
  try{
    let t=await file.arrayBuffer();try{t=new TextDecoder('utf-8',{fatal:true}).decode(t)}catch{t=new TextDecoder('windows-1252').decode(t)}
    const b=readBible(t,file.name),id=uid();
    const igual=[...data.trans].find(([,x])=>String(x.name).trim().toLowerCase()===String(b.name).trim().toLowerCase());
    if(igual){dlg.close();useTrans(igual[0]);toast(b.name+' já está no app.');return}
    for(const[i,k]of Canon.ids.entries()){await put('bible',id+'-'+k,{j:JSON.stringify(b.books[k])});const e=$('#tick');if(e)e.textContent=`Salvando ${Canon.name(k)}, ${i+1} de 66`}
    await put('trans',id,{name:b.name});
    useTrans(id);dlg.close();toast('Tradução em uso: '+b.name);
    if(OFF&&serv())syncTraducoes();
  }catch(e){dialog(`<header><h3>Não deu certo</h3>${closeBtn}</header><p>${esc(e instanceof Error&&!(e instanceof SyntaxError)?e.message:'Não consegui ler ou salvar este arquivo.')}</p>`)}
}
function useTrans(id){trans=id;mem.set('trans',id);openChapter();if(tab==='inicio')drawHome();if(tab==='ajustes')drawSettings()}
async function backup(btn){
  btn.disabled=true;
  try{
    const out={app:'biblia-comentada',v:1};
    for(const l of['hl','notes','books','cites'])out[l]=Object.fromEntries(data[l]);
    out.texts={};for(const id of data.cites.keys()){const t=await getDoc('texts',id);if(t)out.texts[id]=t}
    // Traduções importadas: o nome e o texto de cada livro, para voltarem ao restaurar
    out.trans={};out.bible={};
    for(const[id,t]of data.trans){out.trans[id]={name:t.name};for(const k of Canon.ids){const d=await getDoc('bible',id+'-'+k);if(d)out.bible[id+'-'+k]=d}}
    await downloads.save({filename:'biblia-comentada.json',data:new Blob([JSON.stringify(out)],{type:'application/json'})});
  }catch(e){if(!/declin|cancel/.test(e?.code||''))toast('Não consegui gerar a cópia.')}
  btn.disabled=false;
}
async function restore(file){
  if(!canSave())return;
  try{
    const j=JSON.parse(await file.text());
    if(j.app!=='biblia-comentada')throw 0;
    toast('Restaurando…',60000);
    const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?Object.entries(v):[];
    for(const[id,d]of obj(j.hl))await put('hl',id,{v:{...d.v,...data.hl.get(id)?.v},m:{...d.m,...data.hl.get(id)?.m}});
    for(const[id,d]of obj(j.notes))if(!data.notes.has(id))await put('notes',id,d);
    const fresh=new Set(obj(j.books).map(x=>x[0]).filter(id=>!data.books.has(id)));
    const done=d=>(d?.items||[]).filter(i=>i.ok).length;
    for(const[id,d]of obj(j.texts))if(fresh.has(d.bk))await put('texts',id,d);
    // Livro que já existe recebe os resumos que faltavam ou uma revisão mais nova (rev)
    for(const[id,d]of obj(j.cites))if(fresh.has(d.bk)||(data.books.has(d.bk)&&(!data.cites.has(id)||done(d)>done(data.cites.get(id))||((d.rev||0)>(data.cites.get(id).rev||0)&&done(d)>=done(data.cites.get(id))))))await put('cites',id,d);
    for(const[id,d]of obj(j.books)){const cur=data.books.get(id);if(fresh.has(id))await put('books',id,d);else if(cur&&!cur.img&&isCover(d.img))await put('books',id,{...cur,img:d.img})}
    // Traduções importadas que ainda não estão no aparelho
    let trs=0;
    for(const[id,t]of obj(j.trans)){
      if(data.trans.has(id)||!/^[\w-]{1,60}$/.test(id)||typeof t?.name!=='string')continue;
      const livros=Canon.ids.map(k=>[k,j.bible?.[id+'-'+k]]).filter(([,d])=>typeof d?.j==='string');
      if(!livros.length)continue;
      for(const[k,d]of livros)await put('bible',id+'-'+k,{j:d.j});
      await put('trans',id,{name:t.name.slice(0,120)});trs++;
    }
    await migrarDestaques();syncNotas(true);
    toast(trs?'Cópia restaurada, com '+plural(trs,'tradução','traduções'):'Cópia restaurada');
  }catch{toast('Este arquivo não é uma cópia deste app, ou não foi possível salvar.',7000)}
}

// ---------- Navegação e eventos ----------
const show=()=>({inicio:drawHome,marcas:drawMarks,livros:drawBooks,ajustes:drawSettings}[tab]?.());
function setTab(t){
  closeMenu();tab=t;sheetChapter=false;sel.clear();closeSheet();
  for(const x of['inicio','ler','marcas','livros','ajustes'])$('#v-'+x).hidden=x!==t;
  for(const b of document.querySelectorAll('#tabs button'))b.dataset.tab===t?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  $('#top').hidden=t!=='ler';$('#main').scrollTop=0;t==='ler'?paint():show();mark();
}
const look=()=>{const m=mem.get('theme')||'dark';document.documentElement.style.colorScheme=m==='auto'?'light dark':m;const c=$('meta[name=theme-color]');if(c)c.content=getComputedStyle(document.body).backgroundColor;const t=$('#text');t.style.setProperty('--fs',(mem.get('size')||20)+'px');t.classList.toggle('lines',!!mem.get('lines'));interBtn()};
const toRef=s=>{const[b,c,v]=s.split('.');return[b,+c,+v]};
const ACT={
  resume:()=>setTab('ler'),
  hlimpa(){hq='';hres=null;hno++;clearTimeout(htimer);const e=$('#hbusca');e.value='';e.nextElementSibling.hidden=true;drawHomeRes();e.focus()},
  hmais(){hmax+=100;drawHomeRes()},sug:e=>suggestDialog(e.dataset.b),
  async dcopy(){const v=dailyVerse(new Date());try{await navigator.clipboard.writeText($('#dtext').textContent+'\n'+versesLabel(v.b,v.c,v.v)+' ('+transName()+')');toast('Copiado')}catch{toast('O navegador não deixou copiar.')}},
  pesquisar:searchDialog,
  tools:()=>$('#menu').hidden?openMenu():closeMenu(),menuclose:closeMenu,chnotes:chapterNotes,
  inter(){inter=!inter;mem.set('inter',inter);interBtn();openChapter()},
  word:e=>wordDialog(e),lemma:e=>lemmaDialog(e),grab:e=>dismiss(e.closest('#sheet,dialog')),occ:e=>occDialog(e.dataset.k,+e.dataset.n||30),
  reload:()=>location.reload(),fupd:e=>findUpdate(e),
  pron(e){mem.set('pron',e.dataset.k);drawSettings();openChapter()},
  iopt(e){mem.set(e.dataset.k,e.dataset.v==='1');drawSettings();openChapter()},
  idown:e=>saveInter(e),
  prev:()=>step(-1),next:()=>step(1),pick:pickDialog,retry:()=>openChapter(),
  chap(){sel.clear();sheetChapter=true;paint();drawSheet()},
  tall(){$('#sheet').classList.toggle('tall');drawSheet()},
  close(){sel.clear();sheetChapter=false;closeSheet();paint()},
  copy:copyVerses,compare:compareDialog,
  vcor:e=>destacar(e.dataset.c),vsem:semDestaque,swdel:e=>swApaga(e.dataset.id,e.closest('.sw')),
  passmenu(){passEd=-1;return passDialog()},
  passfrom(){const vs=[...sel].sort((a,b)=>a-b);if(!vs.length)return;mem.set('passes',[{a:[pos[0],pos[1],vs[0]],z:[pos[0],pos[1],vs.at(-1)],tr:trans}]);passEd='new';return passDialog()},
  play(e){mem.set('passLay',e.dataset.k);return passDialog()},
  padd(){passEd='new';return passDialog()},
  pedit(e){passEd=+e.dataset.i;return passDialog()},
  pcancel(){passEd=-1;return passDialog()},
  pok:e=>passApply(e.dataset.i),
  pdel(e){const l=passList();l.splice(+e.dataset.i,1);mem.set('passes',l);passEd=-1;return passDialog()},
  pgo(e){const p=passList()[+e.dataset.i];if(!p)return;dlg.close();goRef(p.a)},
  cmpadd:e=>cmpSet([...cmpList().filter(x=>x!==e.dataset.id),e.dataset.id]),cmpdel:e=>cmpSet(cmpList().filter(x=>x!==e.dataset.id)),
  gloss:e=>glossary(e.dataset.k),
  note(e){
    if(!canSave())return;
    const id=e.dataset.id,n=id&&data.notes.get(id);
    noteDialog(n?{id,...n}:{b:pos[0],c:pos[1],v:[...sel].sort((a,b)=>a-b),t:''});
  },
  ncor(e){draft.cor=e.dataset.c;for(const x of dlg.querySelectorAll('[data-a=ncor]'))x.setAttribute('aria-pressed',x.dataset.c===draft.cor)},
  nsave(){const t=$('#ntext').value.trim();if(!t&&!draft.id){$('#ntext').focus();return}const{id,b,c,v}=draft,old=id&&data.notes.get(id);put('notes',id||uid(),{b,c,v,t,d:Date.now(),tr:draft.tr||trans,cor:draft.cor||'gray',...(old?.np?{np:old.np}:{}),...(old?.src?{src:old.src}:{}),pend:1});dlg.close();syncNotas(true)},
  ndel(){const np=data.notes.get(draft.id)?.np;if(np){const a=mem.get('notasApagar')||[];a.push(np);mem.set('notasApagar',a)}put('notes',draft.id,null);dlg.close();toast('Anotação apagada');syncNotas(true)},
  dclose:()=>dlg.close(),
  ncfg(){const u=$('#nurl').value.trim().replace(/\/+$/,''),k=$('#nchave').value.trim();if(u&&!/^https:\/\/[^\s/]+/.test(u)){toast('O endereço precisa começar com https://');return}mem.set('notasURL',u);if(k)mem.set('notasChave',k);drawSettings();syncTraducoes();return syncNotas(true,true)},
  ntest:()=>testando??=testeServidor().finally(()=>{testando=null;if(tab==='ajustes')drawSettings()}),
  nsync:()=>{if(!serv()){toast('Preencha o endereço e a chave primeiro.');return}syncTraducoes(true);return syncNotas(true,true)},
  async ngera(){const k=[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,'0')).join(''),e=$('#nchave');e.type='text';e.value=k;try{await navigator.clipboard.writeText(k);toast('Chave copiada. Cole no servidor e toque em Salvar.',7000)}catch{toast('Copie a chave do campo, cole no servidor e toque em Salvar.',7000)}},
  pbook(e){const b=e.dataset.b;if(COUNTS[b].length===1){dlg.close();goRef([b,1,0]);return}chapGrid(b,'<button class="btn" data-a="pick">Voltar</button>')},
  // O número do capítulo no topo troca só o capítulo, sem sair do livro
  chaps:()=>chapGrid(pos[0],closeBtn),
  goto(e){if(dlg.open)dlg.close();goRef(toRef(e.dataset.r))},words,
  filter(e){filter=e.dataset.c;drawMarks()},
  limpabusca(){busca='';buscaTags=[];drawMarks();$('#nbusca')?.focus()},
  tirartag(e){buscaTags.splice(+e.dataset.i,1);drawTags();drawNoteList();$('#nbusca')?.focus()},
  modobusca(e){buscaModo=e.dataset.m;drawTags();drawNoteList()},
  addfile(){$('#fbook').value='';$('#fbook').click()},addbook:addBook,analyze:e=>analyze(e.dataset.id),stop:stopRun,
  refs(e){openBook=openBook===e.dataset.id?'':e.dataset.id;drawBooks()},
  photos:e=>{if(canSave())photoDialog(e.dataset.id)},
  shoot(e){
    const id=e.dataset.id,first=parseInt($('#pfirst').value),title=$('#btitle')?.value.trim();
    if(!id&&!title){$('#btitle').focus();toast('Escreva o título do livro.');return}
    if(!(first>0)){$('#pfirst').focus();return}
    shoot={id,first,title,author:$('#bauthor')?.value.trim()||'',num:$('#bnum')?.value};$('#fphoto').value='';$('#fphoto').click();
  },
  edit(e){
    const id=e.dataset.id,b=data.books.get(id);
    dialog(`<header><h3>Editar livro</h3>${closeBtn}</header><label class="f">Título<input id="btitle" type="text" value="${esc(b.title)}"></label><label class="f">Autor<input id="bauthor" type="text" value="${esc(b.author)}"></label>${b.lab?'':`<label class="f">Número impresso na página 1 do arquivo<input id="bfirst" type="number" value="${(b.off||0)+1}"></label>`}<div class="acts"><button class="btn main" data-a="esave" data-id="${id}">Salvar</button>${b.img?`<button class="btn" data-a="nocover" data-id="${id}">Remover capa</button>`:''}<button class="btn bad" data-a="askdel" data-id="${id}">Apagar livro</button></div>`);
  },
  cover(e){if(!canSave())return;coverId=e.dataset.id;$('#fcover').value='';$('#fcover').click()},
  nocover(e){if(!canSave())return;const{img,...b}=data.books.get(e.dataset.id);put('books',e.dataset.id,b);dlg.close()},
  esave(e){const id=e.dataset.id,t=$('#btitle').value.trim();if(!t||!canSave())return;put('books',id,{...data.books.get(id),title:t,author:$('#bauthor').value.trim(),off:$('#bfirst')?(parseInt($('#bfirst').value)||1)-1:data.books.get(id).off||0});dlg.close()},
  askdel(e){const b=data.books.get(e.dataset.id);ask('Apagar '+b.title+'?','Os resumos deste livro também serão apagados. Seus destaques e notas continuam.',`data-a="delbook" data-id="${e.dataset.id}"`,'Apagar')},
  delbook:e=>delBook(e.dataset.id),
  size(e){mem.set('size',Math.min(32,Math.max(14,(mem.get('size')||20)+ +e.dataset.d)));look();drawSettings()},
  lines(e){mem.set('lines',!!e.dataset.l);look();drawSettings()},
  theme(e){mem.set('theme',e.dataset.t);look();drawSettings()},
  trans(e){if(dlg.open)dlg.close();useTrans(e.dataset.id)},
  vers:()=>dialog(`<header><h3>Tradução</h3>${closeBtn}</header><div>${transList()}</div>`),
  addbible(){$('#fbible').value='';$('#fbible').click()},
  diz(e){toast(e.dataset.t,6000)},
  edtrad(){editTrad=!editTrad;drawSettings()},
  deltrans(e){ask('Apagar esta tradução?',OFF&&serv()?'Ela sai deste aparelho e do seu servidor. Você pode importar o arquivo de novo depois.':'Você pode importar o arquivo de novo depois.',`data-a="deltrans2" data-id="${e.dataset.id}"`,'Apagar')},
  async deltrans2(e){const id=e.dataset.id;dlg.close();if(trans===id)useTrans('blivre');if(OFF&&serv()){mem.set('tradApagar',[...(mem.get('tradApagar')||[]),{id,n:data.trans.get(id)?.name||''}]);setTimeout(syncTraducoes,300)}try{await put('trans',id,null);for(const k of Canon.ids)await put('bible',id+'-'+k,null)}catch{}if(!data.trans.size)editTrad=false;if(tab==='ajustes')drawSettings()},
  backup,restore(){$('#fback').value='';$('#fback').click()}
};
// Botão de uma ação que demora: mostra a roda girando e não aceita outro toque até ela terminar
function ocupado(b,r){
  if(!r||typeof r.then!=='function')return;
  b.classList.add('busy');b.setAttribute('aria-busy','true');
  const fim=()=>{b.classList.remove('busy');b.removeAttribute('aria-busy')};
  r.then(fim,fim);
}
function toggleVerse(e){const v=+e.dataset.v;sheetChapter=false;sel.has(v)?sel.delete(v):sel.add(v);paint();drawSheet();if(sel.has(v)&&innerWidth<1000){const r=e.getBoundingClientRect(),lim=innerHeight*.46;if(r.top>lim)$('#main').scrollBy({top:r.top-lim*.5,behavior:'smooth'})}}
document.addEventListener('click',ev=>{
  const t=ev.target.closest('[data-tab]'),a=ev.target.closest('[data-a]'),v=ev.target.closest('#text .v');
  // A chave do interlinear fecha o menu um instante depois, para dar tempo de ver ela mudar
  if(a?.closest('#menu .pop'))a.id==='inter'?setTimeout(closeMenu,350):closeMenu();
  if(t){setTab(t.dataset.tab)}else if(a&&!a.disabled&&a.getAttribute('aria-busy')!=='true')ocupado(a,ACT[a.dataset.a]?.(a));else if(v&&!String(getSelection()))toggleVerse(v);
});
document.addEventListener('keydown',ev=>{
  const v=ev.target.closest?.('#text .v');
  if(v&&(ev.key==='Enter'||ev.key===' ')){ev.preventDefault();toggleVerse(v)}
  else if(ev.target.id==='nbusca'&&ev.key==='Enter'){ev.preventDefault();if(busca.trim()){guardarPalavras(busca);busca='';ev.target.value=''}drawTags();clearTimeout(buscaTimer);drawNoteList()}
  else if(ev.target.id==='nbusca'&&ev.key==='Backspace'&&!ev.target.value&&buscaTags.length){buscaTags.pop();drawTags();drawNoteList()}
  else if(ev.target.id==='hbusca'&&ev.key==='Enter'){ev.preventDefault();clearTimeout(htimer);if(!hres||hres.q!==hq.trim())homeSearch();ev.target.blur()}
  else if(ev.target.matches?.('.pq')&&ev.key==='Enter'){ev.preventDefault();const b=ev.target.parentNode.querySelector('[data-a=pok]');ocupado(b,passApply(ev.target.dataset.i))}
  else if(ev.key==='Escape'&&!$('#menu').hidden)closeMenu();
  else if(ev.key==='Escape'&&!dlg.open&&!$('#sheet').hidden)ACT.close();
  else if(tab==='ler'&&!dlg.open&&!ev.target.matches?.('input,textarea,select')){if(ev.key==='ArrowLeft')step(-1);if(ev.key==='ArrowRight')step(1)}
});
document.addEventListener('input',ev=>{
  if(ev.target.id==='q')pickInput(ev.target.value.trim());
  if(ev.target.id==='hbusca'){hq=ev.target.value;ev.target.nextElementSibling.hidden=!hq;clearTimeout(htimer);htimer=setTimeout(homeSearch,hq.trim()?400:0)}
  if(ev.target.id==='nbusca'){
    let v=ev.target.value;const m=v.match(/^(.*)[\s,;]([^\s,;]*)$/s);
    if(m&&m[1].trim()){guardarPalavras(m[1]);v=m[2];ev.target.value=v}else if(m&&!m[1].trim()){v=m[2];ev.target.value=v}
    busca=v;drawTags();clearTimeout(buscaTimer);buscaTimer=setTimeout(drawNoteList,160);
  }
});
document.addEventListener('change',ev=>{if(ev.target.matches('.ptr')){const l=passList(),i=+ev.target.dataset.i;if(!l[i])return;l[i].tr=ev.target.value;mem.set('passes',l);passDialog()}});
$('#fcover').onchange=e=>e.target.files[0]&&setCover(e.target.files[0]);
$('#fbook').onchange=e=>e.target.files[0]&&importFile(e.target.files[0]);
$('#fphoto').onchange=e=>readPhotos([...e.target.files]);
$('#fbible').onchange=e=>e.target.files[0]&&importBible(e.target.files[0]);
$('#fback').onchange=e=>e.target.files[0]&&restore(e.target.files[0]);
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>look());
addEventListener('hashchange',()=>{const p=fromHash(),t=TABS.find(x=>'#'+x===location.hash);if(p){if(p.join()!==pos.join()){pos=p;setTab('ler');openChapter()}else if(tab!=='ler')setTab('ler')}else if(t&&t!==tab)setTab(t)});

const TABS=['inicio','marcas','livros','ajustes'];
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&tab==='inicio'&&dailyVerse(new Date()).day!==homeDay)drawHome()});
const start=s=>{
  const at=fromHash();pos=at||pos;look();setTab(s?.tab||(at?'ler':TABS.find(x=>'#'+x===location.hash)||'inicio'));openChapter();
  if(s?.draft)noteDialog(s.draft);
  connect().then(()=>{if(!BUILTIN[trans]&&!chapter.length)openChapter()});
  window.claude?.use?.('downloads').then(d=>{downloads=d;if(tab==='ajustes')drawSettings()},()=>{});
};
const hot=window.claude?.hot;
hot?.snapshot?.(()=>({tab,draft:draft?{...draft,t:$('#ntext')?.value??draft.t}:null}));
hot?.ready?hot.ready(start):start(hot?.data??{});
}
