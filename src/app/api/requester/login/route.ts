// POST /api/requester/login — ورود درخواست‌کننده با شماره موبایل و رمز عبور
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { comparePassword, signRequesterToken } from '@/lib/auth'
import { ok, bad, setCookieHeader, toEnglishDigits } from '@/lib/http'
import { rateLimit, getClientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const phone = toEnglishDigits((body.phone as string)?.trim() || '')
    const password = (body.password as string) || ''

    if (!phone || !password) return bad('شماره موبایل و رمز عبور الزامی است')

    // محدودیت تلاش ورود: حداکثر ۸ تلاش در ۱۵ دقیقه برای هر IP + شماره
    const rl = rateLimit({
      key: `requester-login:${getClientIp(request)}:${phone}`,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    })
    if (!rl.ok) {
      return bad(`تلاش‌های ورود بیش از حد مجاز است؛ حدود ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} دقیقه دیگر تلاش کنید`, 429)
    }

    const requester = await db.requester.findUnique({ where: { phone } })
    if (!requester) return bad('شماره موبایل یا رمز عبور اشتباه است')

    const valid = await comparePassword(password, requester.password)
    if (!valid) return bad('شماره موبایل یا رمز عبور اشتباه است')

    const token = signRequesterToken({ requesterId: requester.id, phone: requester.phone, role: 'requester' })
    const res = ok({
      ok: true,
      requester: {
        id: requester.id,
        firstName: requester.firstName,
        lastName: requester.lastName,
        phone: requester.phone,
      },
    })
    res.headers.set('Set-Cookie', setCookieHeader('requester-token', token, 7))
    return res
  } catch (e: any) {
    console.error('Requester login error:', e)
    return bad('خطا در ورود', 500)
  }
}
