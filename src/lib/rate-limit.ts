// محدودکننده نرخ درخواست در حافظه — محافظت اولیه در برابر brute-force و اسپم
// نکته: در محیط serverless هر نمونه تابع حافظه خودش را دارد؛ این لایه برای
// مهار حملات ساده کافی است و جایگزین rate-limit توزیع‌شده (مثل Upstash) نیست.

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()
const MAX_KEYS = 10_000 // جلوگیری از رشد بی‌نهایت حافظه

export interface RateLimitResult {
  ok: boolean
  retryAfterSec: number
}

/** شمارش یک درخواست در پنجره زمانی؛ اگر از حد گذشت ok=false برمی‌گرداند */
export function rateLimit(opts: { key: string; limit: number; windowMs: number }): RateLimitResult {
  const now = Date.now()

  // پاکسازی دوره‌ای کلیدهای منقضی
  if (buckets.size > MAX_KEYS) {
    for (const [k, v] of buckets) {
      if (v.resetAt < now) buckets.delete(k)
    }
  }

  const existing = buckets.get(opts.key)
  if (!existing || existing.resetAt < now) {
    buckets.set(opts.key, { count: 1, resetAt: now + opts.windowMs })
    return { ok: true, retryAfterSec: 0 }
  }

  existing.count++
  if (existing.count > opts.limit) {
    return { ok: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) }
  }
  return { ok: true, retryAfterSec: 0 }
}

/** استخراج IP کلاینت از هدرهای پروکسی (Vercel) */
export function getClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) {
    const first = fwd.split(',')[0].trim()
    if (first) return first
  }
  return request.headers.get('x-real-ip') || 'unknown'
}
