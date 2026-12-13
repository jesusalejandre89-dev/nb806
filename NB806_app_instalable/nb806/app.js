
(function(){
"use strict";
const D=JSON.parse(document.getElementById('data').textContent);
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
const flat=s=>norm(s).replace(/[^a-z0-9]/g,'');
const safeId=s=>String(s).replace(/[^A-Za-z0-9._-]/g,c=>'_'+c.charCodeAt(0).toString(16)+'_');
const fmt=n=>(n===''||n==null)?'':String(n).replace('.',',');

/* ---------- índices ---------- */
const DECK_ORDER=Object.keys(D.decks).map(Number).sort((a,b)=>a-b).map(String);
const roomsByDeck={}; for(const [r,d] of Object.entries(D.rooms)){(roomsByDeck[d]=roomsByDeck[d]||[]).push(r)}
const eqByRoom={}; for(const [k,e] of Object.entries(D.eq)){(eqByRoom[e.r]=eqByRoom[e.r]||[]).push(k)}
const cablesByEq={};
for(const [t,c] of Object.entries(D.cab)){for(const k of new Set([c[2],c[3]])){(cablesByEq[k]=cablesByEq[k]||[]).push(t)}}
const IAS=new Set(Object.values(D.cabk));
const sigByCable={}, sigByMod={}, sigByEq={};
const ALIAS=D.alias||{}; const ALIASR={}; for(const [a,b] of Object.entries(ALIAS)) (ALIASR[b]=ALIASR[b]||[]).push(a);
const otrosMap={};
for(const [k,e] of Object.entries(D.eq)){ if(e.o && /\./.test(e.o)) (otrosMap[e.o]=otrosMap[e.o]||[]).push(k) }
const sigNum=s=>(s[5].split(' ')[1]||'');
D.sig.forEach((s,i)=>{
  (sigByMod[s[0]]=sigByMod[s[0]]||[]).push(i);
  const eqs=new Set();
  for(const c of s[8]){(sigByCable[c]=sigByCable[c]||[]).push(i); const ca=ALIAS[c]; if(ca&&ca!==c)(sigByCable[ca]=sigByCable[ca]||[]).push(i); const cc=D.cab[c]||(ca&&D.cab[ca]); if(cc){ for(const k of [cc[2],cc[3]]) if(!IAS.has(k)) eqs.add(k) } }
  const parts=sigNum(s).split('.');
  for(let n=parts.length;n>=2;n--){const p=parts.slice(0,n).join('.'); if(otrosMap[p]){otrosMap[p].forEach(k=>eqs.add(k));break}}
  s.eqs=[...eqs];
  eqs.forEach(k=>(sigByEq[k]=sigByEq[k]||[]).push(i));
});
const sigBase=s=>{const p=sigNum(s).split('.');return p.length>=4?p.slice(0,3).join('.'):p.slice(0,-1).join('.')};
const panelByKey={}; for(const [t,p] of Object.entries(D.pan)) panelByKey[p.k]=t;
const feedByEq={};
for(const [p,rows] of Object.entries(D.cir)) rows.forEach(r=>{(feedByEq[r[7]]=feedByEq[r[7]]||[]).push([p,r])});
const modsByCab={}; for(const s of D.sig){ const m=(modsByCab[s[2]]=modsByCab[s[2]]||{}); m[s[0]]=s[1] }

const nowIso=()=>new Date().toISOString();
/* ---------- estado compartido (db) + cola sin conexión ---------- */
const COLS=['bajas','altas','coments','venas','checks','ubic','rotulos','rcfg'];
const S={server:{},raw:{},bajas:{},altas:{},coments:[],venas:{},checks:{},ubic:{},rotulos:[],rcfg:[],names:{},me:null,db:null,user:null,dl:null,ready:false,err:'',online:navigator.onLine!==false,syncing:false};
COLS.forEach(c=>{S.server[c]={};S.raw[c]={}});
const LS={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
let QUEUE=LS.get('nb806_queue',[]);
(function(){const c=LS.get('nb806_cache',null);if(c)COLS.forEach(k=>{if(c[k])S.server[k]=c[k]})})();
function rebuild(){
  COLS.forEach(c=>{S.raw[c]=Object.assign({},S.server[c])});
  for(const q of QUEUE){ if(q.op==='set')S.raw[q.col][q.id]=Object.assign({_id:q.id,_pend:true},q.data); else delete S.raw[q.col][q.id] }
  S.bajas={};Object.values(S.raw.bajas).forEach(d=>S.bajas[d.tag]=d);
  S.altas={};Object.values(S.raw.altas).forEach(d=>S.altas[d.tag]=d);
  S.coments=Object.entries(S.raw.coments).map(([id,d])=>Object.assign({_id:id},d)).sort((x,y)=>(x.at||'').localeCompare(y.at||''));
  S.venas=S.raw.venas; S.checks=S.raw.checks;
  S.ubic={};Object.values(S.raw.ubic).forEach(d=>{if(d&&d.k&&d.room)S.ubic[d.k]=d});
  S.rotulos=Object.entries(S.raw.rotulos).map(([id,d])=>Object.assign({},d,{_id:id})).sort((x,y)=>(y.at||'').localeCompare(x.at||''));
  const cf=S.raw.rcfg.medidas; S.rcfg=cf&&Array.isArray(cf.list)?cf.list:[];
}
rebuild();
function emitChange(){ if(isTyping()){pending=true;return} render() }
let pending=false;
const isTyping=()=>{const a=document.activeElement;return a&&main.contains(a)&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)};
document.addEventListener('focusout',()=>setTimeout(()=>{if(pending&&!isTyping()){pending=false;render()}},50));
async function initCaps(){
  if(!window.claude||!window.claude.use){S.err='sin';render();return}
  try{
    const [db,user,dl]=await Promise.all([claude.use('db'),claude.use('user'),claude.use('downloads')]);
    S.db=db;S.user=user;S.dl=dl;
    if(user){ try{S.me=await user.id()}catch(e){} }
    if(!db){S.err='sin';render();return}
    COLS.forEach(name=>db.collection(name).onSnapshot(q=>{
      const m={};q.docs.forEach(d=>{m[d.id]=Object.assign({_id:d.id},d.data())});
      S.server[name]=m;S.ready=true;S.err='';
      LS.set('nb806_cache',S.server);rebuild();resolveNames();emitChange();
    },e=>{S.err=e.code||'error';emitChange()}));
    flush();
  }catch(e){S.err='sin';render()}
}
async function resolveNames(){
  if(!S.user||!S.user.profiles)return;
  const ids=new Set();
  COLS.forEach(c=>Object.values(S.raw[c]).forEach(d=>d.by&&ids.add(d.by)));
  const need=[...ids].filter(i=>!(i in S.names)); if(!need.length)return;
  try{const ps=await S.user.profiles(need); need.forEach(i=>S.names[i]=(ps[i]&&ps[i].name)||'Usuario'); emitChange()}catch(e){}
}
const who=id=>id?(S.names[id]||'…'):'—';
const when=at=>at?new Date(at).toLocaleString('es-ES',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
S.role=LS.get('nb806_role',null);
const isMaster=()=>S.role==='master';
const canWrite=()=>isMaster();
const canNote=()=>!!S.role;
const PWH='abc72d673f001e7a73cc71aeacd5b876caded43b5d1a13c13bee6282c4395078';
async function pwOk(pw){try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('nb806:'+pw));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')===PWH}catch(e){return false}}
function renderRole(){const b=$('#rolebtn');if(!b)return;b.textContent=S.role==='master'?'Máster':S.role==='guest'?'Invitado':'Entrar';b.classList.toggle('master',S.role==='master')}
function showGate(){
  const g=$('#gate');
  g.innerHTML=`<div class="gatecard" role="dialog" aria-modal="true" aria-labelledby="gt"><div><h1 id="gt">NB806 Cableado</h1><div class="sub">Elige cómo entrar en la app.</div></div>
  <form class="opt" id="gform"><h2>Usuario máster</h2><div class="note">Marca pruebas, anota venas, da altas y bajas y añade notas.</div>
   <div class="field"><label for="gpw">Contraseña</label><input id="gpw" type="password" inputmode="numeric" autocomplete="current-password"></div>
   <div class="err" id="gerr" role="alert"></div><button class="btn pri" type="submit">Entrar como máster</button></form>
  <div class="opt"><h2>Invitado</h2><div class="note">Consulta y añade notas. No puede marcar pruebas ni cambiar registros.</div><button class="btn" id="gguest" type="button">Entrar como invitado</button></div>
  ${S.role?`<button class="btn" id="gcancel" type="button">Seguir como ${S.role==='master'?'máster':'invitado'}</button>`:''}</div>`;
  g.hidden=false;setTimeout(()=>{const i=$('#gpw');if(i)i.focus()},50);
}
let HIDE_RO=LS.get('nb806_hidero',false);
function roNote(){if(S.role==='guest'&&HIDE_RO)return '';const g=S.role==='guest';return `<p class="note ronote"><span>${noWriteMsg()}</span>${g?'<button class="x" data-hidero type="button">Ocultar aviso</button>':''}</p>`}
function setRole(r){S.role=r;LS.set('nb806_role',r);HIDE_RO=false;LS.set('nb806_hidero',false);$('#gate').hidden=true;renderRole();render();toast(r==='master'?'Has entrado como máster':'Has entrado como invitado')}
document.addEventListener('submit',async e=>{if(e.target.id!=='gform')return;e.preventDefault();const pw=$('#gpw').value;if(await pwOk(pw))setRole('master');else{$('#gerr').textContent='Contraseña incorrecta.';$('#gpw').select()}});
document.addEventListener('click',e=>{const t=e.target;if(t.id==='gguest')setRole('guest');else if(t.id==='gcancel')$('#gate').hidden=true;else if(t.closest('#rolebtn'))showGate();else if(t.closest('#themebtn'))cycleTheme()});
let THEME=LS.get('nb806_theme','auto');
const TH_ICON={auto:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',dark:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',light:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'};
const TH_TXT={auto:'Tema: automático (como el sistema)',dark:'Tema: oscuro',light:'Tema: claro'};
function applyTheme(){const r=document.documentElement;if(THEME==='auto')r.removeAttribute('data-theme');else r.setAttribute('data-theme',THEME);const b=$('#themebtn');if(b){b.innerHTML=TH_ICON[THEME];b.title=TH_TXT[THEME]+' · toca para cambiar';b.setAttribute('aria-label',TH_TXT[THEME])}}
function cycleTheme(){THEME={auto:'dark',dark:'light',light:'auto'}[THEME];LS.set('nb806_theme',THEME);applyTheme();toast(TH_TXT[THEME])}
applyTheme();
const newId=()=>'x'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
/* Toda escritura pasa por la cola: se aplica al momento en pantalla, se guarda en el móvil y se sube cuando hay red. */
function canRot(op,id,data){if(isMaster())return true;if(!S.role)return false;const p=S.raw.rotulos[id];if(op==='del')return !!p&&!!S.me&&p.by===S.me&&p.estado!=='colocado';if(data&&data.estado==='colocado')return false;return !p||(!!S.me&&p.by===S.me&&p.estado!=='colocado')}
function dbSet(col,id,data,msg){ if(col==='rotulos'?!canRot('set',id,data):(col!=='coments'&&!isMaster())){toast(col==='rotulos'?'Solo el máster puede marcar o cambiar rótulos de otros.':noWriteMsg(),true);return} if(data&&typeof data==='object')data.rol=S.role||''; enqueue({op:'set',col,id,data}); if(msg)toast(S.online?msg:msg+' · se subirá al recuperar cobertura') }
function dbDel(col,id,msg){ if(col==='rotulos'?!canRot('del',id):(col!=='coments'&&!isMaster())){toast(col==='rotulos'?'Solo puedes borrar tus rótulos pendientes.':noWriteMsg(),true);return} enqueue({op:'del',col,id}); if(msg)toast(S.online?msg:msg+' · se subirá al recuperar cobertura') }
function enqueue(item){
  QUEUE=QUEUE.filter(q=>!(q.col===item.col&&q.id===item.id)); QUEUE.push(item);
  LS.set('nb806_queue',QUEUE); rebuild(); emitChange(); flush();
}
const timeout=(p,ms)=>Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej({code:'timeout'}),ms))]);
async function flush(){
  if(!S.db||S.syncing||!QUEUE.length)return;
  S.syncing=true;renderSync();
  while(QUEUE.length){
    const it=QUEUE[0];
    try{
      const ref=S.db.collection(it.col).doc(it.id);
      await timeout(it.op==='set'?ref.set(it.data):ref.delete(),10000);
      QUEUE.shift();LS.set('nb806_queue',QUEUE);S.online=true;
    }catch(e){
      if(e&&(e.code==='not_granted'||e.code==='invalid_argument'||e.code==='revoked')){QUEUE.shift();LS.set('nb806_queue',QUEUE);toast('Sin permiso para guardar cambios en esta app.',true);continue}
      S.online=false;break;
    }
  }
  S.syncing=false;rebuild();emitChange();
}
window.addEventListener('online',()=>{S.online=true;flush()});
window.addEventListener('offline',()=>{S.online=false;renderSync()});
setInterval(()=>{if(QUEUE.length)flush()},20000);
function renderSync(){
  const el=$('#sync');if(!el)return;
  const n=QUEUE.length;
  if(!S.db){el.className='sync'+(n?' warn':'');el.textContent=n?'Sin subir '+n:'Sin conexión';el.title=n?'Cambios guardados en este móvil; se subirán al recuperar la conexión':'Trabajando sin conexión: lo que guardes queda en este móvil';return}
  if(!n&&!S.online){el.className='sync';el.textContent='Sin conexión';el.title='Sin red: lo que guardes queda en este móvil y se subirá al volver la red';return}
  if(n){el.className='sync warn';el.textContent=(S.syncing?'Subiendo ':'Sin subir ')+n;el.title='Cambios guardados en este móvil, pendientes de subir';return}
  el.className='sync ok';el.textContent='Sincronizado';el.title='Todos los cambios están guardados en la base compartida';
}
function toast(msg,bad){let t=$('#toast');if(!t){t=document.createElement('div');t.id='toast';t.setAttribute('role','status');t.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));background:var(--ink);color:var(--bg);padding:9px 14px;border-radius:8px;font-size:14px;z-index:50;max-width:calc(100% - 32px)';document.body.appendChild(t)}
  t.textContent=msg;t.style.background=bad?'var(--bad)':'var(--ink)';t.hidden=false;clearTimeout(t._h);t._h=setTimeout(()=>t.hidden=true,2600)}

/* ---------- pruebas (checks) ---------- */
const ckId=(kind,ref)=>({cable:'c_',equipo:'e_',io:'i_'}[kind]||'s_')+safeId(ref);
const sigRef=s=>s[0]+'_'+s[3];
const ckOf=(kind,ref)=>S.checks[ckId(kind,ref)];
const isSpare=s=>/spare/i.test(s[6]);
function ckBtn(kind,ref){
  const c=ckOf(kind,ref);const st=c?c.estado:'';
  const lbl=st==='ok'?'Probado OK':st==='fallo'?'Fallo':'Sin probar';
  const ic=st==='ok'?'<path d="M5 12.5l4.5 4.5L19 7.5"/>':st==='fallo'?'<path d="M7 7l10 10M17 7L7 17"/>':'';
  if(!canWrite())return `<span class="ck ${st} ro" role="img" aria-label="${lbl}" title="${lbl}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg></span>`;
  return `<button class="ck ${st}" data-ck="${kind}|${esc(ref)}" aria-label="${lbl}" title="${lbl}${st===''?' · toca para marcar OK':st==='ok'?' · toca para desmarcar':' · abre la ficha'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg></button>`;
}
function setCheck(kind,ref,estado,obs,extra){
  const id=ckId(kind,ref);
  if(!estado){dbDel('checks',id,'Prueba desmarcada');return}
  const prev=S.checks[id]||{};
  if(kind==='equipo'&&!extra){const e=D.eq[ref]||{};extra={tag:e.n||ref,room:eqRoom(ref)}}
  if(kind==='io'&&!extra){const r=IOLREF[ref];if(r)extra={tag:r[2]||('COD '+r[0]),desc:r[4],sys:r[3],sup:r[11]}}
  if(kind==='senal'&&!extra){const s=D.sig[SIGREF[ref]];if(s)extra={tag:s[5],desc:s[6],mod:s[0],ch:s[3],cable:s[8].join(', ')}}
  dbSet('checks',id,Object.assign({kind,ref,estado,obs:obs!=null?obs:(prev.obs||''),by:S.me,at:nowIso()},extra||{}),estado==='ok'?'Marcado OK':'Marcado como fallo');
}
function checkPanel(kind,ref){
  const c=ckOf(kind,ref);const st=c?c.estado:'';
  if(!canWrite()){
    return `<section class="card ckcard ${st}"><h2>Prueba</h2><div class="ckro"><span class="pill ${st==='ok'?'ok':st==='fallo'?'bad':''}">${st==='ok'?'✓ Probado OK':st==='fallo'?'✗ Fallo':'Sin probar'}</span></div>${c&&c.obs?`<div style="margin-top:8px">${esc(c.obs)}</div>`:''}${c?`<div class="note" style="margin-top:6px">${esc(who(c.by))} · ${when(c.at)}${c._pend?' · <b>pendiente de subir</b>':''}</div>`:''}${roNote()}</section>`;
  }
  const dis='';
  return `<section class="card ckcard ${st}"><h2>Prueba</h2>
   <div class="seg" role="group" aria-label="Estado de la prueba">
     <button class="s-ok ${st==='ok'?'on':''}" data-cks="${kind}|${esc(ref)}|ok" ${dis}>✓ OK</button>
     <button class="s-fallo ${st==='fallo'?'on':''}" data-cks="${kind}|${esc(ref)}|fallo" ${dis}>✗ Fallo</button>
     <button class="s-none ${st===''?'on':''}" data-cks="${kind}|${esc(ref)}|" ${dis}>Sin probar</button></div>
   <div class="field" style="margin-top:10px"><label for="ckobs">Observación</label><textarea id="ckobs" rows="2" placeholder="p. ej. no da señal en IAS, revisar borna 23" ${dis}>${esc(c?c.obs:'')}</textarea></div>
   <div class="actions" style="margin-top:8px"><button class="btn" id="cksave" data-ckx="${kind}|${esc(ref)}" ${c&&canWrite()?'':'disabled'}>Guardar observación</button></div>
   ${c?`<div class="note" style="margin-top:6px">${st==='ok'?'Probado OK':'Fallo'} · ${esc(who(c.by))} · ${when(c.at)}${c._pend?' · <b>pendiente de subir</b>':''}</div>`:''}</section>`;
}
function sigStats(idx){let ok=0,f=0,n=0;for(const i of idx){const s=D.sig[i];if(isSpare(s))continue;n++;const c=ckOf('senal',sigRef(s));if(c){if(c.estado==='ok')ok++;else if(c.estado==='fallo')f++}}return{ok,f,n}}
const statBar=st=>`<div class="pbar" title="${st.ok} OK · ${st.f} fallo · ${st.n-st.ok-st.f} sin probar"><i class="o" style="width:${st.n?100*st.ok/st.n:0}%"></i><i class="f" style="width:${st.n?100*st.f/st.n:0}%"></i></div>`;

/* ---------- cables: base + altas ---------- */
function cableOf(tag){
  if(D.cab[tag]){const c=D.cab[tag];return{tag,tipo:c[0],sec:c[1],a:c[2],b:c[3],cort:c[4],inst:c[5],c1:c[6],c2:c[7],bob:c[8],li:c[9],lo:c[10],rev:c[11],notas:c[12],obs:c[13],x:c[14]||'',ant:c[15]||'',src:'base'}}
  if(S.altas[tag]){const a=S.altas[tag];return{tag,tipo:a.tipo,sec:a.sec,a:a.a,b:a.b,cort:0,inst:0,c1:0,c2:0,bob:'',li:a.lon||'',lo:'',rev:'',notas:a.com||'',obs:'',src:'alta',doc:a}}
  return null;
}
function cablesOfEq(k){
  const base=(cablesByEq[k]||[]).slice();
  for(const a of Object.values(S.altas)) if((a.a===k||a.b===k)&&!base.includes(a.tag)) base.push(a.tag);
  return base.sort();
}
function status(c){
  if(S.bajas[c.tag])return['Baja','bad'];
  if(c.src==='alta')return['Alta nueva','acc'];
  return null;
}
const eqName=k=>D.eq[k]?D.eq[k].n:(k||'—');
const tagBadges=a=>{a=a.filter(x=>x[1]);return a.length?`<div class="tags">${a.map(([l,v])=>`<span class="tg"><i>${l}</i><b>${esc(v)}</b></span>`).join('')}</div>`:''};
const eqTags=k=>{const e=D.eq[k]||{};return [e.o,e.x].filter(Boolean)};
const eqRoom=k=>S.ubic[k]?S.ubic[k].room:((D.eq[k]||{}).r||'');
function roomEqs(r){const base=(eqByRoom[r]||[]).filter(k=>!S.ubic[k]||S.ubic[k].room===r);for(const [k,d] of Object.entries(S.ubic))if(d.room===r&&D.eq[k]&&D.eq[k].r!==r)base.push(k);return base}
const pill=p=>p?`<span class="pill ${p[1]}">${esc(p[0])}</span>`:'';

/* ---------- navegación ---------- */
const TABS=[['equipos','Inicio'],['ias','IAS'],['tests','Pruebas'],['docs','Docs'],['obs','Notas'],['rotulos','Rótulos'],['changes','Cambios']];const BTABS=['equipos','ias','tests','docs'];
let stack=[{v:'equipos'}];
const main=$('#main');
let HIST=true;
try{history.replaceState({nb806:[...stack]},'')}catch(e){HIST=false}
function go(view,reset){
  stack=reset?[view]:stack.concat([view]);
  if(HIST){try{history.pushState({nb806:stack},'')}catch(e){HIST=false}}
  closeResults();render();window.scrollTo(0,0)
}
function back(){
  if(stack.length<2)return;
  if(HIST&&history.state&&history.state.nb806){history.back();return}
  stack=stack.slice(0,-1);render();window.scrollTo(0,0)
}
function jumpTo(i){
  const n=stack.length-1-i; if(n<=0)return;
  if(HIST&&history.state&&history.state.nb806){history.go(-n);return}
  stack=stack.slice(0,i+1);render();window.scrollTo(0,0)
}
window.addEventListener('popstate',e=>{
  const st=e.state&&e.state.nb806; if(!st)return;
  stack=st; closeResults(); render(); window.scrollTo(0,0)
});
document.addEventListener('keydown',e=>{
  if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();back()}
  if(e.key==='Backspace'&&!/INPUT|TEXTAREA|SELECT/.test((document.activeElement||{}).tagName||'')){e.preventDefault();back()}
});
function tabOf(v){return {decks:'equipos',deck:'equipos',room:'equipos',eq:'equipos',cable:'equipos',sig:'ias',mod:'ias',cab:'ias',ias:'ias',panels:'equipos',panel:'equipos',equipos:'equipos',entre:'equipos',rotulos:'rotulos',find:'equipos',obs:'obs',iol:'ias',iorow:'ias',inst:'equipos',instg:'equipos',ins:'equipos',changes:'changes',tests:'tests',systems:'tests',sys:'tests',sysg:'tests',tanks:'tests',tank:'tests',docs:'docs',dsys:'docs',doc:'docs'}[v]||'equipos'}
const ICON={
  back:'<path d="M15 18l-6-6 6-6"/>',
  decks:'<path d="M3 17h18M5 13h14M7 9h10M9 5h6"/>',
  panels:'<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h6M9 11h6M9 15h3"/>',
  obs:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  rotulos:'<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  equipos:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><circle cx="17" cy="17" r="3.5"/>',
  ias:'<rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M7 10v4M11 10v4M15 10v4"/>',
  changes:'<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13 7l4 4"/>',
  tests:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l2.8 2.8L16.5 9"/>',
  docs:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  home:'<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  inst:'<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M12 5V3"/>',
  tank:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 13c3-2 5 2 8 0s5-2 8 0"/>',
  link:'<path d="M9 15l6-6"/><path d="M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'};
