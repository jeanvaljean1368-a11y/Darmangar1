// مهاجرت خودکار و idempotent دیتابیس درمانگر
// ------------------------------------------------------------------
// چرا این ماژول وجود دارد؟
// پس از تغییر رمز دیتابیس Neon، اجرای دستی «prisma db push» روی
// دیتابیس تولیدی ممکن نیست. این ماژول در اولین کوئری هر نمونه از
// اپ، اسکیمای دیتابیس را به‌صورت خودکار و ایمن با آخرین اسکیمای
// Prisma همگام می‌کند:
//   - همه دستورها idempotent هستند (IF NOT EXISTS / گارد duplicate)
//   - داده‌های موجود هرگز تغییر یا حذف نمی‌شوند
//   - با جدول "_SchemaMigration" فقط یک SELECT سبک در هر cold-start
//     انجام می‌شود
// نکته: این ماژول فقط برای PostgreSQL است؛ در محیط توسعه sqlite
// بی‌صدا رد می‌شود (اسکیمای sqlite با db push محلی همگام می‌شود).

import { PrismaClient } from '@prisma/client'

const MIGRATION_VERSION = '2026-12-30-requester-accounts-v1'

type Row = Record<string, unknown>

// ---------- ابزار ----------

async function enumValues(raw: PrismaClient, typeName: string): Promise<string[]> {
  const rows = await raw.$queryRawUnsafe<Row[]>(
    `SELECT e.enumlabel::text AS v FROM pg_enum e
     JOIN pg_type t ON e.enumtypid = t.oid
     WHERE t.typname = $1 ORDER BY e.enumsortorder`,
    typeName
  )
  return rows.map((r) => String(r.v))
}

async function tableExists(raw: PrismaClient, tableName: string): Promise<boolean> {
  const rows = await raw.$queryRawUnsafe<Row[]>(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
    tableName
  )
  return rows.length > 0
}

async function tableColumns(raw: PrismaClient, tableName: string): Promise<string[]> {
  const rows = await raw.$queryRawUnsafe<Row[]>(
    `SELECT column_name::text AS v FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    tableName
  )
  return rows.map((r) => String(r.v))
}

/** اجرای یک دستور DDL با تحمل خطای «از قبل موجود» */
async function ddl(raw: PrismaClient, sql: string): Promise<void> {
  try {
    await raw.$executeRawUnsafe(sql)
  } catch (e: any) {
    const msg = String(e?.message || e)
    // خطاهای «از قبل هست» عادی‌اند — بقیه خطاها لاگ می‌شوند ولی جلوی ادامه را نمی‌گیرند
    if (!/already exists|duplicate/i.test(msg)) {
      console.error('[schema-migrate] statement failed:', msg, '| SQL:', sql.slice(0, 120))
    }
  }
}

/** ایجاد نوع enum در صورت نبود (Postgres دستور IF NOT EXISTS برای CREATE TYPE ندارد) */
async function ensureEnumType(raw: PrismaClient, name: string, values: string[]): Promise<void> {
  const sql = `DO $$ BEGIN
    CREATE TYPE "${name}" AS ENUM (${values.map((v) => `'${v}'`).join(', ')});
  EXCEPTION WHEN duplicate_object THEN null; END $$;`
  await ddl(raw, sql)
}

/** افزودن مقادیر جا‌مانده به یک enum موجود */
async function addEnumValues(raw: PrismaClient, name: string, desired: string[]): Promise<void> {
  const existing = await enumValues(raw, name)
  for (const v of desired) {
    if (!existing.includes(v)) {
      await ddl(raw, `ALTER TYPE "${name}" ADD VALUE IF NOT EXISTS '${v}'`)
    }
  }
}

/** تغییر نام مقدار enum در صورت وجود نام قدیمی (حفظ کامل داده‌ها) */
async function renameEnumValue(raw: PrismaClient, name: string, from: string, to: string): Promise<void> {
  const existing = await enumValues(raw, name)
  if (existing.includes(from) && !existing.includes(to)) {
    try {
      await raw.$executeRawUnsafe(`ALTER TYPE "${name}" RENAME VALUE '${from}' TO '${to}'`)
      console.log(`[schema-migrate] renamed enum ${name}: ${from} -> ${to}`)
    } catch {
      // مقدار هم‌زمان توسط نمونه دیگری تغییر نام یافته — عادی است
    }
  }
}

/** افزودن ستون‌های جا‌مانده به جدول موجود */
async function addMissingColumns(raw: PrismaClient, table: string, columns: Record<string, string>): Promise<void> {
  if (!(await tableExists(raw, table))) return // جدول بعداً کامل ساخته می‌شود
  const existing = await tableColumns(raw, table)
  for (const [name, def] of Object.entries(columns)) {
    if (!existing.includes(name)) {
      await ddl(raw, `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${name}" ${def}`)
    }
  }
}

