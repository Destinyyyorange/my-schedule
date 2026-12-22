/* Own files: network first, phone copy when offline. Fonts: phone copy first. Keeps the app's own files on the phone so it opens offline. Google data is never cached here. */
const V='v19',SHELL=['./','index.html','g.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','s1.png','s2.png','s3.png','s4.png','s5.png','s6.png','s7.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET')return;
 const own=u.origin===location.origin,font=/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);if(!own&&!font)return;
 e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:own});const net=fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}).catch(()=>hit);return own?net.then(r=>r||hit):hit||net}))});
