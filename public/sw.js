// Service Worker for درمانگر PWA
// Handles: caching, offline fallback, push notifications

const CACHE_NAME = 'darmanegar-v2'
const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/darmanegar-logo.png',
]

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))
      )
    ).then(() => self.clients.claim())
  )
})

// === Push notification handling ===
self.addEventListener('push', (event) => {
  if (!event.data) return

  let data
  try {
    data = event.data.json()
  } catch {
    data = { title: 'درمانگر', body: event.data.text() }
  }

  const options = {
    body: data.body || 'شما یک اعلان جدید دارید',
    icon: data.icon || '/darmanegar-logo.png',
    badge: data.badge || '/darmanegar-logo.png',
    tag: data.tag || 'darmanegar',
    renotify: true,
    data: {
      url: data.url || '/',
    },
    // صدای اعلان + ویبره
    silent: false, // اطمینان از اینکه صدا پخش بشه
    vibrate: [300, 150, 300, 150, 300], // ویبره قوی‌تر
    actions: [
      {
        action: 'open',
        title: 'باز کردن',
      },
      {
        action: 'close',
        title: 'بستن',
      },
    ],
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'درمانگر', options)
  )
})

// Handle notification click
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  if (event.action === 'close') return

  const targetUrl = new URL(event.notification.data?.url || '/', self.location.origin).href

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      // اگر اپ باز است، همان تب را فوکوس کن (و در صورت لزوم به آدرس اعلان ببر)
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client && client.url !== targetUrl) {
            try {
              await client.navigate(targetUrl)
            } catch {
              // برخی مرورگرها navigate را اجازه نمی‌دهند — فقط فوکوس کافی است
            }
          }
          return client.focus()
        }
      }
      // در غیر این صورت پنجره‌ی جدید باز کن
      if (clients.openWindow) {
        return clients.openWindow(targetUrl)
      }
    })
  )
})

// === بازیابی خودکار اشتراک ===
// وقتی push service اشتراک را تغییر می‌دهد (چرخش کلید یا انقضا)، بدون دخالت
// کاربر اشتراک جدید ساخته و در سرور ثبت می‌شود تا اعلان‌ها قطع نشوند.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch('/api/push/vapid-public-key', { credentials: 'include' })
        if (!res.ok) return
        const { publicKey } = await res.json()
        if (!publicKey) return

        const subscription = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        })

        const subJSON = subscription.toJSON()
        await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            endpoint: subJSON.endpoint,
            keys: subJSON.keys,
          }),
        })
      } catch (e) {
        console.error('pushsubscriptionchange error:', e)
      }
    })()
  )
})

// Network-first for API and dynamic routes, cache-first for static assets
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.pathname.startsWith('/api/')) {
    return
  }
  if (url.pathname.startsWith('/_next/')) {
    event.respondWith(
      caches.match(event.request).then((cached) =>
        cached || fetch(event.request).then((res) => {
          const clone = res.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone))
          return res
        }).catch(() => cached)
      )
    )
    return
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone()
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone))
        return res
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/')))
  )
})

// تبدیل کلید عمومی VAPID (base64url) به Uint8Array — برای pushsubscriptionchange
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}