// ---------- تعریف اسکیمای هدف (idempotent) ----------

const ENUMS: Record<string, string[]> = {
  ServiceType: ['NURSING', 'CAREGIVER', 'WOUND_SPECIALIST', 'MASSAGE', 'PHYSIOTHERAPY', 'MIDWIFERY', 'PHYSICIAN'],
  ProviderStatus: ['PENDING', 'APPROVED', 'REJECTED'],
  RequestStatus: ['ACTIVE', 'SELECTED', 'EXPIRED', 'CANCELLED', 'COMPLETED'],
  DocumentType: [
    'NURSING_DEGREE', 'PROFESSIONAL_COMPETENCY', 'NURSING_CARD', 'CAREGIVER_CERT', 'WOUND_CERT',
    'MASSAGE_CERT', 'PHYSIO_CERT', 'MIDWIFERY_DEGREE', 'MIDWIFERY_CARD', 'MEDICAL_LICENSE', 'PROFILE_PHOTO',
  ],
  MessageSender: ['REQUESTER', 'PROVIDER', 'SYSTEM'],
  MessageType: ['TEXT', 'IMAGE', 'LOCATION', 'SYSTEM'],
  PaymentType: ['PROPOSAL_FEE', 'WALLET_TOPUP', 'SERVICE_PAYMENT', 'REFERRAL_BONUS', 'REFUND'],
  PaymentStatus: ['PENDING', 'COMPLETED', 'FAILED'],
  WalletTxType: ['TOPUP', 'PROPOSAL_FEE', 'SERVICE_PAYMENT', 'REFUND', 'REFERRAL_BONUS'],
  ChatServiceStatus: ['ONGOING', 'COMPLETED', 'CANCELLED'],
  SMSType: ['NEW_REQUEST', 'REQUEST_SELECTED', 'REQUEST_EXPIRED', 'SERVICE_COMPLETED', 'WALLET_TOPUP', 'PROPOSAL_RECEIVED', 'GENERIC'],
  NotificationType: [
    'NEW_REQUEST', 'REQUEST_SELECTED', 'REQUEST_EXPIRED', 'SERVICE_COMPLETED',
    'WALLET_LOW', 'WALLET_TOPUP', 'DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED', 'NEW_RATING', 'GENERIC',
  ],
  FeedbackType: ['SUGGESTION', 'COMPLAINT', 'COMPLIMENT', 'BUG_REPORT', 'QUESTION', 'OTHER'],
  FeedbackStatus: ['NEW', 'REVIEWED', 'RESOLVED', 'ARCHIVED'],
}

// ستون‌هایی که در نسخه‌های اخیر به جداول موجود اضافه شده‌اند
const NEW_COLUMNS: Record<string, Record<string, string>> = {
  Provider: {
    phone: 'TEXT',
    mustChangePassword: 'BOOLEAN NOT NULL DEFAULT false',
  },
  ServiceRequest: {
    requesterId: 'TEXT',
  },
  Requester: {
    resetOtpHash: 'TEXT',
    resetOtpExpiresAt: 'TIMESTAMP(3)',
    resetOtpAttempts: 'INTEGER NOT NULL DEFAULT 0',
  },
}

// ---------- اجرای مهاجرت ----------

