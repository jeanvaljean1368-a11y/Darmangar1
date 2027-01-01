// POST /api/push/subscribe — ذخیره/به‌روزرسانی اشتراک Push ارائه‌دهنده
// ------------------------------------------------------------------
// امنیت:
//  • فقط ارائه‌دهنده‌ی واردشده (cookie/Authorization معتبر) — هرگز به id
//    ارسالی از سمت کاربر اعتماد نمی‌شود؛ providerId از session خوانده می‌شود.
//  • حساب ردشده (REJECTED) اجازه‌ی ثبت اشتراک ندارد.
//  • upsert بر اساس endpoint → از ثبت تکراری جلوگیری می‌شود و هر دستگاه
//    (endpoint یکتا) جداگانه مدیریت می‌شود.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getProviderFromRequest } from '@/lib/auth'
import { ok, unauthorized, bad, forbidden } from '@/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_ENDPOINT_LENGTH = 2048
const MAX_KEY_LENGTH = 512

export async function POST(request: NextRequest) {
  const provider = await getProviderFromRequest(request)
  if (!provider) return unauthorized()

  // این قابلیت فقط برای حساب ارائه‌دهنده است، نه درخواست‌کننده و نه مدیر.
  if (provider.status === 'REJECTED') {
    return forbidden('حساب شما تأیید نشده است؛ فعال‌سازی اعلان‌ها امکان‌پذیر نیست')
  }

  try {
    const body = await request.json()
    const { endpoint, keys } = body ?? {}

    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > MAX_ENDPOINT_LENGTH) {
      return bad('endpoint نامعتبر است')
    }
    if (
      typeof keys?.p256dh !== 'string' ||
      typeof keys?.auth !== 'string' ||
      !keys.p256dh ||
      !keys.auth ||
      keys.p256dh.length > MAX_KEY_LENGTH ||
      keys.auth.length > MAX_KEY_LENGTH
    ) {
      return bad('اطلاعات subscription ناقص است')
    }

    const userAgent = (request.headers.get('user-agent') || '').slice(0, 500) || undefined

    // upsert: اگر همین endpoint قبلاً ثبت شده باشد، فقط به همین ارائه‌دهنده
    // و کلیدهای جدید به‌روزرسانی می‌شود (جلوگیری از رکورد تکراری).
    const subscription = await db.pushSubscription.upsert({
      where: { endpoint },
      create: {
        providerId: provider.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
      update: {
        providerId: provider.id,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
      select: { id: true },
    })

    return ok({
      ok: true,
      message: 'اعلان‌های Push فعال شد',
      subscriptionId: subscription.id,
    })
  } catch (e: any) {
    console.error('Push subscribe error:', e)
    return bad('خطا در ثبت اعلان Push', 500)
  }
}
