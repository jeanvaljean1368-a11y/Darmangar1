// POST /api/request/[id]/select — requester selects a provider to start chat
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, bad, notFound } from '@/lib/http'
import { closeRequestBroadcast } from '@/lib/ws-broadcast'
import { notifyRequestSelected } from '@/lib/notification'
import { getRequesterFromRequest } from '@/lib/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const body = await request.json()
    const proposalId = body.proposalId
    const requesterToken = body.requesterToken

    // مجاز: session حساب کاربری یا توکن درخواست
    const requesterSession = await getRequesterFromRequest(request)
    if (!proposalId) return bad('proposalId الزامی است')
    if (!requesterToken && !requesterSession) return bad('احراز هویت الزامی است')

    const serviceRequest = await db.serviceRequest.findUnique({
      where: { id },
      include: {
        proposals: true,
      },
    })

    if (!serviceRequest) return notFound('درخواست یافت نشد')
    const sessionAuthorized = !!(requesterSession && serviceRequest.requesterId && requesterSession.id === serviceRequest.requesterId)
    const tokenAuthorized = !!(requesterToken && requesterToken === serviceRequest.requesterToken)
    if (!sessionAuthorized && !tokenAuthorized) return bad('دسترسی غیرمجاز', 403)
    if (serviceRequest.status !== 'ACTIVE') return bad('این درخواست در حال حاضر قابل انتخاب نیست')

    const proposal = serviceRequest.proposals.find((p) => p.id === proposalId)
    if (!proposal) return bad('این پیشنهاد یافت نشد')

    // Create chat
    const chat = await db.chat.create({
      data: {
        requestId: serviceRequest.id,
        providerId: proposal.providerId,
      },
    })

    // Update request status to SELECTED
    await db.serviceRequest.update({
      where: { id: serviceRequest.id },
      data: {
        status: 'SELECTED',
        selectedProviderId: proposal.providerId,
      },
    })

    // Add system message
    await db.chatMessage.create({
      data: {
        chatId: chat.id,
        sender: 'SYSTEM',
        content: `ارتباط برقرار شد. مبلغ توافق‌شده: ${proposal.price.toLocaleString('fa-IR')} تومان`,
      },
    })

    // Broadcast to other providers that request is closed
    const neighborhood = serviceRequest.neighborhood || ''
    const matchKey = `${serviceRequest.province}:${serviceRequest.city}:${serviceRequest.serviceType}:${neighborhood}`
    closeRequestBroadcast(serviceRequest.id, matchKey, 'SELECTED')

    // Send in-app notification to the selected provider
    await notifyRequestSelected(proposal.providerId, {
      requestId: serviceRequest.id,
      requesterName: serviceRequest.requesterName,
      price: proposal.price,
    }).catch(() => {})

    return ok({
      ok: true,
      chatId: chat.id,
      providerId: proposal.providerId,
      agreedPrice: proposal.price,
    })
  } catch (e: any) {
    console.error('Select error:', e)
    return bad('خطا در انتخاب ارائه‌دهنده', 500)
  }
}
