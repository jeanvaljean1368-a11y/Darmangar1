// GET /api/push/vapid-public-key — returns VAPID public key for client
// مستقل از web-push library — همیشه کار می‌کنه
import { NextResponse } from 'next/server'
import { getVapidPublicKey } from '@/lib/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const publicKey = getVapidPublicKey()
    return NextResponse.json({ publicKey })
  } catch {
    return NextResponse.json(
      { error: 'کلید VAPID در متغیرهای محیطی سرور تنظیم نشده است' },
      { status: 500 }
    )
  }
}
