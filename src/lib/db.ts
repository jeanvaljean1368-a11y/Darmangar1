import { PrismaClient } from '@prisma/client'
import { ensureSchema } from './schema-migrate'

// جلوگیری از multi-instantiation در dev و serverless environments
const globalForPrisma = globalThis as unknown as {
  prisma: any
  prismaRaw: PrismaClient | undefined
  schemaReady: Promise<void> | undefined
  schemaDone: boolean | undefined
  schemaFailedAt: number | undefined
}

// در محیط production (Vercel) لاگ‌ها را کم می‌کنیم برای عملکرد بهتر
const logLevel: any[] = process.env.NODE_ENV === 'production' ? ['error', 'warn'] : ['query']

// کلاینت خام (بدون گارد مهاجرت) — فقط برای خودِ مهاجرت، تا حلقه بی‌پایان ایجاد نشود
const prismaRaw =
  globalForPrisma.prismaRaw ??
  new PrismaClient({
    log: ['error'],
  })
globalForPrisma.prismaRaw = prismaRaw

// گارد مهاجرت اسکیما:
// در اولین کوئری هر نمونه از اپ، دیتابیس به‌صورت idempotent با اسکیمای
// فعلی همگام می‌شود (اگر از قبل همگام باشد فقط یک SELECT سبک اجرا می‌شود).
// اگر مهاجرت شکست بخورد، حداکثر هر ۳۰ ثانیه یک‌بار دوباره تلاش می‌شود و
// کوئری اصلی به کار خودش ادامه می‌کند.
function ensureSchemaOnce(): Promise<void> {
  if (globalForPrisma.schemaDone) return Promise.resolve()
  if (!globalForPrisma.schemaReady) {
    const failedAt = globalForPrisma.schemaFailedAt || 0
    if (Date.now() - failedAt < 30_000) return Promise.resolve()
    globalForPrisma.schemaReady = ensureSchema(prismaRaw)
      .then(() => {
        globalForPrisma.schemaDone = true
      })
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e)
        // در sqlite محلی مهاجرت معنا ندارد — بی‌صدا رد می‌شود
        if (!/syntax|does not exist|unsupported/i.test(msg)) {
          console.error('[schema-migrate] failed, will retry in 30s:', msg)
        }
        globalForPrisma.schemaFailedAt = Date.now()
      })
      .finally(() => {
        globalForPrisma.schemaReady = undefined
      })
  }
  return globalForPrisma.schemaReady ?? Promise.resolve()
}

// کلاینت اصلی: همه عملیات‌ها ابتدا از گارد مهاجرت عبور می‌کنند
const extendedPrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: logLevel,
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
          await ensureSchemaOnce()
          return query(args)
        },
      },
    },
  })

export const db = extendedPrisma

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
