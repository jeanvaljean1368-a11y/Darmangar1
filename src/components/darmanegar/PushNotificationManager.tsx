// Push Notification Manager — فعال/غیرفعال‌سازی + تست اعلان‌های Push
// از کتابخانه‌ی مشترک client-safe (push-client) استفاده می‌کند تا وضعیت واقعی
// اشتراک (مرورگر + سرور) یکسان گزارش شود.

'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Bell, BellOff, Loader2, CheckCircle2, AlertCircle, Send, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  isPushSupported,
  requestPermissionAndSubscribe,
  subscribeDevice,
  unsubscribeDevice,
} from '@/lib/push-client'

type PushStatus = 'checking' | 'active' | 'inactive' | 'error'

export function PushNotificationManager({ providerId }: { providerId: string }) {
  const [supported, setSupported] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission>('default')
  const [status, setStatus] = useState<PushStatus>('checking')
  const [loading, setLoading] = useState(false)
  const [serverWarning, setServerWarning] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!isPushSupported()) {
      setSupported(false)
      return
    }

    setSupported(true)
    setPermission(Notification.permission)

    let cancelled = false
    const sync = async () => {
      if (Notification.permission !== 'granted') {
        setStatus('inactive')
        return
      }
      const result = await subscribeDevice()
      if (cancelled) return
      if (result.ok) {
        setStatus('active')
        setServerWarning(null)
      } else {
        setStatus('inactive')
        setServerWarning(result.message)
      }
    }
    sync()

    return () => {
      cancelled = true
    }
  }, [providerId])

  const handleSubscribe = async () => {
    setLoading(true)
    try {
      const result = await requestPermissionAndSubscribe()
      setPermission(Notification.permission)
      if (result.ok) {
        setStatus('active')
        setServerWarning(null)
        toast.success('اعلان‌های درمان‌گر با موفقیت فعال شد')
        return
      }
      if (result.code === 'permission') {
        setStatus('inactive')
        toast.error('اجازه‌ی اعلان داده نشد. لطفاً در تنظیمات مرورگر اجازه بدهید.')
        return
      }
      setStatus('inactive')
      setServerWarning(result.message)
      toast.error(result.message || 'خطا در فعال‌سازی اعلان')
    } finally {
      setLoading(false)
    }
  }

  const handleUnsubscribe = async () => {
    setLoading(true)
    try {
      const result = await unsubscribeDevice()
      if (result.ok) {
        setStatus('inactive')
        setServerWarning(null)
        toast.info('اعلان‌های Push غیرفعال شد')
      } else {
        toast.error(result.message || 'خطا در غیرفعال‌سازی')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleRetry = async () => {
    setLoading(true)
    try {
      const result = await subscribeDevice()
      if (result.ok) {
        setStatus('active')
        setServerWarning(null)
        toast.success('اشتراک اعلان با سرور همگام شد')
      } else {
        setServerWarning(result.message)
        toast.error(result.message || 'خطا در همگام‌سازی اشتراک')
      }
    } finally {
      setLoading(false)
    }
  }

  if (!supported) {
    return (
      <Card className="border-muted">
        <CardContent className="p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-muted-foreground shrink-0" />
          <div className="text-sm text-muted-foreground">
            مرورگر شما از اعلان‌های Push پشتیبانی نمی‌کند. لطفاً از Chrome یا Firefox استفاده کنید.
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className={`border-primary/20 ${status === 'active' ? 'bg-green-50/30' : ''}`}>
      <CardHeader>
        <CardTitle className="text-sm flex items-center gap-2">
          {status === 'active' ? (
            <><Bell className="w-4 h-4 text-green-600" /> اعلان‌های Push فعال است</>
          ) : (
            <><BellOff className="w-4 h-4 text-muted-foreground" /> اعلان‌های Push</>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-xs text-muted-foreground">
          {status === 'active'
            ? 'وقتی درخواست جدیدی برای شما ارسال می‌شود، حتی اگر اپ باز نباشد، یک اعلان روی صفحه‌ی موبایل شما نمایش داده می‌شود.'
            : 'با فعال‌سازی این قابلیت، وقتی درخواست جدیدی منطبق با تخصص و محله‌ی شما ثبت شود، یک اعلان روی صفحه‌ی موبایل/مرورگر شما نمایش داده می‌شود — حتی اگر اپ باز نباشد.'}
        </div>

        {permission === 'denied' && status !== 'active' && (
          <div className="text-xs text-red-600 bg-red-50 rounded p-2">
            شما اجازه‌ی اعلان را رد کرده‌اید. برای فعال‌سازی، در تنظیمات مرورگر → Site Settings → Notifications → Allow را انتخاب کنید.
          </div>
        )}

        {serverWarning && status !== 'active' && (
          <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 rounded p-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1">{serverWarning}</div>
            <Button size="sm" variant="ghost" className="h-6 px-2" onClick={handleRetry} disabled={loading}>
              {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            </Button>
          </div>
        )}

        {status === 'active' ? (
          <Button
            onClick={handleUnsubscribe}
            disabled={loading}
            variant="outline"
            className="w-full text-red-600 border-red-200"
          >
            {loading ? <Loader2 className="w-4 h-4 ml-2 animate-spin" /> : <BellOff className="w-4 h-4 ml-2" />}
            غیرفعال‌سازی اعلان‌ها
          </Button>
        ) : (
          <Button
            onClick={handleSubscribe}
            disabled={loading || permission === 'denied'}
            className="w-full bg-teal-gradient"
          >
            {loading ? (
              <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> در حال فعال‌سازی...</>
            ) : (
              <><Bell className="w-4 h-4 ml-2" /> فعال‌سازی اعلان‌های Push</>
            )}
          </Button>
        )}

        {/* Test button — فقط وقتی فعال است */}
        {status === 'active' && (
          <Button
            onClick={async () => {
              try {
                const res = await fetch('/api/push/test', {
                  method: 'POST',
                  credentials: 'include',
                })
                const data = await res.json()
                if (res.ok && data.ok) {
                  toast.success(data.message)
                } else {
                  toast.error(data.error || 'خطا در ارسال اعلان تستی')
                }
              } catch {
                toast.error('خطا در ارسال اعلان تستی')
              }
            }}
            variant="outline"
            className="w-full"
            size="sm"
          >
            <Send className="w-3.5 h-3.5 ml-2" />
            ارسال اعلان تستی
          </Button>
        )}

        {status === 'active' && (
          <div className="text-xs flex items-center gap-1 text-green-600">
            <CheckCircle2 className="w-3 h-3" />
            اشتراک این دستگاه در سرور ثبت شده است.
          </div>
        )}
      </CardContent>
    </Card>
  )
}