const ico=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
function renderTabs(){
  const cur=tabOf(stack[stack.length-1].v);
  const np=rotPend().length;const badge=(id,n)=>id==='changes'&&n?`<span class="n">${n}</span>`:id==='rotulos'&&np?`<span class="n">${np}</span>`:'';
  const n=Object.keys(S.bajas).length+Object.keys(S.altas).length+S.coments.length+Object.keys(S.venas).length+Object.keys(S.ubic).length;
  $('#tabs').innerHTML=TABS.map(([id,l])=>`<button class="tab" data-tab="${id}" ${cur===id?'aria-current="page"':''}>${l}${badge(id,n)}</button>`).join('');
  const nb=(np?1:0)+(n?1:0);
  $('#bnav').innerHTML=`<button class="bk" data-back ${stack.length>1?'':'disabled'} aria-label="Volver">${ico('back')}Atrás</button>`+TABS.filter(([id])=>BTABS.includes(id)).map(([id,l])=>`<button data-tab="${id}" ${cur===id?'aria-current="page"':''}>${ico(id==='equipos'?'home':id)}${l}</button>`).join('')+`<button data-menu aria-label="Menú">${ico('menu')}Menú${nb?'<span class="n">•</span>':''}</button>`;
  $('#hmenu').innerHTML=ico('menu')+(nb?'<span class="dot"></span>':'');
  const sub={equipos:[['decks','Cubiertas'],['panels','Cuadros'],['entre','Cables entre equipos'],['inst','Instrumentación'],['tanks','Mímico de tanques']],ias:[['iol','IO list Rev11']],tests:[['systems','Sistemas']]};
  $('#drawer').innerHTML=`<div class="dhead"><b>NB806</b><button class="hbtn" data-dclose aria-label="Cerrar menú">✕</button></div>`+TABS.map(([id,l])=>`<button class="ditem ${cur===id?'on':''}" data-tab="${id}">${ico(id==='equipos'?'home':id)}<span>${l}</span>${badge(id,n)}</button>${(sub[id]||[]).map(([v,sl])=>`<button class="ditem sub" data-dgo="${v}">${sl}</button>`).join('')}`).join('');
  $('#hback').hidden=stack.length<2;
}
const tabClick=e=>{if(e.target.closest('[data-menu]'))return openDrawer();const b=e.target.closest('[data-tab],[data-back]');if(!b)return;if(b.hasAttribute('data-back'))return back();go({v:b.dataset.tab},true)};
function openDrawer(){$('#drawer').hidden=false;$('#dscrim').hidden=false;document.body.classList.add('dopen')}
function closeDrawer(){$('#drawer').hidden=true;$('#dscrim').hidden=true;document.body.classList.remove('dopen')}
$('#hmenu').addEventListener('click',openDrawer);$('#dscrim').addEventListener('click',closeDrawer);
$('#drawer').addEventListener('click',e=>{if(e.target.closest('[data-dclose]'))return closeDrawer();const t=e.target.closest('[data-tab]');if(t){closeDrawer();go({v:t.dataset.tab},true);return}const g=e.target.closest('[data-dgo]');if(g){closeDrawer();const v=g.dataset.dgo;const parent=tabOf(v);go({v:parent},true);go({v,id:''})}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#drawer').hidden)closeDrawer()});
$('#tabs').addEventListener('click',tabClick);
$('#bnav').addEventListener('click',tabClick);
$('#hback').addEventListener('click',back);

function label(v){
  switch(v.v){
    case 'decks':return 'Cubiertas';case 'deck':return D.decks[v.id];case 'room':return v.id;
    case 'eq':return eqName(v.id);case 'cable':return v.id;case 'sig':return D.sig[v.id][5];
    case 'mod':return v.id;case 'ias':return 'IAS';case 'cab':return v.id.replace('CABINET','Armario');
    case 'panels':return 'Cuadros';case 'panel':return v.id;case 'equipos':return 'Inicio';case 'entre':return 'Cables entre equipos';case 'find':return 'Búsqueda';case 'obs':return 'Observaciones';case 'iol':return 'IO list Rev11';case 'iorow':return (IOLREF[v.id]||[])[2]||('COD '+v.id);case 'rotulos':return v.id==='cfg'?'Medidas de rótulos':'Rótulos';case 'inst':return 'Instrumentación';case 'instg':return v.id==='__rev'?'A revisar':v.id==='__x'?'Solo en la base':capT(v.id);case 'ins':return (INST[+v.id]||[])[3]||'Instrumento';case 'changes':return 'Cambios';case 'tests':return 'Pruebas';case 'systems':return 'Sistemas';case 'sys':return sysName(v.id);case 'sysg':return v.id.split('|')[1];case 'tanks':return 'Mímico';case 'tank':return v.id;case 'docs':return 'Documentación';case 'dsys':return (CATSYS[v.id]||{}).nombre||'Sistema';case 'doc':return (CATDOC[v.id]||{}).titulo||'Documento';
  }return ''
}
function crumbs(){
  if(stack.length<2)return '';
  const items=stack.slice(-4);
  const off=stack.length-items.length;
  return `<div class="crumbs">${items.map((v,i)=>i===items.length-1?`<span>${esc(label(v))}</span>`:`<button data-crumb="${off+i}">${esc(label(v))}</button><span class="sep">›</span>`).join('')}</div>`;
}
main.addEventListener('click',e=>{
  const ck=e.target.closest('[data-ck],[data-cks]');
  if(ck&&main.contains(ck)){e.stopImmediatePropagation();handleCk(ck);return}
  if(e.target.closest('input,textarea,select,label.vl'))return;
  const b=e.target.closest('[data-go],[data-back],[data-crumb]');
  if(!b||!main.contains(b))return;
  if(b.hasAttribute('data-back'))return back();
  if(b.hasAttribute('data-crumb')){jumpTo(+b.dataset.crumb);return}
  const [v,...rest]=b.dataset.go.split('|');const id=rest.join('|');
  go({v,id:v==='sig'?+id:id});
});

function handleCk(b){
  if(!canWrite()){toast(noWriteMsg(),true);return}
  if(b.dataset.ck){
    const [kind,ref]=b.dataset.ck.split('|');const c=ckOf(kind,ref);
    if(!c)return setCheck(kind,ref,'ok','');
    if(c.estado==='ok')return setCheck(kind,ref,'');
    return go(kind==='cable'?{v:'cable',id:ref}:kind==='equipo'?{v:'eq',id:ref}:kind==='io'?{v:'iorow',id:ref}:{v:'sig',id:SIGREF[ref]});
  }
  const [kind,ref,est]=b.dataset.cks.split('|');const obs=($('#ckobs')||{}).value;
  setCheck(kind,ref,est,obs!=null?obs.trim():null);
  if(est==='fallo'&&!(obs||'').trim())setTimeout(()=>{const o=$('#ckobs');if(o){o.focus();toast('Describe el fallo en la observación y pulsa Guardar.')}},50);
}
/* ---------- vistas ---------- */
const chev='<svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
function vDecks(){
  const cards=DECK_ORDER.filter(d=>roomsByDeck[d]).map(d=>{
    const rooms=roomsByDeck[d];const ne=rooms.reduce((s,r)=>s+roomEqs(r).length,0);
    return `<button class="tile" data-go="deck|${d}"><div><div class="lvl">CUB. ${d.padStart(2,'0')}</div><div class="nm">${esc(D.decks[d].replace(/ deck$/i,''))}</div></div><div class="ct">${rooms.length} salas · ${ne} equipos</div></button>`}).join('');
  return `<div class="head"><h1>Cubiertas</h1><div class="sub">Elige una cubierta para ver sus salas y equipos.</div></div><div class="tiles">${cards}<button class="tile" data-go="tanks|"><div><div class="lvl">MÍMICO</div><div class="nm">Tanques y pocetes</div></div><div><div class="ct">${TK.tanks.length} tanques · ${pocKeys().length} pocetes</div>${statBar(eqStats(pocKeys()))}</div></button></div>
  <p class="foot">Datos: ${esc(D.src)}. Consulta de solo lectura sobre una copia: los cambios se guardan aparte, en la pestaña Cambios.</p>`;
}
function vDeck(id){
  const rooms=(roomsByDeck[id]||[]).slice().sort();
  return `<div class="head"><h1>${esc(D.decks[id])}</h1><div class="sub">${rooms.length} salas</div></div>
  <section class="card"><div class="list">${rooms.map(r=>{const n=roomEqs(r).length;return `<button class="row" data-go="room|${esc(r)}"><div class="main"><div class="ttl">${esc(r)}</div></div><div class="end">${n} equipos ${chev}</div></button>`}).join('')}</div></section>${commentsBlock('cubierta',id)}`;
}
let roomFilter='';
function vRoom(id){
  const ks=roomEqs(id).slice().sort((a,b)=>eqName(a).localeCompare(eqName(b)));
  const f=norm(roomFilter);
  const rows=ks.filter(k=>!f||norm([eqName(k),k,D.eq[k].o,D.eq[k].x,D.eq[k].t,D.eq[k].s].filter(Boolean).join(' ')).includes(f)).map(k=>{const e=D.eq[k];const nc=cablesOfEq(k).length;const ns=(sigByEq[k]||[]).length;
    return `<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(e.n)}</div><div class="meta"><span class="mono">${k}</span>${eqTags(k).map(v=>` · <span class="tgs">${esc(v)}</span>`).join('')}</div></div><div class="end">${S.ubic[k]?pill(['Reubicado','acc']):''}${e.t==='ELIMINAR'?pill(['Eliminar','bad']):e.t?`<span class="pill">${esc(e.t)}</span>`:''}<span>${nc} cab.${ns?` · ${ns} señ.`:''}</span>${chev}</div></button>`}).join('');
  return `<div class="head"><h1>${esc(id)}</h1><div class="sub">${esc(D.decks[D.rooms[id]]||'')} · ${ks.length} equipos</div></div>
  ${id==='HOLD'&&canWrite()?'<div class="banner info">Equipos sin ubicación definida. Como máster puedes asignarles sala desde la ficha de cada equipo (tarjeta Datos).</div>':''}
  <section class="card"><input id="roomf" class="filter" placeholder="Filtrar por nombre, código o tag otros" value="${esc(roomFilter)}">${rows||'<div class="empty">Ningún equipo coincide con el filtro.</div>'}</section>${commentsBlock('sala',id)}`;
}
function cableRows(tags,fromK){
  if(!tags.length)return '<div class="empty">No hay cables registrados en este equipo.</div>';
  return `<div class="list">${tags.map(t=>{const c=cableOf(t);if(!c)return '';const other=c.a===fromK?c.b:c.a;
    return `<div class="crow">${ckBtn('cable',t)}<button class="row" data-go="cable|${esc(t)}"><div class="main"><div class="ttl mono">${esc(t)}</div><div class="meta">${c.a===fromK?'→':'←'} ${esc(eqName(other))}${eqTags(other).length?` · <span class="tgs">${esc(eqTags(other).join(' · '))}</span>`:''}</div>${c.x||c.ant?`<div class="meta">${[c.x?`Tag otros <span class="tgs">${esc(c.x)}</span>`:'',c.ant?`antes <span class="tgs">${esc(c.ant)}</span>`:''].filter(Boolean).join(' · ')}</div>`:''}</div><div class="end"><span class="chip">${esc(c.sec)}</span>${pill(status(c))}${chev}</div></button></div>`}).join('')}</div>`;
}
function sigRows(idxs,opts={}){
  if(!idxs.length)return '<div class="empty">Sin señales asociadas en la IO list.</div>';
  return `<div class="list">${idxs.map(i=>{const s=D.sig[i];const v=S.venas[safeId(s[0]+'_'+s[3])];
    return `<div class="crow">${isSpare(s)?'<span class="ck" style="visibility:hidden"></span>':ckBtn('senal',sigRef(s))}<button class="row" data-go="sig|${i}"><div class="main"><div class="ttl"><span class="sigt">${esc(s[5])}</span> <span class="pill">${esc(s[7])}</span></div><div class="meta">${esc(s[6])}</div><div class="meta"><span class="mono">${esc(s[0])} · ch ${s[3]}</span>${opts.noCable||!s[8].length?'':` · <span class="mono">${esc(s[8].join(', '))}</span>`}${v?` · venas <span class="mono">${esc(v.venas)}</span>`:''}${(()=>{const c=ckOf('senal',sigRef(s));return c&&c.obs?` · <i>${esc(c.obs)}</i>`:''})()}</div></div>${chev}</button></div>`}).join('')}</div>`;
}
function feedBlock(k){
  const f=feedByEq[k]||[];
  if(!f.length)return '';
  return `<section class="card"><h2>Alimentado desde</h2><div class="list">${f.map(([p,r])=>`<button class="row" data-go="panel|${esc(p)}"><div class="main"><div class="ttl"><span class="mono">${esc(p)}</span> · circuito ${esc(r[0])}</div><div class="meta">${fmt(r[2])} kW · ${fmt(r[1])} A · ${esc(r[3])}</div></div>${chev}</button>`).join('')}</div></section>`;
}
function vEq(k){
  const e=D.eq[k]||{n:k,o:'',r:'',t:'',s:''};
  const tags=cablesOfEq(k);const sig=(sigByEq[k]||[]).slice().sort((a,b)=>D.sig[a][5].localeCompare(D.sig[b][5]));
  const pan=panelByKey[k];const sysE=SYSTEMS.find(x=>k.startsWith(x.id+'-'));const rm=eqRoom(k);const ub=S.ubic[k];const ins=instByEq[k]||[];
  return `<div class="head"><h1>${esc(e.n)}</h1><div class="sub"><span class="mono">${k}</span>${sysE?` · <button class="lnk" style="font-family:inherit" data-go="sysg|${sysE.id}|${esc(sysE.group(k))}">${esc(sysE.group(k))}</button>`:''}</div>${tagBadges([['Tag otros',e.o],['Tag suministrador',e.x]])}</div>
  ${sysE||ins.length?checkPanel('equipo',k):''}
  ${TK.poc[k]?pocCard(k):''}
  <div class="grid two">
   <section class="card"><h2>Datos</h2><dl class="kv"><dt>Sala</dt><dd>${rm?`<button class="lnk" style="font-family:inherit" data-go="room|${esc(rm)}">${esc(rm)}</button>`:'—'}${ub?` ${pill(['Reubicado','acc'])}`:''}</dd><dt>Cubierta</dt><dd>${esc(D.decks[D.rooms[rm]]||'—')}</dd><dt>Tipo</dt><dd>${esc(e.t||'—')}</dd><dt>Suministrador</dt><dd>${esc(e.s||'—')}</dd></dl>
   ${ub?`<div class="note" style="margin-top:8px">En la base figura en ${esc(e.r)}. Reubicado por ${esc(who(ub.by))} el ${when(ub.at)}${ub._pend?' · <b>pendiente de subir</b>':''}.</div>`:''}
   ${e.r==='HOLD'&&canWrite()?`<div class="field" style="margin-top:12px"><label for="ubicsel">Asignar sala (equipo en HOLD)</label><select id="ubicsel"><option value="">Elige sala…</option>${DECK_ORDER.filter(d=>roomsByDeck[d]).map(d=>`<optgroup label="${esc(D.decks[d])}">${roomsByDeck[d].filter(r=>r!=='HOLD').sort().map(r=>`<option value="${esc(r)}" ${ub&&ub.room===r?'selected':''}>${esc(r)}</option>`).join('')}</optgroup>`).join('')}</select></div><div class="actions" style="margin-top:8px"><button class="btn pri" id="ubicsave" type="button">Guardar ubicación</button>${ub?'<button class="btn" id="ubicundo" type="button">Devolver a HOLD</button>':''}</div>`:''}
   <div class="actions" style="margin-top:12px">${pan?`<button class="btn pri" data-go="panel|${esc(pan)}">Ver cuadro ${esc(pan)}</button>`:''}<button class="btn" data-go="entre|${k}|">Cables con otro equipo</button>${S.role?`<button class="btn" data-go="rotulos|new|${k}">Apuntar rótulo</button>`:''}</div>
   ${(()=>{const rs=S.rotulos.filter(r=>r.eq===k);if(!rs.length)return '';const p=rs.filter(r=>r.estado!=='colocado').length;return `<div class="note" style="margin-top:8px">Rótulos apuntados: ${rs.length}${p?` · <b class="warnt">${p} pendiente${p>1?'s':''}</b>`:' · todos colocados'} · <button class="lnk" style="font-family:inherit;font-size:13px" data-go="rotulos|eq|${k}">Ver</button></div>`})()}
   ${IAS.has(k)?`<div class="actions" style="margin-top:12px"><button class="btn pri" data-go="cab|${esc(Object.keys(D.cabk).find(c=>D.cabk[c]===k&&!/ - /.test(c)))}">Ver tarjetas del armario</button></div>`:''}</section>
   ${feedBlock(k)||'<section class="card"><h2>Alimentado desde</h2><div class="empty">No figura como consumidor en ningún cuadro.</div></section>'}
   ${ins.length?`<section class="card full"><h2>Lista de instrumentación</h2><div class="list">${ins.map(instRow).join('')}</div></section>`:''}
   <section class="card full"><h2>Cables · ${tags.length}${(()=>{const o=tags.filter(t=>(ckOf('cable',t)||{}).estado==='ok').length,f=tags.filter(t=>(ckOf('cable',t)||{}).estado==='fallo').length;return (o?` · ✓ ${o}`:'')+(f?` · ✗ ${f}`:'')})()}</h2>${cableRows(tags,k)}</section>
   ${IAS.has(k)?'':`<section class="card full"><h2>Señales IAS · ${sig.length}${(()=>{const st=sigStats(sig);return (st.ok?` · ✓ ${st.ok}`:'')+(st.f?` · ✗ ${st.f}`:'')})()}</h2>${sigRows(sig)}</section>`}
  </div>${docsCardEq(k)}${commentsBlock('equipo',k)}`;
}
function vCable(t){
  const c=cableOf(t);const sig=sigByCable[t]||[];
  if(!c){
    const al=ALIAS[t];
    return `<div class="head"><h1 class="tag">${esc(t)}</h1></div>${al&&D.cab[al]?`<div class="banner info">En la IO list de MCS figura con este nombre, pero en la base el cable se llama <button class="lnk" data-go="cable|${esc(al)}">${esc(al)}</button>. Conviene unificar el tag.</div>`:`<div class="banner bad">Este cable aparece en la IO list de MCS pero no existe en la lista de cables de la base.</div>`}${checkPanel('cable',t)}
    <section class="card"><h2>Señales que lleva · ${sig.length}</h2>${sigRows(sig,{noCable:true})}</section>${commentsBlock('cable',t)}`;
  }
  const st=status(c);const baja=S.bajas[t];
  return `<div class="head"><h1 class="tag">${esc(t)}</h1><div class="sub">${pill(st)} <span class="chip">${esc(c.sec)}</span> · tipo ${esc(c.tipo)} · ${esc(D.tipos[c.tipo]||'')}</div>${tagBadges([['Tag otros',c.x],['Tag antiguo',c.ant],['IO list',(ALIASR[t]||[]).join(', ')]])}</div>
  ${baja?`<div class="banner bad">Dado de baja por ${esc(who(baja.by))} el ${when(baja.at)}${baja.motivo?`: ${esc(baja.motivo)}`:''}.</div>`:''}
  ${c.src==='alta'?`<div class="banner info">Alta añadida en la app por ${esc(who(c.doc.by))} el ${when(c.doc.at)}. No existe todavía en el Access.</div>`:''}
  ${ALIASR[t]?`<div class="banner info">En la IO list de MCS este cable figura como ${ALIASR[t].map(a=>`<span class="mono">${esc(a)}</span>`).join(', ')}.</div>`:''}
  ${checkPanel('cable',t)}
  <div class="grid two">
   <section class="card full"><h2>Recorrido</h2><div class="ends">
     <button class="end-card" data-go="eq|${c.a}"><div class="lb">Desde</div><div class="nm">${esc(eqName(c.a))}</div><div class="ky">${[c.a,...eqTags(c.a)].map(esc).join(' · ')}</div><div class="ky">${esc(eqRoom(c.a))}</div></button>
     <div class="arrow">→</div>
     <button class="end-card" data-go="eq|${c.b}"><div class="lb">Hasta</div><div class="nm">${esc(eqName(c.b))}</div><div class="ky">${[c.b,...eqTags(c.b)].map(esc).join(' · ')}</div><div class="ky">${esc(eqRoom(c.b))}</div></button></div>
</section>
   <section class="card${canWrite()||roNote()?'':' full'}"><h2>Ficha</h2><dl class="kv"><dt>Sección</dt><dd class="mono">${esc(c.sec)}</dd><dt>Tipo</dt><dd>${esc(c.tipo)} · ${esc(D.tipos[c.tipo]||'')}</dd><dt>Long. ingeniería</dt><dd>${esc(c.li||'—')} m</dd><dt>Long. obra</dt><dd>${esc(c.lo||'—')} m</dd><dt>Bobina</dt><dd class="mono">${esc(c.bob||'—')}</dd><dt>Revisión</dt><dd>${esc(c.rev||'—')}</dd>${c.notas?`<dt>Notas</dt><dd>${esc(c.notas)}</dd>`:''}${c.obs?`<dt>Observaciones</dt><dd>${esc(c.obs)}</dd>`:''}</dl></section>
   ${canWrite()?`<section class="card"><h2>Acciones</h2>${(baja?`<p class="note">Al restaurar, el cable vuelve a contar como activo.</p><div class="actions"><button class="btn" id="unbaja">Restaurar cable</button></div>`:
     c.src==='alta'?`<div class="actions"><button class="btn danger" id="delalta">Eliminar esta alta</button></div>`:
     `<div class="field"><label for="motivo">Motivo de la baja</label><input id="motivo" placeholder="p. ej. sustituido por W-…"></div><div class="actions" style="margin-top:8px"><button class="btn danger" id="dobaja">Dar de baja</button></div><p class="note">La baja queda registrada en Cambios; el cable no se borra.</p>`)}</section>`:roNote()?`<section class="card"><h2>Acciones</h2>${roNote()}</section>`:''}
   <section class="card full"><h2>Señales que lleva · ${sig.length}</h2>${sigRows(sig,{noCable:true})}</section>
  </div>${docsCardCab(t)}${commentsBlock('cable',t)}`;
}
function noWriteMsg(){if(S.role==='guest')return 'Acceso de invitado: puedes consultar y añadir notas, pero no marcar pruebas ni cambiar registros.';if(!S.role)return 'Entra como máster para editar (botón Entrar, arriba).';return S.err?'Sin sincronización: lo que guardes queda en este móvil.':'Conectando con los cambios compartidos…'}
function vSig(i){
  const s=D.sig[i];const vid=safeId(s[0]+'_'+s[3]);const v=S.venas[vid];
  const base=sigBase(s);
  let rel=new Set();
  s.eqs.forEach(k=>(sigByEq[k]||[]).forEach(j=>rel.add(j)));
  if(base) D.sig.forEach((x,j)=>{if(sigNum(x).startsWith(base+'.'))rel.add(j)});
  rel.delete(i);rel=[...rel].sort((a,b)=>D.sig[a][5].localeCompare(D.sig[b][5]));
  return `<div class="head"><h1 class="tag">${esc(s[5])}</h1><div class="sub">${esc(s[6])}</div></div>
  ${isSpare(s)?'':checkPanel('senal',sigRef(s))}
  <div class="grid two">
   <section class="card"><h2>Conexión IAS</h2><dl class="kv"><dt>Armario</dt><dd><button class="lnk" style="font-family:inherit" data-go="cab|${esc(s[2])}">${esc(s[2])}</button></dd><dt>Tarjeta</dt><dd><button class="lnk" data-go="mod|${esc(s[0])}">${esc(s[0])}</button> <span class="pill">${esc(s[1])}</span></dd><dt>Canal</dt><dd class="mono">${s[3]}</dd><dt>Bornas</dt><dd class="mono">${esc(s[4])}</dd><dt>Señal</dt><dd>${esc(s[7])}</dd></dl></section>
   <section class="card"><h2>Cable y venas</h2>${s[8].length?`<div class="list">${s[8].map(c=>{const al=!D.cab[c]&&!S.altas[c]&&ALIAS[c]&&D.cab[ALIAS[c]]?ALIAS[c]:'';const cc=cableOf(al||c);return `<button class="row" data-go="cable|${esc(al||c)}"><div class="main"><div class="ttl mono">${esc(c)}</div><div class="meta">${al?`En la base: <span class="mono">${esc(al)}</span> · `:''}${cc?`${esc(cc.sec)} · ${esc(eqName(cc.a===D.cabk[s[2]]?cc.b:cc.a))}`:'No está en la lista de cables'}</div></div>${al?pill(['Otro nombre','warn']):cc?pill(status(cc)):pill(['Sin registro','bad'])}${chev}</button>`}).join('')}</div>`:'<div class="empty">Sin cable asignado.</div>'}
    ${isSpare(s)?'':`<div style="margin-top:12px"><div class="lbl">Vena conectada en cada borna</div><div class="vgrid">${termsOf(s).map(t=>{const val=vOf(v,t);return `<div class="vcell"><span class="bn">Borna ${esc(t.b)} · ${esc(t.n)}</span>${canWrite()?`<input class="vn" data-vn="${i}|${esc(t.b)}" value="${esc(val)}" placeholder="nº vena" autocomplete="off" aria-label="Vena en borna ${esc(t.b)} (${esc(t.n)})">`:`<span class="vv">${esc(val)||'—'}</span>`}</div>`}).join('')}</div>
    ${v&&v.nota?`<div class="note" style="margin-top:6px">Anotación anterior: <span class="mono">${esc(v.nota)}</span></div>`:''}
    ${v?`<div class="note" style="margin-top:6px">Anotado por ${esc(who(v.by))} el ${when(v.at)}${v._pend?' · <b>pendiente de subir</b>':''}</div>`:canWrite()?'<div class="note" style="margin-top:6px">Se guarda al salir de cada casilla.</div>':roNote()}</div>`}</section>
   <section class="card full"><h2>Equipo</h2>${s.eqs.length?`<div class="list">${s.eqs.map(k=>`<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(eqName(k))}</div><div class="meta mono">${[k,...eqTags(k)].map(esc).join(' · ')} · ${esc(eqRoom(k))}</div></div>${chev}</button>`).join('')}</div>`:'<div class="empty">No se ha podido asociar a un equipo de la base.</div>'}</section>
   <section class="card full"><h2>Señales relacionadas · ${rel.length}</h2>${sigRows(rel)}</section>
  </div>${commentsBlock('senal',s[5])}`;
}
function vMod(id){
  const idx=sigByMod[id]||[];const s0=D.sig[idx[0]];
  const used=idx.filter(i=>!/spare/i.test(D.sig[i][6])).length;const st=sigStats(idx);
  return `<div class="head"><h1 class="tag">${esc(id)}</h1><div class="sub">${esc(s0[1])} · <button class="lnk" style="font-family:inherit" data-go="cab|${esc(s0[2])}">${esc(s0[2])}</button> · ${used}/${idx.length} canales usados · probadas ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''} de ${st.n}</div>${statBar(st)}</div>
  <section class="card"><div class="tbl-wrap mod-tbl"><table><thead><tr><th>Prueba</th><th>Can.</th><th>Borna · vena</th><th>Señal</th><th>Descripción</th><th>Tipo</th><th>Cable</th></tr></thead><tbody>${idx.map(i=>{const s=D.sig[i];const v=S.venas[safeId(s[0]+'_'+s[3])];const sp=isSpare(s);const ed=canWrite()&&!sp;
    return `<tr class="click${sp?' spare':''}" data-go="sig|${i}"><td>${sp?'':ckBtn('senal',sigRef(s))}</td><td class="mono">${s[3]}</td><td><div class="vt">${termsOf(s).map(t=>{const val=vOf(v,t);return ed?`<label class="vl"><span>${esc(t.b)} ${esc(t.n)}</span><input class="vn" data-vn="${i}|${esc(t.b)}" value="${esc(val)}" placeholder="vena" autocomplete="off" aria-label="Vena en borna ${esc(t.b)} (${esc(t.n)}) de ${esc(s[5])}"></label>`:`<div class="vl" style="cursor:inherit"><span>${esc(t.b)} ${esc(t.n)}</span>${val?`<b>${esc(val)}</b>`:''}</div>`}).join('')}${v&&v.nota?`<div class="note mono">${esc(v.nota)}</div>`:''}</div></td><td class="sigt">${esc(s[5])}</td><td>${esc(s[6])}</td><td>${esc(s[7])}</td><td>${s[8].map(c=>`<button class="lnk" data-go="cable|${esc(c)}">${esc(c)}</button>`).join('<br>')}</td></tr>`}).join('')}</tbody></table></div>${canWrite()?'<p class="note" style="margin-top:8px">Escribe el número de vena junto a cada borna; se guarda al salir de la casilla.</p>':''}</section>${commentsBlock('tarjeta',id)}`;
}
const TDESC={CI32:'entradas digitales',MI8:'entradas analógicas',ROX12:'salidas a relé',MO8:'salidas analógicas'};
function vIas(){
  const cabs=Object.keys(modsByCab).sort();
  const pr=iolIdx('pr');const ps=iolStats(pr);
  return `<div class="head"><h1>IAS · IO Module List</h1><div class="sub">MCS 2394_11_01 · ${D.sig.length} canales en ${cabs.length} ubicaciones</div></div>
  <button class="iolcard" data-go="iol|"><div><div class="lvl">IO LIST PROELSUR · REV11</div><div class="nm">Señales Proelsur</div><div class="ct">${ps.n} señales · ✓ ${ps.ok}${ps.f?` · ✗ ${ps.f}`:''} · ${ps.n-ps.ok-ps.f} sin probar</div>${statBar(ps)}</div><span class="iolgo">Abrir IO list ${chev}</span></button>
  <h2 style="margin-top:18px">Armarios MCS</h2>
  <div class="tiles">${cabs.map(c=>{const ms=Object.keys(modsByCab[c]);const k=D.cabk[c];const idx=ms.flatMap(m=>sigByMod[m]);const used=idx.filter(i=>!/spare/i.test(D.sig[i][6])).length;const st=sigStats(idx);
    return `<button class="tile" data-go="cab|${esc(c)}"><div><div class="lvl">${k?esc(eqName(k)):'IO'}</div><div class="nm">${esc(c.replace(/^CABINET\s*/i,'Armario '))}</div></div><div><div class="ct">${ms.length} tarjetas · probadas ${st.ok+st.f}/${st.n}</div>${statBar(st)}</div></button>`}).join('')}</div>`;
}
function vCab(id){
  const ms=Object.entries(modsByCab[id]||{}).sort((a,b)=>a[0].localeCompare(b[0]));const k=D.cabk[id];
  return `<div class="head"><h1>${esc(id)}</h1><div class="sub">${k?`<button class="lnk" style="font-family:inherit" data-go="eq|${k}">${esc(eqName(k))}</button> · `:''}${ms.length} tarjetas</div></div>
  ${['CI32','MI8','ROX12','MO8'].concat([...new Set(ms.map(x=>x[1]))]).filter((t,i,a)=>a.indexOf(t)===i&&ms.some(x=>x[1]===t)).map(t=>`<div class="grp"><h2>${esc(t)} · ${TDESC[t]||''}</h2><div class="tiles">${ms.filter(x=>x[1]===t).map(([m])=>{const idx=sigByMod[m];const used=idx.filter(i=>!/spare/i.test(D.sig[i][6])).length;const st=sigStats(idx);
    return `<button class="tile t-${esc(t)}" data-go="mod|${esc(m)}"><div><div class="lvl">${esc(t)}</div><div class="nm mono">${esc(m.replace(/^[A-Z0-9]+_/,''))}</div></div><div><div class="ct">${used}/${idx.length} canales${st.ok||st.f?` · ✓${st.ok}${st.f?` ✗${st.f}`:''}`:''}</div>${statBar(st)}</div></button>`}).join('')}</div></div>`).join('')}${commentsBlock('armario',id)}`;
}
function vPanels(){
  const ps=Object.entries(D.pan).sort((a,b)=>a[1].o-b[1].o);
  return `<div class="head"><h1>Cuadros</h1><div class="sub">${ps.length} cuadros de distribución</div></div>
  <section class="card"><div class="list">${ps.map(([t,p])=>`<button class="row" data-go="panel|${esc(t)}"><div class="main"><div class="ttl"><span class="mono">${esc(t)}</span></div><div class="meta">${esc(eqName(p.k))}</div></div><div class="end"><span class="chip">${esc(p.v)} V</span><span>${(D.cir[t]||[]).length} circ.</span>${chev}</div></button>`).join('')}</div></section>`;
}
function vPanel(t){
  const p=D.pan[t];const rows=(D.cir[t]||[]).slice().sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
  const kw=rows.reduce((s,r)=>s+(+r[2]||0),0);
  return `<div class="head"><h1><span class="mono">${esc(t)}</span></h1><div class="sub"><button class="lnk" style="font-family:inherit" data-go="eq|${p.k}">${esc(eqName(p.k))}</button> · ${esc(p.v)} V · plano ${esc(p.d)} · ${rows.length} circuitos · ${fmt(kw.toFixed(1))} kW instalados</div></div>
  <section class="card"><div class="tbl-wrap"><table><thead><tr><th>Cto.</th><th>Consumidor</th><th>kW</th><th>A</th><th>Fases</th><th>Protección</th><th>Cable</th></tr></thead><tbody>${rows.map(r=>{const c=r[6]?cableOf(r[6]):null;const spare=r[7].startsWith('000-');
    return `<tr class="${spare?'spare':'click'}" ${spare?'':`data-go="eq|${r[7]}"`}><td class="mono">${esc(r[0])}</td><td>${spare?'Reserva':esc(eqName(r[7]))}${r[5]?`<div class="note">${esc(r[5])}</div>`:''}</td><td class="num">${fmt(r[2])}</td><td class="num">${fmt(r[1])}</td><td>${esc(r[4])}</td><td style="white-space:nowrap">${esc(r[3])}</td><td>${r[6]?`<button class="lnk" data-go="cable|${esc(r[6])}">${esc(r[6])}</button>${c?`<div class="note mono">${esc(c.sec)}</div>`:''}`:''}</td></tr>`}).join('')}</tbody></table></div></section>${commentsBlock('cuadro',t)}`;
}
/* ---------- equipos: cuadros e instrumentación ---------- */
const INST=D.inst||[];
const instByEq={};INST.forEach((r,i)=>{if(r[13])(instByEq[r[13]]=instByEq[r[13]]||[]).push(i)});
const nT=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const instState=r=>!r[13]?'none':(!/^(-|PENDING)?$/i.test(r[3])&&nT(r[3])===nT(r[15]))?'ok':'diff';
const instKey=r=>r[3]&&!/^(-|PENDING)$/i.test(r[3])?r[3]:'Nº'+r[0];
const capT=s=>{s=String(s||'');return (s.charAt(0)+s.slice(1).toLowerCase()).replace(/\b(fw|fo|ho|lo|sw|lt|ht|e\.g\.)(?=[\s,.]|$)/gi,m=>m.toUpperCase())};
function instSigs(i){const r=INST[i];const st=new Set(r[16]||[]);if(r[13])(sigByEq[r[13]]||[]).forEach(j=>st.add(j));return [...st].sort((a,b)=>D.sig[a][5].localeCompare(D.sig[b][5]))}
function instStats(rows){let ok=0,diff=0,none=0;rows.forEach(i=>{const s=instState(INST[i]);if(s==='ok')ok++;else if(s==='diff')diff++;else none++});return{ok,diff,none}}
const instEqKeys=rows=>[...new Set(rows.map(i=>INST[i][13]).filter(Boolean))];
const allInst=()=>INST.map((_,i)=>i);
function instOnlyDb(){return Object.keys(D.eq).filter(k=>k.startsWith('054-')&&!instByEq[k]&&D.eq[k].t!=='ELIMINAR').sort()}
function instLine(r){const st=instState(r);const k=r[13];
  if(st==='ok')return `<div class="meta okt">En la base: <span class="mono">${esc(k)}</span> · ${esc(eqRoom(k))}</div>`;
  if(st==='diff')return `<div class="meta warnt">Tag en la base: <span class="mono">${esc(r[15]||'sin tag')}</span> · ${esc(k)}</div>`;
  return '<div class="meta badt">No está en la base</div>'}
function instRow(i){const r=INST[i];const k=r[13];const c=k?ckOf('equipo',k):null;
  return `<div class="crow">${k?ckBtn('equipo',k):'<span class="ck" style="visibility:hidden"></span>'}<button class="row" data-go="ins|${i}"><div class="main"><div class="ttl"><span class="sigt">${esc(r[3])}</span> <span class="pill">${esc(r[6])}</span></div><div class="meta">${esc(r[5])}</div><div class="meta">${esc([r[9],r[10]].filter(Boolean).join(' · '))}${r[11]?` · señal a ${esc(r[11])}`:''}</div>${instLine(r)}${c&&c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}</div>${chev}</button></div>`}
/* ---------- cables entre dos equipos ---------- */
const ecode=k=>{const e=D.eq[k]||{};return e.x||e.o||k};
function entreCables(a,b){return cablesOfEq(a).filter(t=>{const c=cableOf(t);return c&&((c.a===a&&c.b===b)||(c.a===b&&c.b===a))}).sort((x,y)=>x.localeCompare(y,undefined,{numeric:true}))}
const noVia=k=>!D.eq[k]||k==='001-999-001'||k.startsWith('000-')||/\b(ground|earth)\b/i.test(D.eq[k].n);
function entreVia(a,b){const out=[];const seen=new Set();for(const t of cablesOfEq(a)){const c=cableOf(t);if(!c)continue;const x=c.a===a?c.b:c.a;if(x===a||x===b||seen.has(x)||noVia(x))continue;seen.add(x);const tb=entreCables(x,b);if(tb.length)out.push({x,ta:entreCables(a,x),tb})}return out}
function vecinos(a){const m={};for(const t of cablesOfEq(a)){const c=cableOf(t);if(!c)continue;const x=c.a===a?c.b:c.a;if(x===a||!D.eq[x])continue;m[x]=(m[x]||0)+1}return Object.entries(m).sort((p,q)=>q[1]-p[1]||eqName(p[0]).localeCompare(eqName(q[0])))}
function entreRow(t){const c=cableOf(t);const L=c.lo&&c.lo!=='0'?c.lo:c.li;
  return `<div class="crow">${ckBtn('cable',t)}<button class="row" data-go="cable|${esc(t)}"><div class="main"><div class="ttl mono">${esc(t)}</div><div class="meta"><span class="mono">${esc(ecode(c.a))} → ${esc(ecode(c.b))}</span>${L&&L!=='0'?` · ${esc(L)} m`:''}${c.x?` · tag otros <span class="mono">${esc(c.x)}</span>`:''}${c.ant?` · antes <span class="mono">${esc(c.ant)}</span>`:''}</div>${(()=>{const k=ckOf('cable',t);return k&&k.obs?`<div class="meta"><i>${esc(k.obs)}</i></div>`:''})()}</div><div class="end"><span class="chip">${esc(c.sec)}</span>${pill(status(c))}${chev}</div></button></div>`}
function epPick(n,k){
  const lab=n===1?'A':'B';
  if(k){const e=D.eq[k];return `<div class="field"><span class="lbl">Equipo ${lab}</span><div class="epsel"><span class="epl">${lab}</span><button class="main" data-go="eq|${k}"><div class="ttl">${esc(e.n)}</div><div class="meta"><span class="mono">${k}</span>${e.x||e.o?` · <span class="mono">${esc(e.x||e.o)}</span>`:''} · ${esc(eqRoom(k))}</div></button><button class="btn" data-epclr="${n}" type="button">Cambiar</button></div></div>`}
  return `<div class="field"><label for="ep${n}">Equipo ${lab}</label><div class="eppick"><input id="ep${n}" data-ep="${n}" placeholder="Nombre, código o tag (p. ej. 1CC01, P05, ST24)" autocomplete="off" enterkeyhint="search"><div class="epres" id="epres${n}" hidden></div></div></div>`;
}
function vEntre(id){
  const p=String(id||'|').split('|');const A=D.eq[p[0]]?p[0]:'',B=D.eq[p[1]]?p[1]:'';
  let res='';
  if(A&&B&&A===B)res='<div class="banner">Elige dos equipos distintos.</div>';
  else if(A&&B){
    const ts=entreCables(A,B);const st=t=>(ckOf('cable',t)||{}).estado;const ok=ts.filter(t=>st(t)==='ok').length,f=ts.filter(t=>st(t)==='fallo').length;
    const via=ts.length?[]:entreVia(A,B);
    res=`<section class="card"><h2>Cables entre ${esc(ecode(A))} y ${esc(ecode(B))} · ${ts.length}${ok?` · ✓ ${ok}`:''}${f?` · ✗ ${f}`:''}</h2>${ts.length?`<div class="list">${ts.map(entreRow).join('')}</div>`:'<div class="empty">No hay ningún cable directo entre estos dos equipos.</div>'}</section>
    ${via.length?`<section class="card" style="margin-top:16px"><h2>A través de un equipo intermedio · ${via.length}</h2><p class="note">No hay cable directo, pero estos equipos están cableados con A y con B.</p>${via.slice(0,15).map(v=>`<div class="via"><button class="row" data-go="eq|${v.x}"><div class="main"><div class="ttl">${esc(eqName(v.x))}</div><div class="meta"><span class="mono">${v.x}</span>${ecode(v.x)!==v.x?` · <span class="mono">${esc(ecode(v.x))}</span>`:''} · ${esc(eqRoom(v.x))}</div></div>${chev}</button><div class="list">${v.ta.map(entreRow).join('')}${v.tb.map(entreRow).join('')}</div></div>`).join('')}${via.length>15?`<p class="note">Y ${via.length-15} equipos más.</p>`:''}</section>`:''}`;
  } else if(A||B){
    const k=A||B,n=A?2:1;const vs=vecinos(k);
    res=`<section class="card"><h2>Equipos cableados con ${esc(ecode(k))} · ${vs.length}</h2>${vs.length?`<div class="list">${vs.slice(0,60).map(([x,c])=>`<button class="row" data-epset="${n}|${x}"><div class="main"><div class="ttl">${esc(eqName(x))}</div><div class="meta"><span class="mono">${x}</span>${ecode(x)!==x?` · <span class="mono">${esc(ecode(x))}</span>`:''} · ${esc(eqRoom(x))}</div></div><div class="end">${c} cable${c>1?'s':''}${chev}</div></button>`).join('')}</div>${vs.length>60?`<p class="note">Mostrando 60 de ${vs.length}. Usa el buscador de arriba para el resto.</p>`:''}`:'<div class="empty">Este equipo no tiene cables en la base.</div>'}</section>`;
  }
  return `<div class="head"><h1>Cables entre equipos</h1><div class="sub">Elige dos equipos para ver todos los cables que los unen, en cualquier sentido.</div></div>
  <div class="epgrid">${epPick(1,A)}<button class="btn epswap" data-epswap type="button" aria-label="Intercambiar A y B" title="Intercambiar A y B" ${A||B?'':'disabled'}>⇄</button>${epPick(2,B)}</div>${res}`;
}
function setEntre(n,k){const v=stack[stack.length-1];const p=String(v.id||'|').split('|');p[n-1]=k;stack[stack.length-1]={v:'entre',id:p[0]+'|'+(p[1]||'')};try{history.replaceState({nb806:stack},'')}catch(_){}render()}
let epCur={};
function epSuggest(inp){const n=inp.dataset.ep;const box=$('#epres'+n);const q=inp.value.trim();if(!box)return;if(!q){box.hidden=true;epCur[n]=[];return}
  const QQ=mkQ(q);const rs=searchAll(q).filter(r=>r.k==='Equipo').slice(0,8);epCur[n]=rs;
  box.innerHTML=rs.length?rs.map((r,i)=>`<button type="button" class="${i===0?'sel':''}" data-epset="${n}|${esc(r.g.slice(3))}">${resBody(r,QQ)}</button>`).join(''):`<div class="noresult">Ningún equipo coincide con «${esc(q)}».</div>`;
  box.hidden=false}
/* ---------- rótulos que faltan ---------- */
const eqLbl=k=>{const n=eqName(k),c=ecode(k);return c===k||n.includes(c)?n:c+' · '+n};
const rotPend=()=>S.rotulos.filter(r=>r.estado!=='colocado');
const medTxt=m=>m?`${fmt(m.w)}×${fmt(m.h)} mm${m.l?` · letra ${fmt(m.l)} mm`:''}`:'';
function medOf(r){return S.rcfg.find(m=>m.id===r.medida)||r.med||{id:'',n:'?',w:'',h:'',l:''}}
const medKey=r=>S.rcfg.some(m=>m.id===r.medida)?r.medida:'x:'+medTxt(r.med||{});
function plate(texto,m,max){const W=+String(m.w).replace(',','.')||60,H=+String(m.h).replace(',','.')||20,L=+String(m.l||'').replace(',','.')||0;const sc=Math.min(2.4,(max||200)/W);const w=Math.max(40,W*sc),h=Math.max(16,H*sc);const lines=String(texto||'').split('\n').length;const fs=Math.max(7,Math.min(L?L*sc*1.25:h*.32,h/(lines*1.15)));return `<div class="plate" style="width:${w.toFixed(0)}px;height:${h.toFixed(0)}px;font-size:${fs.toFixed(1)}px" aria-hidden="true">${esc(texto||'·').replace(/\n/g,'<br>')}</div>`}
let rotForm={open:false,medida:'',rtxt:'',rcant:'1',rnota:'',eq:'',rw:'',rh:'',rl:'',key:''};
let rotFilter='pend',rotMed='',rotEq='';
function rotFormHtml(){
  const f=rotForm;const meds=S.rcfg;const m=f.medida==='otra'?{w:f.rw,h:f.rh,l:f.rl}:meds.find(x=>x.id===f.medida);
  const e=f.eq&&D.eq[f.eq];
  return `<section class="card rform"><h2>Apuntar rótulo que falta</h2>
   <div class="field"><span class="lbl">Medida</span>${meds.length?'':`<div class="banner">Todavía no hay medidas típicas. ${isMaster()?'<button class="lnk" style="font-family:inherit" data-go="rotulos|cfg">Configúralas aquí</button> o usa «Otra medida».':'Pide al máster que las configure, o usa «Otra medida».'}</div>`}
   <div class="medsel">${meds.map(x=>`<button type="button" class="medbtn ${f.medida===x.id?'on':''}" data-rmed="${esc(x.id)}"><b>${esc(x.n)}</b><span>${esc(medTxt(x))}</span></button>`).join('')}<button type="button" class="medbtn ${f.medida==='otra'?'on':''}" data-rmed="otra"><b>Otra</b><span>medida a mano</span></button></div></div>
   ${f.medida==='otra'?`<div class="form" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="field"><label for="rw">Ancho (mm)</label><input id="rw" inputmode="decimal" value="${esc(f.rw)}"></div><div class="field"><label for="rh">Alto (mm)</label><input id="rh" inputmode="decimal" value="${esc(f.rh)}"></div><div class="field"><label for="rl">Letra (mm)</label><input id="rl" inputmode="decimal" value="${esc(f.rl)}"></div></div>`:''}
   <div class="form">
    <div class="field full"><label for="rtxt">Contenido del rótulo</label><textarea id="rtxt" rows="2" placeholder="Texto tal cual debe ir grabado. Intro para otra línea.">${esc(f.rtxt)}</textarea></div>
    ${m&&m.w&&m.h?`<div class="full" style="display:flex;gap:10px;align-items:center"><span class="lbl">Vista previa</span>${plate(f.rtxt,m,240)}</div>`:''}
    <div class="field"><span class="lbl">Equipo (opcional)</span>${e?`<div class="epsel"><button class="main" data-go="eq|${f.eq}" type="button"><div class="ttl">${esc(e.n)}</div><div class="meta"><span class="mono">${f.eq}</span>${e.x||e.o?` · <span class="mono">${esc(e.x||e.o)}</span>`:''} · ${esc(eqRoom(f.eq))}</div></button><button class="btn" type="button" data-epclr="r">Quitar</button></div>`:`<div class="eppick"><input id="epr" data-ep="r" placeholder="Busca el equipo por nombre, código o tag" autocomplete="off"><div class="epres" id="epresr" hidden></div></div>`}</div>
    <div class="field"><label for="rcant">Cantidad</label><input id="rcant" type="number" min="1" inputmode="numeric" value="${esc(f.rcant||'1')}"></div>
    <div class="field full"><label for="rnota">Dónde va / nota (opcional)</label><input id="rnota" value="${esc(f.rnota)}" placeholder="p. ej. puerta frontal, válvula aspiración, lado babor"></div>
    <div class="full actions"><button class="btn pri" id="rsave" type="button">Guardar rótulo</button><button class="btn" id="rclose" type="button">Cerrar</button></div>
   </div></section>`;
}
function rotRow(r){
  const m=medOf(r);const done=r.estado==='colocado';const e=r.eq&&D.eq[r.eq];
  const own=!!S.me&&r.by===S.me;const canDel=isMaster()||(own&&!done&&!!S.role);
  return `<div class="rrow${done?' done':''}">${plate(r.texto,m,120)}<div class="main"><div class="ttl">${esc(r.texto)}</div>
   ${(+r.cant||1)>1||e||r.nota?`<div class="meta">${[(+r.cant||1)>1?`<span class="qty">×${+r.cant}</span>`:'',e?`<button class="lnk" style="font-family:inherit;font-size:12.5px" data-go="eq|${r.eq}">${esc(eqLbl(r.eq))}</button> · ${esc(eqRoom(r.eq))}`:'',r.nota?esc(r.nota):''].filter(Boolean).join(' · ')}</div>`:''}
   <div class="meta">Apuntado por ${esc(who(r.by))} · ${when(r.at)}${done?` · colocado por ${esc(who(r.cby))} · ${when(r.cat)}`:''}${r._pend?' · <b>pendiente de subir</b>':''}</div></div>
   ${isMaster()||canDel?`<div class="ract">${isMaster()?(done?`<button class="btn" data-rst="${esc(r._id)}|pendiente">Deshacer</button>`:`<button class="btn pri" data-rst="${esc(r._id)}|colocado">✓ Colocado</button>`):''}${canDel?`<button class="btn danger" data-rdel="${esc(r._id)}">Borrar</button>`:''}</div>`:''}</div>`;
}
function vRotulos(id){
  id=id||'';
  if(id===''&&rotForm.key.startsWith('eq|')){rotEq='';rotForm.key=''}
  if(id.startsWith('new|')&&rotForm.key!==id){rotForm=Object.assign(rotForm,{open:true,eq:D.eq[id.slice(4)]?id.slice(4):'',rtxt:'',rcant:'1',rnota:'',key:id})}
  if(id.startsWith('eq|')&&rotForm.key!==id){rotEq=id.slice(3);rotFilter='all';rotForm.key=id}
  if(pdfLibWanted())pdfReady().catch(()=>{});
  const all=S.rotulos;const pend=all.filter(r=>r.estado!=='colocado');const done=all.length-pend.length;
  const uds=a=>a.reduce((s,r)=>s+(+r.cant||1),0);
  let list=rotFilter==='pend'?pend:rotFilter==='done'?all.filter(r=>r.estado==='colocado'):all;
  if(rotEq)list=list.filter(r=>r.eq===rotEq);
  const groups={};list.forEach(r=>{(groups[medKey(r)]=groups[medKey(r)]||[]).push(r)});
  const order=[...S.rcfg.map(m=>m.id).filter(k=>groups[k]),...Object.keys(groups).filter(k=>!S.rcfg.some(m=>m.id===k)).sort()];
  const medChips=S.rcfg.map(m=>{const c=pend.filter(r=>r.medida===m.id);return c.length?`<span class="chip">${esc(m.n)} · ${uds(c)} uds.</span>`:''}).join(' ').trim();
  return `<div class="head"><h1>Rótulos que faltan</h1><div class="sub">${pend.length} pendientes (${uds(pend)} uds.) · ${done} colocados${medChips?` · ${medChips}`:''}</div></div>
  <div class="rhead">${S.role?`<button class="btn pri" id="ropen" type="button">+ Apuntar rótulo</button>`:''}<button class="btn" id="rpdf" type="button" ${pend.length?'':'disabled'}>Exportar PDF de pendientes</button><span class="grow"></span><button class="btn" data-go="rotulos|cfg">Medidas típicas${S.rcfg.length?` (${S.rcfg.length})`:''}</button></div>
  ${!S.role?`<p class="note">${noWriteMsg()}</p>`:''}
  ${rotForm.open&&S.role?rotFormHtml():''}
  <div class="chips">${[['pend',`Pendientes · ${pend.length}`],['done',`Colocados · ${done}`],['all',`Todos · ${all.length}`]].map(([k,l])=>`<button class="chipbtn ${rotFilter===k?'on':''}" data-rfil="${k}">${l}</button>`).join('')}${rotEq?`<button class="chipbtn on" data-rfeq>Equipo ${esc(ecode(rotEq))} ✕</button>`:''}</div>
  ${order.length?order.map(k=>{const rs=groups[k];const m=medOf(rs[0]);return `<section class="card" style="margin-bottom:14px"><h2>${esc(m.n||'Otra medida')} · ${esc(medTxt(m))} · ${rs.length} rótulo${rs.length>1?'s':''} · ${uds(rs)} uds.</h2>${rs.map(rotRow).join('')}</section>`}).join(''):`<section class="card"><div class="empty">${rotFilter==='pend'?'No hay rótulos pendientes. Cuando veas uno que falta, pulsa «Apuntar rótulo», elige la medida y escribe el contenido.':'Nada que mostrar con este filtro.'}</div></section>`}`;
}
let cfgDraft=null;
const LET='ABCDEFGH';
function vRotCfg(){
  if(!cfgDraft){cfgDraft=S.rcfg.map(m=>Object.assign({},m));if(!cfgDraft.length)for(let i=0;i<4;i++)cfgDraft.push({id:'',n:LET[i],w:'',h:'',l:''})}
  const ed=isMaster();
  return `<div class="head"><h1>Medidas típicas de rótulos</h1><div class="sub">Las medidas que aparecen como botones al apuntar un rótulo. Cambiarlas no modifica los rótulos ya apuntados.</div></div>
  <section class="card"><div class="tbl-wrap"><table class="cfgt"><thead><tr><th>Nombre</th><th>Ancho (mm)</th><th>Alto (mm)</th><th>Letra (mm)</th><th>Vista</th>${ed?'<th></th>':''}</tr></thead><tbody>
  ${cfgDraft.map((m,i)=>`<tr><td class="nm" style="width:90px">${ed?`<input data-cf="${i}|n" value="${esc(m.n)}" aria-label="Nombre">`:esc(m.n)}</td><td>${ed?`<input data-cf="${i}|w" inputmode="decimal" value="${esc(m.w)}" aria-label="Ancho">`:esc(m.w)}</td><td>${ed?`<input data-cf="${i}|h" inputmode="decimal" value="${esc(m.h)}" aria-label="Alto">`:esc(m.h)}</td><td>${ed?`<input data-cf="${i}|l" inputmode="decimal" value="${esc(m.l)}" aria-label="Altura de letra">`:esc(m.l)}</td><td>${m.w&&m.h?plate(m.n,m,110):''}</td>${ed?`<td><button class="btn danger" type="button" data-cfdel="${i}" aria-label="Quitar medida">✕</button></td>`:''}</tr>`).join('')}
  </tbody></table></div>
  ${ed?`<div class="actions" style="margin-top:12px"><button class="btn" type="button" id="cfadd">+ Añadir medida</button><button class="btn pri" type="button" id="cfsave">Guardar medidas</button></div><p class="note" style="margin-top:8px">Solo se guardan las filas con ancho y alto. Usa coma o punto para decimales.</p>`:`<p class="note">Solo el máster puede cambiar las medidas.</p>`}</section>`;
}
const JSPDF='lib/jspdf.umd.min.js',JSPDF_AT='lib/jspdf.plugin.autotable.min.js';
let pdfLib=null;const pdfLibWanted=()=>!pdfLib&&rotPend().length>0;
const loadJs=src=>new Promise((ok,ko)=>{const s=document.createElement('script');s.src=src;s.onload=()=>ok();s.onerror=()=>{s.remove();ko(new Error('load'))};document.head.appendChild(s)});
function pdfReady(){if(window.jspdf&&window.jspdf.jsPDF&&window.jspdf.jsPDF.API.autoTable)return Promise.resolve();if(!pdfLib)pdfLib=(window.jspdf?Promise.resolve():loadJs(JSPDF)).then(()=>loadJs(JSPDF_AT)).catch(e=>{pdfLib=null;throw e});return pdfLib}
async function exportRotPdf(){
  const pend=rotPend();if(!pend.length){toast('No hay rótulos pendientes.');return}
  if(!S.dl){toast('La descarga no está disponible en esta vista.',true);return}
  toast('Preparando el PDF…');
  try{await pdfReady()}catch(e){toast('No se ha podido cargar el generador de PDF. Comprueba la cobertura y vuelve a intentarlo.',true);return}
  const {jsPDF}=window.jspdf;const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
  const W=297,M=12;const d=new Date();const fecha=d.toLocaleDateString('es-ES');
  const uds=a=>a.reduce((s,r)=>s+(+r.cant||1),0);
  const groups={};pend.forEach(r=>{(groups[medKey(r)]=groups[medKey(r)]||[]).push(r)});
  const order=[...S.rcfg.map(m=>m.id).filter(k=>groups[k]),...Object.keys(groups).filter(k=>!S.rcfg.some(m=>m.id===k)).sort()];
  const foot=()=>{const n=doc.internal.getNumberOfPages();doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(86,104,116);doc.text(`NB806 · Rótulos pendientes · ${fecha}`,M,203);doc.text(`Pág. ${n}`,W-M,203,{align:'right'})};
  doc.setFillColor(10,106,144);doc.rect(0,0,W,4,'F');
  doc.setFont('helvetica','bold');doc.setFontSize(20);doc.setTextColor(19,32,42);doc.text('NB806 · Rótulos pendientes',M,17);
  doc.setFont('helvetica','normal');doc.setFontSize(10.5);doc.setTextColor(86,104,116);
  doc.text(`${pend.length} rótulos · ${uds(pend)} unidades · ${order.length} medidas · ${fecha}`,M,24);
  doc.autoTable({startY:29,margin:{left:M,right:M},tableWidth:150,head:[['Medida','Ancho × alto','Letra','Rótulos','Unidades']],
    body:order.map(k=>{const m=medOf(groups[k][0]);return [m.n||'Otra',`${fmt(m.w)} × ${fmt(m.h)} mm`,m.l?`${fmt(m.l)} mm`:'—',groups[k].length,uds(groups[k])]}),
    foot:[['Total','','',pend.length,uds(pend)]],styles:{font:'helvetica',fontSize:10,cellPadding:2,textColor:[19,32,42]},headStyles:{fillColor:[19,32,42],textColor:255},footStyles:{fillColor:[228,235,239],textColor:[19,32,42],fontStyle:'bold'},
    columnStyles:{0:{fontStyle:'bold'},3:{halign:'right'},4:{halign:'right'}},didDrawPage:foot});
  let y=doc.lastAutoTable.finalY+10;
  for(const k of order){
    const rs=groups[k].slice().sort((a,b)=>(eqRoom(a.eq)||'').localeCompare(eqRoom(b.eq)||'')||(a.texto||'').localeCompare(b.texto||''));const m=medOf(rs[0]);
    if(y>170){doc.addPage();y=16}
    doc.setFillColor(10,106,144);doc.rect(M,y-5,3,7,'F');
    doc.setFont('helvetica','bold');doc.setFontSize(13);doc.setTextColor(19,32,42);doc.text(`Medida ${m.n||'otra'} · ${fmt(m.w)} × ${fmt(m.h)} mm${m.l?` · letra ${fmt(m.l)} mm`:''}`,M+6,y);
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor(86,104,116);doc.text(`${rs.length} rótulo${rs.length>1?'s':''} · ${uds(rs)} unidad${uds(rs)>1?'es':''}`,W-M,y,{align:'right'});
    doc.autoTable({startY:y+3,margin:{left:M,right:M,top:14},head:[['Nº','Contenido','Uds.','Equipo','Ubicación','Dónde va / nota','Hecho']],
      body:rs.map((r,i)=>[i+1,r.texto||'',+r.cant||1,r.eq?`${eqLbl(r.eq)}\n${r.eq}`:'',r.eq?eqRoom(r.eq):'',r.nota||'','']),
      styles:{font:'helvetica',fontSize:9,cellPadding:1.8,textColor:[19,32,42],lineColor:[201,211,218],lineWidth:.2,valign:'middle'},headStyles:{fillColor:[19,32,42],textColor:255,fontSize:8.5},
      alternateRowStyles:{fillColor:[246,248,249]},
      columnStyles:{0:{cellWidth:10,halign:'right',textColor:[86,104,116]},1:{cellWidth:72,font:'courier',fontStyle:'bold',fontSize:10},2:{cellWidth:13,halign:'center',fontStyle:'bold'},3:{cellWidth:70},4:{cellWidth:48,textColor:[86,104,116]},5:{cellWidth:44},6:{cellWidth:16}},
      didDrawCell:c=>{if(c.section==='body'&&c.column.index===6){const s=4.5;doc.setDrawColor(19,32,42);doc.setLineWidth(.35);doc.rect(c.cell.x+(c.cell.width-s)/2,c.cell.y+(c.cell.height-s)/2,s,s)}},
      didDrawPage:foot});
    y=doc.lastAutoTable.finalY+12;
  }
  const blob=doc.output('blob');
  const fn=`NB806_rotulos_pendientes_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.pdf`;
  try{await S.dl.save({filename:fn,data:blob});toast('PDF listo: '+fn)}catch(e){toast('No se ha descargado el PDF.',true)}
}
/* ---------- IO list Proelsur (LI-230123-003 Rev11) ---------- */
const IOL=D.iol||[];const IOLREF={};IOL.forEach(r=>IOLREF[r[0]]=r);
const IOLST={n:['Nueva','acc'],m:['Modificada','warn'],d:['Anulada','bad']};
/* si la señal está en un único canal MCS, la prueba es la misma que la de ese canal */
const iolCk=r=>r[15].length===1?['senal',sigRef(D.sig[r[15][0]])]:['io',r[0]];
const iolState=r=>{const [k,f]=iolCk(r);const c=ckOf(k,f);return c?c.estado:''};
function iolIdx(set){return IOL.filter(r=>r[14]!=='d'&&(set==='all'||r[11]==='PROELSUR'))}
function iolStats(rows){let ok=0,f=0;rows.forEach(r=>{const e=iolState(r);if(e==='ok')ok++;else if(e==='fallo')f++});return{ok,f,n:rows.length}}
let iolSet='pr',iolQ='',iolEst='',iolOpen={};
function iolRow(r){
  const [k,f]=iolCk(r);const c=ckOf(k,f);const st=IOLST[r[14]];
  return `<div class="crow">${ckBtn(k,f)}<button class="row" data-go="iorow|${esc(r[0])}"><div class="main"><div class="ttl"><span class="sigt">${esc(r[2]||'sin SFI')}</span> <span class="pill">${esc([r[5],r[6]].filter(x=>x&&x!=='-').join(' · '))}</span>${st?' '+pill(st):''}</div><div class="meta">${esc(r[4])}</div><div class="meta">${esc(r[12]||'—')}${r[11]!=='PROELSUR'?` · ${esc(r[11])}`:''}${r[15].length?` · <span class="mono">${esc(r[15].map(i=>D.sig[i][0]+' ch '+D.sig[i][3]).join(', '))}</span>`:' · sin canal MCS'}</div>${c&&c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}</div>${chev}</button></div>`;
}
function vIol(){
  const base=iolIdx(iolSet);const q=norm(iolQ);
  let rows=base.filter(r=>!q||norm([r[0],r[2],r[3],r[4],r[5],r[6],r[11],r[12],r[13]].join(' ')).includes(q));
  if(iolEst)rows=rows.filter(r=>{const e=iolState(r);return iolEst==='pend'?!e:e===iolEst});
  const st=iolStats(base);const nPr=iolIdx('pr').length,nAll=iolIdx('all').length;
  const g={};rows.forEach(r=>{(g[r[3]||'—']=g[r[3]||'—']||[]).push(r)});
  const names=Object.keys(g).sort();const many=rows.length>400&&!q;
  return `<div class="head"><h1>IO list ${iolSet==='pr'?'Proelsur':'completa'}</h1><div class="sub">${esc(D.iolsrc||'IO list')} · ${st.n} señales · probadas ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''} · ${st.n-st.ok-st.f} sin probar</div>${statBar(st)}</div>
  <div class="chips"><button class="chipbtn ${iolSet==='pr'?'on':''}" data-iolset="pr">Proelsur · ${nPr}</button><button class="chipbtn ${iolSet==='all'?'on':''}" data-iolset="all">Toda la IO list · ${nAll}</button><span style="width:8px"></span>${[['','Todas'],['pend','Sin probar'],['ok','OK'],['fallo','Fallo']].map(([k,l])=>`<button class="chipbtn ${iolEst===k?'on':''}" data-iolest="${k}">${l}</button>`).join('')}</div>
  <input id="iolf" class="filter" placeholder="Filtrar por SFI, descripción, sistema, armario o suministrador" value="${esc(iolQ)}">
  <p class="note" style="margin:-2px 0 10px">Si la señal está en la IO list de MCS, la prueba se comparte con su canal: marcarla aquí la marca también en la tarjeta.</p>
  ${names.length?names.map(n=>{const rs=g[n];const s2=iolStats(rs);const open=!many||iolOpen[n]||q;return `<section class="card iolsys" style="margin-bottom:10px"><button class="iolh" data-iolsys="${esc(n)}" aria-expanded="${open?'true':'false'}"><span class="nm">${esc(n)}</span><span class="ct">${rs.length} · ✓ ${s2.ok}${s2.f?` · ✗ ${s2.f}`:''}</span>${statBar(s2)}</button>${open?`<div class="list">${rs.map(iolRow).join('')}</div>`:''}</section>`}).join(''):'<section class="card"><div class="empty">Ninguna señal coincide con el filtro.</div></section>'}`;
}
function vIoRow(cod){
  const r=IOLREF[cod];if(!r)return '<div class="banner bad">No encuentro esta señal en la IO list.</div>';
  const [k,f]=iolCk(r);const st=IOLST[r[14]];
  return `<div class="head"><h1 class="tag">${esc(r[2]||('COD '+r[0]))}</h1><div class="sub">${esc(r[4])} · ${esc(r[3])}</div></div>
  ${st?`<div class="banner${r[14]==='d'?' bad':r[14]==='n'?' info':''}">Señal ${st[0].toLowerCase()} en la revisión ${esc(r[1])} de la IO list.</div>`:''}
  ${k==='senal'?'<p class="note" style="margin:-4px 0 10px">Esta prueba es la misma que la del canal MCS de abajo.</p>':''}
  ${checkPanel(k,f)}
  <div class="grid two">
   <section class="card"><h2>IO list Proelsur</h2><dl class="kv"><dt>COD / Rev</dt><dd class="mono">${esc(r[0])} · rev ${esc(r[1])}</dd><dt>SFI</dt><dd class="mono">${esc(r[2]||'—')}</dd><dt>Sistema</dt><dd>${esc(r[3])}</dd><dt>Función</dt><dd>${esc(r[5]||'—')}</dd><dt>Señal</dt><dd>${esc(r[6]||'—')} · ${esc(r[7]||'')}</dd>${r[8]?`<dt>Rango</dt><dd>${esc(r[8])} ${esc(r[10]||'')}</dd>`:''}${r[9]?`<dt>Alarma</dt><dd>${esc(r[9])} ${esc(r[10]||'')}</dd>`:''}<dt>Suministrador</dt><dd>${esc(r[11]||'—')}</dd><dt>Armario</dt><dd>${esc(r[12]||'—')}</dd>${r[13]?`<dt>Notas</dt><dd>${esc(r[13])}</dd>`:''}</dl></section>
   <section class="card"><h2>Canal en la IO list de MCS · ${r[15].length}</h2>${r[15].length?sigRows(r[15]):'<div class="empty">No se ha encontrado esta señal en la IO list de MCS (2394_11_01). Se prueba aquí directamente.</div>'}</section>
  </div>${commentsBlock('io',r[0])}`;
}
/* ---------- observaciones de todo ---------- */
let obsF='all',obsQ='';
function obsTarget(kind,ref){
  if(kind==='equipo')return [`eq|${ref}`,eqName(ref),`${ref} · ${eqRoom(ref)}`,'Equipo'];
  if(kind==='cable'){const c=cableOf(ref);return [`cable|${ref}`,ref,c?`${c.sec} · ${eqName(c.a)} → ${eqName(c.b)}`:'','Cable']}
  if(kind==='io'){const r=IOLREF[ref];return [`iorow|${ref}`,r?(r[2]||'COD '+r[0]):ref,r?r[4]:'','IO list']}
  if(kind==='senal'){const i=SIGREF[ref];if(i!=null){const x=D.sig[i];return [`sig|${i}`,x[5],`${x[6]} · ${x[0]} ch ${x[3]}`,'Señal']}const j=D.sig.findIndex(x=>x[5]===ref);return j>=0?[`sig|${j}`,ref,D.sig[j][6],'Señal']:['',ref,'','Señal']}
  const TG={tanque:'tank',tarjeta:'mod',armario:'cab',cuadro:'panel',sala:'room',cubierta:'deck',sistema:'sys'};
  const NM={tanque:'Tanque',tarjeta:'Tarjeta',armario:'Armario',cuadro:'Cuadro',sala:'Sala',cubierta:'Cubierta',sistema:'Sistema',grupo:'Grupo',instr:'Instrumento'};
  if(TG[kind])return [`${TG[kind]}|${ref}`,kind==='cubierta'?(D.decks[ref]||ref):ref,'',NM[kind]];
  if(kind==='grupo')return [ref.startsWith('inst|')?`instg|${ref.slice(5)}`:`sysg|${ref}`,ref.replace(/^inst\|/,'').replace('|',' · '),'','Grupo'];
  if(kind==='instr'){const i=INST.findIndex(r=>instKey(r)===ref);return [i>=0?`ins|${i}`:'',ref,i>=0?INST[i][5]:'','Instrumento']}
  return ['',ref,'',kind];
}
function obsItems(){
  const it=[];
  for(const c of Object.values(S.checks))if((c.obs||'').trim())it.push({src:'prueba',kind:c.kind,ref:c.ref,txt:c.obs,est:c.estado,by:c.by,at:c.at,pend:c._pend});
  for(const c of S.coments)if((c.text||'').trim())it.push({src:'nota',kind:c.t==='senal'?'senal':c.t,ref:c.id,txt:c.text,by:c.by,at:c.at,pend:c._pend});
  for(const r of S.rotulos)if((r.nota||'').trim()&&r.estado!=='colocado')it.push({src:'rotulo',kind:'rotulo',ref:r._id,txt:`${r.texto} — ${r.nota}`,by:r.by,at:r.at,pend:r._pend,eq:r.eq});
  return it.sort((a,b)=>(b.at||'').localeCompare(a.at||''));
}
function vObs(){
  const all=obsItems();const q=norm(obsQ);
  const F={all:()=>true,fallo:x=>x.src==='prueba'&&x.est==='fallo',prueba:x=>x.src==='prueba',nota:x=>x.src==='nota',rotulo:x=>x.src==='rotulo'};
  const cnt=k=>all.filter(F[k]).length;
  const rows=all.filter(F[obsF]).map(x=>{const t=x.src==='rotulo'?[x.eq?`eq|${x.eq}`:'rotulos|',x.eq?eqName(x.eq):'Rótulo','','Rótulo']:obsTarget(x.kind,x.ref);return Object.assign(x,{g:t[0],ti:t[1],sub:t[2],ty:t[3]})}).filter(x=>!q||norm([x.ti,x.sub,x.txt,x.ty,who(x.by)].join(' ')).includes(q));
  return `<div class="head"><h1>Observaciones</h1><div class="sub">Todo lo anotado en pruebas, equipos, cables, señales y demás fichas · ${all.length} en total</div></div>
  <div class="chips">${[['all','Todas'],['fallo','Fallos'],['prueba','De pruebas'],['nota','Comentarios'],['rotulo','Notas de rótulos']].map(([k,l])=>`<button class="chipbtn ${obsF===k?'on':''}" data-obsf="${k}">${l} · ${cnt(k)}</button>`).join('')}</div>
  <input id="obsq" class="filter" placeholder="Buscar en las observaciones, equipo, cable o autor" value="${esc(obsQ)}">
  <section class="card">${rows.length?`<div class="list">${rows.map(x=>`<button class="row obsrow" ${x.g?`data-go="${esc(x.g)}"`:''}><div class="main"><div class="ttl"><span class="pill">${esc(x.ty)}</span> ${x.src==='prueba'?pill(x.est==='ok'?['Probado OK','ok']:['Fallo','bad']):x.src==='nota'?pill(['Comentario','acc']):pill(['Rótulo pendiente','warn'])} <span class="${/Cable|Señal|IO list/.test(x.ty)?'mono':''}">${esc(x.ti)}</span></div>${x.sub?`<div class="meta">${esc(x.sub)}</div>`:''}<div class="otx">${esc(x.txt)}</div><div class="meta">${esc(who(x.by))} · ${when(x.at)}${x.pend?' · <b>pendiente de subir</b>':''}</div></div>${x.g?chev:''}</button>`).join('')}</div>`:`<div class="empty">${all.length?'Nada coincide con el filtro.':'Todavía no hay observaciones. Se añaden en la ficha de cualquier prueba (campo Observación) o con «Añadir comentario».'}</div>`}</section>`;
}
function vEquipos(){
  const T=(f,d='')=>{try{return f()}catch(e){return d}};
  const ps=Object.keys(D.pan);const nc=ps.reduce((s,t)=>s+(D.cir[t]||[]).length,0);
  const all=allInst();const ist=instStats(all);const ek=instEqKeys(all);
  const sigAll=[];D.sig.forEach((s,i)=>{if(!isSpare(s))sigAll.push(i)});
  const nObs=T(()=>obsItems().length,0),nRot=rotPend().length;
  const nCh=Object.keys(S.bajas).length+Object.keys(S.altas).length+S.coments.length+Object.keys(S.venas).length+Object.keys(S.ubic).length;
  const dst=CAT?docStatus():null;const pr=T(()=>iolStats(iolIdx('pr')),null);
  const tiles=[
   ['decks|','decks','Cubiertas',`${Object.keys(roomsByDeck).length} cubiertas · ${Object.keys(D.rooms).length} salas`],
   ['tanks|','tank','Tanques y pocetes',`${TK.tanks.length} tanques · ${T(()=>pocKeys().length,0)} pocetes`,T(()=>statBar(eqStats(pocKeys())))],
   ['panels|','panels','Cuadros',`${ps.length} cuadros · ${nc} circuitos`],
   ['entre||','link','Cables entre equipos','Todos los cables entre dos equipos'],
   ['inst|','inst','Instrumentación',`${INST.length} instrumentos · ${ist.diff+ist.none} a revisar`,statBar(eqStats(ek))],
   ['ias|','ias','IAS · tarjetas',`${Object.keys(modsByCab).length} ubicaciones · ${D.sig.length} canales`,statBar(sigStats(sigAll))],
   ['iol|','list','IO list Rev11',pr?`Proelsur ${pr.n} · ✓ ${pr.ok}${pr.f?` · ✗ ${pr.f}`:''}`:'Señales por sistema',pr?statBar(pr):''],
   ['tests|','tests','Pruebas','Avance por sistema y tipo'],
   ['docs|','docs','Documentación',CAT?`${dst.tot} documentos · ${dst.have} en el móvil`:'Importa la carpeta MASTER'],
   ['obs|','obs','Notas',`${nObs} observaciones`],
   ['rotulos|','rotulos','Rótulos',nRot?`${nRot} pendientes`:'Sin pendientes',null,nRot],
   ['changes|','changes','Cambios',nCh?`${nCh} registros`:'Sin cambios',null,0]];
  const rec=[...RDOCS.filter(id=>CATDOC[id]).slice(0,3).map(id=>({g:`doc|${id}`,k:'PDF',t:CATDOC[id].titulo,pdf:id})),...RECENT.slice(0,5).map(r=>({g:r.g,k:r.k,t:r.t}))].slice(0,6);
  return `<div class="head"><h1>Inicio</h1><div class="sub">Cable list, IAS, pruebas y documentación del barco, sin necesidad de red.</div></div>
  ${rec.length?`<div class="hrec">${rec.map(r=>`<button class="hrecb" ${r.pdf&&dHave(r.pdf)?`data-dopen="${r.pdf}"`:`data-go="${esc(r.g)}"`}><span class="k">${esc(r.k)}</span><span class="t">${esc(r.t)}</span></button>`).join('')}</div>`:''}
  <div class="hub">${tiles.map(([g,ic,nm,ct,bar,badge])=>`<button class="htile" data-go="${g}"><span class="hico">${ico(ic)}${badge?`<span class="hbadge">${badge}</span>`:''}</span><span class="hnm">${nm}</span><span class="hct">${ct}</span>${bar?`<span class="hbar">${bar}</span>`:''}</button>`).join('')}</div>`;
}
let instFilter='';
function vInst(){
  const all=allInst();const ist=instStats(all);const ek=instEqKeys(all);const et=eqStats(ek);
  const g={};all.forEach(i=>{(g[INST[i][4]]=g[INST[i][4]]||[]).push(i)});
  const names=Object.keys(g).sort((a,b)=>g[b].length-g[a].length||a.localeCompare(b));
  const xo=instOnlyDb();
  return `<div class="head"><h1>Instrumentación</h1><div class="sub">${esc(D.instsrc||'Lista de instrumentación')} · ${INST.length} instrumentos · probados ✓ ${et.ok}${et.f?` · ✗ ${et.f}`:''} de ${et.n}</div>${statBar(et)}</div>
  <div class="kpis">
   <div class="kpi ok"><div class="v">${ist.ok}</div><div class="l">En la base con el mismo tag</div></div>
   <div class="kpi"><div class="v" style="color:var(--warn)">${ist.diff}</div><div class="l">En la base con otro tag</div></div>
   <div class="kpi bad"><div class="v">${ist.none}</div><div class="l">No están en la base</div></div>
   <div class="kpi"><div class="v">${xo.length}</div><div class="l">Instrumentos de la base que no están en la lista</div></div>
  </div>
  <div class="tiles">
   <button class="tile" data-go="instg|__rev" style="border-bottom-color:var(--warn)"><div><div class="lvl">COTEJO</div><div class="nm">A revisar</div></div><div class="ct">${ist.diff+ist.none} de la lista con tag distinto o sin equipo</div></button>
   <button class="tile" data-go="instg|__x" style="border-bottom-color:var(--warn)"><div><div class="lvl">COTEJO</div><div class="nm">Solo en la base</div></div><div class="ct">${xo.length} equipos 054 sin fila en la lista</div></button>
   ${names.map(n=>{const rs=g[n];const s=instStats(rs);const t=eqStats(instEqKeys(rs));return `<button class="tile" data-go="instg|${esc(n)}"><div><div class="lvl">${rs.length} instrumentos${s.diff+s.none?` · ${s.diff+s.none} a revisar`:''}</div><div class="nm">${esc(capT(n))}</div></div><div><div class="ct">✓ ${t.ok}${t.f?` · ✗ ${t.f}`:''} de ${t.n}</div>${statBar(t)}</div></button>`}).join('')}
  </div>`;
}
function vInstG(id){
  if(id==='__x'){const ks=instOnlyDb();const st=eqStats(ks);
    return `<div class="head"><h1>Solo en la base</h1><div class="sub">Equipos de instrumentación (054) que están en la base pero no en la lista de instrumentación · ${ks.length} · probados ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''}</div>${statBar(st)}</div>
    <section class="card"><div class="list">${ks.map(k=>{const e=D.eq[k];return `<div class="crow">${ckBtn('equipo',k)}<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(e.n)}</div><div class="meta"><span class="mono">${k}</span>${e.o?` · <span class="mono">${esc(e.o)}</span>`:' · <span class="warnt">sin tag</span>'} · ${esc(eqRoom(k))}</div></div>${chev}</button></div>`}).join('')}</div></section>${commentsBlock('grupo','inst|__x')}`}
  const rows=allInst().filter(i=>id==='__rev'?instState(INST[i])!=='ok':INST[i][4]===id);
  const f=norm(instFilter);const shown=rows.filter(i=>{const r=INST[i];return !f||norm([r[3],r[5],r[6],r[7],r[9],r[10],r[11],r[12],r[13],r[15]].join(' ')).includes(f)});
  const st=eqStats(instEqKeys(rows));const s=instStats(rows);
  return `<div class="head"><h1>${id==='__rev'?'A revisar':esc(capT(id))}</h1><div class="sub">${rows.length} instrumentos · ${s.ok} coinciden con la base${s.diff?` · ${s.diff} con otro tag`:''}${s.none?` · ${s.none} sin equipo`:''} · probados ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''}</div>${statBar(st)}</div>
  <section class="card"><input id="instf" class="filter" placeholder="Filtrar por tag, descripción, tipo o fabricante" value="${esc(instFilter)}">${shown.length?`<div class="list">${shown.map(instRow).join('')}</div>`:'<div class="empty">Ningún instrumento coincide con el filtro.</div>'}</section>${commentsBlock('grupo','inst|'+id)}`;
}
function vIns(id){
  const i=+id;const r=INST[i];if(!r)return '<div class="banner bad">No encuentro este instrumento en la lista.</div>';
  const k=r[13];const e=k?D.eq[k]:null;const st=instState(r);const sig=instSigs(i);
  return `<div class="head"><h1 class="tag">${esc(r[3])}</h1><div class="sub">${esc(r[5])} · <button class="lnk" style="font-family:inherit" data-go="instg|${esc(r[4])}">${esc(capT(r[4]))}</button></div></div>
  ${st==='diff'?`<div class="banner">El tag de la lista (<span class="mono">${esc(r[3])}</span>) no coincide con el de la base (<span class="mono">${esc(r[15]||'sin tag')}</span>). Asociado por descripción.</div>`:st==='none'?'<div class="banner bad">Este instrumento no está en la base de datos.</div>':''}
  ${k?checkPanel('equipo',k):''}
  <div class="grid two">
   <section class="card"><h2>Lista de instrumentación</h2><dl class="kv"><dt>Nº</dt><dd>${esc(r[0])} · rev ${esc(r[1])}</dd><dt>Plano</dt><dd class="mono">${esc(r[2])}</dd><dt>Sistema</dt><dd>${esc(capT(r[4]))}</dd><dt>Tipo</dt><dd>${esc(r[6])} · ${esc(r[7])}${r[8]?` · ${esc(r[8])}`:''}</dd><dt>Fabricante</dt><dd>${esc(r[9]||'—')}</dd><dt>Referencia</dt><dd>${esc(r[10]||'—')}</dd><dt>Señal a</dt><dd>${esc(r[11]||'—')}</dd>${r[12]?`<dt>Comentarios</dt><dd>${esc(r[12])}</dd>`:''}</dl></section>
   <section class="card"><h2>En la base</h2>${e?`<div class="list"><button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(e.n)}</div><div class="meta"><span class="mono">${k}</span>${e.o?` · <span class="mono">${esc(e.o)}</span>`:''} · ${esc(eqRoom(k))}</div></div>${chev}</button></div>`:'<div class="empty">Sin equipo asociado en la base.</div>'}</section>
   <section class="card full"><h2>Señales IAS · ${sig.length}</h2>${sigRows(sig)}</section>
  </div>${commentsBlock('instr',instKey(r))}`;
}
/* ---------- venas por borna ---------- */
const TSH={'Wire A':'A','Wire B':'B','Wire C':'C','Cont(A)':'A','Cont(B)':'B'};
function termsOf(s){const out=[];const re=/(\d+)\s+(Wire [A-C]|Cont\([AB]\)|NC|NO|Com)/g;let m;while((m=re.exec(s[4])))out.push({b:m[1],n:m[2],sh:TSH[m[2]]||m[2]});return out.length?out:[{b:'0',n:'Venas',sh:'Venas'}]}
const vOf=(v,t)=>v&&v.b?(v.b[t.b]||''):'';
function saveVenas(i){
  const s=D.sig[i];const id=safeId(s[0]+'_'+s[3]);const prev=S.venas[id]||{};
  const b=Object.assign({},prev.b||{});
  main.querySelectorAll('input.vn').forEach(x=>{const [ii,bn]=x.dataset.vn.split('|');if(+ii!==i)return;const val=x.value.trim();if(val)b[bn]=val;else delete b[bn]});
  const nota=prev.nota||(!prev.b&&prev.venas)||'';
  const txt=termsOf(s).filter(t=>b[t.b]).map(t=>`${t.sh}=${b[t.b]}`).join(' · ');
  if(!Object.keys(b).length&&!nota){if(S.venas[id])dbDel('venas',id,'Venas borradas · '+s[5]);return}
  if(JSON.stringify(b)===JSON.stringify(prev.b||{})&&prev.b)return;
  dbSet('venas',id,{mod:s[0],ch:s[3],tag:s[5],cable:s[8].join(', '),b,nota,venas:[txt,nota].filter(Boolean).join(' · '),by:S.me,at:nowIso()},'Venas guardadas · '+s[5]);
}
function commentsBlock(type,id){
  const list=S.coments.filter(c=>c.t===type&&c.id===id);
  return `<section class="card" style="margin-top:16px"><h2>Comentarios · ${list.length}</h2>
  ${list.map(c=>`<div class="cmt"><div class="w">${esc(who(c.by))} · ${when(c.at)}${c.by&&c.by===S.me?` · <button class="lnk" style="font-family:inherit;font-size:12px" data-delc="${esc(c._id)}">Borrar</button>`:''}</div><div class="x">${esc(c.text)}</div></div>`).join('')||'<div class="empty">Sin comentarios.</div>'}
  ${canNote()?`<div class="field" style="margin-top:10px"><label for="newc">Nuevo comentario</label><textarea id="newc" rows="2" placeholder="Escribe una nota para el equipo"></textarea></div><div class="actions" style="margin-top:8px"><button class="btn pri" id="addc" data-ct="${type}" data-cid="${esc(id)}">Añadir comentario</button></div>`:roNote()}</section>`;
}
const SIGREF={};D.sig.forEach((s,i)=>SIGREF[sigRef(s)]=i);
function ckRow(c){
  if(c.kind==='equipo'){const e=D.eq[c.ref]||{};return `<div class="crow">${ckBtn('equipo',c.ref)}<button class="row" data-go="eq|${esc(c.ref)}"><div class="main"><div class="ttl">${esc(e.n||c.ref)}</div><div class="meta">${esc(eqRoom(c.ref))}</div>${c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}<div class="meta">${esc(who(c.by))} · ${when(c.at)}${c._pend?' · pendiente de subir':''}</div></div>${chev}</button></div>`}
  const isC=c.kind==='cable';const isI=c.kind==='io';const i=isC||isI?-1:SIGREF[c.ref];const s=i>=0?D.sig[i]:null;
  const g=isC?`cable|${c.ref}`:isI?`iorow|${c.ref}`:(i>=0?`sig|${i}`:'');
  const title=isC?c.ref:(s?s[5]:c.tag||c.ref);const sub=isC?(()=>{const cc=cableOf(c.ref);return cc?`${cc.sec} · ${eqName(cc.a)} → ${eqName(cc.b)}`:'Cable'})():(s?`${s[6]} · ${s[0]} ch ${s[3]}`:'');
  return `<div class="crow">${ckBtn(c.kind,c.ref)}<button class="row" ${g?`data-go="${esc(g)}"`:''}><div class="main"><div class="ttl"><span class="${isC?'mono':'sigt'}">${esc(title)}</span></div><div class="meta">${esc(sub)}</div>${c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}<div class="meta">${esc(who(c.by))} · ${when(c.at)}${c._pend?' · pendiente de subir':''}</div></div>${chev}</button></div>`;
}
function vTests(){
  const all=[];D.sig.forEach((s,i)=>{if(!isSpare(s))all.push(i)});
  const st=sigStats(all);
  const cks=Object.values(S.checks);
  const cab=cks.filter(c=>c.kind==='cable');const cabOk=cab.filter(c=>c.estado==='ok').length;
  const byAt=(a,b)=>(b.at||'').localeCompare(a.at||'');
  const fallos=cks.filter(c=>c.estado==='fallo').sort(byAt);
  const recent=cks.slice().sort(byAt).slice(0,30);
  const cabs=Object.keys(modsByCab).sort();
  return `<div class="head"><h1>Pruebas</h1><div class="sub">Señales IAS probadas y cables comprobados. Marca el check en cualquier lista o en la ficha.</div></div>
  <div class="kpis">
   <div class="kpi ok"><div class="v">${st.ok}</div><div class="l">Señales OK</div></div>
   <div class="kpi bad"><div class="v">${st.f}</div><div class="l">Señales con fallo</div></div>
   <div class="kpi"><div class="v">${st.n-st.ok-st.f}</div><div class="l">Señales sin probar · de ${st.n}</div>${statBar(st)}</div>
   <div class="kpi ok"><div class="v">${cabOk}</div><div class="l">Cables OK</div></div>
   <div class="kpi bad"><div class="v">${cab.length-cabOk}</div><div class="l">Cables con fallo</div></div>
  </div>
  ${QUEUE.length?`<div class="banner">${QUEUE.length} cambios guardados en este móvil, pendientes de subir. Se suben solos al recuperar cobertura; no cierres la app hasta ver «Sincronizado».</div>`:''}
  <h2>Sistemas</h2>
  <div class="tiles" style="margin-bottom:16px"><button class="tile" data-go="tanks|"><div><div class="lvl">MÍMICO</div><div class="nm">Tanques y pocetes</div></div><div><div class="ct">${TK.tanks.length} tanques · ${pocKeys().length} pocetes</div>${statBar(eqStats(pocKeys()))}</div></button>${SYSTEMS.map(sy=>{const ks=Object.values(sysGroups(sy.id)).flat();const t=eqStats(ks);return `<button class="tile" data-go="sys|${sy.id}"><div><div class="lvl">SIST. ${sy.id}</div><div class="nm">${esc(sy.name)}</div></div><div><div class="ct">${ks.length} equipos · ✓ ${t.ok}${t.f?` · ✗ ${t.f}`:''}</div>${statBar(t)}</div></button>`}).join('')}</div>
  <h2>Por armario</h2>
  <div class="tiles" style="margin-bottom:16px">${cabs.map(c=>{const idx=Object.keys(modsByCab[c]).flatMap(m=>sigByMod[m]);const t=sigStats(idx);return `<button class="tile" data-go="cab|${esc(c)}"><div><div class="nm">${esc(c.replace(/^CABINET\s*/i,'Armario '))}</div></div><div><div class="ct">✓ ${t.ok} · ✗ ${t.f} · ${t.n-t.ok-t.f} sin probar</div>${statBar(t)}</div></button>`}).join('')}</div>
  <div class="grid two">
   <section class="card"><h2>Fallos abiertos · ${fallos.length}</h2>${fallos.length?`<div class="list">${fallos.map(ckRow).join('')}</div>`:'<div class="empty">Ningún fallo registrado.</div>'}</section>
   <section class="card"><h2>Últimas pruebas</h2>${recent.length?`<div class="list">${recent.map(ckRow).join('')}</div>`:'<div class="empty">Todavía no hay pruebas. Toca el cuadro de check junto a una señal o un cable para marcarlo OK.</div>'}</section>
  </div>`;
}
/* ---------- sistemas (pruebas por equipo) ---------- */
const FD_TYPES=[[/call point/i,'Pulsador'],[/zener/i,'Barrera Zener'],[/timer/i,'Temporizador'],[/repeater/i,'Panel repetidor'],[/siren/i,'Sirena'],[/sounder/i,'Avisador acústico'],[/gas det/i,'Detector de gas'],[/box/i,'Caja de conexión'],[/detector/i,'Detector'],[/battery/i,'Baterías'],[/control panel/i,'Central']];
const PL={'Pulsador':'pulsadores','Barrera Zener':'barreras Zener','Temporizador':'temporizadores','Panel repetidor':'paneles repetidores','Sirena':'sirenas','Avisador acústico':'avisadores acústicos','Detector de gas':'detectores de gas','Caja de conexión':'cajas de conexión','Detector':'detectores','Baterías':'baterías','Central':'centrales','Equipo':'equipos'};
const nTy=(n,t)=>n+' '+(n===1?t.toLowerCase():(PL[t]||t.toLowerCase()));
const nEq=n=>n===1?'1 equipo':n+' equipos';
const fdType=n=>{for(const [r,l] of FD_TYPES) if(r.test(n)) return l; return 'Equipo'};
const fdAddr=k=>{const m=(D.eq[k]||{n:''}).n.match(/-\s*([A-Z]*\d[\w.]*)\s*$/);return m?m[1]:k.split('-')[2]};
function fdGroup(k){const n=D.eq[k].n;let m;
  if((m=n.match(/loop\s*(\d+)/i)))return 'Loop '+m[1];
  if((m=n.match(/bell line\s*#?\s*(\d+)/i)))return 'Línea de sirenas '+m[1];
  if(k.startsWith('005-004-'))return 'Detección de gases';
  return 'Central y baterías';}
/* ---------- tanques y pocetes (plano 806-822-100-3A-01 Tank Sounding System) ---------- */
const TK=JSON.parse(document.getElementById('tkdata').textContent);
const TKMAP={};TK.tanks.forEach(t=>TKMAP[t.id]=t);
const LVS=[['db','Doble fondo','Bajo tank top'],['tt','Tank top','Bajo platform deck'],['pd','Platform deck','Bajo main deck'],['md','Main deck','Bajo weather deck']];
const LVN=Object.fromEntries(LVS.map(l=>[l[0],l[1]]));
const TYN={wb:'Lastre',fw:'Agua dulce',fuel:'Combustible',lo:'Aceite',bilge:'Sentinas / lodos / drenajes',urea:'Urea',void:'Vacío / cofferdam',other:'Otros'};
const sideOf=t=>t<-0.15?'babor':t>0.15?'estribor':'crujía';
const sideAb=t=>t<-0.15?'BB':t>0.15?'EB':'CL';
const frTxt=f=>String(f).replace('.',',');
const pocKeys=()=>Object.keys(TK.poc).filter(k=>D.eq[k]);
const pocLabel=k=>{const p=TK.poc[k];return `${LVN[p[0]]} · cuad. ${frTxt(p[1])} ${sideAb(p[2])}`};
const tkRe=id=>new RegExp('(^|[^A-Z0-9])'+id+'([^0-9]|$)','i');
function tankEqs(id){const re=tkRe(id);return Object.keys(D.eq).filter(k=>D.eq[k].t!=='ELIMINAR'&&re.test(D.eq[k].n+' '+D.eq[k].o)).sort()}
function tankSigs(id){const re=tkRe(id);const s=new Set();D.sig.forEach((x,i)=>{if(!isSpare(x)&&re.test(x[5]+' '+x[6]))s.add(i)});tankEqs(id).forEach(k=>(sigByEq[k]||[]).forEach(i=>s.add(i)));return [...s].sort((a,b)=>D.sig[a][5].localeCompare(D.sig[b][5]))}
const tankPocs=id=>pocKeys().filter(k=>TK.poc[k][3]===id);
function tankSpan(t){const rs=t.r;const f0=Math.min(...rs.map(r=>r[1])),f1=Math.max(...rs.map(r=>r[2]));const tm=rs.reduce((s,r)=>s+(r[3]+r[4])/2,0)/rs.length;const lv=[...new Set(rs.map(r=>r[0]))];return{f0,f1,tm,lv}}
/* SVG del mímico: x = cuaderna, y = manga (BB arriba, EB abajo) */
const SX=f=>(f+8)*12, SY=t=>112+t*90, SW=(97+8)*12;
const HB=[[-7.5,.42],[-5,.6],[-2,.8],[2,.93],[6,1],[66,1],[70,.97],[75,.88],[80,.74],[85,.55],[90,.32],[94,.12],[96.5,0]];
function hb(f){for(let i=1;i<HB.length;i++){const [a,va]=HB[i-1],[b,vb]=HB[i];if(f<=b)return va+(vb-va)*(f-a)/(b-a)}return 0}
function hullPath(){const up=[],dn=[];for(let f=-7.5;f<=96.5;f+=0.5){const h=hb(f);up.push(`${SX(f).toFixed(1)},${SY(-h).toFixed(1)}`);dn.unshift(`${SX(f).toFixed(1)},${SY(h).toFixed(1)}`)}return 'M'+up.join(' L')+' L'+dn.join(' L')+' Z'}
const HULL=hullPath();
/* desplaza la etiqueta del tanque si un pocete o una cabeza de sonda cae encima */
function freeOff(obs,cx,cy,bw,bh,vert,boxH){
  const hit=dy=>obs.some(([ox,oy])=>Math.abs(ox-cx)<bw/2+5&&Math.abs(oy-(cy+dy))<bh/2+5);
  if(!hit(0))return 0;
  const step=bh/2+8;
  for(const k of [1,2]){for(const sg of [-1,1]){const dy=sg*step*k;if(Math.abs(dy)<=boxH/2+6&&!hit(dy))return dy}}
  for(const sg of [-1,1]){if(!hit(sg*step))return sg*step}
  return -step;
}
function mimicSvg(lv,hl){
  const OBS=[];TK.heads.forEach(h=>{if(h[1]===lv)OBS.push([SX(h[2]),SY(h[3])])});pocKeys().forEach(k=>{const p=TK.poc[k];if(p[0]===lv)OBS.push([SX(p[1]),SY(p[2])])});
  let s=`<svg class="mim" viewBox="0 0 ${SW} 236" role="img" aria-label="Planta ${esc(LVN[lv])}"><path class="hull" d="${HULL}"/><line class="cl" x1="${SX(-7.5)}" y1="${SY(0)}" x2="${SX(96.5)}" y2="${SY(0)}"/>`;
  for(let f=-5;f<=95;f+=5){s+=`<line class="tick" x1="${SX(f)}" y1="${SY(0)-4}" x2="${SX(f)}" y2="${SY(0)+4}"/><text class="fr" x="${SX(f)}" y="228">${f}</text>`}
  s+=`<text class="ax" x="${SX(-7)}" y="14">BABOR</text><text class="ax" x="${SX(-7)}" y="${SY(1)+14}">ESTRIBOR</text><text class="ax" x="${SX(96)}" y="14" text-anchor="end">PROA →</text>`;
  for(const t of TK.tanks){for(const r of t.r){ if(r[0]!==lv)continue;
    const x=SX(r[1]),w=SX(r[2])-x,y=SY(r[3]),h=SY(r[4])-y;const on=hl===t.id;
    s+=`<g class="tk ty-${t.ty}${on?' hl':''}" data-go="tank|${t.id}" data-x="${x}"><title>${esc(t.id+' · '+t.n)}</title><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2"/>`;
    const cx=x+w/2,cy=y+h/2;
    const lw=t.id.length*6.2+4,lh=11;
    if(w>=30){const dy=freeOff(OBS,cx,cy,lw,lh,false,h);s+=`<text x="${cx}" y="${(cy+dy+3.5).toFixed(1)}">${t.id}</text>`}
    else if(h>=34){const dy=freeOff(OBS,cx,cy,lh,lw,true,h);s+=`<text x="${cx}" y="${(cy+dy).toFixed(1)}" transform="rotate(-90 ${cx} ${(cy+dy).toFixed(1)})" dy="3.5">${t.id}</text>`}
    s+=`</g>` }}
  for(const h of TK.heads){ if(h[1]!==lv)continue; const tid=TK.tankof[h[0]];const x=SX(h[2]),y=SY(h[3]);
    s+=`<g class="hd hd-${h[4]}" ${tid?`data-go="tank|${tid}"`:''}><title>${esc((h[4]==='m'?'Cabeza de sonda manual ':h[4]==='l'?'Indicador de nivel local ':'Medida de calado ')+h[0])}</title>${h[4]==='d'?`<rect x="${x-3}" y="${y-3}" width="6" height="6"/>`:`<circle cx="${x}" cy="${y}" r="3.6"/><line x1="${x-3.2}" y1="${y+3.2}" x2="${x+3.2}" y2="${y-3.2}"/>`}</g>`}
  for(const k of pocKeys()){const p=TK.poc[k];if(p[0]!==lv)continue;const c=ckOf('equipo',k);const st=c?c.estado:'none';const x=SX(p[1]),y=SY(p[2]);const on=hl===k;
    s+=`<g class="pc pc-${st}${on?' hl':''}" data-go="eq|${k}" data-x="${x}">${on?`<circle class="ring" cx="${x}" cy="${y}" r="10"/>`:''}<title>${esc(D.eq[k].n+(c?' · '+(c.estado==='ok'?'probado OK':'fallo'):' · sin probar'))}</title><path d="M${x} ${y-5} L${x+5} ${y} L${x} ${y+5} L${x-5} ${y} Z"/></g>`}
  return s+'</svg>';
}
let mimLv='db';
function vTanks(hl){
  if(hl){const t=TKMAP[hl];const p=TK.poc[hl];if(t)mimLv=t.r[0][0];else if(p)mimLv=p[0]}
  const pk=pocKeys();const all=eqStats(pk);
  const lvP=pk.filter(k=>TK.poc[k][0]===mimLv).sort((a,b)=>TK.poc[a][1]-TK.poc[b][1]);
  const lvT=TK.tanks.filter(t=>t.r.some(r=>r[0]===mimLv)).sort((a,b)=>tankSpan(a).f0-tankSpan(b).f0);
  const st=eqStats(lvP);
  return `<div class="head"><h1>Tanques y pocetes</h1><div class="sub">Mímico según plano 806-822-100-3A-01 Tank Sounding System · ${TK.tanks.length} tanques · ${pk.length} alarmas de sentina · probadas ✓ ${all.ok}${all.f?` · ✗ ${all.f}`:''} de ${all.n}</div>${statBar(all)}</div>
  <div class="seg lvseg" role="group" aria-label="Nivel">${LVS.map(([id,n,sub])=>{const c=pk.filter(k=>TK.poc[k][0]===id).length;return `<button class="${mimLv===id?'on':''}" data-lv="${id}"><b>${n}</b><span>${sub}${c?` · ${c} pocetes`:''}</span></button>`}).join('')}</div>
  <div class="zones">${[['Popa',-8],['Cámara de máquinas',-2],['Bodega',20],['Proa',66]].map(([n,f])=>`<button class="chipbtn" data-zone="${f}">${n}</button>`).join('')}</div>
  <div class="mimwrap" id="mimwrap" data-hl="${esc(hl||'')}">${mimicSvg(mimLv,hl)}</div>
  <div class="legend"><span><i class="lg pc-none"></i>Pocete sin probar</span><span><i class="lg pc-ok"></i>Probado OK</span><span><i class="lg pc-fallo"></i>Fallo</span><span><i class="lg hd"></i>Cabeza de sonda manual</span>${Object.entries(TYN).map(([k,n])=>`<span><i class="lg tk ty-${k}"></i>${n}</span>`).join('')}</div>
  <p class="note">Posiciones aproximadas tomadas del plano; desliza el mímico para recorrer el buque. Toca un tanque o un pocete para abrir su ficha.</p>
  <div class="grid two" style="margin-top:12px">
   <section class="card"><h2>Pocetes en ${esc(LVN[mimLv])} · ${lvP.length}${lvP.length?` · ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''}`:''}</h2>${lvP.length?`<div class="list">${lvP.map(k=>{const p=TK.poc[k];const c=ckOf('equipo',k);return `<div class="crow">${ckBtn('equipo',k)}<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(D.eq[k].n.replace(/^Bilge alarm\s*/i,''))}</div><div class="meta">Cuad. ${frTxt(p[1])} · ${sideOf(p[2])}${p[3]?` · dentro de ${p[3]}`:''} · <span class="mono">${esc(D.eq[k].o)}</span></div>${TK.disc[k]?'<div class="meta warnt">Revisar tag: no coincide con la IO list</div>':''}${c&&c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}</div>${chev}</button></div>`}).join('')}</div>`:'<div class="empty">No hay alarmas de sentina en este nivel.</div>'}</section>
   <section class="card"><h2>Tanques en ${esc(LVN[mimLv])} · ${lvT.length}</h2><div class="list">${lvT.map(t=>{const sp=tankSpan(t);const np=tankPocs(t.id).length;return `<button class="row" data-go="tank|${t.id}"><div class="main"><div class="ttl"><span class="mono">${t.id}</span> ${esc(t.n)}</div><div class="meta">Cuad. ${frTxt(sp.f0)}–${frTxt(sp.f1)} · ${sideOf(sp.tm)} · ${t.snd.length?esc([...new Set(t.snd.map(x=>x[1].replace(/ con válvula autocierre/,'')))].join(' + ')):'sin sonda'}${np?` · ${np} pocete`:''}</div></div><div class="end"><i class="lg tk ty-${t.ty}"></i>${chev}</div></button>`}).join('')}</div></section>
  </div>`;
}
function figs(base,cap1,cap2){return `<div class="figs"><figure><a href="img/${base}_p.webp" target="_blank" rel="noopener"><img loading="lazy" src="img/${base}_p.webp" alt="${esc(cap1)}"></a><figcaption>${esc(cap1)}</figcaption></figure><figure><a href="img/${base}_s.webp" target="_blank" rel="noopener"><img loading="lazy" src="img/${base}_s.webp" alt="${esc(cap2)}"></a><figcaption>${esc(cap2)}</figcaption></figure></div>`}
const VIEWN={db:'Below tanktop',tt:'Below platform deck',pd:'Below main deck',md:'Below weather deck'};
function vTank(id){
  const t=TKMAP[id];if(!t)return `<div class="banner bad">No encuentro el tanque ${esc(id)} en el plano.</div>`;
  const sp=tankSpan(t);const pocs=tankPocs(id);const eqs=tankEqs(id).filter(k=>!pocs.includes(k));const sigs=tankSigs(id);
  const side=sp.tm<=0?'babor':'estribor';
  return `<div class="head"><h1><span class="mono">${t.id}</span> ${esc(t.n)}</h1><div class="sub">${esc(TYN[t.ty])} · ${sp.lv.map(l=>LVN[l]).join(' y ')} · cuadernas ${frTxt(sp.f0)}–${frTxt(sp.f1)} · ${sideOf(sp.tm)}</div></div>
  <div class="actions" style="margin-bottom:14px"><button class="btn pri" data-go="tanks|${t.id}">Ver en el mímico</button></div>
  ${pocs.length?`<section class="card" style="margin-bottom:16px"><h2>Pocete de sentina en este tanque</h2><div class="list">${pocs.map(k=>`<div class="crow">${ckBtn('equipo',k)}<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(D.eq[k].n)}</div><div class="meta">${esc(pocLabel(k))} · <span class="mono">${esc(D.eq[k].o)}</span></div>${TK.disc[k]?`<div class="meta warnt">${esc(TK.disc[k])}</div>`:''}</div>${chev}</button></div>`).join('')}</div></section>`:''}
  <section class="card"><h2>Situación en el plano</h2>${figs('tk_'+t.id,`Planta «${VIEWN[t.r[0][0]]}» · cuad. ${frTxt(sp.f0)}–${frTxt(sp.f1)}`,`Perfil ${side} · cuad. ${frTxt(sp.f0)}–${frTxt(sp.f1)}`)}<p class="note">Toca una imagen para verla a tamaño completo.</p></section>
  <section class="card" style="margin-top:16px"><h2>Sondas e indicadores · ${t.snd.length}</h2>${t.snd.length?`<div class="tbl-wrap"><table><thead><tr><th>Pos.</th><th>Tipo</th><th>Detalle</th><th>Tubo / dimensión</th><th>Dónde está</th></tr></thead><tbody>${t.snd.map(x=>`<tr><td class="mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${esc(x[2])}</td><td class="mono">${esc([x[3],x[4]].filter(Boolean).join(' · '))}</td><td>${esc(x[5]||'—')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">El plano no indica sonda para este tanque.</div>'}</section>
  <div class="grid two" style="margin-top:16px">
   <section class="card"><h2>Instrumentos en la base · ${eqs.length}</h2>${eqs.length?`<div class="list">${eqs.map(k=>`<div class="crow">${ckBtn('equipo',k)}<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(D.eq[k].n)}</div><div class="meta"><span class="mono">${esc(D.eq[k].o)}</span> · ${esc(eqRoom(k))}</div></div>${chev}</button></div>`).join('')}</div>`:'<div class="empty">No hay instrumentos de este tanque en la base.</div>'}</section>
   <section class="card"><h2>Señales IAS · ${sigs.length}</h2>${sigRows(sigs)}</section>
  </div>${commentsBlock('tanque',t.id)}`;
}
function pocCard(k){
  const p=TK.poc[k];if(!p)return '';
  return `<section class="card" style="margin-bottom:16px"><h2>Ubicación del pocete</h2>
   ${TK.disc[k]?`<div class="banner">${esc(TK.disc[k])}</div>`:''}
   <dl class="kv"><dt>Nivel</dt><dd>${esc(LVN[p[0]])} (${esc(LVS.find(l=>l[0]===p[0])[2].toLowerCase())})</dd><dt>Cuaderna</dt><dd>~${frTxt(p[1])} · ${sideOf(p[2])}</dd>${p[3]?`<dt>Tanque</dt><dd><button class="lnk" data-go="tank|${p[3]}">${p[3]} ${esc(TKMAP[p[3]]?TKMAP[p[3]].n:'')}</button></dd>`:''}</dl>
   <div class="actions" style="margin:10px 0"><button class="btn pri" data-go="tanks|${k}">Ver en el mímico</button></div>
   ${figs('pc_'+k,`Planta «${VIEWN[p[0]]}» · cuad. ${frTxt(p[1])}`,`Perfil ${p[2]<=0?'babor':'estribor'} · altura aproximada`)}
   <p class="note">El plano de sondas no dibuja los pocetes: la marca indica la posición estimada a partir del nombre y local del equipo.</p></section>`;
}

const SYSTEMS=[{id:'005',name:'Detección de incendios',sub:'Fire detection & GA',group:fdGroup,type:fdType,addr:fdAddr,
  order:n=>(n.startsWith('Loop')?0:n.startsWith('Línea')?1:n.startsWith('Central')?2:3)},
 {id:'054-001',name:'Alarmas de sentina (pocetes)',sub:'Bilge alarms · 054-001',mimic:true,group:k=>TK.poc[k]?LVN[TK.poc[k][0]]:'Sin ubicar',type:()=>'Pocete',
  addr:k=>TK.poc[k]?('C'+frTxt(TK.poc[k][1])+' '+sideAb(TK.poc[k][2])):k.split('-')[2],order:n=>{const i=['Doble fondo','Tank top','Platform deck','Main deck'].indexOf(n);return i<0?9:i}}];
const sysOf=id=>SYSTEMS.find(x=>x.id===id);
const sysName=id=>(sysOf(id)||{name:id}).name;
const _sysCache={};
function sysGroups(id){
  if(_sysCache[id])return _sysCache[id];
  const sy=sysOf(id);const g={};
  for(const k of Object.keys(D.eq)){ if(!k.startsWith(id+'-')||D.eq[k].t==='ELIMINAR')continue; const gn=sy.group(k);(g[gn]=g[gn]||[]).push(k) }
  for(const v of Object.values(g)) v.sort((a,b)=>a.split('-').slice(1).join('-').localeCompare(b.split('-').slice(1).join('-'),undefined,{numeric:true}));
  return _sysCache[id]=g;
}
function eqStats(keys){let ok=0,f=0;keys.forEach(k=>{const c=ckOf('equipo',k);if(c){if(c.estado==='ok')ok++;else if(c.estado==='fallo')f++}});return{ok,f,n:keys.length}}
function vSystems(){
  return `<div class="head"><h1>Sistemas</h1><div class="sub">Comprobación por equipos agrupados.</div></div>
  <div class="tiles"><button class="tile" data-go="tanks|"><div><div class="lvl">MÍMICO</div><div class="nm">Tanques y pocetes</div></div><div><div class="ct">${TK.tanks.length} tanques · ${pocKeys().length} pocetes</div>${statBar(eqStats(pocKeys()))}</div></button>${SYSTEMS.map(sy=>{const ks=Object.values(sysGroups(sy.id)).flat();const t=eqStats(ks);return `<button class="tile" data-go="sys|${sy.id}"><div><div class="lvl">SIST. ${sy.id}</div><div class="nm">${esc(sy.name)}</div></div><div><div class="ct">${ks.length} equipos · ✓ ${t.ok}${t.f?` · ✗ ${t.f}`:''}</div>${statBar(t)}</div></button>`}).join('')}</div>`;
}
function vSys(id){
  const sy=sysOf(id);const g=sysGroups(id);
  const names=Object.keys(g).sort((a,b)=>sy.order(a)-sy.order(b)||a.localeCompare(b,undefined,{numeric:true}));
  const all=Object.values(g).flat();const t=eqStats(all);
  return `<div class="head"><h1>${esc(sy.name)}</h1><div class="sub">${esc(sy.sub)} · ${all.length} equipos · probados ✓ ${t.ok}${t.f?` · ✗ ${t.f}`:''} de ${t.n}</div>${statBar(t)}</div>
  ${sy.mimic?`<div class="actions" style="margin-bottom:14px"><button class="btn pri" data-go="tanks|">Abrir mímico de tanques y pocetes</button></div>`:''}
  <div class="tiles">${names.map(n=>{const ks=g[n];const st=eqStats(ks);const types={};ks.forEach(k=>{const ty=sy.type(D.eq[k].n);types[ty]=(types[ty]||0)+1});
    return `<button class="tile" data-go="sysg|${id}|${esc(n)}"><div><div class="lvl">${esc(Object.entries(types).map(([a,b])=>nTy(b,a)).join(' · '))}</div><div class="nm">${esc(n)}</div></div><div><div class="ct">${nEq(ks.length)} · ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''}</div>${statBar(st)}</div></button>`}).join('')}</div>${commentsBlock('sistema',id)}`;
}
let sysFilter='';
function vSysG(id){
  const [sid,gname]=id.split('|');const sy=sysOf(sid);const keys=(sysGroups(sid)[gname]||[]);const set=new Set(keys);
  const st=eqStats(keys);const f=norm(sysFilter);
  const shown=keys.filter(k=>!f||norm(D.eq[k].n+' '+D.eq[k].r+' '+sy.addr(k)+' '+sy.type(D.eq[k].n)).includes(f)||(f==='pendiente'&&!ckOf('equipo',k))||(f==='fallo'&&(ckOf('equipo',k)||{}).estado==='fallo'));
  const cabs=[...new Set(keys.flatMap(k=>cablesByEq[k]||[]))].filter(t=>D.cab[t]).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const lbl=k=>set.has(k)?sy.addr(k):(D.eq[k]?D.eq[k].n:k);
  const rows=shown.map(k=>{const e=D.eq[k];const c=ckOf('equipo',k);
    const inc=(cablesByEq[k]||[]).filter(t=>D.cab[t]&&D.cab[t][3]===k).map(t=>`${t} ← ${lbl(D.cab[t][2])}`);
    return `<div class="crow">${ckBtn('equipo',k)}<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl"><span class="chip">${esc(sy.addr(k))}</span> ${esc(sy.type(e.n))}</div><div class="meta">${esc(eqRoom(k))} · ${esc((D.decks[D.rooms[eqRoom(k)]]||'').replace(/ deck$/i,''))}</div>${inc.length?`<div class="meta mono">${esc(inc.join(' · '))}</div>`:''}${c&&c.obs?`<div class="meta"><i>${esc(c.obs)}</i></div>`:''}</div>${chev}</button></div>`}).join('');
  return `<div class="head"><h1>${esc(gname)}</h1><div class="sub">${esc(sy.name)} · ${keys.length} equipos · probados ✓ ${st.ok}${st.f?` · ✗ ${st.f}`:''} de ${st.n}</div>${statBar(st)}</div>
  ${sy.mimic?`<div class="actions" style="margin-bottom:12px"><button class="btn" data-go="tanks|">Ver en el mímico</button></div>`:''}
  <section class="card"><input id="sysf" class="filter" placeholder="Filtrar por dirección, sala o tipo · escribe «pendiente» o «fallo»" value="${esc(sysFilter)}">
  ${rows||'<div class="empty">Ningún equipo coincide con el filtro.</div>'}</section>
  <section class="card" style="margin-top:16px"><h2>Cables del ${gname.startsWith('Loop')?'loop':'grupo'} · ${cabs.length}</h2><div class="list">${cabs.map(t=>{const c=D.cab[t];return `<div class="crow">${ckBtn('cable',t)}<button class="row" data-go="cable|${esc(t)}"><div class="main"><div class="ttl mono">${esc(t)}</div><div class="meta">${esc(lbl(c[2]))} → ${esc(lbl(c[3]))}</div></div><div class="end"><span class="chip">${esc(c[1])}</span>${chev}</div></button></div>`}).join('')}</div></section>${commentsBlock('grupo',id)}`;
}
function vChanges(){
  const bajas=Object.values(S.bajas).sort((a,b)=>(b.at||'').localeCompare(a.at||''));
  const altas=Object.values(S.altas).sort((a,b)=>(b.at||'').localeCompare(a.at||''));
  const ven=Object.values(S.venas).sort((a,b)=>(b.at||'').localeCompare(a.at||''));
  const com=S.coments.slice().reverse();
  const tipos=Object.entries(D.tipos);
  const TG={io:'iorow',cable:'cable',equipo:'eq',tanque:'tank',tarjeta:'mod',armario:'cab',cuadro:'panel',sala:'room',cubierta:'deck',sistema:'sys'};
  const tgt=c=>TG[c.t]?`${TG[c.t]}|${c.id}`:c.t==='grupo'?(c.id.startsWith('inst|')?`instg|${c.id.slice(5)}`:`sysg|${c.id}`):c.t==='instr'?(()=>{const i=INST.findIndex(r=>instKey(r)===c.id);return i>=0?`ins|${i}`:''})():(()=>{const i=D.sig.findIndex(s=>s[5]===c.id);return i>=0?`sig|${i}`:''})();
  const CTN={senal:'señal',instr:'instrumento',io:'IO list'};
  const cid=c=>c.t==='cubierta'?(D.decks[c.id]||c.id):c.t==='grupo'?c.id.replace(/^inst\|/,'').replace('|',' · ').replace('__rev','A revisar').replace('__x','Solo en la base'):c.id;
  const ubs=Object.values(S.ubic).sort((a,b)=>(b.at||'').localeCompare(a.at||''));
  return `<div class="head"><h1>Cambios</h1><div class="sub">Registro compartido de altas, bajas, venas y comentarios. No modifica el Access.</div></div>
  ${S.err?`<div class="banner">${noWriteMsg()}</div>`:''}
  <div class="grid two">
  <section class="card full"><h2>Exportar</h2><p class="note">Descarga todo el registro en CSV (se abre en Excel) para trasladarlo al Access.</p><div class="actions"><button class="btn pri" id="export" ${S.dl?'':'disabled'}>Exportar cambios</button></div></section>
  ${canWrite()||roNote()?`<section class="card full"><h2>Añadir cable</h2>${canWrite()?`<div class="form">
    <div class="field"><label for="n_tag">Tag del cable</label><input id="n_tag" class="mono" placeholder="W-…"></div>
    <div class="field"><label for="n_sec">Sección</label><input id="n_sec" class="mono" placeholder="3x1,5"></div>
    <div class="field full"><label for="n_tipo">Tipo</label><select id="n_tipo">${tipos.map(([k,v])=>`<option value="${esc(k)}">${esc(k)} · ${esc(v)}</option>`).join('')}</select></div>
    <div class="field"><label for="n_a">Desde (equipo)</label><input id="n_a" list="eqlist" placeholder="Busca por nombre o 001-003-024"></div>
    <div class="field"><label for="n_b">Hasta (equipo)</label><input id="n_b" list="eqlist" placeholder="Busca por nombre o código"></div>
    <div class="field"><label for="n_lon">Longitud estimada (m)</label><input id="n_lon" inputmode="numeric"></div>
    <div class="field"><label for="n_com">Comentario</label><input id="n_com"></div>
    <div class="full actions"><button class="btn pri" id="addcable">Añadir cable</button></div></div>
    <datalist id="eqlist">${Object.entries(D.eq).map(([k,e])=>`<option value="${k} · ${esc(e.n)}"></option>`).join('')}</datalist>`:roNote()}</section>`:''}
  <section class="card"><h2>Altas · ${altas.length}</h2>${altas.map(a=>`<button class="row" data-go="cable|${esc(a.tag)}"><div class="main"><div class="ttl mono">${esc(a.tag)}</div><div class="meta">${esc(a.sec)} · ${esc(eqName(a.a))} → ${esc(eqName(a.b))}<br>${esc(who(a.by))} · ${when(a.at)}</div></div>${chev}</button>`).join('')||'<div class="empty">Sin altas. Usa el formulario de arriba para añadir un cable.</div>'}</section>
  <section class="card"><h2>Bajas · ${bajas.length}</h2>${bajas.map(b=>`<button class="row" data-go="cable|${esc(b.tag)}"><div class="main"><div class="ttl mono">${esc(b.tag)}</div><div class="meta">${esc(b.motivo||'Sin motivo')}<br>${esc(who(b.by))} · ${when(b.at)}</div></div>${chev}</button>`).join('')||'<div class="empty">Sin bajas. Se dan desde la ficha de cada cable.</div>'}</section>
  <section class="card"><h2>Venas anotadas · ${ven.length}</h2>${ven.map(v=>{const i=D.sig.findIndex(s=>s[0]===v.mod&&s[3]===v.ch);return `<button class="row" ${i>=0?`data-go="sig|${i}"`:''}><div class="main"><div class="ttl"><span class="sigt">${esc(v.tag)}</span> · <span class="mono">${esc(v.venas)}</span></div><div class="meta">${esc(v.cable||'')} · ${esc(v.mod)} ch ${esc(v.ch)}<br>${esc(who(v.by))} · ${when(v.at)}</div></div>${chev}</button>`}).join('')||'<div class="empty">Sin venas anotadas. Se anotan desde la tarjeta IO o desde la ficha de cada señal.</div>'}</section>
  <section class="card"><h2>Ubicaciones asignadas · ${ubs.length}</h2>${ubs.map(u=>`<button class="row" data-go="eq|${esc(u.k)}"><div class="main"><div class="ttl">${esc(eqName(u.k))}</div><div class="meta"><span class="mono">${esc(u.k)}</span> · ${esc(u.de||'HOLD')} → ${esc(u.room)}<br>${esc(who(u.by))} · ${when(u.at)}${u._pend?' · pendiente de subir':''}</div></div>${chev}</button>`).join('')||'<div class="empty">Sin cambios de ubicación. Los equipos en HOLD se reubican desde su ficha.</div>'}</section>
  <section class="card"><h2>Comentarios · ${com.length}</h2>${com.map(c=>{const g=tgt(c);return `<button class="row" ${g?`data-go="${esc(g)}"`:''}><div class="main"><div class="ttl"><span class="pill">${esc(CTN[c.t]||c.t)}</span> <span class="mono">${esc(cid(c))}</span></div><div class="meta">${esc(c.text)}<br>${esc(who(c.by))} · ${when(c.at)}</div></div>${chev}</button>`}).join('')||'<div class="empty">Sin comentarios. Se añaden desde cualquier ficha.</div>'}</section>
  </div>`;
}
function render(){
  renderTabs();
  const v=stack[stack.length-1];
  let html='';
  try{
    switch(v.v){
      case 'decks':html=vDecks();break;case 'deck':html=vDeck(v.id);break;case 'room':html=vRoom(v.id);break;
      case 'eq':html=vEq(v.id);break;case 'cable':html=vCable(v.id);break;case 'sig':html=vSig(v.id);break;
      case 'mod':html=vMod(v.id);break;case 'ias':html=vIas();break;case 'cab':html=vCab(v.id);break;
      case 'panels':html=vPanels();break;case 'equipos':html=vEquipos();break;case 'entre':html=vEntre(v.id);break;case 'find':html=vFind(v.id);break;case 'obs':html=vObs();break;case 'iol':html=vIol();break;case 'iorow':html=vIoRow(v.id);break;case 'rotulos':html=v.id==='cfg'?vRotCfg():vRotulos(v.id);break;case 'inst':html=vInst();break;case 'instg':html=vInstG(v.id);break;case 'ins':html=vIns(v.id);break;case 'panel':html=vPanel(v.id);break;case 'changes':html=vChanges();break;case 'tests':html=vTests();break;case 'systems':html=vSystems();break;case 'sys':html=vSys(v.id);break;case 'sysg':html=vSysG(v.id);break;case 'tanks':html=vTanks(v.id);break;case 'tank':html=vTank(v.id);break;case 'docs':html=vDocs();break;case 'dsys':html=vDsys(v.id);break;case 'doc':html=vDoc(v.id);break;
    }
    if(v.v==='ins')html=insWithPid(v.id,html);else if(v.v==='sig')html+=pidForTag((D.sig[v.id]||[])[5]);else if(v.v==='iorow')html+=pidForTag((IOLREF[v.id]||[])[2]);
  }catch(e){html=`<div class="banner bad">No se ha podido mostrar esta pantalla (${esc(e.message)}).</div>`}
  main.innerHTML=crumbs()+html;
  const mw=$('#mimwrap');if(mw){const g=mw.dataset.hl&&mw.querySelector('.hl');if(g){const sc=mw.querySelector('svg').clientWidth/SW;mw.scrollLeft=Math.max(0,(+g.dataset.x)*sc-mw.clientWidth/2)}}
  renderSync();
}

/* ---------- acciones ---------- */
const parseEq=s=>{const m=String(s||'').match(/\d{3}-\w{2,3}-\w+/);return m&&D.eq[m[0]]?m[0]:null};
main.addEventListener('change',e=>{const x=e.target;if(x.classList&&x.classList.contains('vn')&&canWrite()){const i=+x.dataset.vn.split('|')[0];setTimeout(()=>saveVenas(i),0)}});
main.addEventListener('keydown',e=>{const ep=e.target.dataset&&e.target.dataset.ep;if(ep&&e.key==='Enter'){e.preventDefault();const r=(epCur[ep]||[])[0];if(r){if(ep==='r'){rotForm.eq=r.g.slice(3);render()}else setEntre(+ep,r.g.slice(3))}return}if(ep&&e.key==='Escape'){const b=$('#epres'+ep);if(b)b.hidden=true;return}if(e.key==='Enter'&&e.target.classList&&e.target.classList.contains('vn')){e.preventDefault();const all=[...main.querySelectorAll('input.vn')];const n=all[all.indexOf(e.target)+1];if(n)n.focus();else e.target.blur()}});
main.addEventListener('input',e=>{const tid=e.target.id;if(tid==='iolf'||tid==='obsq'){if(tid==='iolf')iolQ=e.target.value;else obsQ=e.target.value;const pos=e.target.selectionStart;render();const f=$('#'+tid);f.focus();f.setSelectionRange(pos,pos);return}if(['rtxt','rcant','rnota','rw','rh','rl'].includes(tid)){rotForm[tid]=e.target.value;if(tid==='rtxt'||tid==='rw'||tid==='rh'||tid==='rl'){const pv=main.querySelector('.rform .plate');const f=rotForm;const m=f.medida==='otra'?{w:f.rw,h:f.rh,l:f.rl}:S.rcfg.find(x=>x.id===f.medida);if(pv&&m&&m.w&&m.h)pv.outerHTML=plate(f.rtxt,m,240)}return}if(e.target.dataset&&e.target.dataset.cf){const [i,k]=e.target.dataset.cf.split('|');if(cfgDraft&&cfgDraft[+i])cfgDraft[+i][k]=e.target.value;return}if(e.target.dataset&&e.target.dataset.ep){epSuggest(e.target);return}if(e.target.id==='instf'){instFilter=e.target.value;const pos=e.target.selectionStart;render();const f=$('#instf');f.focus();f.setSelectionRange(pos,pos);return}if(e.target.id==='sysf'){sysFilter=e.target.value;const pos=e.target.selectionStart;render();const f=$('#sysf');f.focus();f.setSelectionRange(pos,pos);return}if(e.target.id==='roomf'){roomFilter=e.target.value;const pos=e.target.selectionStart;render();const f=$('#roomf');f.focus();f.setSelectionRange(pos,pos)}});
main.addEventListener('click',async e=>{
  const t=e.target; const v=stack[stack.length-1];
  if(t.closest('[data-go]'))return;
  const lvb=t.closest('[data-lv]');if(lvb){mimLv=lvb.dataset.lv;stack[stack.length-1]={v:'tanks',id:''};try{history.replaceState({nb806:stack},'')}catch(_){};render();return}
  const zb=t.closest('[data-zone]');if(zb){const mw=$('#mimwrap');if(mw){const sc=mw.querySelector('svg').clientWidth/SW;mw.scrollTo({left:Math.max(0,SX(+zb.dataset.zone)*sc-8),behavior:'smooth'})}return}
  if(t.id==='dobaja'){const tag=v.id;const motivo=$('#motivo').value.trim();
    dbSet('bajas',safeId(tag),{tag,motivo,by:S.me,at:nowIso()},'Cable dado de baja');}
  if(t.id==='unbaja'){dbDel('bajas',safeId(v.id),'Cable restaurado');}
  if(t.id==='delalta'){dbDel('altas',safeId(v.id),'Alta eliminada');back();}
  const eps=t.closest('[data-epset]');if(eps){const [n,k]=eps.dataset.epset.split('|');if(n==='r'){rotForm.eq=k;render();return}setEntre(+n,k);return}
  if(t.closest('[data-epclr="r"]')){rotForm.eq='';render();setTimeout(()=>{const i=$('#epr');if(i)i.focus()},0);return}
  if(t.id==='ropen'){rotForm.open=true;render();setTimeout(()=>{const x=$('#rtxt');if(x&&rotForm.medida)x.focus()},0);return}
  if(t.id==='rclose'){rotForm.open=false;render();return}
  const rmb=t.closest('[data-rmed]');if(rmb){rotForm.medida=rmb.dataset.rmed;render();setTimeout(()=>{const x=$('#rtxt');if(x)x.focus()},0);return}
  const ios=t.closest('[data-iolset]');if(ios){iolSet=ios.dataset.iolset;render();return}
  const ioe=t.closest('[data-iolest]');if(ioe){iolEst=ioe.dataset.iolest;render();return}
  const ioh=t.closest('[data-iolsys]');if(ioh){const n=ioh.dataset.iolsys;iolOpen[n]=!(ioh.getAttribute('aria-expanded')==='true');render();return}
  const obf=t.closest('[data-obsf]');if(obf){obsF=obf.dataset.obsf;render();return}
  const ftb=t.closest('[data-ftype]');if(ftb){findType=ftb.dataset.ftype;render();return}
  const rfb=t.closest('[data-rfil]');if(rfb){rotFilter=rfb.dataset.rfil;render();return}
  if(t.closest('[data-rfeq]')){rotEq='';render();return}
  if(t.id==='rsave'){const f=rotForm;const texto=(f.rtxt||'').trim();
    if(!f.medida){toast('Elige la medida del rótulo.',true);return}
    let med;if(f.medida==='otra'){const w=String(f.rw).trim(),h=String(f.rh).trim();if(!w||!h){toast('Indica ancho y alto de la medida.',true);return}med={n:'Otra',w,h,l:String(f.rl).trim()}}else{const m=S.rcfg.find(x=>x.id===f.medida);med={n:m.n,w:m.w,h:m.h,l:m.l}}
    if(!texto){toast('Escribe el contenido del rótulo.',true);return}
    dbSet('rotulos',newId(),{eq:f.eq||'',eqn:f.eq?eqName(f.eq):'',room:f.eq?eqRoom(f.eq):'',medida:f.medida,med,texto,cant:Math.max(1,parseInt(f.rcant,10)||1),nota:(f.rnota||'').trim(),estado:'pendiente',by:S.me,at:nowIso()},'Rótulo apuntado');
    rotForm=Object.assign(rotForm,{rtxt:'',rcant:'1',rnota:'',eq:''});render();setTimeout(()=>{const x=$('#rtxt');if(x)x.focus()},0);return}
  const rst=t.closest('[data-rst]');if(rst){const [id,est]=rst.dataset.rst.split('|');const r=S.raw.rotulos[id];if(!r)return;const nd=Object.assign({},r);delete nd._id;delete nd._pend;nd.estado=est;if(est==='colocado'){nd.cby=S.me;nd.cat=nowIso()}else{delete nd.cby;delete nd.cat}dbSet('rotulos',id,nd,est==='colocado'?'Marcado como colocado':'Vuelve a pendiente');return}
  const rdl=t.closest('[data-rdel]');if(rdl){const id=rdl.dataset.rdel;if(rdl.dataset.sure!=='1'){rdl.dataset.sure='1';rdl.textContent='¿Seguro?';setTimeout(()=>{if(rdl.isConnected){rdl.dataset.sure='';rdl.textContent='Borrar'}},3000);return}dbDel('rotulos',id,'Rótulo borrado');return}
  if(t.id==='rpdf'){exportRotPdf();return}
  if(t.id==='cfadd'){if(cfgDraft)cfgDraft.push({id:'',n:LET[cfgDraft.length]||'',w:'',h:'',l:''});render();return}
  const cfd=t.closest('[data-cfdel]');if(cfd){cfgDraft.splice(+cfd.dataset.cfdel,1);render();return}
  if(t.id==='cfsave'){const num=v=>String(v||'').trim().replace('.',',');const list=(cfgDraft||[]).filter(m=>String(m.w).trim()&&String(m.h).trim()).map((m,i)=>({id:m.id||('m'+Date.now().toString(36)+i),n:String(m.n||'').trim()||LET[i]||String(i+1),w:num(m.w),h:num(m.h),l:num(m.l)}));
    if(!list.length){toast('Rellena al menos una medida con ancho y alto.',true);return}
    dbSet('rcfg','medidas',{list,by:S.me,at:nowIso()},'Medidas guardadas');cfgDraft=null;back();return}
  const epc=t.closest('[data-epclr]');if(epc){const n=+epc.dataset.epclr;setEntre(n,'');setTimeout(()=>{const i=$('#ep'+n);if(i)i.focus()},0);return}
  if(t.closest('[data-epswap]')){const p=String(v.id||'|').split('|');stack[stack.length-1]={v:'entre',id:(p[1]||'')+'|'+(p[0]||'')};try{history.replaceState({nb806:stack},'')}catch(_){}render();return}
  if(!t.closest('.eppick'))main.querySelectorAll('.epres').forEach(b=>b.hidden=true);
  if(t.closest('[data-hidero]')){HIDE_RO=true;LS.set('nb806_hidero',true);render();toast('Aviso oculto. Vuelve a salir si cambias de usuario.');return}
  if(t.id==='ubicsave'){const k=v.id;const room=$('#ubicsel').value;if(!room){toast('Elige la sala en la lista.',true);return}
    dbSet('ubic',safeId(k),{k,name:eqName(k),de:(D.eq[k]||{}).r||'',room,by:S.me,at:nowIso()},'Ubicación guardada: '+room);}
  if(t.id==='ubicundo'){dbDel('ubic',safeId(v.id),'Equipo devuelto a HOLD');}
  if(t.id==='addc'){const text=$('#newc').value.trim();if(!text){toast('Escribe el comentario antes de añadirlo.',true);return}
    dbSet('coments',newId(),{t:t.dataset.ct,id:t.dataset.cid,text,by:S.me,at:nowIso()},'Comentario añadido');}
  if(t.dataset&&t.dataset.delc){dbDel('coments',t.dataset.delc,'Comentario borrado');}
  if(t.id==='cksave'){const [kind,ref]=t.dataset.ckx.split('|');const c=ckOf(kind,ref);if(c)setCheck(kind,ref,c.estado,$('#ckobs').value.trim());}
  if(t.id==='addcable'){
    const tag=$('#n_tag').value.trim().toUpperCase();const a=parseEq($('#n_a').value);const b=parseEq($('#n_b').value);
    if(!tag){toast('Indica el tag del cable.',true);return}
    if(D.cab[tag]||S.altas[tag]){toast('Ese tag ya existe. Usa otro o abre su ficha.',true);return}
    if(!a||!b){toast('Elige origen y destino de la lista de equipos.',true);return}
    dbSet('altas',safeId(tag),{tag,tipo:$('#n_tipo').value,sec:$('#n_sec').value.trim(),a,b,lon:$('#n_lon').value.trim(),com:$('#n_com').value.trim(),by:S.me,at:nowIso()},'Cable añadido');
  }
  if(t.id==='export')exportCsv();
});
async function exportCsv(){
  if(!S.dl){toast('La descarga no está disponible en esta vista.',true);return}
  const q=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
  const rows=[['Tipo de cambio','Elemento','Detalle','Sección','Desde','Hasta','Autor','Fecha']];
  Object.values(S.altas).forEach(a=>rows.push(['Alta cable',a.tag,`Tipo ${a.tipo}${a.lon?' · '+a.lon+' m':''}${a.com?' · '+a.com:''}`,a.sec,`${a.a} ${eqName(a.a)}`,`${a.b} ${eqName(a.b)}`,who(a.by),when(a.at)]));
  Object.values(S.bajas).forEach(b=>{const c=cableOf(b.tag)||{};rows.push(['Baja cable',b.tag,b.motivo||'',c.sec||'',c.a?`${c.a} ${eqName(c.a)}`:'',c.b?`${c.b} ${eqName(c.b)}`:'',who(b.by),when(b.at)])});
  Object.values(S.venas).forEach(v=>rows.push(['Venas señal',v.tag,`${v.venas} · ${v.mod} ch ${v.ch}`,'',v.cable||'','',who(v.by),when(v.at)]));
  S.rotulos.forEach(r=>{const m=medOf(r);rows.push(['Rótulo '+(r.estado==='colocado'?'colocado':'pendiente'),r.texto,`${m.n||''} ${medTxt(m)} · ${+r.cant||1} uds.${r.nota?' · '+r.nota:''}`,'',r.eq?`${r.eq} ${eqName(r.eq)}`:'',r.eq?eqRoom(r.eq):'',who(r.by),when(r.at)])});
  Object.values(S.ubic).forEach(u=>rows.push(['Ubicación equipo',u.k+' '+eqName(u.k),`${u.de||'HOLD'} → ${u.room}`,'',u.de||'HOLD',u.room,who(u.by),when(u.at)]));
  S.coments.forEach(c=>rows.push(['Comentario '+c.t,c.id,c.text,'','','',who(c.by),when(c.at)]));
  Object.values(S.checks).filter(c=>c.kind==='equipo').forEach(c=>{const e=D.eq[c.ref]||{};rows.push(['Prueba equipo',c.ref+' '+(e.n||''),`${c.estado==='ok'?'OK':'FALLO'}${c.obs?' · '+c.obs:''}`,'',e.r||'','',who(c.by),when(c.at)])});
  Object.values(S.checks).filter(c=>c.kind!=='equipo').forEach(c=>{const isC=c.kind==='cable';const cc=isC?cableOf(c.ref):null;rows.push([isC?'Prueba cable':'Prueba señal',isC?c.ref:(c.tag||c.ref),`${c.estado==='ok'?'OK':'FALLO'}${c.obs?' · '+c.obs:''}${isC?'':' · '+(c.desc||'')+' · '+(c.mod||'')+' ch '+(c.ch||'')}`,cc?cc.sec:'',isC?(cc?`${cc.a} ${eqName(cc.a)}`:''):(c.cable||''),isC&&cc?`${cc.b} ${eqName(cc.b)}`:'',who(c.by),when(c.at)])});
  const csv='﻿'+rows.map(r=>r.map(q).join(';')).join('\r\n');
  const d=new Date();const fn=`NB806_cambios_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.csv`;
  try{await S.dl.save({filename:fn,data:new Blob([csv],{type:'text/csv;charset=utf-8'})});toast('Exportación lista')}catch(e){toast('No se ha descargado el archivo.',true)}
}

/* ---------- buscador ---------- */
const IDX=[];
/* quita ceros a la izquierda de cada número: L03-06 = L3.6 = l36 */
const zflat=s=>norm(s).replace(/\d+/g,m=>m.replace(/^0+(?=\d)/,'')).replace(/[^a-z0-9]/g,'');
const zsep=s=>norm(s).replace(/\d+/g,m=>m.replace(/^0+(?=\d)/,'')).replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');
const VOLT=/^\d+([.,]\d+)?(v|vac|vdc|kw|kva|kwh|a|hz|w|mm|m)?$/i;
const nameTags=n=>String(n||'').split(/[\s,;()]+/).filter(w=>w.length>=3&&/\d/.test(w)&&/[a-z]/i.test(w)&&!VOLT.test(w));
function addIdx(o,raw){raw=raw.filter(Boolean).map(String);o.ids=[...new Set(raw.map(flat).filter(Boolean))];o.idz=[...new Set(raw.map(zflat).filter(Boolean))];o.izs=[...new Set(raw.map(zsep).filter(Boolean))];o.tl=norm(o.t);o.tags=(o.tags||[]).filter(a=>a[1]);IDX.push(o)}
const noW=t=>String(t||'').replace(/^W-/i,'');
for(const [t,c] of Object.entries(D.cab)) addIdx({k:'Cable',g:`cable|${t}`,tx:norm([t,eqName(c[2]),eqName(c[3]),ecode(c[2]),ecode(c[3]),c[14],c[15],c[1]].filter(Boolean).join(' ')),t,s:`${c[1]} · ${eqName(c[2])} → ${eqName(c[3])}`,w:3,tags:[['Tag otros',c[14]],['Tag antiguo',c[15]]]},[t,noW(t),c[14],c[15],noW(c[15])]);
for(const [k,e] of Object.entries(D.eq)) addIdx({k:'Equipo',g:`eq|${k}`,tx:norm([e.n,k,e.o,e.x,e.r,e.t,e.s].filter(Boolean).join(' ')),t:e.n,s:`${k} · ${e.r}`,w:2,tags:[['Tag otros',e.o],['Tag suministrador',e.x]]},[k,e.o,e.x,...nameTags(e.n)]);
D.sig.forEach((s,i)=>{ if(/spare/i.test(s[6]))return; addIdx({k:'Señal',g:`sig|${i}`,tx:norm([s[5],s[6],s[0],s[7],...s[8]].join(' ')),t:s[5],s:`${s[6]} · ${s[0]} ch ${s[3]}`,w:2},[s[5],sigNum(s)])});
for(const t of Object.keys(sigByCable)) if(!D.cab[t]) addIdx({k:'Cable',g:`cable|${t}`,tx:norm(t),t,s:ALIAS[t]&&D.cab[ALIAS[t]]?`Nombre de la IO list · en la base es ${ALIAS[t]}`:'Solo en IO list (no está en la base)',w:3},[t,noW(t)]);
INST.forEach((r,i)=>addIdx({k:'Instrumento',g:`ins|${i}`,tx:norm([r[3],r[5],r[4],r[6],r[7],r[9],r[10]].join(' ')),t:r[3],s:`${r[5]} · ${capT(r[4])}`,w:2},[r[3]]));
for(const t of TK.tanks) addIdx({k:'Tanque',g:`tank|${t.id}`,tx:norm(t.id+' '+t.n+' '+(TYN[t.ty]||'')),t:`${t.id} ${t.n}`,s:`${TYN[t.ty]} · cuad. ${frTxt(tankSpan(t).f0)}–${frTxt(tankSpan(t).f1)} · ${sideOf(tankSpan(t).tm)}`,w:3},[t.id]);
for(const [r,dk] of Object.entries(D.rooms)) addIdx({k:'Sala',g:`room|${r}`,tx:norm(r+' '+(D.decks[dk]||'')),t:r,s:`${D.decks[dk]||''} · ${(eqByRoom[r]||[]).length} equipos`,w:1},[]);
for(const [t,p] of Object.entries(D.pan)) addIdx({k:'Cuadro',g:`panel|${t}`,tx:norm(t+' '+eqName(p.k)),t,s:`${eqName(p.k)} · ${p.v} V`,w:4},[t]);
for(const m of Object.keys(sigByMod)) addIdx({k:'Tarjeta',g:`mod|${m}`,tx:norm(m),t:m,s:`${D.sig[sigByMod[m][0]][1]} · ${D.sig[sigByMod[m][0]][2]}`,w:1},[m,m.replace(/^[A-Z0-9]+_/,'')]);
/* palabras en español → términos que usa la base (en inglés) */
const SYN={bomba:['pump'],lastre:['ballast'],sentina:['bilge'],pocete:['bilge alarm'],arrancador:['starter'],cuadro:['panel','switchboard'],ventilador:['fan'],valvula:['valve'],motor:['motor','engine'],alumbrado:['lighting'],luz:['light'],luminaria:['lighting fixture'],enchufe:['socket'],toma:['socket'],interruptor:['switch'],pulsador:['push button','call point'],nivel:['level'],presion:['pressure'],presostato:['pressure switch'],temperatura:['temp'],caudal:['flow'],caudalimetro:['flowmeter'],aceite:['oil','lo'],combustible:['fuel','fo'],gasoil:['fuel','fo'],agua:['water','fw','sw'],dulce:['fresh','fw'],salada:['sea','sw'],mar:['sea','sw'],incendio:['fire'],contraincendio:['fire','fifi'],humo:['smoke'],timon:['steering','rudder'],helice:['thruster','propeller'],propulsor:['thruster','propulsion'],propulsion:['propulsion'],proa:['bow','fwd'],popa:['aft','stern'],babor:['ps','port'],estribor:['sb','starboard'],grua:['crane'],puente:['bridge','wheelhouse'],cocina:['galley'],maquina:['engine','eng'],camara:['room','camera'],sala:['room'],bateria:['battery'],cargador:['charger'],transformador:['transf'],trafo:['transf'],generador:['generator','gen'],emergencia:['emergency','emcy','emg','em'],tierra:['shore','earth','ground'],lodo:['sludge'],gris:['grey'],negra:['sewage'],compresor:['compressor'],aire:['air'],caldera:['boiler'],calentador:['heater'],resistencia:['heater'],calefaccion:['heating'],ventilacion:['hvac','vent'],climatizacion:['hvac'],telefono:['telephone'],altavoz:['speaker'],antena:['antenna'],alarma:['alarm'],parada:['stop'],seta:['emergency stop','emcy stop'],sirena:['siren'],baliza:['beacon'],foco:['floodlight'],proyector:['floodlight'],tanque:['tank','tk'],deposito:['tank'],cinta:['belt','conveyor'],ascensor:['elevator'],elevador:['elevator'],puerta:['door'],escotilla:['hatch'],maquinilla:['winch'],cabrestante:['winch'],chigre:['winch'],ancla:['anchor'],camarote:['bedroom','crew'],taller:['workshop'],panol:['store'],lavanderia:['laundry'],gimnasio:['gymnasium'],comedor:['messroom'],separador:['separator'],filtro:['filter'],enfriador:['cooler'],hidraulica:['hydr','hpu'],hidraulico:['hydr','hpu'],variador:['vfd','freq'],convertidor:['converter','freq'],caja:['box','jb'],armario:['cabinet'],consola:['console','cons'],pantalla:['display','monitor'],giroscopica:['gyro'],sonda:['sounder','sounding'],viento:['wind','anemo'],detector:['detector'],repuesto:['spare'],reserva:['spare'],cubierta:['deck'],pasillo:['corridor','passage'],escalera:['stairs'],servicio:['service'],refrigeracion:['cooling'],circulacion:['circulation'],trasiego:['transfer'],alimentacion:['supply'],descarga:['discharge'],aspiracion:['suction'],vacio:['vacuum'],soplante:['blower'],ciclon:['cyclone'],urea:['urea'],oficina:['office'],carga:['cargo'],senal:['signal'],fallo:['fault','failure'],marcha:['running','run','start']};
const STOP=new Set(['de','del','la','el','los','las','y','en','para','con','al','of','the','and']);
const synOf=t=>SYN[t]||SYN[t.replace(/es$/,'')]||SYN[t.replace(/s$/,'')]||[];
const reEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function mkQ(q){
  const f=flat(q),fz=zflat(q);
  let ws=norm(q).split(/\s+/).filter(Boolean);const ws2=ws.filter(w=>!STOP.has(w));if(ws2.length)ws=ws2;
  const toks=ws.map(t=>[{v:t},...synOf(t).map(v=>v.length<=3?{v,re:new RegExp('(^|[^a-z0-9])'+reEsc(v)+'([^a-z0-9]|$)')}:{v})]);
  return {q,f,fz,zs:zsep(q),toks};
}
const tokIn=(tx,vars)=>vars.some(x=>x.re?x.re.test(tx):tx.includes(x.v));
/* a y b difieren en una sola letra (cambiada, sobrante o que falta) */
function near1(a,b){const la=a.length,lb=b.length;if(Math.abs(la-lb)>1||a===b)return false;let i=0;while(i<la&&i<lb&&a[i]===b[i])i++;if(la===lb)return a.slice(i+1)===b.slice(i+1);return la>lb?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1)}
function scoreIt(it,Q){
  const {f,fz,zs,toks}=Q;let sc=0;
  for(const x of it.ids){if(x===f){sc=100;break}if(x.startsWith(f))sc=Math.max(sc,80-Math.min(20,x.length-f.length));else if(f.length>=3&&x.includes(f))sc=Math.max(sc,55)}
  if(sc<72&&fz&&it.idz.includes(fz))sc=72;
  if(sc<62&&zs.length>=2)for(const x of it.izs){if(x.startsWith(zs)&&(zs.includes('.')||x.length===zs.length||x[zs.length]==='.'))sc=Math.max(sc,62-Math.min(12,x.length-zs.length));else if(zs.length>=3){const i=x.indexOf('.'+zs);if(i>=0)sc=Math.max(sc,46)}}
  if(sc<50&&toks.length&&toks.every(t=>tokIn(it.tx,t))){let s=35;if(toks.every(t=>tokIn(it.tl,t)))s+=8;if(toks[0].some(x=>it.tl.startsWith(x.v)))s+=4;sc=Math.max(sc,s)}
  return sc;
}
const ORDER=['Equipo','Instrumento','Tanque','Sala','Cable','Señal','Cuadro','Tarjeta','Sistema','Documento'],MAX={Equipo:10,Instrumento:5,Tanque:5,Sala:4,Cable:8,Señal:8,Cuadro:4,Tarjeta:4,Sistema:4,Documento:6};
const GN={Equipo:'Equipos',Instrumento:'Instrumentación',Tanque:'Tanques',Sala:'Salas',Cable:'Cables',Señal:'Señales IAS',Cuadro:'Cuadros',Tarjeta:'Tarjetas IO',Sistema:'Sistemas (docs)',Documento:'Documentos'};
function hitOf(it,Q){if(!it.tags.length)return '';const ft=flat(it.t),zt=zflat(it.t);if(ft.includes(Q.f)||(Q.fz.length>=3&&zt.includes(Q.fz)))return '';
  const a=it.tags.find(([l,v])=>{const fv=flat(v),zv=zflat(v);return fv===Q.f||fv.startsWith(Q.f)||(Q.f.length>=3&&fv.includes(Q.f))||zv===Q.fz||(Q.zs.length>=3&&('.'+zsep(v)).includes('.'+Q.zs))})
    ||it.tags.find(([l,v])=>{const nv=norm(v);return Q.toks.some(t=>!tokIn(it.tl,t)&&tokIn(nv,[t[0]]))});
  return a?a[0]:''}
function searchAll(q){
  const Q=mkQ(q);if(!Q.f)return[];
  let out=[];
  for(const it of IDX){const sc=scoreIt(it,Q);if(sc)out.push(Object.assign({},it,{b:sc,sc:sc+it.w,hit:hitOf(it,Q)}))}
  for(const a of Object.values(S.altas)){const ff=flat(a.tag);if(ff.includes(Q.f))out.push({k:'Cable',g:`cable|${a.tag}`,t:a.tag,s:'Alta nueva · '+eqName(a.a)+' → '+eqName(a.b),b:ff===Q.f?100:70,sc:ff===Q.f?104:70,tags:[],hit:''})}
  if(!out.length&&Q.f.length>=4){ /* sin resultados: prueba con una letra de diferencia */
    for(const it of IDX){if(it.ids.some(x=>near1(x,Q.f))||it.tl.split(/[^a-z0-9]+/).some(w=>w.length>=4&&Q.toks.some(t=>near1(w,t[0].v))))out.push(Object.assign({},it,{b:30,sc:30+it.w,hit:'',fuzzy:true}))}
  }
  /* por tipo: si hay coincidencias claras se quitan las flojas, y los tipos con mejor coincidencia van antes (a igualdad, primero equipos) */
  const best={};for(const x of out)if(!(best[x.k]>=x.b))best[x.k]=x.b;
  out=out.filter(x=>!(best[x.k]>=72&&x.b<50));
  const tier=k=>best[k]>=72?0:best[k]>=50?1:2;
  out.sort((a,b)=>tier(a.k)-tier(b.k)||ORDER.indexOf(a.k)-ORDER.indexOf(b.k)||b.sc-a.sc||a.t.localeCompare(b.t,undefined,{numeric:true}));
  return out;
}
function capRes(all){
  const cnt={};const res=all.filter(x=>(cnt[x.k]=(cnt[x.k]||0)+1)<=MAX[x.k]);
  let best=null;for(const x of all)if(x.b>=100&&(!best||x.sc>best.sc))best=x;
  if(best&&res[0]!==best){const i=res.indexOf(best);if(i>=0)res.splice(i,1);res.unshift(Object.assign({},best,{top:true}))}
  return res;
}
const search=q=>capRes(searchAll(q));
/* resalta en el texto lo que coincide con la búsqueda */
function hl(text,Q){
  text=String(text??'');if(!Q||!Q.f)return esc(text);
  const low=norm(text);if(low.length!==text.length)return esc(text);
  let rg=[];
  for(const t of Q.toks)for(const x of t){if(x.v.length<2)continue;let i=-1;while((i=low.indexOf(x.v,i+1))>=0)rg.push([i,i+x.v.length])}
  if(!rg.length){for(const src of [Q.f,Q.fz]){if(!src||src.length<2)continue;const m=new RegExp(src.split('').map(reEsc).join('[^a-z0-9]*0*')).exec(low);if(m){rg.push([m.index,m.index+m[0].length]);break}}}
  if(!rg.length)return esc(text);
  rg.sort((a,b)=>a[0]-b[0]);const mg=[rg[0].slice()];for(const r of rg.slice(1)){const l=mg[mg.length-1];if(r[0]<=l[1])l[1]=Math.max(l[1],r[1]);else mg.push(r.slice())}
  let o='',p=0;for(const [a,b] of mg){o+=esc(text.slice(p,a))+'<mark>'+esc(text.slice(a,b))+'</mark>';p=b}return o+esc(text.slice(p));
}
const TSHORT={'Tag otros':'tag otros','Tag antiguo':'antes','Tag suministrador':'tag sum.'};
function resBody(r,Q){
  const tags=r.tags||[];const h=r.hit&&tags.find(a=>a[0]===r.hit);const rest=tags.filter(a=>a!==h);
  return `<span class="t${r.k==='Equipo'||r.k==='Sala'?' plain':''}">${hl(r.t,Q)}</span><br>${h?`<span class="hitl">${esc(h[0])}: ${hl(h[1],Q)}</span><br>`:''}<span class="s">${hl(r.s,Q)}${rest.map(a=>` · ${TSHORT[a[0]]||a[0]} <span class="mono">${hl(a[1],Q)}</span>`).join('')}</span>`;
}
const qi=$('#q'),rbox=$('#results');let sel=0,cur=[];
let RECENT=LS.get('nb806_recent',[]);if(!Array.isArray(RECENT))RECENT=[];
function showRecent(){
  if(!RECENT.length){closeResults();return}
  cur=RECENT.slice();sel=-1;
  rbox.innerHTML=`<div class="rgh">Recientes<button type="button" class="rclr" data-clr>Borrar</button></div>`+cur.map((r,i)=>`<button class="res" data-i="${i}"><span class="k">${esc(r.k)}</span><span class="m">${resBody(r,null)}</span></button>`).join('');
  rbox.hidden=false;
}
function showResults(){
  const q=qi.value.trim();if(!q){showRecent();return}
  const all=searchAll(q);const Q=mkQ(q);cur=capRes(all);sel=0;
  const cnt={};all.forEach(r=>cnt[r.k]=(cnt[r.k]||0)+1);
  rbox.innerHTML=cur.length?(cur[0].fuzzy?`<div class="noresult" style="padding-bottom:4px">Nada coincide exactamente con «${esc(q)}». Parecidos:</div>`:'')+cur.map((r,i)=>`${r.top?'<div class="rgh">Coincidencia exacta</div>':i===0||cur[i-1].top||cur[i-1].k!==r.k?`<div class="rgh">${GN[r.k]}${cnt[r.k]>1?` · ${cnt[r.k]}`:''}</div>`:''}<button class="res${i===0?' best sel':''}" data-i="${i}"><span class="k">${i===0?'Mejor':esc(r.k)}</span><span class="m">${resBody(r,Q)}</span></button>`).join('')+(all.length>cur.length?`<button type="button" class="resall" data-all>Ver los ${all.length} resultados</button>`:'')
   :`<div class="noresult">Nada coincide con «${esc(q)}». Prueba con parte del tag (ST24, P05-32, 1CC01), el tag otros o una palabra de la descripción, en español o en inglés (bomba lastre, bilge pump).</div>`;
  rbox.hidden=false;
}
function closeResults(){rbox.hidden=true}
function pick(i){const r=cur[i];if(!r)return;const [v,...rest]=r.g.split('|');const id=rest.join('|');
  RECENT=[{k:r.k,g:r.g,t:r.t,s:r.s,tags:r.tags||[]},...RECENT.filter(x=>x.g!==r.g)].slice(0,8);LS.set('nb806_recent',RECENT);
  qi.blur();go({v,id:v==='sig'?+id:id})}
let tmr;qi.addEventListener('input',()=>{clearTimeout(tmr);tmr=setTimeout(showResults,120)});
qi.addEventListener('focus',()=>showResults());
qi.addEventListener('keydown',e=>{
  if(rbox.hidden)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();sel=Math.max(0,Math.min(cur.length-1,sel+(e.key==='ArrowDown'?1:-1)));rbox.querySelectorAll('.res').forEach(b=>b.classList.toggle('sel',+b.dataset.i===sel));rbox.querySelector('.res.sel')?.scrollIntoView({block:'nearest'})}
  if(e.key==='Enter'){e.preventDefault();if(e.shiftKey&&qi.value.trim()){const q=qi.value.trim();qi.blur();go({v:'find',id:q});return}if(sel>=0)pick(sel)}
  if(e.key==='Escape'){closeResults();qi.blur()}
});
rbox.addEventListener('click',e=>{
  if(e.target.closest('[data-clr]')){RECENT=[];LS.set('nb806_recent',RECENT);closeResults();return}
  if(e.target.closest('[data-all]')){const q=qi.value.trim();qi.blur();go({v:'find',id:q});return}
  const b=e.target.closest('[data-i]');if(b)pick(+b.dataset.i)});
document.addEventListener('click',e=>{if(!e.target.closest('.search'))closeResults()});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|TEXTAREA|SELECT/.test((document.activeElement||{}).tagName||'')){e.preventDefault();qi.focus();qi.select()}});
/* página con todos los resultados de una búsqueda */
let findType='',findQ='';
function vFind(q){
  q=String(q||'');if(findQ!==q){findQ=q;findType=''}
  const all=searchAll(q);const Q=mkQ(q);const cnt={};all.forEach(r=>cnt[r.k]=(cnt[r.k]||0)+1);
  if(findType&&!cnt[findType])findType='';
  const list=findType?all.filter(r=>r.k===findType):all;const CAP=150;const shown=list.slice(0,CAP);
  return `<div class="head"><h1>Resultados de «${esc(q)}»</h1><div class="sub">${all.length} coincidencia${all.length===1?'':'s'}${all.length&&all[0].fuzzy?' parecidas (ninguna exacta)':''}</div></div>
  ${all.length?`<div class="chips"><button class="chipbtn ${findType?'':'on'}" data-ftype="">Todo · ${all.length}</button>${ORDER.filter(k=>cnt[k]).map(k=>`<button class="chipbtn ${findType===k?'on':''}" data-ftype="${k}">${GN[k]} · ${cnt[k]}</button>`).join('')}</div>
  <section class="card"><div class="list">${shown.map((r,i)=>`${i===0||shown[i-1].k!==r.k?`<div class="rgh" style="position:static;margin:${i?'10px':'0'} -4px 2px">${GN[r.k]} · ${cnt[r.k]}</div>`:''}<button class="row fres" data-go="${esc(r.g)}"><div class="main">${resBody(r,Q)}</div>${chev}</button>`).join('')}</div>${list.length>CAP?`<p class="note" style="margin-top:8px">Mostrando ${CAP} de ${list.length}. Afina la búsqueda o filtra por tipo.</p>`:''}</section>`
  :`<section class="card"><div class="empty">Nada coincide con «${esc(q)}». Prueba con parte del tag, el tag otros o una palabra de la descripción.</div></section>`}`;
}

