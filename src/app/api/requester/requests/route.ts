// GET /api/requester/requests — فهرست درخواست‌های حساب درخواست‌کننده‌ی واردشده
// ------------------------------------------------------------------
// امنیت: فقط درخواست‌های متصل به حساب همان درخواست‌کننده (بر اساس session)
// برگردانده می‌شود — درخواست‌های دیگران قابل مشاهده نیست.
// درخواست‌های قدیمیِ پیش از حساب کاربری، بر اساس تطابق شماره موبایل هم
// به حساب متصل و نمایش داده می‌شوند (حفظ داده‌های کاربران فعلی).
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
    const requests = await db.serviceRequest.findMany({
      where: {
        OR: [{ requesterId: requester.id }, { requesterPhone: requester.phone }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        requesterToken: true,
        serviceType: true,
        province: true,
        city: true,
        neighborhood: true,
        description: true,
        isEmergency: true,
        status: true,
        createdAt: true,
        expiresAt: true,
        selectedProviderId: true,
        selectedProvider: {
          select: { id: true, firstName: true, lastName: true, profilePhoto: true },
        },
        _count: { select: { proposals: true } },
        chat: { select: { id: true } },
      },
    })

    return ok({
      requests: requests.map((r) => ({
        id: r.id,
        // توکن فقط برای مالک درخواست برگردانده می‌شود (برای پیگیری و چت)
        requesterToken: r.requesterToken,
        serviceType: r.serviceType,
        province: r.province,
        city: r.city,
        neighborhood: r.neighborhood,
        description: r.description,
        isEmergency: r.isEmergency,
        status: r.status,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        selectedProviderId: r.selectedProviderId,
        selectedProvider: r.selectedProvider
          ? {
              id: r.selectedProvider.id,
              firstName: r.selectedProvider.firstName,
              lastName: r.selectedProvider.lastName,
              profilePhoto: r.selectedProvider.profilePhoto,
            }
          : null,
        proposalCount: r._count.proposals,
        chatId: r.chat?.id,
      })),
    })
  } catch (e: any) {
    console.error('Requester requests error:', e)
    return ok({ requests: [] })
  }
}
