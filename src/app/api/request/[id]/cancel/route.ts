// POST /api/request/[id]/cancel — requester cancels the request
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, bad, notFound } from '@/lib/http'
import { closeRequestBroadcast } from '@/lib/ws-broadcast'
import { getRequesterFromRequest } from '@/lib/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = await request.json()
    const requesterToken = body.requesterToken

    // مجاز: session حساب کاربری یا توکن درخواست
    const requesterSession = await getRequesterFromRequest(request)
    if (!requesterToken && !requesterSession) return bad('احراز هویت الزامی است')

    const serviceRequest = await db.serviceRequest.findUnique({ where: { id } })
    if (!serviceRequest) return notFound('درخواست یافت نشد')
    const sessionAuthorized = !!(requesterSession && serviceRequest.requesterId && requesterSession.id === serviceRequest.requesterId)
    const tokenAuthorized = !!(requesterToken && requesterToken === serviceRequest.requesterToken)
    if (!sessionAuthorized && !tokenAuthorized) return bad('دسترسی غیرمجاز', 403)
    if (serviceRequest.status === 'SELECTED' || serviceRequest.status === 'COMPLETED') {
      return bad('این درخواست قابل لغو نیست')
    }

    await db.serviceRequest.update({
      where: { id },
      data: { status: 'CANCELLED' },
    })

    const neighborhood = serviceRequest.neighborhood || ''
    const matchKey = `${serviceRequest.province}:${serviceRequest.city}:${serviceRequest.serviceType}:${neighborhood}`
    closeRequestBroadcast(serviceRequest.id, matchKey, 'CANCELLED')

    return ok({ ok: true, message: 'درخواست لغو شد' })
  } catch (e: any) {
    console.error('Cancel error:', e)
    return bad('خطا در لغو درخواست', 500)
  }
}
