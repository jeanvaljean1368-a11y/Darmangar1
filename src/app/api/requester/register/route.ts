// POST /api/requester/register — ثبت‌نام حساب کاربری درخواست‌کننده‌ی خدمات
// ------------------------------------------------------------------
// فیلدها: نام، نام خانوادگی، شماره موبایل، کد ملی، رمز عبور
// اعتبارسنجی: موبایل و کد ملی ایرانی معتبر + جلوگیری از ثبت‌نام تکراری
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { hashPassword, signRequesterToken } from '@/lib/auth'
import { ok, bad, setCookieHeader, isValidNationalId, isValidPhone, toEnglishDigits } from '@/lib/http'
import { rateLimit, getClientIp } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const firstName = (body.firstName as string)?.trim()
    const lastName = (body.lastName as string)?.trim()
    const phone = toEnglishDigits((body.phone as string)?.trim() || '')
    const nationalId = toEnglishDigits((body.nationalId as string)?.trim() || '')
    const password = (body.password as string)?.trim() || ''
    const confirmPassword = (body.confirmPassword as string)?.trim() || ''

    // اعتبارسنجی فیلدها
    if (!firstName || !lastName) return bad('نام و نام خانوادگی الزامی است')
    if (firstName.length > 50 || lastName.length > 50) return bad('نام و نام خانوادگی نباید بیشتر از ۵۰ کاراکتر باشد')
    if (!phone || !isValidPhone(phone)) return bad('شماره موبایل معتبر نیست (مثال: 09121234567)')
    if (!nationalId || !isValidNationalId(nationalId)) return bad('کد ملی معتبر نیست')
    if (!password) return bad('رمز عبور الزامی است')
    if (password.length < 8) return bad('رمز عبور باید حداقل ۸ کاراکتر باشد')
    if (password.length > 100) return bad('رمز عبور نباید بیشتر از ۱۰۰ کاراکتر باشد')
    if (confirmPassword !== undefined && confirmPassword !== password) return bad('تکرار رمز عبور مطابقت ندارد')

    // محدودیت نرخ ثبت‌نام برای هر IP
    const rl = rateLimit({ key: `requester-register:${getClientIp(request)}`, limit: 5, windowMs: 60 * 60 * 1000 })
    if (!rl.ok) {
      return bad(`ثبت‌نام بیش از حد مجاز است؛ حدود ${Math.max(1, Math.ceil(rl.retryAfterSec / 60))} دقیقه دیگر تلاش کنید`, 429)
    }

    // جلوگیری از ثبت‌نام تکراری — پیام جداگانه برای موبایل و کد ملی
    const existingPhone = await db.requester.findUnique({ where: { phone }, select: { id: true } })
    if (existingPhone) return bad('این شماره موبایل قبلاً ثبت شده است. وارد شوید یا رمز عبور را بازیابی کنید')
    const existingNationalId = await db.requester.findUnique({ where: { nationalId }, select: { id: true } })
    if (existingNationalId) return bad('این کد ملی قبلاً ثبت شده است')

    const hashed = await hashPassword(password)
    const requester = await db.requester.create({
      data: {
        firstName,
        lastName,
        phone,
        nationalId,
        password: hashed,
      },
      select: { id: true, firstName: true, lastName: true, phone: true },
    })

    const token = signRequesterToken({ requesterId: requester.id, phone: requester.phone, role: 'requester' })
    const res = ok({
      ok: true,
      requester,
      message: `حساب کاربری شما ساخته شد. خوش آمدید ${requester.firstName} عزیز`,
    })
    res.headers.set('Set-Cookie', setCookieHeader('requester-token', token, 7))
    return res
  } catch (e: any) {
    console.error('Requester register error:', e)
    return bad('خطا در ثبت‌نام. لطفاً دوباره تلاش کنید', 500)
  }
}
