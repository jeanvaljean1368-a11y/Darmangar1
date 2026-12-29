// POST /api/provider/forgot-password
// بازیابی رمز عبور ارائه‌دهنده با «شماره موبایل + کد ملی» ثبت‌شده در ثبت‌نام
// اگر هر دو با یک حساب مطابقت داشتند، رمز موقت (پیش‌فرض، یک‌بارمصرف) صادر می‌شود
// کاربر با رمز موقت وارد می‌شود و بلافاصله باید رمز جدید تعیین کند (mustChangePassword)

import { NextRequest } from 'next/server'
import { randomInt } from 'crypto'
import { db } from '@/lib/db'
import { hashPassword } from '@/lib/auth'
import { ok, bad, isValidPhone, isValidNationalId, toEnglishDigits } from '@/lib/http'
import { sendSMS, getSMSConfig } from '@/lib/sms'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// تولید رمز موقت ۶ رقمی
function generateTempPassword(): string {
  return String(randomInt(100000, 999999))
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const phone = toEnglishDigits(body.phone?.trim() || '')
    const nationalId = toEnglishDigits(body.nationalId?.trim() || '')

    if (!phone || !isValidPhone(phone)) {
      return bad('شماره موبایل معتبر نیست (مثال: 09121234567)')
    }
    if (!nationalId || !isValidNationalId(nationalId)) {
      return bad('کد ملی معتبر نیست (۱۰ رقم)')
    }

    // یافتن ارائه‌دهنده‌ای که «هم شماره موبایل و هم کد ملی»اش با ورودی مطابقت داشته باشد
    const provider = await db.provider.findFirst({
      where: {
        AND: [
          { phone },
          { nationalId },
        ],
      },
      select: { id: true, firstName: true, username: true },
    })

    if (!provider) {
      return bad('شماره موبایل یا کد ملی با هیچ حساب ارائه‌دهنده‌ای مطابقت ندارد')
    }

    // تولید رمز موقت (یک‌بارمصرف) و ذخیره آن — با اولین ورود، تغییرش اجباری است
    const tempPassword = generateTempPassword()
    const hashed = await hashPassword(tempPassword)

    await db.provider.update({
      where: { id: provider.id },
      data: {
        password: hashed,
        mustChangePassword: true,
      },
    })

    // ارسال پیامک رمز موقت
    const sms = await sendSMS(
      phone,
      `درمانگر\nرمز موقت شما: ${tempPassword}\nبا این رمز وارد شوید و بلافاصله رمز جدید تعیین کنید.\nنام کاربری: ${provider.username}`,
      'GENERIC',
      { providerId: provider.id }
    )

    const smsConfig = getSMSConfig()
    const smsIsMock = smsConfig.provider === 'mock'

    return ok({
      ok: true,
      message: 'تطبیق انجام شد؛ رمز موقت برای شماره موبایل شما پیامک شد. با آن وارد شوید و بلافاصله رمز جدید تعیین کنید.',
      smsSent: sms.ok,
      // در حالت آزمایشی (پیامک mock) رمز موقت برگردانده می‌شود تا قابل تست باشد
      ...(smsIsMock ? { devTempPassword: tempPassword } : {}),
    })
  } catch (e: any) {
    console.error('Forgot password error:', e)
    return bad('خطا در بازیابی رمز عبور', 500)
  }
}
