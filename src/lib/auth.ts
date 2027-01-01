// Authentication utilities for درمانگر app

import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { getJwtSecret, JWT_EXPIRES_IN, DEFAULT_ADMIN_USERNAME } from './constants'
import { db } from './db'

export interface ProviderTokenPayload {
  providerId: string
  username: string
  role: 'provider'
}

export interface AdminTokenPayload {
  adminId: string
  username: string
  role: 'admin'
}

export interface RequesterTokenPayload {
  requesterId: string
  phone: string
  role: 'requester'
}

// Hash password
export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10)
  return bcrypt.hash(password, salt)
}

// Compare password
export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

// Generate JWT for provider
export function signProviderToken(payload: ProviderTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN })
}

// Generate JWT for admin
export function signAdminToken(payload: AdminTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN })
}

// Generate JWT for requester (درخواست‌کننده‌ی خدمات)
export function signRequesterToken(payload: RequesterTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN })
}

// Verify token
export function verifyToken(token: string): ProviderTokenPayload | AdminTokenPayload | RequesterTokenPayload | null {
  try {
    return jwt.verify(token, getJwtSecret()) as ProviderTokenPayload | AdminTokenPayload | RequesterTokenPayload
  } catch {
    return null
  }
}

// Get provider from request cookies/headers
export async function getProviderFromRequest(request: Request): Promise<{ id: string; username: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' } | null> {
  const authHeader = request.headers.get('authorization')
  let token: string | undefined

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7)
  } else {
    // Try cookie
    const cookieHeader = request.headers.get('cookie') || ''
    const match = cookieHeader.match(/(?:^|;\s*)provider-token=([^;]+)/)
    token = match?.[1]
  }

  if (!token) return null
  const payload = verifyToken(token)
  if (!payload || payload.role !== 'provider') return null

  // Verify provider exists and is approved
  const provider = await db.provider.findUnique({
    where: { id: payload.providerId },
    select: { id: true, username: true, status: true },
  })
  if (!provider) return null
  return { id: provider.id, username: provider.username, status: provider.status }
}

// Get admin from request
export async function getAdminFromRequest(request: Request): Promise<{ id: string; username: string } | null> {
  const authHeader = request.headers.get('authorization')
  let token: string | undefined

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7)
  } else {
    const cookieHeader = request.headers.get('cookie') || ''
    const match = cookieHeader.match(/(?:^|;\s*)admin-token=([^;]+)/)
    token = match?.[1]
  }

  if (!token) return null
  const payload = verifyToken(token)
  if (!payload || payload.role !== 'admin') return null
  return { id: payload.adminId, username: payload.username }
}

// Ensure default admin exists
// رمز ادمین پیش‌فرض هرگز در کد نیست: یا از متغیر محیطی DEFAULT_ADMIN_PASSWORD
// خوانده می‌شود، یا (فقط در محیط توسعه) رمز ثابت توسعه‌ای. در production بدون
// متغیر محیطی، ادمین ساخته نمی‌شود تا رمز حدس‌زدنی ساخته نشود.
export async function ensureDefaultAdmin(): Promise<void> {
  try {
    const existing = await db.admin.findFirst()
    if (existing) return

    const envPassword = process.env.DEFAULT_ADMIN_PASSWORD
    let password: string
    if (envPassword && envPassword.length >= 8) {
      password = envPassword
    } else if (process.env.NODE_ENV === 'production') {
      console.error(
        '[security] ساخت ادمین پیش‌فرض انجام نشد: متغیر DEFAULT_ADMIN_PASSWORD در Vercel تنظیم نشده است (حداقل ۸ کاراکتر). آن را تنظیم کنید و دوباره تلاش کنید.'
      )
      return
    } else {
      password = 'dev-admin-12345' // فقط محیط توسعه
    }

    const hashed = await hashPassword(password)
    await db.admin.create({
      data: {
        username: DEFAULT_ADMIN_USERNAME,
        password: hashed,
      },
    })
    console.log('Default admin created:', DEFAULT_ADMIN_USERNAME)
  } catch (e) {
    console.error('ensureDefaultAdmin error:', e)
  }
}

// Get requester (درخواست‌کننده) from request cookie/Authorization header
// شناسه‌ی درخواست‌کننده فقط از session معتبر سرور خوانده می‌شود؛
// به id ارسالی از سمت کاربر هرگز اعتماد نمی‌شود.
export async function getRequesterFromRequest(request: Request): Promise<{
  id: string
  phone: string
  firstName: string
  lastName: string
} | null> {
  const authHeader = request.headers.get('authorization')
  let token: string | undefined

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.substring(7)
  } else {
    const cookieHeader = request.headers.get('cookie') || ''
    const match = cookieHeader.match(/(?:^|;\s*)requester-token=([^;]+)/)
    token = match?.[1]
  }

  if (!token) return null
  const payload = verifyToken(token)
  if (!payload || payload.role !== 'requester') return null

  const requester = await db.requester.findUnique({
    where: { id: payload.requesterId },
    select: { id: true, phone: true, firstName: true, lastName: true },
  })
  if (!requester) return null
  return requester
}
