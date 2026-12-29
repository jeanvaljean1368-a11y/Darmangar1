// POST /api/provider/change-password
// تغییر رمز عبور ارائه‌دهنده
// پس از ورود با رمز موقت (بازیابی رمز) تعیین رمز جدید الزامی است
// پس از تغییر موفق، mustChangePassword به false برمی‌گردد

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getProviderFromRequest, hashPassword, comparePassword } from '@/lib/auth'
import { ok, bad, unauthorized } from '@/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = await getProviderFromRequest(request)
  if (!auth) return unauthorized()

  try {
    const body = await request.json()
    const currentPassword = body.currentPassword
    const newPassword = body.newPassword
    const confirmPassword = body.confirmPassword

    if (!currentPassword || !newPassword || !confirmPassword) {
      return bad('رمز فعلی، رمز جدید و تکرار آن الزامی است')
    }
    if (newPassword.length < 6) {
      return bad('رمز جدید باید حداقل ۶ کاراکتر باشد')
    }
    if (newPassword !== confirmPassword) {
      return bad('رمز جدید و تکرار آن یکسان نیستند')
    }

    const provider = await db.provider.findUnique({
      where: { id: auth.id },
      select: { id: true, password: true, mustChangePassword: true },
    })
    if (!provider) return unauthorized()

    // رمز فعلی باید درست باشد (همان رمز موقت یا رمز قبلی)
    const valid = await comparePassword(currentPassword, provider.password)
    if (!valid) return bad('رمز فعلی اشتباه است')

    // رمز جدید نباید با رمز فعلی یکسان باشد
    const sameAsOld = await comparePassword(newPassword, provider.password)
    if (sameAsOld) return bad('رمز جدید نباید با رمز قبلی یکسان باشد')

    const hashed = await hashPassword(newPassword)
    await db.provider.update({
      where: { id: provider.id },
      data: {
        password: hashed,
        mustChangePassword: false,
      },
    })

    return ok({
      ok: true,
      message: 'رمز عبور با موفقیت تغییر کرد',
    })
  } catch (e: any) {
    console.error('Change password error:', e)
    return bad('خطا در تغییر رمز عبور', 500)
  }
}
