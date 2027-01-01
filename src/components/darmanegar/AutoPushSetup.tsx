// Auto Push Notification setup — دعوت به فعال‌سازی اعلان‌ها + بازیابی خودکار اشتراک
//
// رفتار این کامپوننت (طبق نیازمندی محصول):
//  • هرگز بدون کلیک کاربر، پنجره‌ی مجوز مرورگر را باز نمی‌کند.
//  • اگر مجوز قبلاً داده شده باشد، در ورودهای بعدی بدون هیچ پیامی اشتراک را
//    بررسی و در صورت نیاز دوباره می‌سازد و در سرور ثبت می‌کند.
//  • اگر مجوز رد شده باشد، فقط راهنمای فعال‌سازی از تنظیمات مرورگر نشان می‌دهد.
//  • وقتی اشتراک فعال است، هیچ پیام اضافه‌ای نمایش نمی‌دهد.

'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Bell, BellOff, Loader2, ShieldAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  isPushSupported,
  requestPermissionAndSubscribe,
  subscribeDevice,
} from '@/lib/push-client'

type PushState =
  | 'checking'
  | 'prompt'
  | 'activating'
  | 'active'
  | 'denied'
  | 'error'

const INVITE_TEXT =
  'برای اطلاع فوری از درخواست‌های جدید خدمات درمانی، اعلان‌های درمان‌گر را فعال کنید.'

export function AutoPushSetup({ providerId }: { providerId: string }) {
  const [state, setState] = useState<PushState>('checking')
  const [errorMessage, setErrorMessage] = useState('')
  const [dismissed, setDismissed] = useState(false)

  // بررسی وضعیت در هر بار ورود/بارگذاری داشبورد
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!providerId || providerId === 'pending') return
    if (!isPushSupported()) {
      // پشتیبانی نمی‌شود → هیچ چیزی نمایش نده
      return
    }

    let cancelled = false

    const run = async () => {
      const permission = Notification.permission

      if (permission === 'denied') {
        if (!cancelled) setState('denied')
        return
      }

      if (permission === 'default') {
        // فقط دعوت؛ بدون درخواست مجوز
        if (!cancelled) setState('prompt')
        return
      }

      // مجوز قبلاً داده شده → اشتراک را بررسی/بازیابی کن (بدون درخواست مجدد)
      if (!cancelled) setState('checking')
      const result = await subscribeDevice()
      if (cancelled) return
      if (result.ok) {
        setState('active')
      } else {
        setErrorMessage(result.message)
        setState('error')
      }
    }

    run()
    return () => {
      cancelled = true
    }
  }, [providerId])

  const handleEnable = useCallback(async () => {
    setState('activating')
    const result = await requestPermissionAndSubscribe()
    if (result.ok) {
      setState('active')
      toast.success('اعلان‌های درمان‌گر با موفقیت فعال شد')
      return
    }
    if (result.code === 'permission') {
      if (result.permission === 'denied') {
        setState('denied')
        toast.error('اجازه‌ی اعلان رد شد. برای فعال‌سازی، از تنظیمات مرورگر اجازه بدهید.')
      } else {
        // پنجره‌ی مجوز بسته شد (default) — دوباره دعوت را نشان بده
        setState('prompt')
      }
      return
    }
    setErrorMessage(result.message)
    setState('error')
    toast.error(result.message || 'خطا در فعال‌سازی اعلان‌ها')
  }, [])

  // وقتی همه‌چیز فعال است، هیچ پیامی نشان نده
  if (state === 'active' || state === 'checking') return null
  if (dismissed) return null

  if (state === 'denied') {
    return (
      <div className="fixed bottom-4 inset-x-0 z-50 px-4 pointer-events-none">
        <div
          role="region"
          aria-label="راهنمای فعال‌سازی اعلان‌ها"
          className="pointer-events-auto max-w-md mx-auto bg-white border border-amber-200 rounded-2xl shadow-xl p-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
              <BellOff className="w-5 h-5 text-amber-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm text-amber-800">اعلان‌ها در مرورگر شما خاموش است</div>
              <div className="text-xs text-muted-foreground mt-1 leading-6">
                برای فعال‌سازی، از تنظیمات مرورگر (Site Settings → Notifications) گزینه‌ی Allow را انتخاب کنید.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="بستن"
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  const isError = state === 'error'
  const isActivating = state === 'activating'

  return (
    <div className="fixed bottom-4 inset-x-0 z-50 px-4 pointer-events-none">
      <div
        role="region"
        aria-label="فعال‌سازی اعلان‌ها"
        className={`pointer-events-auto max-w-md mx-auto bg-white border rounded-2xl shadow-xl p-4 ${
          isError ? 'border-red-200' : 'border-teal-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isError ? 'bg-red-100' : 'bg-teal-100'
            }`}
          >
            {isError ? (
              <ShieldAlert className="w-5 h-5 text-red-600" />
            ) : (
              <Bell className="w-5 h-5 text-teal-600" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className={`font-bold text-sm ${isError ? 'text-red-700' : 'text-teal-800'}`}>
              {isError ? 'فعال‌سازی اعلان‌ها انجام نشد' : 'اعلان‌های درمان‌گر'}
            </div>
            <div className="text-xs text-muted-foreground mt-1 leading-6">
              {isError ? errorMessage : INVITE_TEXT}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={handleEnable}
                disabled={isActivating}
                className="bg-teal-gradient shadow-sm"
              >
                {isActivating ? (
                  <>
                    <Loader2 className="w-4 h-4 ml-2 animate-spin" />
                    در حال فعال‌سازی...
                  </>
                ) : (
                  <>
                    <Bell className="w-4 h-4 ml-2" />
                    فعال‌سازی اعلان‌ها
                  </>
                )}
              </Button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="بستن"
            className="text-muted-foreground hover:text-foreground shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
