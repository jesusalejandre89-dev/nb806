/* NB806 · arranque de la app instalable: clave de obra, descifrado, sincronización con Google Sheets y modo sin conexión */
(function(){
"use strict";
const CFG=window.NB_CFG||{};
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};
const $=s=>document.querySelector(s);
const boot=$('#boot');
const say=(t,bad)=>{const m=$('#bmsg');if(m){m.textContent=t||'';m.style.color=bad?'var(--bad)':'var(--muted)'}};
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');

/* ---------- service worker: la app se abre aunque no haya red ---------- */
let hadSW=!!(navigator.serviceWorker&&navigator.serviceWorker.controller);
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadSW)note('Hay una versión nueva de la app. Se usará la próxima vez que la abras.');hadSW=true});
}
function note(t){const n=document.createElement('div');n.className='bnote';n.textContent=t;n.onclick=()=>n.remove();document.body.appendChild(n);setTimeout(()=>n.remove(),9000)}

/* ---------- descifrado (AES-GCM, clave derivada con PBKDF2) ---------- */
let KEY=null,KSALT='';
async function deriveKey(pass,salt){
  const s=hex(salt)+'|'+pass;if(KEY&&KSALT===s)return KEY;
  const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
  KEY=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);KSALT=s;return KEY;
}
async function decrypt(url,pass){
  const r=await fetch(url,{cache:'no-cache'});if(!r.ok)throw new Error('nofile');
  const b=new Uint8Array(await r.arrayBuffer());
  const salt=b.slice(0,16),iv=b.slice(16,28),ct=b.slice(28);
  const key=await deriveKey(pass,salt);
  try{return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ct))}catch(e){throw new Error('clave')}
}
async function gunzip(u8){const ds=new DecompressionStream('gzip');const s=new Blob([u8]).stream().pipeThrough(ds);return new Uint8Array(await new Response(s).arrayBuffer())}

/* ---------- imágenes del plano: se descifran una vez y se guardan en la caché del móvil ---------- */
async function installImages(pass){
  if(!('caches' in window))return;
  if(LS.get('nb806_imgv','')===CFG.imgv)return;
  try{
    const b=await decrypt('img.enc',pass);
    const n=new DataView(b.buffer,b.byteOffset,4).getUint32(0);
    const idx=JSON.parse(new TextDecoder().decode(b.slice(4,4+n)));const base=4+n;
    const c=await caches.open('nb806-img');
    await Promise.all(Object.entries(idx).map(([p,[o,l]])=>c.put(new URL(p,location.href).href,new Response(b.slice(base+o,base+o+l),{headers:{'Content-Type':'image/webp'}}))));
    LS.set('nb806_imgv',CFG.imgv);
  }catch(e){}
}

/* ---------- base compartida: Google Sheets vía Apps Script ---------- */
let TOKEN='';
let SRV=LS.get('nb806_srv',{ts:0,cols:{}});
const listeners={};
const save=()=>LS.set('nb806_srv',SRV);
const snap=col=>({docs:Object.entries(SRV.cols[col]||{}).map(([id,d])=>({id,exists:true,data:()=>d,metadata:{}}))});
const notify=col=>(listeners[col]||[]).forEach(f=>{try{f(snap(col))}catch(e){}});
const syncUrl=()=>LS.get('nb806_sync','')||CFG.sync||'';
const hasSync=()=>/^https:\/\/script\.google(usercontent)?\.com\//.test(syncUrl());
async function api(method,body){
  if(!hasSync())throw {code:'offline',msg:'sin URL'};
  if(navigator.onLine===false)throw {code:'offline'};
  let r;
  try{
    if(method==='GET')r=await fetch(syncUrl()+'?t='+encodeURIComponent(TOKEN)+'&since='+(SRV.ts||0)+'&_='+Date.now(),{cache:'no-store',redirect:'follow'});
    else r=await fetch(syncUrl(),{method:'POST',body:JSON.stringify(Object.assign({t:TOKEN},body)),headers:{'Content-Type':'text/plain;charset=utf-8'},redirect:'follow'});
  }catch(e){throw {code:'offline'}}
  let j;try{j=await r.json()}catch(e){throw {code:'offline'}}
  if(j.error){if(j.error==='auth')authFail();throw {code:'server',msg:j.error}}
  return j;
}
let authWarned=false;
function authFail(){if(!authWarned){authWarned=true;note('La sincronización rechaza la clave de esta app. Revisa que la clave y el Apps Script sean los de la obra.')}}
let pulling=false;
async function pull(){
  if(pulling)return;pulling=true;
  try{
    const j=await api('GET');const ch=new Set();let mx=SRV.ts||0;
    for(const it of j.items||[]){const c=SRV.cols[it.col]=SRV.cols[it.col]||{};if(it.del)delete c[it.id];else c[it.id]=it.data;ch.add(it.col);if(it.ts>mx)mx=it.ts}
    SRV.ts=mx;save();ch.forEach(notify);
  }catch(e){}finally{pulling=false}
}
const db={collection:col=>({
  onSnapshot(f,err){(listeners[col]=listeners[col]||[]).push(f);setTimeout(()=>f(snap(col)),0);return()=>{listeners[col]=listeners[col].filter(x=>x!==f)}},
  doc:id=>({
    async set(data){await api('POST',{ops:[{op:'set',col,id,data}]});(SRV.cols[col]=SRV.cols[col]||{})[id]=JSON.parse(JSON.stringify(data));save();notify(col)},
    async delete(){await api('POST',{ops:[{op:'del',col,id}]});if(SRV.cols[col])delete SRV.cols[col][id];save();notify(col)}
  })
})};
let UID=LS.get('nb806_uid','');if(!UID){UID='p_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);LS.set('nb806_uid',UID)}
const user={id:async()=>UID,profiles:async ids=>{const u=SRV.cols._users||{};const o={};ids.forEach(i=>{if(u[i])o[i]={name:u[i].name}});return o}};
const downloads={save:async({filename,data})=>{const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(url);a.remove()},4000)}};
async function registerName(){
  const name=LS.get('nb806_name','');const u=(SRV.cols._users||{})[UID];
  if(name&&(!u||u.name!==name)){try{await db.collection('_users').doc(UID).set({name,at:new Date().toISOString()})}catch(e){}}
}
function startSync(){
  pull().then(registerName);
  setInterval(()=>{if(document.visibilityState==='visible')pull().then(registerName)},30000);
  window.addEventListener('online',()=>{setTimeout(()=>pull(),500)},{once:false});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')pull()});
}