/* ---------- documentación del barco (catálogo + PDF en el móvil, sin red) ---------- */
/* Los PDF y el catálogo se importan desde el almacenamiento del móvil a la memoria privada de la app (OPFS).
   No se publican: no están en GitHub. Cada PDF se guarda como docs/<id>.pdf; el índice de lo guardado va en localStorage. */
let docFil='',CAT=null,CATDOC={},CATSYS={},CAB2DOC={},EQ2SYS={},IO2DOC={},docF='',docImp=null,docDelArm=false;
let DSTORE=LS.get('nb806_docs',{});
const opfs=()=>navigator.storage&&navigator.storage.getDirectory?navigator.storage.getDirectory():Promise.reject(new Error('Este navegador no permite guardar archivos'));
async function opfsDir(n){return (await opfs()).getDirectoryHandle(n,{create:true})}
async function opfsWrite(dirName,name,src){const d=await opfsDir(dirName);const fh=await d.getFileHandle(name,{create:true});const w=await fh.createWritable();if(src instanceof Blob)await src.stream().pipeTo(w);else if(src&&src.pipeTo)await src.pipeTo(w);else{await w.write(src);await w.close()}}
/* ZIP (por si el selector de carpetas no funciona): se lee sin descomprimir todo a memoria; admite stored, deflate y zip64 */
async function zipEntries(file){
  const tl=Math.min(file.size,65557);const tail=new DataView(await file.slice(file.size-tl).arrayBuffer());let p=-1;
  for(let i=tl-22;i>=0;i--)if(tail.getUint32(i,true)===0x06054b50){p=i;break}
  if(p<0)throw new Error(file.name+' no es un ZIP válido');
  let cnt=tail.getUint16(p+10,true),cdSize=tail.getUint32(p+12,true),cdOff=tail.getUint32(p+16,true);
  if((cdOff===0xffffffff||cnt===0xffff||cdSize===0xffffffff)&&p>=20&&tail.getUint32(p-20,true)===0x07064b50){
    const o64=Number(tail.getBigUint64(p-20+8,true));const e=new DataView(await file.slice(o64,o64+56).arrayBuffer());
    cnt=Number(e.getBigUint64(32,true));cdSize=Number(e.getBigUint64(40,true));cdOff=Number(e.getBigUint64(48,true))}
  const cd=new DataView(await file.slice(cdOff,cdOff+cdSize).arrayBuffer());const out=[];let q=0;
  while(q+46<=cd.byteLength&&cd.getUint32(q,true)===0x02014b50){
    const fl=cd.getUint16(q+8,true),meth=cd.getUint16(q+10,true);let cs=cd.getUint32(q+20,true),us=cd.getUint32(q+24,true);
    const nl=cd.getUint16(q+28,true),xl=cd.getUint16(q+30,true),cl=cd.getUint16(q+32,true);let lho=cd.getUint32(q+42,true);
    const nb=new Uint8Array(cd.buffer,cd.byteOffset+q+46,nl);const name=new TextDecoder(fl&0x800?'utf-8':'windows-1252').decode(nb);
    let x=q+46+nl;const xe=x+xl;while(x+4<=xe){const id=cd.getUint16(x,true),sz=cd.getUint16(x+2,true);if(id===1){let y=x+4;if(us===0xffffffff){us=Number(cd.getBigUint64(y,true));y+=8}if(cs===0xffffffff){cs=Number(cd.getBigUint64(y,true));y+=8}if(lho===0xffffffff){lho=Number(cd.getBigUint64(y,true))}}x+=4+sz}
    if(!name.endsWith('/'))out.push({name:name.split('/').pop(),rel:name,size:us,stream:async()=>{const h=new DataView(await file.slice(lho,lho+30).arrayBuffer());const st=lho+30+h.getUint16(26,true)+h.getUint16(28,true);const raw=file.slice(st,st+cs);if(meth===0)return raw.stream();if(meth===8)return raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));throw new Error('Compresión no admitida en '+name)}});
    q+=46+nl+xl+cl}
  return out}
