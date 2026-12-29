import { NextResponse } from "next/server";

// نسخه فعلی — برای بررسی سلامت و تایید دیپلوی
const APP_VERSION = "1.2.0-security-hardening"

export async function GET() {
  return NextResponse.json({ message: "Hello, world!", version: APP_VERSION });
}
