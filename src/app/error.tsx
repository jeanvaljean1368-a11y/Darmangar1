// error.tsx — مرز خطای کلاینت (Error Boundary)
// اگر در رندر کلاینت خطای پیش‌بینی‌نشده‌ای رخ دهد، به جای صفحه سفید
// "Application error" این صفحه دوستانه نمایش داده می‌شود.

'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { AlertTriangle, Home, RefreshCw } from 'lucide-react'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // برای بررسی در Vercel logs
    console.error('[app error]', error)
  }, [error])

  return (
    <div dir="rtl" className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-destructive/30">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <CardTitle className="text-lg">خطایی پیش آمد</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <p className="text-sm text-muted-foreground">
            یک خطای غیرمنتظره در بارگذاری برنامه رخ داد. لطفاً دوباره تلاش کنید.
            اگر مشکل ادامه داشت، چند دقیقه بعد دوباره امتحان کنید.
          </p>
          {error?.digest && (
            <p className="text-xs text-muted-foreground/70" dir="ltr">
              کد خطا: {error.digest}
            </p>
          )}
          <div className="flex gap-2 justify-center">
            <Button onClick={reset} className="gap-2">
              <RefreshCw className="w-4 h-4" />
              تلاش مجدد
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                try {
                  // پاک‌کردن نشست درخواست نیمه‌کاره (اگر باشد) تا بارگذاری تمیز باشد
                  localStorage.removeItem('darmanegar_resume_request')
                  localStorage.removeItem('darmanegar_requester_session')
                } catch {}
                window.location.href = '/'
              }}
              className="gap-2"
            >
              <Home className="w-4 h-4" />
              صفحه اصلی
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
