/* Works in the background: opens the app without a signal, fetches photos from the server, shows notifications. */
'use strict';
const SERVER = 'https://dvfacility.tail6db2a3.ts.net:8443', SHELL = 'dv-shell-461b4c4a0ac6', FILES = ['app.js', 'apple-icon.png', 'badge.png', 'boot.js', 'hosted.css', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'index.html', 'manifest.webmanifest', 'phone.js', 'vendor/app.css', 'vendor/lucide.min.js'], HOME = new URL('./', self.location).href;
const box = () => new Promise((ok, no) => { const q = indexedDB.open('dv_app', 1); q.onupgradeneeded = () => q.result.createObjectStore('d'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const token = async () => { const d = await box(); try { return await new Promise(r => { const q = d.transaction('d').objectStore('d').get('token'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); } finally { d.close(); } };
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  let moved = false; // an older saved copy that still calls a previous server address can never connect, so it is reopened
  for (const k of await caches.keys()) if (k.startsWith('dv-shell-') && k !== SHELL) {
    const old = await (await caches.open(k)).match('boot.js'); if (old && !(await old.text()).includes(SERVER)) moved = true;
    await caches.delete(k);
  }
  await self.clients.claim();
  if (moved) for (const w of await self.clients.matchAll({type: 'window'})) if (w.url.startsWith(HOME)) w.navigate(w.url).catch(() => {}); // not awaited: the page waits for this step to end
})()));

/* The page has the person's permission to reach the server, so it fetches and hands the picture back. */
async function throughPage(id, path) {
  const w = id && await self.clients.get(id); if (!w) return null;
  return new Promise(done => { const m = new MessageChannel(); setTimeout(() => done(null), 30000); m.port1.onmessage = e => done(e.data); w.postMessage({photo: path}, [m.port2]); });
}
async function photo(path, id) {
  const c = await caches.open('dv-photos'), had = await c.match(path); if (had) return had;
  const p = await throughPage(id, path);
  if (p && p.blob) { const out = new Response(p.blob, {headers: {'Content-Type': p.blob.type || 'image/jpeg'}}); await c.put(path, out.clone()).catch(() => {}); return out; }
  if (p) return new Response('', {status: p.status || 504});
  const t = await token(); if (!t) return new Response('', {status: 401});
  try {
    const r = await fetch(SERVER + path, {mode: 'cors', credentials: 'omit', headers: {Authorization: 'Bearer ' + t, 'X-Home-App': '1'}}); if (!r.ok) return new Response('', {status: r.status});
    const out = new Response(await r.blob(), {headers: {'Content-Type': r.headers.get('Content-Type') || 'image/jpeg'}});
    await c.put(path, out.clone()).catch(() => {}); const keys = await c.keys(); if (keys.length > 400) await c.delete(keys[0]); return out;
  } catch { return new Response('', {status: 504}); }
}
async function shell(req) {
  const c = await caches.open(SHELL);
  if (req.mode === 'navigate') { // newest page when there is a signal, the saved one when there is not
    try { return await Promise.race([fetch(req), new Promise((_, no) => setTimeout(no, 3500))]); } catch { return (await c.match('index.html')) || Response.error(); }
  }
  return (await c.match(req, {ignoreSearch: true})) || fetch(req);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/^\/_blob\/[A-Za-z0-9]{8,64}$/.test(u.pathname)) e.respondWith(photo(u.pathname, e.clientId)); else if (u.href.startsWith(HOME)) e.respondWith(shell(e.request));
});

self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'DV Facility', {body: d.body || '', icon: 'icon-192.png', badge: 'badge.png', tag: d.page ? 'page-' + d.page : d.chat ? 'chat-' + d.chat : d.job ? 'job-' + d.job + '-' + (d.title || '') : undefined, renotify: !!(d.job || d.chat || d.page), vibrate: [120, 60, 120], data: {job: d.job || null, chat: d.chat || null, page: d.page || null}});
    try { await self.navigator.setAppBadge?.(); } catch { }
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const {job, chat, page} = e.notification.data || {};
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({type: 'window', includeUncontrolled: true})).find(c => c.url.startsWith(HOME));
    if (w) { await w.focus(); w.postMessage({job, chat, page}); } else await self.clients.openWindow(HOME + (job ? '?job=' + encodeURIComponent(job) : chat ? '?chat=' + encodeURIComponent(chat) : page ? '?page=' + encodeURIComponent(page) : ''));
  })());
});
self.addEventListener('pushsubscriptionchange', e => e.waitUntil((async () => {
  const o = e.oldSubscription, t = await token(); if (!o || !t) return;
  const s = await self.registration.pushManager.subscribe(o.options); await fetch(SERVER + '/_api/push', {method: 'POST', mode: 'cors', credentials: 'omit', headers: {Authorization: 'Bearer ' + t, 'X-Home-App': '1'}, body: JSON.stringify(s.toJSON())});
})()));
