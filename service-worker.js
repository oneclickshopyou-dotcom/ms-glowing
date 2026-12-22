const CACHE_NAME = 'ms-glowing-admin-v1';
const CORE_URLS = ['/admin.html', '/icon.svg', '/manifest.json'];

// Install
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_URLS))
  );
  self.skipWaiting();
});

// Activate
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

// ✅ PUSH NOTIFICATION
self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'MS Glowing', body: event.data ? event.data.text() : 'New order' };
  }

  const title = data.title || '🔔 MS Glowing';
  const options = {
    body: data.body || 'New order received',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: data.tag || 'order-' + Date.now(),
    requireInteraction: true,
    vibrate: [200, 100, 200],
    data: data
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// ✅ NOTIFICATION CLICK
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.includes('admin.html') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow('/admin.html');
      }
    })
  );
});
