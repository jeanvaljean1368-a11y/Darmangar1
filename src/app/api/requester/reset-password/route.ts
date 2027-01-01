// POST /api/requester/reset-password — گام دوم بازیابی رمز عبور
// ------------------------------------------------------------------
// با کد یک‌بارمصرف دریافتی، رمز جدید تعیین می‌شود. کد:
//  • فقط hash آن در دیتابیس است و با pepper راز JWT هش می‌شود
//  • حداکثر ۱۰ دقیقه اعتبار دارد
//  • حداکثر ۵ تلاش مجاز؛ در غیر این صورت باطل و نیاز به کد جدید است
//  • یک‌بارمصرف: پس از تغییر موفق رمز، کد پاک می‌شود
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { hashPassword, comparePassword, signRequesterToken } from '@/lib/auth'
import { ok, bad, setCookieHeader, isValidNationalId, isValidPhone, toEnglishDigits } from '@/lib/http'
import { rateLimit } from '@/lib/rate-limit'
import { hashOtp, OTP_MAX_ATTEMPTS } from '@/lib/otp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const phone = toEnglishDigits((body.phone as string)?.trim() || '')
    const nationalId = toEnglishDigits((body.nationalId as string)?.trim() || '')
    const otp = toEnglishDigits((body.otp as string)?.trim() || '')
    const newPassword = (body.newPassword as string) || ''

    if (!phone || !isValidPhone(phone)) return bad('شماره موبایل معتبر نیست')
    if (!nationalId || !isValidNationalId(nationalId)) return bad('کد ملی معتبر نیست')
    if (!otp || !/^\d{6}$/.test(otp)) return bad('کد بازیابی باید ۶ رقم باشد')
    if (!newPassword || newPassword.length < 8) return bad('رمز عبور جدید باید حداقل ۸ کاراکتر باشد')
    if (newPassword.length > 100) return bad('رمز عبور نباید بیشتر از ۱۰۰ کاراکتر باشد')

    // محدودیت نرخ تلاش برای هر شماره
    const rl = rateLimit({ key: `requester-reset:${phone}`, limit: 10, windowMs: 15 * 60 * 1000 })
    if (!rl.ok) {
      return bad('تلاش بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید', 429)
    }

    const requester = await db.requester.findFirst({
      where: { phone, nationalId },
      select: {
        id: true,
        phone: true,
        firstName: true,
        lastName: true,
        password: true,
        resetOtpHash: true,
        resetOtpExpiresAt: true,
        resetOtpAttempts: true,
      },
    })
    if (!requester) {
      return bad('شماره موبایل یا کد ملی با هیچ حسابی مطابقت ندارد', 404)
    }

    if (!requester.resetOtpHash || !requester.resetOtpExpiresAt) {
      return bad('ابتدا کد بازیابی دریافت کنید', 400)
    }
    if (requester.resetOtpExpiresAt.getTime() < Date.now()) {
      // کد منقضی — پاک شود تا دوباره درخواست کد جدید لازم باشد
      await db.requester.update({
        where: { id: requester.id },
        data: { resetOtpHash: null, resetOtpExpiresAt: null, resetOtpAttempts: 0 },
      })
      return bad('کد بازیابی منقضی شده است. دوباره درخواست کد بدهید', 400)
    }
    if (requester.resetOtpAttempts >= OTP_MAX_ATTEMPTS) {
      await db.requester.update({
        where: { id: requester.id },
        data: { resetOtpHash: null, resetOtpExpiresAt: null, resetOtpAttempts: 0 },
      })
      return bad('تعداد تلاش‌های ناموفق بیش از حد بود. دوباره کد بازیابی دریافت کنید', 429)
    }

    // بررسی صحت کد
    if (hashOtp(otp) !== requester.resetOtpHash) {
      await db.requester.update({
        where: { id: requester.id },
        data: { resetOtpAttempts: { increment: 1 } },
      })
      const remaining = OTP_MAX_ATTEMPTS - requester.resetOtpAttempts - 1
      return bad(remaining > 0
        ? `کد نادرست است. ${remaining.toLocaleString('fa-IR')} تلاش دیگر باقی مانده است`
        : 'کد نادرست است. دوباره کد بازیابی دریافت کنید', 400)
    }

    // رمز جدید نباید همان رمز قبلی باشد
    const sameAsOld = await comparePassword(newPassword, requester.password)
    if (sameAsOld) {
      return bad('رمز عبور جدید نباید با رمز فعلی یکسان باشد', 400)
    }

    // تغییر رمز + باطل کردن کد (یک‌بارمصرف)
    const hashed = await hashPassword(newPassword)
    await db.requester.update({
      where: { id: requester.id },
      data: {
        password: hashed,
        resetOtpHash: null,
        resetOtpExpiresAt: null,
        resetOtpAttempts: 0,
      },
    })

    // ورود خودکار پس از تغییر موفق رمز
    const token = signRequesterToken({ requesterId: requester.id, phone: requester.phone, role: 'requester' })
    const res = ok({
      ok: true,
      message: 'رمز عبور با موفقیت تغییر کرد',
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
    console.error('Requester reset-password error:', e)
    return bad('خطا در تغییر رمز عبور', 500)
  }
}
