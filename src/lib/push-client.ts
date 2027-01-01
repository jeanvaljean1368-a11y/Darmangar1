// Push Notification helpers — client-safe (بدون هیچ import سمت سرور)
// ------------------------------------------------------------------
// این فایل فقط APIهای مرورگر و fetch هم‌مبدأ استفاده می‌کند.
// هرگز ماژولی مثل '@/lib/db' یا '@/lib/push' را اینجا import نکنید؛
// چون این فایل در باندل مرورگر قرار می‌گیرد و PrismaClient اپ را کرش می‌کند.

export type PushErrorCode = 'unsupported' | 'permission' | 'vapid' | 'server'

export type SubscribeResult =
  | { ok: true; subscription: PushSubscription; created: boolean }
  | { ok: false; code: PushErrorCode; message: string; permission?: NotificationPermission }

export const PUSH_UNSUPPORTED_MESSAGE =
  'مرورگر شما از اعلان‌های Push پشتیبانی نمی‌کند. لطفاً از Chrome یا Firefox استفاده کنید.'

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

/** تبدیل کلید عمومی VAPID (base64url) به Uint8Array */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

/** ثبت Service Worker و انتظار تا فعال شود */
export async function getPushRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('ServiceWorker در این مرورگر پشتیبانی نمی‌شود')
  }
  const registration = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  return registration
}

/** اشتراک فعلی این دستگاه (اگر وجود داشته باشد) */
export async function getLocalSubscription(): Promise<PushSubscription | null> {
  const registration = await getPushRegistration()
  return registration.pushManager.getSubscription()
}

/** اشتراک فعلی بدون ثبت Service Worker — برای خروج از حساب */
export async function getExistingSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  if (!registration) return null
  return registration.pushManager.getSubscription()
}

/** دریافت کلید عمومی VAPID از سرور (کلید خصوصی هرگز به کلاینت نمی‌رسد) */
async function fetchVapidPublicKey(): Promise<string | null> {
  try {
    const res = await fetch('/api/push/vapid-public-key', { credentials: 'include' })
    if (!res.ok) return null
    const data = await res.json()
    return data?.publicKey || null
  } catch {
    return null
  }
}

/** ارسال اشتراک به سرور — idempotent (upsert بر اساس endpoint) */
export async function syncSubscriptionToServer(
  subscription: PushSubscription
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const subJSON = subscription.toJSON()
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        endpoint: subJSON.endpoint,
        keys: subJSON.keys,
      }),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.ok) {
      return { ok: false, message: data?.error || 'خطا در ثبت اشتراک در سرور' }
    }
    return { ok: true }
  } catch {
    return { ok: false, message: 'ارتباط با سرور برقرار نشد' }
  }
}

/**
 * ایجاد/بازیابی اشتراک Push برای این دستگاه.
 * - اگر مجوز داده نشده باشد، هیچ درخواست مجوزی نشان نمی‌دهد (فقط خطا برمی‌گرداند).
 * - اگر اشتراک محلی وجود داشته باشد، فقط آن را با سرور همگام می‌کند.
 * - اگر اشتراک محلی نباشد، با کلید VAPID اشتراک جدید می‌سازد.
 */
export async function subscribeDevice(): Promise<SubscribeResult> {
  if (!isPushSupported()) {
    return { ok: false, code: 'unsupported', message: PUSH_UNSUPPORTED_MESSAGE }
  }
  if (Notification.permission !== 'granted') {
    return {
      ok: false,
      code: 'permission',
      message: 'مجوز اعلان داده نشده است',
      permission: Notification.permission,
    }
  }

  try {
    const registration = await getPushRegistration()
    let subscription = await registration.pushManager.getSubscription()
    let created = false

    if (!subscription) {
      const publicKey = await fetchVapidPublicKey()
      if (!publicKey) {
        return {
          ok: false,
          code: 'vapid',
          message: 'کلید VAPID روی سرور تنظیم نشده است. با پشتیبانی تماس بگیرید.',
        }
      }
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
      created = true
    }

    const sync = await syncSubscriptionToServer(subscription)
    if (!sync.ok) {
      return { ok: false, code: 'server', message: sync.message }
    }

    return { ok: true, subscription, created }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'خطا در ایجاد اشتراک اعلان'
    return { ok: false, code: 'server', message }
  }
}

/**
 * درخواست مجوز رسمی مرورگر + ساخت اشتراک.
 * فقط از داخل یک کلیک کاربر صدا زده شود (مرورگرها به user gesture نیاز دارند).
 */
export async function requestPermissionAndSubscribe(): Promise<SubscribeResult> {
  if (!isPushSupported()) {
    return { ok: false, code: 'unsupported', message: PUSH_UNSUPPORTED_MESSAGE }
  }
  let permission: NotificationPermission
  try {
    permission = await Notification.requestPermission()
  } catch {
    return { ok: false, code: 'permission', message: 'درخواست مجوز انجام نشد', permission: Notification.permission }
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      code: 'permission',
      message: permission === 'denied' ? 'اجازه‌ی اعلان رد شد' : 'پنجره‌ی مجوز بسته شد',
      permission,
    }
  }
  return subscribeDevice()
}

/** حذف اشتراک این دستگاه از سرور (برای خروج از حساب) */
export async function removeSubscriptionFromServer(
  subscription: PushSubscription
): Promise<{ ok: boolean }> {
  try {
    const res = await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    })
    return { ok: res.ok }
  } catch {
    return { ok: false }
  }
}

/** غیرفعال‌سازی کامل: حذف از مرورگر + حذف از سرور */
export async function unsubscribeDevice(): Promise<{ ok: boolean; message?: string }> {
  try {
    const registration = await getPushRegistration()
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return { ok: true }
    await subscription.unsubscribe()
    const server = await removeSubscriptionFromServer(subscription)
    if (!server.ok) {
      return { ok: true, message: 'اشتراک از مرورگر حذف شد اما ثبت سرور باقی ماند' }
    }
    return { ok: true }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'خطا در غیرفعال‌سازی اعلان'
    return { ok: false, message }
  }
}
