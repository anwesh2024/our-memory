const CACHE_NAME = 'gallery-permanent-cache-v2';

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(key => key !== CACHE_NAME && key.startsWith('gallery-permanent-cache-'))
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;

    // শুধুমাত্র ক্লাউডফ্লেয়ারের ছবিগুলো স্থায়ীভাবে ক্যাশ করবে (অফলাইনের মতো দ্রুত লোড ও ডাটা সেভ)
    if (req.url.includes('/api/image/')) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(req, { ignoreVary: true }).then(cachedResponse => {
                    if (cachedResponse) {
                        return cachedResponse;
                    }
                    return fetch(req).then(response => {
                        if (response && (response.status === 200 || response.type === 'opaque')) {
                            cache.put(req, response.clone()).catch(() => {});
                        }
                        return response;
                    });
                })
            )
        );
    }
});
