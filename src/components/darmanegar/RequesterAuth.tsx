// درمانگر — احراز هویت درخواست‌کنندگان (ورود / ثبت‌نام / بازیابی رمز عبور)
// ------------------------------------------------------------------
// گیت حساب کاربری: بدون حساب نمی‌توان درخواست ثبت کرد.
//  • ورود با شماره موبایل + رمز عبور
//  • ثبت‌نام با نام، نام خانوادگی، موبایل، کد ملی و رمز عبور
//  • بازیابی رمز با کد یک‌بارمصرف پیامکی (OTP) در دو گام
// همه‌ی درخواست‌ها به APIهای /api/requester/* زده می‌شود و کوکی session
// (requester-token) به‌صورت httpOnly توسط سرور تنظیم می‌شود.

'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ArrowRight, LogIn, UserPlus, KeyRound, ShieldCheck, Loader2,
  AlertCircle, Smartphone, IdCard,
} from 'lucide-react'
import { toast } from 'sonner'

export interface RequesterProfile {
  id: string
  firstName: string
  lastName: string
  phone: string
}

type Mode = 'login' | 'register' | 'forgot'
// بازیابی رمز: گام ۱ = موبایل + کد ملی → دریافت کد؛ گام ۲ = کد + رمز جدید
type ForgotStep = 'identify' | 'otp'

