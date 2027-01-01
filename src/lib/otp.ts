// ابزار کد یک‌بارمصرف (OTP) بازیابی رمز عبور
// فقط hash کد (با pepper راز JWT) در دیتابیس ذخیره می‌شود — خود کد هرگز.

import { createHash, randomInt } from 'crypto'
import { getJwtSecret } from './constants'

export const OTP_TTL_MINUTES = 10
export const OTP_MAX_ATTEMPTS = 5

export function hashOtp(otp: string): string {
  return createHash('sha256').update(`${otp}:${getJwtSecret()}`).digest('hex')
}

/** تولید کد ۶ رقمی تصادفی — یک‌بارمصرف، بدون هیچ الگوی قابل پیش‌بینی */
export function generateOtp(): string {
  return String(randomInt(100000, 999999))
}