async function opfsFile(dirName,name){const d=await opfsDir(dirName);return (await d.getFileHandle(name)).getFile()}
function setCat(c){
  CAT=c;CATDOC={};CATSYS={};CAB2DOC={};EQ2SYS={};IO2DOC={};
  for(const s of c.sistemas){CATSYS[s.id]=s;for(const k of s.eq||[])(EQ2SYS[k]=EQ2SYS[k]||[]).push(s.id);
    for(const d of s.docs){d.sys=s.id;CATDOC[d.id]=d;for(const t of d.cables||[])(CAB2DOC[t]=CAB2DOC[t]||[]).push(d.id);for(const t of d.io||[])(IO2DOC[t]=IO2DOC[t]||[]).push(d.id)}}
  for(let i=IDX.length-1;i>=0;i--)if(IDX[i].k==='Sistema'||IDX[i].k==='Documento')IDX.splice(i,1);
  for(const s of c.sistemas)addIdx({k:'Sistema',g:`dsys|${s.id}`,tx:norm([s.id,s.nombre,s.alias,s.sumin,s.sfi&&('sfi '+s.sfi)].filter(Boolean).join(' ')),t:`${s.num.length===3?s.num+' · ':''}${s.nombre}`,s:`${s.sumin} · ${s.n_docs} documento${s.n_docs===1?'':'s'}`,w:3},[s.sfi,s.num.length===3?s.num:'']);
  for(const d of Object.values(CATDOC)){const s=CATSYS[d.sys];const fn=d.ruta.split('/').pop().replace(/\.pdf$/i,'');
    addIdx({k:'Documento',g:`doc|${d.id}`,tx:norm([d.titulo,d.num,fn,s.nombre,s.sumin,d.tipo].join(' ')),t:d.titulo,s:`${d.num?d.num+(d.rev?' rev '+d.rev:'')+' · ':''}${s.nombre}${d.estado!=='vigente'?' · '+d.estado:''}`,w:d.estado==='vigente'?(d.master?3:2):0},[d.num,fn])}
}
async function loadCat(){try{const f=await opfsFile('cat','catalogo.json');setCat(JSON.parse(await f.text()));const v=stack[stack.length-1].v;if(['docs','dsys','doc','eq','cable'].includes(v))render()}catch(e){}}
const dHave=id=>!!DSTORE[id];
const fmtMB=b=>b>=1e9?(b/1e9).toFixed(2)+' GB':(b/1e6).toFixed(b>=1e8?0:1)+' MB';
const DQ={texto:'',vectorial:'sin texto',imagen:'imagen',parcial:'texto parcial'};
const sysCount=s=>s.docs.filter(d=>dHave(d.id)).length;
function docRow(d,opt={}){
  const s=CATSYS[d.sys];const est=d.estado!=='vigente'?pill([d.estado,'warn']):'';
  return `<div class="crow"><button class="row" data-go="doc|${d.id}"><div class="main"><div class="ttl">${d.master?pill(['Master','acc'])+' ':''}${esc(d.titulo)} ${est}</div><div class="meta">${d.num?`<span class="mono">${esc(d.num)}${d.rev?' rev '+esc(d.rev):''}</span> · `:''}${esc(d.tipo)} · ${d.hojas} hoja${d.hojas===1?'':'s'}${DQ[d.q]?' · '+DQ[d.q]:''}${opt.sys?` · ${esc(s.nombre)}`:''}${opt.n?` · ${opt.n}`:''}</div></div>${chev}</button>${dHave(d.id)?`<button class="btn" data-dopen="${d.id}" aria-label="Abrir PDF">PDF</button>`:'<span class="note" style="white-space:nowrap;padding-right:6px">no importado</span>'}</div>`;
}
function docStatus(){
  const tot=CAT?Object.keys(CATDOC).length:0;const have=CAT?Object.keys(CATDOC).filter(dHave).length:0;
  const orphan=Object.keys(DSTORE).filter(id=>!CATDOC[id]).length;const bytes=Object.values(DSTORE).reduce((a,b)=>a+(+b||0),0);
  return {tot,have,orphan,bytes};
}
function vDocs(){
  if(!CAT)return `<div class="head"><h1>Documentación</h1><div class="sub">Masters, esquemas, arrancadores y planos del barco, consultables sin red.</div></div>
   <section class="card"><h2>Primera carga</h2><p>Copia la carpeta <b>MASTER 806-807</b> al móvil (con el archivo <span class="mono">catalogo_806.json</span> que va dentro) y pulsa <b>Importar carpeta</b>. Los PDF se copian a la memoria interna de la app: después puedes borrar la copia de la carpeta del móvil.</p>${impButtons()}<div id="docprog"></div></section>`;
  const st=docStatus();const q=norm(docF);
  const list=CAT.sistemas.filter(s=>!q||norm([s.id,s.nombre,s.alias,s.sumin,s.sfi,...s.docs.map(d=>d.titulo+' '+d.num)].join(' ')).includes(q));
  return `<div class="head"><h1>Documentación</h1><div class="sub">${CAT.sistemas.length} sistemas · ${st.tot} documentos · en el móvil ${st.have}/${st.tot} (${fmtMB(st.bytes)}) · catálogo ${esc(CAT.version)}</div></div>
  ${st.have<st.tot?`<div class="banner info">Faltan ${st.tot-st.have} PDF por importar. Puedes importar la carpeta completa otra vez: los que ya están no se vuelven a copiar.</div>`:''}
  ${RDOCS.filter(id=>CATDOC[id]).length?`<section class="card" style="margin-bottom:12px"><h2>Abiertos hace poco</h2><div class="list">${RDOCS.filter(id=>CATDOC[id]).slice(0,4).map(id=>docRow(CATDOC[id],{sys:true})).join('')}</div></section>`:''}
  <input id="docf" class="filter" placeholder="Filtrar: lastre, MSB, Uptime, 802, arrancador…" value="${esc(docF)}">
  <div class="chips">${[['','Todos'],['pro','Proelsur'],['pdf','En el móvil'],['pid','P&ID']].map(([k,l])=>`<button class="chipbtn ${docFil===k?'on':''}" data-dfil="${k}">${l}</button>`).join('')}</div>
  ${docFil==='pid'?`<section class="card"><div class="list">${Object.values(CATDOC).filter(d=>d.pid&&(!q||norm(d.titulo+' '+d.num).includes(q))).sort((a,b)=>a.num.localeCompare(b.num)).map(d=>docRow(d,{n:insOfPid(d.pid).length?insOfPid(d.pid).length+' instrumentos':''})).join('')}</div></section>`:
  `<section class="card"><div class="list">${list.filter(s=>docFil!=='pro'||/proelsur/i.test(s.sumin+s.id)).filter(s=>docFil!=='pdf'||sysCount(s)).map(s=>{const n=sysCount(s);return `<button class="row" data-go="dsys|${esc(s.id)}"><div class="main"><div class="ttl">${s.num.length===3?`<span class="mono">${s.num}</span> · `:''}${esc(s.nombre)}</div><div class="meta">${esc(s.sumin)} · ${s.n_docs} doc. · ${n===s.n_docs?'✓ en el móvil':n?`${n}/${s.n_docs} en el móvil`:'sin importar'}</div></div>${chev}</button>`}).join('')||'<div class="empty">Ningún sistema coincide.</div>'}</div></section>`}
  <section class="card" style="margin-top:12px"><h2>Importar o actualizar</h2><p class="note">Para una revisión nueva: mete el PDF en su carpeta del PC junto con el catálogo actualizado, cópialos al móvil e impórtalos. Solo se copian los archivos nuevos o cambiados.</p>${impButtons()}<div id="docprog"></div>
  ${st.orphan?`<p class="note" style="margin-top:8px">${st.orphan} PDF guardados ya no están en el catálogo (revisiones sustituidas).</p><div class="actions"><button class="btn" data-dact="orphans">Borrar los que sobran</button></div>`:''}
  <div class="actions" style="margin-top:10px"><button class="btn danger" data-dact="wipe">${docDelArm?'Pulsa otra vez para borrar todo':'Borrar documentación del móvil'}</button></div></section>`;
}
function impButtons(){return `<div class="actions"><label class="btn pri">Importar carpeta<input type="file" id="dimpdir" webkitdirectory multiple hidden></label><label class="btn">Importar ZIP o archivos<input type="file" id="dimpf" multiple hidden></label></div>
 <details class="note" style="margin-top:8px"><summary>Cómo se elige la carpeta en Android</summary><ol style="margin:6px 0 0;padding-left:18px"><li>Pulsa <b>Importar carpeta</b>: se abre el selector en modo carpeta. Los archivos salen en gris o no salen; es normal.</li><li>Entra en <b>MASTER 806-807</b> (sin entrar en sus subcarpetas) y pulsa <b>Usar esta carpeta</b> abajo, y luego <b>Permitir</b>.</li><li>Si tu móvil no deja elegir carpetas: en el PC haz clic derecho en MASTER 806-807 › Enviar a › Carpeta comprimida (zip), copia el ZIP al móvil y usa <b>Importar ZIP o archivos</b>.</li></ol></details>`}
