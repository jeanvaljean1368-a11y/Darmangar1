// POST /api/push/unsubscribe — حذف اشتراک Push این دستگاه
// ------------------------------------------------------------------
// امنیت: فقط ارائه‌دهنده‌ی واردشده می‌تواند اشتراک خودش را حذف کند.
// حذف بر اساس endpoint + providerId انجام می‌شود تا کسی نتواند اشتراک
// ارائه‌دهنده‌ی دیگری را با دانستن endpoint حذف کند.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getProviderFromRequest } from '@/lib/auth'
import { ok, bad, unauthorized } from '@/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const provider = await getProviderFromRequest(request)
  if (!provider) return unauthorized()

  try {
    const body = await request.json()
    const { endpoint } = body ?? {}

    if (typeof endpoint !== 'string' || !endpoint) return bad('endpoint الزامی است')

    const result = await db.pushSubscription.deleteMany({
      where: { endpoint, providerId: provider.id },
    })

    return ok({
      ok: true,
      removed: result.count,
      message: result.count > 0 ? 'اعلان‌های Push غیرفعال شد' : 'اشتراکی برای این دستگاه ثبت نشده بود',
    })
  } catch {
    return bad('خطا در حذف اعلان Push', 500)
  }
}