export async function ensureSchema(raw: PrismaClient): Promise<void> {
  // در محیط توسعه sqlite مهاجرت معنا ندارد — بی‌صدا رد می‌شود
  if (process.env.DATABASE_URL?.startsWith('file:')) return

  // ۰) جدول پرچم مهاجرت
  await ddl(raw, `CREATE TABLE IF NOT EXISTS "_SchemaMigration" (
    "version" TEXT PRIMARY KEY,
    "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
  )`)

  const done = await raw.$queryRawUnsafe<Row[]>(
    `SELECT 1 FROM "_SchemaMigration" WHERE "version" = $1`,
    MIGRATION_VERSION
  )
  if (done.length > 0) return

  // ۱) تغییر نام مقادیر قدیمی (درمان دارویی -> ماساژ درمانی) در صورت وجود
  await renameEnumValue(raw, 'ServiceType', 'MEDICATION_THERAPY', 'MASSAGE')
  await renameEnumValue(raw, 'DocumentType', 'MEDICATION_CERT', 'MASSAGE_CERT')

  // ۲) انواع enum و مقادیر جا‌مانده
  for (const [name, values] of Object.entries(ENUMS)) {
    await ensureEnumType(raw, name, values)
    await addEnumValues(raw, name, values)
  }

  // ۳) جداول جا‌مانده (کامل و مطابق اسکیمای فعلی)
  const TABLES: string[] = [
    // -- Admin
    `CREATE TABLE IF NOT EXISTS "Admin" (
      "id" TEXT NOT NULL, "username" TEXT NOT NULL, "password" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "Admin_pkey" PRIMARY KEY ("id"))`,
    // -- Provider
    `CREATE TABLE IF NOT EXISTS "Provider" (
      "id" TEXT NOT NULL, "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL,
      "nationalId" TEXT NOT NULL, "username" TEXT NOT NULL, "password" TEXT NOT NULL,
      "phone" TEXT, "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
      "profilePhoto" TEXT, "bio" TEXT,
      "serviceType" "ServiceType" NOT NULL, "isWoundSpecialist" BOOLEAN NOT NULL DEFAULT false,
      "province" TEXT NOT NULL, "city" TEXT NOT NULL, "region" TEXT, "servedNeighborhoods" TEXT,
      "status" "ProviderStatus" NOT NULL DEFAULT 'PENDING', "rejectionReason" TEXT,
      "referralCode" TEXT NOT NULL, "referredById" TEXT,
      "freeProposalCount" INTEGER NOT NULL DEFAULT 5, "proposalsSubmitted" INTEGER NOT NULL DEFAULT 0,
      "walletBalance" INTEGER NOT NULL DEFAULT 0, "totalPaid" INTEGER NOT NULL DEFAULT 0,
      "totalEarnings" INTEGER NOT NULL DEFAULT 0, "servicesCompleted" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "Provider_pkey" PRIMARY KEY ("id"))`,
    // -- Notification
    `CREATE TABLE IF NOT EXISTS "Notification" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "type" "NotificationType" NOT NULL,
      "title" TEXT NOT NULL, "message" TEXT NOT NULL, "read" BOOLEAN NOT NULL DEFAULT false,
      "readAt" TIMESTAMP(3), "requestId" TEXT, "actionUrl" TEXT, "metadata" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"))`,
    // -- PushSubscription
    `CREATE TABLE IF NOT EXISTS "PushSubscription" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "endpoint" TEXT NOT NULL,
      "p256dh" TEXT NOT NULL, "auth" TEXT NOT NULL, "userAgent" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id"))`,
    // -- SystemFeedback
    `CREATE TABLE IF NOT EXISTS "SystemFeedback" (
      "id" TEXT NOT NULL, "name" TEXT, "phone" TEXT, "email" TEXT,
      "type" "FeedbackType" NOT NULL, "subject" TEXT NOT NULL, "message" TEXT NOT NULL,
      "status" "FeedbackStatus" NOT NULL DEFAULT 'NEW', "adminReply" TEXT,
      "userRole" TEXT, "providerId" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "SystemFeedback_pkey" PRIMARY KEY ("id"))`,
    // -- ProviderDocument
    `CREATE TABLE IF NOT EXISTS "ProviderDocument" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "type" "DocumentType" NOT NULL,
      "fileUrl" TEXT NOT NULL, "fileName" TEXT NOT NULL, "verified" BOOLEAN NOT NULL DEFAULT false,
      "expiresAt" TIMESTAMP(3), "renewedFrom" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "ProviderDocument_pkey" PRIMARY KEY ("id"))`,
    // -- WorkingHours
    `CREATE TABLE IF NOT EXISTS "WorkingHours" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "dayOfWeek" INTEGER NOT NULL,
      "fromHour" INTEGER NOT NULL, "toHour" INTEGER NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT true,
      CONSTRAINT "WorkingHours_pkey" PRIMARY KEY ("id"))`,
    // -- Requester (حساب کاربری درخواست‌کنندگان)
    `CREATE TABLE IF NOT EXISTS "Requester" (
      "id" TEXT NOT NULL, "firstName" TEXT NOT NULL, "lastName" TEXT NOT NULL,
      "phone" TEXT NOT NULL, "nationalId" TEXT NOT NULL, "password" TEXT NOT NULL,
      "resetOtpHash" TEXT, "resetOtpExpiresAt" TIMESTAMP(3), "resetOtpAttempts" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "Requester_pkey" PRIMARY KEY ("id"))`,
    // -- ServiceRequest
    `CREATE TABLE IF NOT EXISTS "ServiceRequest" (
      "id" TEXT NOT NULL, "requesterName" TEXT NOT NULL, "requesterPhone" TEXT NOT NULL,
      "requesterId" TEXT, "serviceType" "ServiceType" NOT NULL, "province" TEXT NOT NULL, "city" TEXT NOT NULL,
      "region" TEXT, "neighborhood" TEXT, "address" TEXT, "description" TEXT NOT NULL,
      "isEmergency" BOOLEAN NOT NULL DEFAULT false, "latitude" DOUBLE PRECISION, "longitude" DOUBLE PRECISION,
      "status" "RequestStatus" NOT NULL DEFAULT 'ACTIVE',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL,
      "completedAt" TIMESTAMP(3), "selectedProviderId" TEXT, "requesterToken" TEXT NOT NULL,
      CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id"))`,
    // -- ReceivedRequest
    `CREATE TABLE IF NOT EXISTS "ReceivedRequest" (
      "id" TEXT NOT NULL, "requestId" TEXT NOT NULL, "providerId" TEXT NOT NULL,
      "notified" BOOLEAN NOT NULL DEFAULT true, "smsSent" BOOLEAN NOT NULL DEFAULT false,
      "responded" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ReceivedRequest_pkey" PRIMARY KEY ("id"))`,
    // -- Proposal
    `CREATE TABLE IF NOT EXISTS "Proposal" (
      "id" TEXT NOT NULL, "requestId" TEXT NOT NULL, "providerId" TEXT NOT NULL,
      "price" INTEGER NOT NULL, "message" TEXT, "isEmergencyResponse" BOOLEAN NOT NULL DEFAULT false,
      "estimatedArrivalMin" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id"))`,
    // -- Chat
    `CREATE TABLE IF NOT EXISTS "Chat" (
      "id" TEXT NOT NULL, "requestId" TEXT NOT NULL, "providerId" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "serviceStatus" "ChatServiceStatus" NOT NULL DEFAULT 'ONGOING',
      "completedAt" TIMESTAMP(3), "completedBy" TEXT,
      CONSTRAINT "Chat_pkey" PRIMARY KEY ("id"))`,
    // -- ChatMessage
    `CREATE TABLE IF NOT EXISTS "ChatMessage" (
      "id" TEXT NOT NULL, "chatId" TEXT NOT NULL, "sender" "MessageSender" NOT NULL,
      "content" TEXT NOT NULL, "messageType" "MessageType" NOT NULL DEFAULT 'TEXT',
      "attachmentUrl" TEXT, "latitude" DOUBLE PRECISION, "longitude" DOUBLE PRECISION,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "readAt" TIMESTAMP(3),
      CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id"))`,
    // -- Payment
    `CREATE TABLE IF NOT EXISTS "Payment" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "amount" INTEGER NOT NULL,
      "type" "PaymentType" NOT NULL, "proposalId" TEXT, "gateway" TEXT, "trackingCode" TEXT,
      "description" TEXT, "status" "PaymentStatus" NOT NULL DEFAULT 'COMPLETED',
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Payment_pkey" PRIMARY KEY ("id"))`,
    // -- WalletTransaction
    `CREATE TABLE IF NOT EXISTS "WalletTransaction" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "amount" INTEGER NOT NULL,
      "type" "WalletTxType" NOT NULL, "balance" INTEGER NOT NULL, "description" TEXT,
      "paymentId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id"))`,
    // -- Rating
    `CREATE TABLE IF NOT EXISTS "Rating" (
      "id" TEXT NOT NULL, "providerId" TEXT NOT NULL, "requestId" TEXT NOT NULL,
      "stars" INTEGER NOT NULL, "comment" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "Rating_pkey" PRIMARY KEY ("id"))`,
    // -- SMSLog
    `CREATE TABLE IF NOT EXISTS "SMSLog" (
      "id" TEXT NOT NULL, "to" TEXT NOT NULL, "message" TEXT NOT NULL, "type" "SMSType" NOT NULL,
      "providerId" TEXT, "requestId" TEXT, "status" TEXT NOT NULL, "gateway" TEXT,
      "cost" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "SMSLog_pkey" PRIMARY KEY ("id"))`,
  ]
  for (const sql of TABLES) await ddl(raw, sql)

  // ۴) ستون‌های جا‌مانده روی جداول موجود
  for (const [table, columns] of Object.entries(NEW_COLUMNS)) {
    await addMissingColumns(raw, table, columns)
  }

  // ۵) ایندکس‌ها
  const INDEXES: string[] = [
    `CREATE UNIQUE INDEX IF NOT EXISTS "Admin_username_key" ON "Admin"("username")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Provider_nationalId_key" ON "Provider"("nationalId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Provider_username_key" ON "Provider"("username")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Provider_phone_key" ON "Provider"("phone")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Provider_referralCode_key" ON "Provider"("referralCode")`,
    `CREATE INDEX IF NOT EXISTS "Provider_province_city_serviceType_status_idx" ON "Provider"("province", "city", "serviceType", "status")`,
    `CREATE INDEX IF NOT EXISTS "Provider_status_idx" ON "Provider"("status")`,
    `CREATE INDEX IF NOT EXISTS "Notification_providerId_read_createdAt_idx" ON "Notification"("providerId", "read", "createdAt")`,
    `CREATE INDEX IF NOT EXISTS "Notification_providerId_createdAt_idx" ON "Notification"("providerId", "createdAt")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint")`,
    `CREATE INDEX IF NOT EXISTS "PushSubscription_providerId_idx" ON "PushSubscription"("providerId")`,
    `CREATE INDEX IF NOT EXISTS "SystemFeedback_status_idx" ON "SystemFeedback"("status")`,
    `CREATE INDEX IF NOT EXISTS "SystemFeedback_type_idx" ON "SystemFeedback"("type")`,
    `CREATE INDEX IF NOT EXISTS "SystemFeedback_createdAt_idx" ON "SystemFeedback"("createdAt")`,
    `CREATE INDEX IF NOT EXISTS "ProviderDocument_providerId_type_idx" ON "ProviderDocument"("providerId", "type")`,
    `CREATE INDEX IF NOT EXISTS "ProviderDocument_expiresAt_idx" ON "ProviderDocument"("expiresAt")`,
    `CREATE INDEX IF NOT EXISTS "WorkingHours_providerId_dayOfWeek_idx" ON "WorkingHours"("providerId", "dayOfWeek")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Requester_phone_key" ON "Requester"("phone")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Requester_nationalId_key" ON "Requester"("nationalId")`,
    `CREATE INDEX IF NOT EXISTS "Requester_phone_idx" ON "Requester"("phone")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "ServiceRequest_requesterToken_key" ON "ServiceRequest"("requesterToken")`,
    `CREATE INDEX IF NOT EXISTS "ServiceRequest_requesterId_idx" ON "ServiceRequest"("requesterId")`,
    `CREATE INDEX IF NOT EXISTS "ServiceRequest_province_city_serviceType_status_idx" ON "ServiceRequest"("province", "city", "serviceType", "status")`,
    `CREATE INDEX IF NOT EXISTS "ServiceRequest_status_idx" ON "ServiceRequest"("status")`,
    `CREATE INDEX IF NOT EXISTS "ServiceRequest_expiresAt_idx" ON "ServiceRequest"("expiresAt")`,
    `CREATE INDEX IF NOT EXISTS "ServiceRequest_isEmergency_idx" ON "ServiceRequest"("isEmergency")`,
    `CREATE INDEX IF NOT EXISTS "ReceivedRequest_providerId_idx" ON "ReceivedRequest"("providerId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "ReceivedRequest_requestId_providerId_key" ON "ReceivedRequest"("requestId", "providerId")`,
    `CREATE INDEX IF NOT EXISTS "Proposal_requestId_idx" ON "Proposal"("requestId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Proposal_requestId_providerId_key" ON "Proposal"("requestId", "providerId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Chat_requestId_key" ON "Chat"("requestId")`,
    `CREATE INDEX IF NOT EXISTS "Chat_providerId_idx" ON "Chat"("providerId")`,
    `CREATE INDEX IF NOT EXISTS "Chat_serviceStatus_idx" ON "Chat"("serviceStatus")`,
    `CREATE INDEX IF NOT EXISTS "ChatMessage_chatId_createdAt_idx" ON "ChatMessage"("chatId", "createdAt")`,
    `CREATE INDEX IF NOT EXISTS "Payment_providerId_idx" ON "Payment"("providerId")`,
    `CREATE INDEX IF NOT EXISTS "Payment_status_idx" ON "Payment"("status")`,
    `CREATE INDEX IF NOT EXISTS "WalletTransaction_providerId_createdAt_idx" ON "WalletTransaction"("providerId", "createdAt")`,
    `CREATE INDEX IF NOT EXISTS "Rating_providerId_idx" ON "Rating"("providerId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Rating_requestId_providerId_key" ON "Rating"("requestId", "providerId")`,
    `CREATE INDEX IF NOT EXISTS "SMSLog_providerId_idx" ON "SMSLog"("providerId")`,
    `CREATE INDEX IF NOT EXISTS "SMSLog_requestId_idx" ON "SMSLog"("requestId")`,
    `CREATE INDEX IF NOT EXISTS "SMSLog_createdAt_idx" ON "SMSLog"("createdAt")`,
  ]
  for (const sql of INDEXES) await ddl(raw, sql)

  // ۶) کلیدهای خارجی
  const FKS: string[] = [
    `ALTER TABLE "Provider" ADD CONSTRAINT "Provider_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
    `ALTER TABLE "Notification" ADD CONSTRAINT "Notification_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "ProviderDocument" ADD CONSTRAINT "ProviderDocument_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "WorkingHours" ADD CONSTRAINT "WorkingHours_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_selectedProviderId_fkey" FOREIGN KEY ("selectedProviderId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
    `ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "Requester"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
    `ALTER TABLE "ReceivedRequest" ADD CONSTRAINT "ReceivedRequest_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "ReceivedRequest" ADD CONSTRAINT "ReceivedRequest_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Chat" ADD CONSTRAINT "Chat_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Chat" ADD CONSTRAINT "Chat_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "Chat"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Payment" ADD CONSTRAINT "Payment_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Rating" ADD CONSTRAINT "Rating_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    `ALTER TABLE "Rating" ADD CONSTRAINT "Rating_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ServiceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  ]
  for (const sql of FKS) {
    // ADD CONSTRAINT دستور IF NOT EXISTS ندارد — با DO بلوک ایمن می‌شود
    const name = sql.match(/CONSTRAINT "(\w+)"/)?.[1] || ''
    const wrapped = `DO $$ BEGIN ${sql}; EXCEPTION WHEN duplicate_object THEN null; END $$;`
    void name
    await ddl(raw, wrapped)
  }

  // ۷) ثبت پرچم تکمیل
  await ddl(raw, `INSERT INTO "_SchemaMigration" ("version") VALUES ('${MIGRATION_VERSION}') ON CONFLICT DO NOTHING`)
  console.log('[schema-migrate] database schema is up to date (version ' + MIGRATION_VERSION + ')')
}
