// استایل‌های UI نوتیفیکیشن — این فایل «فقط کلاینت» است و نباید هیچ
// وابستگی سروری (مثل db) داشته باشد. تابع‌های دیتابیس در
// src/lib/notification.ts هستند و فقط در API routes استفاده می‌شوند.
// اگر یک کامپوننت کلاینت از آن فایل import کند، PrismaClient وارد باندل
// مرورگر می‌شود و کل اپ کرش می‌کند (PrismaClient is unable to run in
// this browser environment).

import type { NotificationType } from '@prisma/client'

export interface NotificationStyle {
  color: string
  bgColor: string
  icon: string
}

// رنگ و آیکون برای هر نوع نوتیفیکیشن (برای UI)
export function getNotificationStyle(type: NotificationType): NotificationStyle {
  const styles: Record<NotificationType, NotificationStyle> = {
    NEW_REQUEST: { color: 'text-primary', bgColor: 'bg-primary/10', icon: 'bell' },
    REQUEST_SELECTED: { color: 'text-green-600', bgColor: 'bg-green-50', icon: 'check' },
    REQUEST_EXPIRED: { color: 'text-muted-foreground', bgColor: 'bg-muted/50', icon: 'clock' },
    SERVICE_COMPLETED: { color: 'text-green-600', bgColor: 'bg-green-50', icon: 'party' },
    WALLET_LOW: { color: 'text-amber-600', bgColor: 'bg-amber-50', icon: 'wallet' },
    WALLET_TOPUP: { color: 'text-green-600', bgColor: 'bg-green-50', icon: 'wallet' },
    DOCUMENT_VERIFIED: { color: 'text-green-600', bgColor: 'bg-green-50', icon: 'check' },
    DOCUMENT_REJECTED: { color: 'text-red-600', bgColor: 'bg-red-50', icon: 'x' },
    NEW_RATING: { color: 'text-amber-500', bgColor: 'bg-amber-50', icon: 'star' },
    GENERIC: { color: 'text-foreground', bgColor: 'bg-muted', icon: 'bell' },
  }
  return styles[type] || styles.GENERIC
}