function vDsys(id){
  const s=CATSYS[id];if(!s)return CAT?'<div class="banner bad">Sistema no encontrado en el catálogo.</div>':vDocs();
  const vig=s.docs.filter(d=>d.estado==='vigente'),old=s.docs.filter(d=>d.estado!=='vigente');
  const eqs=(s.eq||[]).filter(k=>D.eq[k]);const ioN=s.n_io;
  return `<div class="head"><h1>${esc(s.nombre)}</h1><div class="sub">${s.num.length===3?`<span class="mono">${s.num}</span> · `:''}${esc(s.sumin)} · ${esc(s.alias||'')}</div></div>
  <section class="card"><h2>En qué consiste</h2><p style="margin:0 0 10px">${esc(s.resumen)}</p><h2>Claves</h2><ol class="claves">${(s.claves||[]).filter(x=>x&&x!=='—').map(x=>`<li>${esc(x)}</li>`).join('')}</ol>
   <div class="chips" style="margin:10px 0 0">${eqs.length?`<span class="chip">${eqs.length} equipos en la cable list</span>`:''}${s.n_cab?`<span class="chip">${s.n_cab} cables</span>`:''}${ioN?`<button class="chipbtn" data-dact="iol|${esc(s.io[0])}">${ioN} señales en la IO list ›</button>`:''}<span class="chip">${s.hojas} hojas</span></div></section>
  <section class="card" style="margin-top:12px"><h2>Documentos vigentes · ${vig.length}</h2><div class="list">${vig.map(d=>docRow(d)).join('')||'<div class="empty">Ninguno.</div>'}</div></section>
  ${old.length?`<section class="card" style="margin-top:12px"><h2>Revisiones anteriores y obsoletos · ${old.length}</h2><div class="list">${old.map(d=>docRow(d)).join('')}</div></section>`:''}
  ${eqs.length?`<section class="card" style="margin-top:12px"><details><summary><h2 style="display:inline">Equipos del sistema · ${eqs.length}</h2></summary><div class="list" style="margin-top:6px">${eqs.slice(0,250).map(k=>`<button class="row" data-go="eq|${k}"><div class="main"><div class="ttl">${esc(eqName(k))}</div><div class="meta mono">${k} · ${esc(eqRoom(k)||'')}</div></div>${chev}</button>`).join('')}${eqs.length>250?`<p class="note">Mostrando 250 de ${eqs.length}. Usa el buscador para el resto.</p>`:''}</div></details></section>`:''}`;
}
function vDoc(id){
  const d=CATDOC[id];if(!d)return CAT?'<div class="banner bad">Documento no encontrado en el catálogo (puede que se haya sustituido por otra revisión).</div>':vDocs();
  const s=CATSYS[d.sys];const cab=d.cables||[];
  const twins=(d.copia||[]).map(r=>Object.values(CATDOC).find(x=>x.ruta===r)).filter(Boolean);
  return `<div class="head"><h1>${esc(d.titulo)}</h1><div class="sub">${d.master?pill(['Master','acc'])+' ':''}${d.estado!=='vigente'?pill([d.estado,'warn'])+' ':''}${d.num?`<span class="mono">${esc(d.num)}${d.rev?' rev '+esc(d.rev):''}</span> · `:''}${esc(d.tipo)} · ${d.hojas} hojas · ${d.mb} MB</div></div>
  <div class="actions" style="margin-bottom:12px">${dHave(d.id)?`<button class="btn pri" data-dopen="${d.id}">Abrir PDF</button><button class="btn" data-dshare="${d.id}">Abrir con otra app</button>`:`<span class="note">Este PDF no está en el móvil. Importa la carpeta desde la pestaña Docs.</span>`}</div>
  <div class="grid two">
   <section class="card"><h2>Resumen</h2><p style="margin:0">${esc(d.resumen||'—')}</p></section>
   <section class="card"><h2>Ficha</h2><dl class="kv"><dt>Sistema</dt><dd><button class="lnk" style="font-family:inherit" data-go="dsys|${esc(s.id)}">${esc(s.nombre)}</button></dd><dt>Suministrador</dt><dd>${esc(s.sumin)}</dd><dt>Formato</dt><dd>${({texto:'Texto buscable',vectorial:'Plano vectorial (texto como dibujo)',imagen:'Escaneado / imagen',parcial:'Texto en parte de las hojas'})[d.q]}</dd><dt>Archivo</dt><dd class="mono" style="overflow-wrap:anywhere;font-size:12.5px">${esc(d.ruta)}</dd>${twins.length?`<dt>Copias</dt><dd>${twins.map(x=>`<button class="lnk" data-go="doc|${x.id}">${esc(CATSYS[x.sys].nombre)}</button>`).join(', ')}</dd>`:''}</dl></section>
   ${cab.length?`<section class="card full"><h2>Cables de la cable list que aparecen · ${cab.length}</h2><div class="chips" style="margin:0">${cab.map(t=>`<button class="chipbtn mono" data-go="cable|${esc(t)}">${esc(t)}</button>`).join('')}</div></section>`:''}
   ${d.pid&&insOfPid(d.pid).length?`<section class="card full"><h2>Instrumentos en este plano · ${insOfPid(d.pid).length}</h2><div class="list">${insOfPid(d.pid).map(([r,i])=>`<button class="row" data-go="ins|${i}"><div class="main"><div class="ttl mono">${esc(r[3])}</div><div class="meta">${esc(r[5])} · ${esc(r[6])}</div></div>${chev}</button>`).join('')}</div></section>`:''}
   ${(d.io||[]).length?`<section class="card full"><h2>Tags de la IO list · ${d.io.length}</h2><p class="note">Búscalos con el buscador de arriba.</p><div class="mono" style="font-size:12.5px;overflow-wrap:anywhere">${d.io.slice(0,300).map(esc).join(' · ')}${d.io.length>300?' …':''}</div></section>`:''}
  </div>`;
}
function docsCardEq(k){
  if(!CAT)return '';const sy=EQ2SYS[k]||[];const cn={};
  for(const t of cablesOfEq(k))for(const id of CAB2DOC[t]||[])cn[id]=(cn[id]||0)+1;
  const ds=Object.keys(cn).map(id=>CATDOC[id]).filter(d=>d&&d.estado==='vigente').sort((a,b)=>cn[b.id]-cn[a.id]||!!b.master-!!a.master).slice(0,10);
  if(!sy.length&&!ds.length)return '';
  return `<section class="card" style="margin-top:12px"><h2>Documentación</h2>${sy.map(id=>`<button class="row" data-go="dsys|${esc(id)}"><div class="main"><div class="ttl">${esc(CATSYS[id].nombre)}</div><div class="meta">${esc(CATSYS[id].sumin)} · ${CATSYS[id].n_docs} documentos</div></div>${chev}</button>`).join('')}
   ${ds.length?`<div class="list">${ds.map(d=>docRow(d,{sys:true,n:`${cn[d.id]} cable${cn[d.id]>1?'s':''} de este equipo`})).join('')}</div>`:''}</section>`;
}
function docsCardCab(t){
  if(!CAT)return '';const ds=(CAB2DOC[t]||[]).map(id=>CATDOC[id]).filter(Boolean).sort((a,b)=>(a.estado!=='vigente')-(b.estado!=='vigente')||!!b.master-!!a.master);
  if(!ds.length)return '';
  return `<section class="card" style="margin-top:12px"><h2>Aparece en · ${ds.length} documento${ds.length>1?'s':''}</h2><div class="list">${ds.map(d=>docRow(d,{sys:true})).join('')}</div></section>`;
}
/* importación */
function progress(html){const p=$('#docprog');if(p)p.innerHTML=html}
const pkey=x=>String(x||'').toLowerCase().replace(/\\/g,'/').replace(/[^a-z0-9\/]/g,'');
async function importDocs(fileList){
  if(docImp){toast('Ya hay una importación en curso.',true);return}
  const picked=[...fileList];
  if(!picked.length){progress(`<div class="banner bad" style="margin-top:10px">No ha llegado ningún archivo. Si estabas en el selector de carpetas, entra en MASTER 806-807 y pulsa «Usar esta carpeta» y «Permitir». Si tu móvil no lo permite, usa el ZIP.</div>`);return}
  docImp={n:0};
  try{
    try{await navigator.storage.persist()}catch(e){}
    let items=[];
    for(const f of picked){
      if(/\.zip$/i.test(f.name)){progress(`<div class="note" style="margin-top:10px">Leyendo ${esc(f.name)}…</div>`);items=items.concat(await zipEntries(f))}
      else items.push({name:f.name,rel:f.webkitRelativePath||'',size:f.size,stream:async()=>f.stream(),file:f});
    }
    const pdfs=items.filter(f=>/\.pdf$/i.test(f.name));const cfs=items.filter(f=>/^catalogo.*\.json$/i.test(f.name));
    progress(`<div class="note" style="margin-top:10px">Recibidos ${picked.length} archivo${picked.length===1?'':'s'}: ${pdfs.length} PDF${cfs.length?' y el catálogo':' (sin catálogo)'}.</div>`);
    if(cfs.length){const cf=cfs[0];const txt=cf.file?await cf.file.text():await new Response(await cf.stream()).text();let c;try{c=JSON.parse(txt)}catch(e){throw new Error('El catálogo no es un JSON válido')}
      if(!c.sistemas)throw new Error('El archivo '+cf.name+' no es un catálogo de la app');
      await opfsWrite('cat','catalogo.json',txt);setCat(c);}
    if(!CAT)throw new Error('Falta el catálogo (catalogo_806.json). Tiene que estar dentro de la carpeta o del ZIP.');
    if(!pdfs.length)throw new Error('No ha llegado ningún PDF. Comprueba que eliges la carpeta MASTER 806-807 completa.');
    const byPath={},byNS={},nsCount={};
    for(const d of Object.values(CATDOC)){byPath[pkey(d.ruta)]=d;const fn=pkey(d.ruta.split('/').pop());nsCount[fn]=(nsCount[fn]||0)+1;byNS[fn]=d}
    let ok=0,skip=0,nomatch=0,err=0,bytes=0;const total=pdfs.reduce((a,f)=>a+f.size,0);const t0=Date.now();const miss=[];
    for(const f of pdfs){
      const rp=pkey(f.rel).split('/');let d=null;
      for(let i=0;i<rp.length-1&&!d;i++)d=byPath[rp.slice(i).join('/')];
      if(!d){const fn=pkey(f.name);if(nsCount[fn]===1)d=byNS[fn]}
      if(!d){nomatch++;bytes+=f.size;if(miss.length<5)miss.push(f.rel||f.name);continue}
      if(DSTORE[d.id]===f.size){skip++;bytes+=f.size;continue}
      try{try{await opfsWrite('docs',d.id+'.pdf',await f.stream())}catch(e1){if(!f.file)throw e1;await opfsWrite('docs',d.id+'.pdf',new Uint8Array(await f.file.arrayBuffer()))}DSTORE[d.id]=f.size;LS.set('nb806_docs',DSTORE);ok++}catch(e){err++;docImp.last=(f.name+': '+e.message)}
      bytes+=f.size;
      progress(`<div class="note" style="margin-top:10px">Copiando ${ok+skip+nomatch+err} de ${pdfs.length} · ${fmtMB(bytes)} de ${fmtMB(total)}</div><progress value="${bytes}" max="${total}" style="width:100%"></progress>`);
    }
    LS.set('nb806_docs',DSTORE);
    const msg=`${ok} PDF copiados${skip?`, ${skip} ya estaban`:''}${nomatch?`, ${nomatch} no están en el catálogo (p. ej. ${miss.map(esc).join('; ')})`:''}${err?`, ${err} con error (${esc(docImp.last||'')})`:''} · ${Math.round((Date.now()-t0)/1000)} s`;
    docImp=null;render();progress(`<div class="banner ${err?'bad':'info'}" style="margin-top:10px">${msg}</div>`);toast(err?'Importación con errores':'Documentación importada',!!err);
  }catch(e){docImp=null;render();progress(`<div class="banner bad" style="margin-top:10px">${esc(e.message)}</div>`)}
}
main.addEventListener('change',e=>{const x=e.target;if(x.id==='dimpdir'||x.id==='dimpf'){importDocs(x.files);x.value=''}});
main.addEventListener('input',e=>{if(e.target.id==='docf'){docF=e.target.value;const pos=e.target.selectionStart;render();const f=$('#docf');f.focus();f.setSelectionRange(pos,pos)}});
main.addEventListener('click',async e=>{
  const o=e.target.closest('[data-dopen]');if(o){e.stopPropagation();openPdf(o.dataset.dopen);return}
  const sh=e.target.closest('[data-dshare]');if(sh){const d=CATDOC[sh.dataset.dshare];try{const f=await opfsFile('docs',d.id+'.pdf');const file=new File([f],d.ruta.split('/').pop(),{type:'application/pdf'});if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:d.titulo});else{const u=URL.createObjectURL(file);const a=document.createElement('a');a.href=u;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000)}}catch(err){if(err.name!=='AbortError')toast('No se ha podido abrir fuera de la app.',true)}return}
  const df=e.target.closest('[data-dfil]');if(df){docFil=df.dataset.dfil;render();return}
  const a=e.target.closest('[data-dact]');if(!a)return;const [act,arg]=a.dataset.dact.split('|');
  if(act==='iol'){iolSet='all';iolQ=arg;go({v:'iol'});return}
  if(act==='orphans'){const d=await opfsDir('docs');let n=0;for(const id of Object.keys(DSTORE))if(!CATDOC[id]){try{await d.removeEntry(id+'.pdf')}catch(_){}delete DSTORE[id];n++}LS.set('nb806_docs',DSTORE);toast(n+' PDF borrados');render();return}
  if(act==='wipe'){if(!docDelArm){docDelArm=true;render();setTimeout(()=>{docDelArm=false;if(stack[stack.length-1].v==='docs')render()},4000);return}
    docDelArm=false;try{const r=await opfs();for(const n of ['docs','cat'])try{await r.removeEntry(n,{recursive:true})}catch(_){}}catch(_){}DSTORE={};LS.set('nb806_docs',DSTORE);CAT=null;CATDOC={};CATSYS={};for(let i=IDX.length-1;i>=0;i--)if(IDX[i].k==='Sistema'||IDX[i].k==='Documento')IDX.splice(i,1);toast('Documentación borrada del móvil');render()}
});
/* visor PDF (pdf.js, sin red): arrastrar con un dedo, pellizcar para zoom, deslizar para cambiar de hoja, doble toque */
let PDFJS=null;const PV={doc:null,n:1,z:1,id:null,tok:0};let PGMEM=LS.get('nb806_pg',{});let RDOCS=LS.get('nb806_rdocs',[]);if(!Array.isArray(RDOCS))RDOCS=[];
async function pdfjsLib(){if(!PDFJS){PDFJS=await import('./lib/pdfjs/pdf.min.mjs');PDFJS.GlobalWorkerOptions.workerSrc='lib/pdfjs/pdf.worker.min.mjs'}return PDFJS}
function pvClose(){const v=$('#pdfv');if(!v)return;v.hidden=true;document.body.style.overflow='';if(PV.doc){PV.doc.destroy();PV.doc=null}if(['docs','dsys','doc','equipos'].includes(stack[stack.length-1].v))render()}
function pvGo(n){if(!PV.doc)return;n=Math.max(1,Math.min(PV.doc.numPages,n));if(n===PV.n)return;PV.n=n;PGMEM[PV.id]=n;LS.set('nb806_pg',PGMEM);PV.z=1;pvRender()}
function pvEl(){let v=$('#pdfv');if(v)return v;v=document.createElement('div');v.id='pdfv';v.hidden=true;
  v.innerHTML=`<div class="pvbar"><button class="btn" data-pv="close" aria-label="Cerrar">✕</button><div class="pvt" id="pvt"></div><div class="pvnav"><button class="btn" data-pv="prev" aria-label="Hoja anterior">‹</button><input id="pvn" inputmode="numeric" aria-label="Hoja"><span id="pvN" class="note"></span><button class="btn" data-pv="next" aria-label="Hoja siguiente">›</button></div><div class="pvzoom"><button class="btn" data-pv="zo" aria-label="Alejar">−</button><span id="pvz" class="note"></span><button class="btn" data-pv="zi" aria-label="Acercar">+</button><button class="btn" data-pv="fit" aria-label="Ajustar a pantalla">⤢</button></div></div><div class="pvbody" id="pvb"><div id="pvw"><canvas id="pvc"></canvas></div><div id="pvmsg" class="note"></div></div><div class="pvhint" id="pvhint">Pellizca para ampliar · arrastra para moverte · desliza para cambiar de hoja</div>`;
  document.body.appendChild(v);
  v.addEventListener('click',e=>{const b=e.target.closest('[data-pv]');if(!b)return;const a=b.dataset.pv;const bb=$('#pvb');
    if(a==='close'){if(history.state&&history.state.pv){history.back();return}pvClose();return}
    if(a==='prev')pvGo(PV.n-1);if(a==='next')pvGo(PV.n+1);
    const mid={px:bb.clientWidth/2,py:bb.clientHeight/2};
    if(a==='zi')pvZoom(PV.z*1.6,mid);if(a==='zo')pvZoom(PV.z/1.6,mid);if(a==='fit'){PV.z=1;pvRender()}});
  v.querySelector('#pvn').addEventListener('change',e=>{const n=parseInt(e.target.value,10);if(PV.doc&&n>=1&&n<=PV.doc.numPages)pvGo(n);else e.target.value=PV.n});
  /* gestos táctiles */
  const b=v.querySelector('#pvb');const pts=new Map();let g=null,lastTap=0;
  const rel=e=>{const r=b.getBoundingClientRect();return {px:e.clientX-r.left,py:e.clientY-r.top}};
  b.addEventListener("pointerdown",e=>{try{b.setPointerCapture(e.pointerId)}catch(_){}pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===1){g={t:'pan',x0:e.clientX,y0:e.clientY,sl:b.scrollLeft,st:b.scrollTop,t0:Date.now(),moved:false}}
    if(pts.size===2){const [p1,p2]=[...pts.values()];const d=Math.hypot(p1.x-p2.x,p1.y-p2.y);const r=b.getBoundingClientRect();g={t:'pinch',d0:d,px:(p1.x+p2.x)/2-r.left,py:(p1.y+p2.y)/2-r.top,r:1}}});
  b.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId)||!g)return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(g.t==='pan'&&pts.size===1){const dx=e.clientX-g.x0,dy=e.clientY-g.y0;if(Math.abs(dx)+Math.abs(dy)>6)g.moved=true;b.scrollLeft=g.sl-dx;b.scrollTop=g.st-dy}
    if(g.t==='pinch'&&pts.size===2){const [p1,p2]=[...pts.values()];const d=Math.hypot(p1.x-p2.x,p1.y-p2.y);let r=d/g.d0;r=Math.max(1/PV.z,Math.min(8/PV.z,r));g.r=r;
      const w=$('#pvw');const ox=b.scrollLeft+g.px-w.offsetLeft,oy=b.scrollTop+g.py-w.offsetTop;w.style.transformOrigin=`${ox}px ${oy}px`;w.style.transform=`scale(${r})`}});
  const end=e=>{if(!pts.has(e.pointerId))return;pts.delete(e.pointerId);if(!g)return;
    if(g.t==='pinch'&&pts.size<2){const w=$('#pvw');const r=g.r;const a={px:g.px,py:g.py};g=null;w.style.transform='';if(Math.abs(r-1)>.03)pvZoom(PV.z*r,a);return}
    if(g.t==='pan'&&pts.size===0){const dx=e.clientX-g.x0,dy=e.clientY-g.y0,dt=Date.now()-g.t0;
      if(!g.moved&&dt<250){const now=Date.now();if(now-lastTap<320){pvZoom(PV.z>1.05?1:2.5,rel(e));lastTap=0}else lastTap=now}
      else if(Math.abs(dx)>70&&Math.abs(dx)>2*Math.abs(dy)&&dt<600&&b.scrollWidth<=b.clientWidth+4)pvGo(PV.n+(dx<0?1:-1));
      g=null}};
  b.addEventListener('pointerup',end);b.addEventListener('pointercancel',end);
  b.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();pvZoom(PV.z*(e.deltaY<0?1.2:1/1.2),rel(e))},{passive:false});
  return v}
