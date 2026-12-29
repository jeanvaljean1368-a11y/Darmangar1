// POST /api/admin/login
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { comparePassword, signAdminToken, ensureDefaultAdmin } from '@/lib/auth'
import { ok, bad, setCookieHeader } from '@/lib/http'
import { rateLimit, getClientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json()
    if (!username || !password) return bad('نام کاربری و رمز عبور الزامی است')

    // محدودیت تلاش ورود: حداکثر ۸ تلاش در ۱۵ دقیقه برای هر IP + نام کاربری
    const rl = rateLimit({
      key: `admin-login:${getClientIp(request)}:${String(username).trim().toLowerCase()}`,
      limit: 8,
      windowMs: 15 * 60 * 1000,
    })
    if (!rl.ok) {
      return bad(`تلاش‌های ورود بیش از حد مجاز است؛ حدود ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} دقیقه دیگر تلاش کنید`, 429)
    }

    await ensureDefaultAdmin()

    const admin = await db.admin.findUnique({ where: { username: username.trim().toLowerCase() } })
    if (!admin) return bad('نام کاربری یا رمز عبور اشتباه است')

    const valid = await comparePassword(password, admin.password)
    if (!valid) return bad('نام کاربری یا رمز عبور اشتباه است')

    const token = signAdminToken({
      adminId: admin.id,
      username: admin.username,
      role: 'admin',
    })

    const res = ok({ ok: true, admin: { id: admin.id, username: admin.username } })
    res.headers.set('Set-Cookie', setCookieHeader('admin-token', token, 7))
    return res
  } catch (e: any) {
    console.error('Admin login error:', e)
    return bad('خطا در ورود', 500)
  }
}
