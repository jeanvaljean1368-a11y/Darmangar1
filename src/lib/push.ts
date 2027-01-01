// Push notification system for درمانگر
// ارسال اعلان Push به ارائه‌دهندگان — حتی وقتی اپ باز نیست
// web-push به‌صورت داینامیک import می‌شود تا با Vercel serverless سازگار باشد

import { db } from './db'

// کلیدهای VAPID فقط از متغیرهای محیطی خوانده می‌شوند (بدون مقدار پیش‌فرض در کد).
// مقدار قبلی که در کد بود به دلیل عمومی بودن مخزن، لو رفته بود و باید در Vercel
// با جفت‌کلید جدید جایگزین شود (npx web-push generate-vapid-keys).
export function getVapidPublicKey(): string {
  const key = process.env.VAPID_PUBLIC_KEY
  if (!key) {
    throw new Error('VAPID_PUBLIC_KEY در متغیرهای محیطی تنظیم نشده است')
  }
  return key
}

// Lazy load web-push only when needed (sending notifications)
let webpushModule: any = null
async function ensureWebPush() {
  if (webpushModule) return webpushModule
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) {
    throw new Error('کلیدهای VAPID در متغیرهای محیطی تنظیم نشده‌اند')
  }
  const webpush = await import('web-push')
  // subject (موضوع) VAPID — با متغیر محیطی VAPID_SUBJECT قابل تنظیم است؛
  // باید mailto: یا https: باشد (مطابق مشخصات Web Push).
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@darmanegar.ir'
  webpush.setVapidDetails(subject, publicKey, privateKey)
  webpushModule = webpush
  return webpush
}

export interface PushPayload {
  title: string
  body: string
  tag?: string
  url?: string
  /** نمایش اجباری اعلان سیستمی حتی وقتی اپ باز است (برای درخواست‌های اورژانسی) */
  alwaysShow?: boolean
}

export interface PushResult {
  sent: number
  failed: number
}

/** اجرای هم‌زمان با سقف تعداد (برای فشار نیاوردن به push service) */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0
  const worker = async () => {
    while (index < items.length) {
      const i = index++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/** سقف زمانی برای هر ارسال تا درخواست اصلی معطل نماند */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('push send timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

// Send push notification to multiple providers
// - یک کوئری برای همه‌ی اشتراک‌ها (به‌جای N کوئری)
// - ارسال موازی با سقف هم‌زمانی
// - حذف اشتراک‌های منقضی/نامعتبر (پاسخ 404 یا 410 از push service)
interface PushSubscriptionRow {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export async function sendPushToProviders(
  providerIds: string[],
  payload: PushPayload
): Promise<PushResult> {
  if (providerIds.length === 0) return { sent: 0, failed: 0 }

  const subscriptions: PushSubscriptionRow[] = await db.pushSubscription.findMany({
    where: { providerId: { in: providerIds } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  })

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0 }
  }

  let webpush: any
  try {
    webpush = await ensureWebPush()
  } catch (e) {
    console.error('web-push not available:', e)
    return { sent: 0, failed: subscriptions.length }
  }

  const notificationPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag || 'darmanegar',
    url: payload.url || '/',
    alwaysShow: payload.alwaysShow === true,
    icon: '/darmanegar-logo.png',
    badge: '/darmanegar-logo.png',
  })

  let sent = 0
  let failed = 0

  await mapWithConcurrency(subscriptions, 10, async (sub) => {
    try {
      await withTimeout(
        webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          notificationPayload
        ),
        10_000
      )
      sent++
    } catch (error: any) {
      failed++
      const statusCode = error?.statusCode
      if (statusCode === 404 || statusCode === 410) {
        // اشتراک منقضی یا نامعتبر — حذف تا دفعه‌ی بعد تلاش نشود
        await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {})
      } else if (statusCode !== 400) {
        console.error(`Push failed for ${sub.endpoint.substring(0, 60)}...:`, statusCode || error?.message)
      }
    }
  })

  return { sent, failed }
}

// Send push notification to a specific provider (kept for API compatibility)
export async function sendPushToProvider(
  providerId: string,
  payload: PushPayload
): Promise<PushResult> {
  return sendPushToProviders([providerId], payload)
}