async function openPdf(id,page){
  const d=CATDOC[id];const v=pvEl();if(v.hidden){try{history.pushState({nb806:[...stack],pv:1},'')}catch(_){}}v.hidden=false;document.body.style.overflow='hidden';
  RDOCS=[id,...RDOCS.filter(x=>x!==id)].slice(0,8);LS.set('nb806_rdocs',RDOCS);
  $('#pvt').textContent=d.titulo;$('#pvmsg').textContent='Abriendo…';$('#pvc').hidden=true;PV.n=page||PGMEM[id]||1;PV.z=1;PV.id=id;
  const h=$('#pvhint');h.hidden=!!LS.get('nb806_pvhint',0);if(!h.hidden){LS.set('nb806_pvhint',1);setTimeout(()=>h.hidden=true,4000)}
  try{const lib=await pdfjsLib();const f=await opfsFile('docs',id+'.pdf');const data=new Uint8Array(await f.arrayBuffer());
    if(PV.doc){PV.doc.destroy();PV.doc=null}
    PV.doc=await lib.getDocument({data,cMapUrl:'lib/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'lib/pdfjs/standard_fonts/',isEvalSupported:false}).promise;
    if(PV.n>PV.doc.numPages)PV.n=1;$('#pvN').textContent='/ '+PV.doc.numPages;await pvRender()}
  catch(e){$('#pvmsg').textContent=/NotFound/.test(e.name)?'El PDF ya no está en la memoria del móvil. Vuelve a importarlo desde la pestaña Docs.':'No se ha podido abrir: '+e.message;if(/NotFound/.test(e.name)){delete DSTORE[id];LS.set('nb806_docs',DSTORE)}}
}
function pvZoom(z,a){z=Math.max(1,Math.min(8,z));if(Math.abs(z-PV.z)<.01)return;const b=$('#pvb'),w=$('#pvw');
  const cx=b.scrollLeft+a.px-w.offsetLeft,cy=b.scrollTop+a.py-w.offsetTop;const r=z/PV.z;PV.z=z;pvRender({cx:cx*r,cy:cy*r,px:a.px,py:a.py})}
async function pvRender(anchor){
  if(!PV.doc)return;const tok=++PV.tok;const page=await PV.doc.getPage(PV.n);if(tok!==PV.tok)return;
  const b=$('#pvb'),c=$('#pvc'),w=$('#pvw');const w0=page.getViewport({scale:1});
  const fit=Math.min((b.clientWidth-8)/w0.width,(b.clientHeight-8)/w0.height);
  let css=fit*PV.z,dpr=Math.min(window.devicePixelRatio||1,2.5);
  const maxPx=16e6;if(w0.width*w0.height*css*css*dpr*dpr>maxPx)dpr=Math.max(.6,Math.sqrt(maxPx/(w0.width*w0.height*css*css)));
  const vp=page.getViewport({scale:css*dpr});
  const off=document.createElement('canvas');off.width=Math.floor(vp.width);off.height=Math.floor(vp.height);
  $('#pvmsg').textContent='';$('#pvn').value=PV.n;$('#pvz').textContent=Math.round(PV.z*100)+'%';
  const cw=Math.floor(vp.width/dpr),ch=Math.floor(vp.height/dpr);
  /* el lienzo se agranda ya (con la imagen anterior estirada) para que el zoom responda al instante */
  if(anchor&&!c.hidden){c.style.width=cw+'px';c.style.height=ch+'px';w.style.marginTop=Math.max(0,(b.clientHeight-ch)/2)+'px';b.scrollLeft=anchor.cx+w.offsetLeft-anchor.px;b.scrollTop=anchor.cy+w.offsetTop-anchor.py}
  try{await page.render({canvasContext:off.getContext('2d'),viewport:vp}).promise}catch(e){if(tok===PV.tok)$('#pvmsg').textContent='Error al dibujar la hoja.';return}
  if(tok!==PV.tok)return;
  c.width=off.width;c.height=off.height;c.getContext('2d').drawImage(off,0,0);c.style.width=cw+'px';c.style.height=ch+'px';c.hidden=false;
  w.style.marginTop=Math.max(0,(b.clientHeight-ch)/2)+'px';
  if(anchor){b.scrollLeft=anchor.cx+w.offsetLeft-anchor.px;b.scrollTop=anchor.cy+w.offsetTop-anchor.py}else{b.scrollTop=0;b.scrollLeft=0}
  if(PV.doc&&PV.n<PV.doc.numPages)PV.doc.getPage(PV.n+1).catch(()=>{});
}
document.addEventListener('keydown',e=>{const v=$('#pdfv');if(!v||v.hidden)return;if(e.key==='Escape')v.querySelector('[data-pv="close"]').click();if(e.key==='ArrowRight'&&e.target.id!=='pvn')pvGo(PV.n+1);if(e.key==='ArrowLeft'&&e.target.id!=='pvn')pvGo(PV.n-1)});
window.addEventListener('popstate',e=>{const v=$('#pdfv');if(v&&!v.hidden&&!(e.state&&e.state.pv))pvClose()});
/* P&ID: instrumento → esquema de tuberías; señal/IO → esquemas del mismo SFI */
const pidKey=s=>{const m=String(s||'').match(/806-(\d{3})-(\d{3})/);return m?`806-${m[1]}-${m[2]}`:''};
function pidDocsByKey(k){return k?Object.values(CATDOC).filter(d=>d.pid===k):[]}
function pidDocsBySfi(sfi){return sfi?Object.values(CATDOC).filter(d=>d.pid&&d.pid.slice(4,7)===sfi):[]}
function pidCard(ds,title,note){if(!CAT||!ds.length)return '';return `<section class="card" style="margin-top:12px"><h2>${title}</h2>${note?`<p class="note" style="margin:0 0 6px">${note}</p>`:''}<div class="list">${ds.map(d=>docRow(d)).join('')}</div></section>`}
function pidForIns(i){const r=INST[+i];if(!r)return '';const ds=pidDocsByKey(pidKey(r[2]));
  if(ds.length)return pidCard(ds,'Plano donde está · P&ID',`La lista de instrumentación lo sitúa en el ${esc(r[2])}.`);
  const sfi=(String(r[3]).match(/^(\d{3})\./)||[])[1];return pidCard(pidDocsBySfi(sfi),'Esquemas de tuberías del SFI '+(sfi||''),'La lista no indica plano; estos son los P&ID del mismo SFI.')}
function pidForTag(tag){const sfi=(String(tag||'').match(/^(\d{3})\./)||[])[1];return pidCard(pidDocsBySfi(sfi),'Esquemas de tuberías · SFI '+(sfi||''),'P&ID del astillero con el mismo SFI que el tag.')}
function insWithPid(id,html){const pc=pidForIns(id).replace('<section class="card" style="margin-top:12px">','<section class="card full">');const m='<section class="card full"><h2>Señales IAS';return html.includes(m)?html.replace(m,pc+m):html+pc}
function insOfPid(k){return k?INST.map((r,i)=>[r,i]).filter(([r])=>pidKey(r[2])===k):[]}
loadCat();

renderRole();
render();
if(!S.role)showGate();
initCaps();
})();
