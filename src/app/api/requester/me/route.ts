// GET /api/requester/me — اطلاعات حساب درخواست‌کننده‌ی واردشده
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getRequesterFromRequest } from '@/lib/auth'
import { ok, unauthorized } from '@/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const requester = await getRequesterFromRequest(request)
  if (!requester) return unauthorized()

  try {
    const [total, active] = await Promise.all([
      db.serviceRequest.count({
        where: { OR: [{ requesterId: requester.id }, { requesterPhone: requester.phone }] },
      }),
      db.serviceRequest.count({
        where: {
          OR: [{ requesterId: requester.id }, { requesterPhone: requester.phone }],
          status: { in: ['ACTIVE', 'SELECTED'] },
        },
      }),
    ])

    return ok({
      requester: {
        id: requester.id,
        firstName: requester.firstName,
        lastName: requester.lastName,
        phone: requester.phone,
      },
      counts: { total, active },
    })
  } catch {
    // حتی اگر شمارش خطا خورد، اطلاعات پایه را برگردان
    return ok({
      requester: {
        id: requester.id,
        firstName: requester.firstName,
        lastName: requester.lastName,
        phone: requester.phone,
      },
      counts: { total: 0, active: 0 },
    })
  }
}
