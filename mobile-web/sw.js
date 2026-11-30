/* Harley Mobile Companion PWA Service Worker
 * - Offline shell caching for Charcoal & Molten Amber mobile UI
 * - Native Notification API display with inline Firewall Approve/Deny actions
 */

const CACHE_NAME = 'harley-mobile-shell-v1';
const SHELL_ASSETS = [
  '/mobile/',
  '/mobile/index.html',
  '/mobile/mobile.css',
  '/mobile/mobile.js',
  '/mobile/manifest.webmanifest',
  '/mobile/harley-icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Never cache live API / SSE / WebSocket traffic
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) {
    return;
  }

  if (url.pathname.startsWith('/mobile')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/mobile/index.html')))
    );
  }
});

// Display rich push notification requested by the page or Web Push
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'HARLEY_SHOW_NOTIFICATION') return;

  const payload = data.payload || {};
  const isApproval = payload.eventType === 'approval_required' || Boolean(payload.approvalId);
  const options = {
    body: payload.body || 'Harley sent an update.',
    icon: '/mobile/harley-icon.svg',
    badge: '/mobile/harley-icon.svg',
    tag: payload.id || `harley-${Date.now()}`,
    renotify: true,
    vibrate: isApproval ? [180, 90, 220] : [100],
    data: {
      approvalId: payload.approvalId || null,
      origin: payload.origin || self.location.origin,
      token: payload.token || '',
      route: isApproval ? 'approvals' : 'voice'
    }
  };

  if (isApproval && payload.approvalId) {
    options.actions = [
      { action: 'approve', title: 'Approve' },
      { action: 'deny', title: 'Deny' }
    ];
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || 'Harley', options)
  );
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Harley', body: 'New update from Harley Desktop' };
  if (event.data) {
    try {
      payload = Object.assign(payload, event.data.json());
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body || payload.message || '',
      icon: '/mobile/harley-icon.svg',
      badge: '/mobile/harley-icon.svg',
      data: payload
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  const notifData = event.notification.data || {};
  const action = event.action;
  event.notification.close();

  if ((action === 'approve' || action === 'deny') && notifData.approvalId) {
    const approved = action === 'approve';
    const base = notifData.origin || self.location.origin;
    const headers = { 'Content-Type': 'application/json' };
    if (notifData.token) {
      headers.Authorization = `Bearer ${notifData.token}`;
    }

    event.waitUntil(
      fetch(`${base}/api/firewall/approvals/${encodeURIComponent(notifData.approvalId)}/decision`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          decision: approved ? 'approve' : 'deny',
          approved,
          reason: approved ? 'Approved via PWA Notification' : 'Denied via PWA Notification',
          decidedBy: 'mobile-pwa-sw'
        })
      }).then(() =>
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
          for (const client of clients) {
            client.postMessage({
              type: 'HARLEY_APPROVAL_DECIDED',
              approvalId: notifData.approvalId,
              approved
            });
          }
        })
      ).catch(() => undefined)
    );
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'HARLEY_NAVIGATE', route: notifData.route || 'voice' });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/mobile/');
      }
      return undefined;
    })
  );
});
