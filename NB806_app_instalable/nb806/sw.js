/* NB806 · service worker: la app se abre desde la memoria del móvil y se actualiza en segundo plano cuando hay red */
const V='nb806-202611291909';
const CORE=["./", "index.html", "config.js", "boot.js", "app.js", "data.enc", "img.enc", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "lib/jspdf.umd.min.js", "lib/jspdf.plugin.autotable.min.js"];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!=='nb806-img'&&k!=='nb806-rt').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==location.origin){
    if(/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)){
      e.respondWith(caches.open('nb806-rt').then(c=>c.match(req).then(m=>m||fetch(req).then(r=>{if(r.ok||r.type==='opaque')c.put(req,r.clone());return r}).catch(()=>m))));
    }
    return; /* sincronización con Google: siempre por la red */
  }
  if(url.pathname.includes('/img/')){
    e.respondWith(caches.open('nb806-img').then(c=>c.match(url.href)).then(m=>m||fetch(req)));return;
  }
  if(req.mode==='navigate'){
    e.respondWith(caches.open(V).then(c=>c.match('index.html')).then(m=>m||fetch(req)));return;
  }
  e.respondWith(caches.match(req,{ignoreSearch:true}).then(m=>m||fetch(req)));
});
