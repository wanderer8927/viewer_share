// 파일을 고치면 아래 이름을 바꿔야 새 파일을 받습니다.
const CACHE = 'viewer-share-v3.06';
const ASSETS = ['./', 'index.html', 'theme.css', 'drag.js', 'app.js', 'sky.js', 'backup.js', 'shell.js', 'home.js', 'update.js', 'Terminal.html', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('viewer-share-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  // 앱 업데이트 확인(no-store)은 저장해 둔 옛 파일을 주지 않고 인터넷에서 받음
  if (e.request.method !== 'GET' || e.request.cache === 'no-store') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
