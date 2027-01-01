// POST /api/requester/forgot-password — گام اول بازیابی رمز عبور درخواست‌کننده
// ------------------------------------------------------------------
// شماره موبایل و کد ملی بررسی می‌شود؛ در صورت تطابق، یک کد یک‌بارمصرف
// (OTP) تصادفی تولید و فقط hash آن در دیتابیس ذخیره می‌شود. کد از طریق
// پیامک (Kavenegar/FarazSMS — بر اساس تنظیمات SMS_PROVIDER) ارسال می‌شود.
// در حالت mock (توسعه / تا زمان تنظیم پیامک‌رسان) کد برای آزمایش در پاسخ
// نمایش داده می‌شود تا جریان قابل تست باشد. هیچ رمز ثابت یا پیش‌فرضی
// ارسال نمی‌شود و هر کد فقط ۱۰ دقیقه اعتبار و حداکثر ۵ تلاش دارد.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, bad, isValidNationalId, isValidPhone, toEnglishDigits } from '@/lib/http'
import { rateLimit, getClientIp } from '@/lib/rate-limit'
import { sendSMS } from '@/lib/sms'
import { hashOtp, generateOtp, OTP_TTL_MINUTES } from '@/lib/otp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const phone = toEnglishDigits((body.phone as string)?.trim() || '')
    const nationalId = toEnglishDigits((body.nationalId as string)?.trim() || '')

    if (!phone || !isValidPhone(phone)) return bad('شماره موبایل معتبر نیست (مثال: 09121234567)')
    if (!nationalId || !isValidNationalId(nationalId)) return bad('کد ملی معتبر نیست')

    // محدودیت نرخ: ۵ درخواست در ساعت برای هر IP
    const rlIp = rateLimit({ key: `requester-forgot:${getClientIp(request)}`, limit: 5, windowMs: 60 * 60 * 1000 })
    if (!rlIp.ok) {
      return bad(`درخواست بازیابی بیش از حد مجاز است؛ حدود ${Math.max(1, Math.ceil(rlIp.retryAfterSec / 60))} دقیقه دیگر تلاش کنید`, 429)
    }
    // و ۳ درخواست در ۱۵ دقیقه برای هر شماره (جلوگیری از اسپم پیامک)
    const rlPhone = rateLimit({ key: `requester-forgot-phone:${phone}`, limit: 3, windowMs: 15 * 60 * 1000 })
    if (!rlPhone.ok) {
      return bad(`برای این شماره به‌تازگی کد ارسال شده است؛ لطفاً ${Math.max(1, Math.ceil(rlPhone.retryAfterSec / 60))} دقیقه صبر کنید`, 429)
    }

    // تطابق موبایل و کد ملی با یک حساب واقعی
    const requester = await db.requester.findFirst({
      where: { phone, nationalId },
      select: { id: true, firstName: true, phone: true },
    })
    if (!requester) {
      return bad('شماره موبایل یا کد ملی با هیچ حسابی مطابقت ندارد', 404)
    }

    // تولید کد ۶ رقمی تصادفی — یک‌بارمصرف
    const otp = generateOtp()
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000)

    await db.requester.update({
      where: { id: requester.id },
      data: {
        resetOtpHash: hashOtp(otp),
        resetOtpExpiresAt: expiresAt,
        resetOtpAttempts: 0,
      },
    })

    // ارسال کد با پیامک (اگر پیکربندی شده باشد)
    const sms = await sendSMS(
      phone,
      `درمانگر\nکد بازیابی رمز عبور: ${otp}\nاعتبار: ${OTP_TTL_MINUTES} دقیقه`,
      'GENERIC'
    )

    return ok({
      ok: true,
      message:
        sms.status === 'sent'
          ? `کد بازیابی به شماره ${phone} پیامک شد`
          : 'کد بازیابی ساخته شد',
      expiresInMinutes: OTP_TTL_MINUTES,
      // فقط در حالت mock (پیامک‌رسان تنظیم نیست) برای قابل‌تست بودن نمایش داده می‌شود
      devOtp: sms.status === 'mock' ? otp : undefined,
      smsStatus: sms.status,
    })
  } catch (e: any) {
    console.error('Requester forgot-password error:', e)
    return bad('خطا در بازیابی رمز عبور', 500)
  }
}
