// 每次更新網站內容時，把版本號加 1，使用者手機才會換成新版
const CACHE_NAME = 'xiaosheng-pwa-v30';
const ASSETS = ['/', '/index.html', '/manifest.json', '/icon.svg', '/privacy-policy.html', '/guide-create-key.png', '/guide-copy-key.png', '/hanzi-writer.min.js', '/cedict-data.js', '/askzi_mode_manager.js', '/askzi_flashcards.js', '/askzi_learner_ui.js', '/tatoeba_short_pack.json', '/hsk_1_3.json', '/strokes/strokes_manifest.json', '/strokes/strokes_pack_01.json', '/strokes/strokes_pack_02.json', '/strokes/strokes_pack_03.json', '/strokes/strokes_pack_04.json', '/strokes/strokes_pack_05.json'];

// 頁面用到的外部資源（Tailwind、圖示、彩帶、字型），第一次連網時存下來，之後離線也能用
const CDN_HOSTS = ['cdn.tailwindcss.com', 'unpkg.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const CDN_URLS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js',
  'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js',
  'https://fonts.googleapis.com/earlyaccess/cwtexkai.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(ASSETS);
      // 外部資源抓不到也不要讓安裝失敗
      await Promise.all(
        CDN_URLS.map((url) =>
          fetch(url, { mode: 'no-cors' }).then((res) => cache.put(url, res)).catch(() => {})
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 開啟頁面：先連網拿最新版，沒網路就用存好的版本
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
    );
    return;
  }

  // 自己網站的檔案與外部資源：先用存好的，沒有才連網並順便存起來
  if (url.origin === self.location.origin || CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        });
      })
    );
  }
});