export function RequesterAuth({ onAuthed }: { onAuthed: (r: RequesterProfile) => void }) {
  const [mode, setMode] = useState<Mode>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // ورود
  const [loginPhone, setLoginPhone] = useState('')
  const [loginPassword, setLoginPassword] = useState('')

  // ثبت‌نام
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [regPhone, setRegPhone] = useState('')
  const [nationalId, setNationalId] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  // بازیابی رمز عبور
  const [forgotStep, setForgotStep] = useState<ForgotStep>('identify')
  const [fpPhone, setFpPhone] = useState('')
  const [fpNationalId, setFpNationalId] = useState('')
  const [otp, setOtp] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [resetPhone, setResetPhone] = useState('')
  const [resetNationalId, setResetNationalId] = useState('')

  // کد آزمایشی حالت توسعه — روی صفحه هم نمایش داده می‌شود تا جریان قابل تست باشد
  const [devOtp, setDevOtp] = useState<string | null>(null)

  const showError = (msg: string) => {
    setError(msg)
    toast.error(msg)
  }

  // ===== ورود =====
  const handleLogin = async () => {
    setError('')
    if (!loginPhone.trim()) return showError('شماره موبایل الزامی است')
    if (!loginPassword) return showError('رمز عبور الزامی است')
    setBusy(true)
    try {
      const res = await fetch('/api/requester/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: loginPhone.trim(), password: loginPassword }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.requester) {
        showError(data?.error || 'ورود انجام نشد. شماره موبایل یا رمز عبور را بررسی کنید')
        return
      }
      toast.success(`خوش آمدید ${data.requester.firstName} عزیز`)
      onAuthed(data.requester)
    } catch {
      showError('ارتباط با سرور برقرار نشد')
    } finally {
      setBusy(false)
    }
  }

  // ===== ثبت‌نام =====
  const handleRegister = async () => {
    setError('')
    if (!firstName.trim() || !lastName.trim()) return showError('نام و نام خانوادگی الزامی است')
    if (!regPhone.trim()) return showError('شماره موبایل الزامی است')
    if (!nationalId.trim()) return showError('کد ملی الزامی است')
    if (!regPassword) return showError('رمز عبور الزامی است')
    if (regPassword.length < 8) return showError('رمز عبور باید حداقل ۸ کاراکتر باشد')
    if (regPassword !== confirmPassword) return showError('تکرار رمز عبور مطابقت ندارد')
    setBusy(true)
    try {
      const res = await fetch('/api/requester/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: regPhone.trim(),
          nationalId: nationalId.trim(),
          password: regPassword,
          confirmPassword,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.requester) {
        showError(data?.error || 'ثبت‌نام انجام نشد. لطفاً دوباره تلاش کنید')
        return
      }
      toast.success(data.message || 'حساب کاربری شما ساخته شد')
      onAuthed(data.requester)
    } catch {
      showError('ارتباط با سرور برقرار نشد')
    } finally {
      setBusy(false)
    }
  }

  // ===== بازیابی رمز — گام ۱: دریافت کد =====
  const handleForgotIdentify = async () => {
    setError('')
    if (!fpPhone.trim()) return showError('شماره موبایل الزامی است')
    if (!fpNationalId.trim()) return showError('کد ملی الزامی است')
    setBusy(true)
    try {
      const res = await fetch('/api/requester/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: fpPhone.trim(), nationalId: fpNationalId.trim() }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        showError(data?.error || 'بازیابی رمز عبور انجام نشد')
        return
      }
      // شماره و کد ملی را برای گام دوم نگه می‌داریم
      setResetPhone(toEnglishDigits(fpPhone.trim()))
      setResetNationalId(toEnglishDigits(fpNationalId.trim()))
      setForgotStep('otp')
      // در حالت توسعه (بدون پیامک‌رسان) کد در پاسخ برگردانده می‌شود
      if (data.devOtp) {
        toast.info(`کد آزمایشی (حالت توسعه): ${data.devOtp}`)
        setDevOtp(String(data.devOtp))
      } else {
        toast.success(data.message || 'کد بازیابی ارسال شد')
      }
    } catch {
      showError('ارتباط با سرور برقرار نشد')
    } finally {
      setBusy(false)
    }
  }

  // ===== بازیابی رمز — گام ۲: تعیین رمز جدید =====
  const handleResetPassword = async () => {
    setError('')
    if (!otp.trim()) return showError('کد بازیابی الزامی است')
    if (!newPassword) return showError('رمز عبور جدید الزامی است')
    if (newPassword.length < 8) return showError('رمز عبور جدید باید حداقل ۸ کاراکتر باشد')
    if (newPassword !== confirmNewPassword) return showError('تکرار رمز عبور جدید مطابقت ندارد')
    setBusy(true)
    try {
      const res = await fetch('/api/requester/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: resetPhone,
          nationalId: resetNationalId,
          otp: otp.trim(),
          newPassword,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.requester) {
        showError(data?.error || 'تغییر رمز عبور انجام نشد')
        return
      }
      toast.success('رمز عبور تغییر کرد. ورود با موفقیت انجام شد')
      onAuthed(data.requester)
    } catch {
      showError('ارتباط با سرور برقرار نشد')
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (m: Mode) => {
    setError('')
    setMode(m)
    if (m === 'forgot') {
      setForgotStep('identify')
      setDevOtp(null)
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-teal-50/30 to-background">
      <header className="px-4 py-3 border-b bg-white/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-md mx-auto flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => switchMode('login')} className={mode === 'login' ? 'invisible' : ''}>
            <ArrowRight className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <div className="text-xs text-muted-foreground">درخواست خدمات سلامت</div>
            <div className="font-bold">
              {mode === 'login' && 'ورود به حساب کاربری'}
              {mode === 'register' && 'ساخت حساب کاربری'}
              {mode === 'forgot' && 'بازیابی رمز عبور'}
            </div>
          </div>
          <ShieldCheck className="w-6 h-6 text-primary" />
        </div>
      </header>

      <main className="flex-1 max-w-md mx-auto w-full px-4 py-6">
        <Card className="border-primary/20">
          <CardHeader>
            <CardTitle className="text-center flex items-center justify-center gap-2">
              {mode === 'login' && <><LogIn className="w-5 h-5 text-primary" /> ورود به حساب کاربری</>}
              {mode === 'register' && <><UserPlus className="w-5 h-5 text-primary" /> ساخت حساب کاربری</>}
              {mode === 'forgot' && <><KeyRound className="w-5 h-5 text-primary" /> بازیابی رمز عبور</>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="flex items-start gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>{error}</div>
              </div>
            )}

            {mode === 'login' && (
              <>
                <div>
                  <Label htmlFor="login-phone">شماره موبایل</Label>
                  <Input
                    id="login-phone"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    placeholder="09121234567"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="login-password">رمز عبور</Label>
                  <Input
                    id="login-password"
                    type="password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <Button onClick={handleLogin} disabled={busy} className="w-full bg-teal-gradient" size="lg">
                  {busy ? (
                    <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> در حال ورود...</>
                  ) : (
                    <>ورود</>
                  )}
                </Button>
                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-primary hover:underline"
                  >
                    رمز عبور را فراموش کرده‌اید؟
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-muted-foreground hover:text-primary"
                  >
                    حساب ندارید؟ <span className="text-primary font-bold">ثبت‌نام کنید</span>
                  </button>
                </div>
              </>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <Label htmlFor="reg-firstname">نام</Label>
                  <Input
                    id="reg-firstname"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="مثلاً: مریم"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="reg-lastname">نام خانوادگی</Label>
                  <Input
                    id="reg-lastname"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="مثلاً: احمدی"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="reg-phone">
                    <Smartphone className="w-3.5 h-3.5 inline ml-1 text-primary" />
                    شماره موبایل
                  </Label>
                  <Input
                    id="reg-phone"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="09121234567"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="reg-nationalid">
                    <IdCard className="w-3.5 h-3.5 inline ml-1 text-primary" />
                    کد ملی
                  </Label>
                  <Input
                    id="reg-nationalid"
                    value={nationalId}
                    onChange={(e) => setNationalId(e.target.value)}
                    placeholder="کد ملی ۱۰ رقم؛ خط تیره نزنید"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="reg-password">رمز عبور</Label>
                  <Input
                    id="reg-password"
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="حداقل ۸ کاراکتر"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="reg-confirm">تکرار رمز عبور</Label>
                  <Input
                    id="reg-confirm"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="همان رمز عبور را دوباره بنویسید"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <Button onClick={handleRegister} disabled={busy} className="w-full bg-teal-gradient" size="lg">
                  {busy ? (
                    <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> در حال ساخت حساب...</>
                  ) : (
                    <>ساخت حساب کاربری</>
                  )}
                </Button>
                <div className="text-center text-sm text-muted-foreground">
                  حساب دارید؟{' '}
                  <button type="button" onClick={() => switchMode('login')} className="text-primary font-bold hover:underline">
                    وارد شوید
                  </button>
                </div>
              </>
            )}

            {mode === 'forgot' && forgotStep === 'identify' && (
              <>
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 text-xs text-muted-foreground flex items-start gap-2">
                  <KeyRound className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    شماره موبایل و کد ملی حساب خود را وارد کنید. کد بازیابی ۶ رقمی برای شما پیامک می‌شود.
                  </div>
                </div>
                <div>
                  <Label htmlFor="fp-phone">شماره موبایل</Label>
                  <Input
                    id="fp-phone"
                    value={fpPhone}
                    onChange={(e) => setFpPhone(e.target.value)}
                    placeholder="09121234567"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="fp-nationalid">کد ملی</Label>
                  <Input
                    id="fp-nationalid"
                    value={fpNationalId}
                    onChange={(e) => setFpNationalId(e.target.value)}
                    placeholder="کد ملی ۱۰ رقم؛ خط تیره نزنید"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <Button onClick={handleForgotIdentify} disabled={busy} className="w-full bg-teal-gradient" size="lg">
                  {busy ? (
                    <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> در حال ارسال کد...</>
                  ) : (
                    <>دریافت کد بازیابی</>
                  )}
                </Button>
                <div className="text-center text-sm text-muted-foreground">
                  رمز را به یاد آوردید؟{' '}
                  <button type="button" onClick={() => switchMode('login')} className="text-primary font-bold hover:underline">
                    وارد شوید
                  </button>
                </div>
              </>
            )}

            {mode === 'forgot' && forgotStep === 'otp' && (
              <>
                <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 text-xs text-muted-foreground flex items-start gap-2">
                  <Smartphone className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    کد بازیابی به شماره <span dir="ltr" className="font-bold">{toPersianDigitsMasked(resetPhone)}</span> پیامک شد.
                    {devOtp && (
                      <>
                        {' '}کد آزمایشی (حالت توسعه): <span dir="ltr" className="font-bold text-primary">{devOtp}</span>
                      </>
                    )}
                  </div>
                </div>
                <div>
                  <Label htmlFor="otp-code">کد بازیابی</Label>
                  <Input
                    id="otp-code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="مثلاً ۱۲۳۴۵۶"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right mt-1 tracking-widest"
                    maxLength={6}
                  />
                </div>
                <div>
                  <Label htmlFor="new-password">رمز عبور جدید</Label>
                  <Input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="حداقل ۸ کاراکتر"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="confirm-new-password">تکرار رمز عبور جدید</Label>
                  <Input
                    id="confirm-new-password"
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="همان رمز جدید را دوباره بنویسید"
                    dir="ltr"
                    className="text-right mt-1"
                  />
                </div>
                <Button onClick={handleResetPassword} disabled={busy} className="w-full bg-teal-gradient" size="lg">
                  {busy ? (
                    <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> در حال تغییر رمز...</>
                  ) : (
                    <>تغییر رمز عبور و ورود</>
                  )}
                </Button>
                <div className="text-center text-sm text-muted-foreground">
                  کد را دریافت نکردید؟{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-primary font-bold hover:underline"
                  >
                    بازگشت و دریافت مجدد
                  </button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  )
}

// Helpers
function toEnglishDigits(s: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹'
  const arabic = '٠١٢٣٤٥٦٧٨٩'
  return s.replace(/[۰-۹٠-٩]/g, (c) => String(persian.indexOf(c) >= 0 ? persian.indexOf(c) : arabic.indexOf(c)))
}

/** نمایش ماسک‌شده‌ی شماره با ارقام فارسی — برای جلوگیری از نمایش کامل شماره روی صفحه */
function toPersianDigitsMasked(phone: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹'
  const masked = phone.length >= 10 ? phone.slice(0, 4) + '•••' + phone.slice(-3) : phone
  return masked.replace(/\d/g, (d) => persian[Number(d)])
}