/* ---------- pantalla de primera vez ---------- */
function form(err){
  boot.innerHTML=`<form class="bcard" id="bform"><div class="bt">NB806 Cableado</div><div class="bs">Primera vez en este móvil. Necesitas la clave de la obra; se queda guardada y después la app funciona sin internet.</div>
  <label for="bclave">Clave de la obra</label><input id="bclave" autocomplete="off" autocapitalize="off" spellcheck="false" value="${LS.get('nb806_clave','')||''}">
  <label for="bname">Tu nombre (sale en las pruebas y notas)</label><input id="bname" autocomplete="name" value="${(LS.get('nb806_name','')||'').replace(/"/g,'&quot;')}">
  <details><summary>Sincronización</summary><label for="bsync">Dirección del Apps Script (déjala vacía para usar la de la obra)</label><input id="bsync" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="${LS.get('nb806_sync','')||''}"></details>
  <div id="bmsg" class="bm" role="alert"></div><button class="bb" type="submit">Entrar</button></form>`;
  boot.hidden=false;if(err)say(err,true);
  $('#bform').addEventListener('submit',e=>{e.preventDefault();const c=$('#bclave').value.trim(),n=$('#bname').value.trim(),s=$('#bsync').value.trim();
    if(!c){say('Escribe la clave de la obra.',true);return}if(!n){say('Escribe tu nombre.',true);return}
    LS.set('nb806_clave',c);LS.set('nb806_name',n);if(s)LS.set('nb806_sync',s);else LS.del('nb806_sync');start()});
}
async function start(){
  const pass=LS.get('nb806_clave','');const name=LS.get('nb806_name','');
  if(!pass||!name){form();return}
  boot.innerHTML='<div class="bcard"><div class="bt">NB806 Cableado</div><div id="bmsg" class="bm">Abriendo…</div></div>';boot.hidden=false;
  let data;
  try{data=JSON.parse(new TextDecoder().decode(await gunzip(await decrypt('data.enc',pass))))}
  catch(e){if(e.message==='clave'){LS.del('nb806_clave');form('La clave no es correcta.')}else form('No se han podido cargar los datos. La primera vez hace falta internet; conéctate y vuelve a intentarlo.');return}
  TOKEN=hex(await crypto.subtle.digest('SHA-256',enc.encode('nb806sync|'+pass)));
  document.getElementById('data').textContent=JSON.stringify(data.d);
  document.getElementById('tkdata').textContent=JSON.stringify(data.tk);
  await installImages(pass);
  window.claude={use:async n=>n==='db'?db:n==='user'?user:n==='downloads'?downloads:null};
  window.NB_SYNC={has:hasSync,pull};
  const s=document.createElement('script');s.src='app.js?v='+encodeURIComponent(CFG.v||'');s.onload=()=>{boot.hidden=true;startSync()};s.onerror=()=>say('No se ha podido abrir la app.',true);document.body.appendChild(s);
}
start();
})();
