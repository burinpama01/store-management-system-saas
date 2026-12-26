import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * middleware ถาม Supabase Auth (getUser) แล้วว่า token ใบนี้ใช้ได้ → ส่งผลต่อให้โค้ดของ "คำขอเดียวกัน"
 * ผ่าน header ภายใน เพื่อไม่ต้องถามซ้ำรอบสอง
 *
 * ปลอมไม่ได้: เซ็น HMAC ด้วยกุญแจฝั่งเซิร์ฟเวอร์ + ผูกกับ access token ใบนั้น + อายุสั้น
 * และ middleware ลบ header ชื่อนี้ที่ติดมากับคำขอจากภายนอกทิ้งก่อนเสมอ
 * ตรวจไม่ผ่านไม่ว่ากรณีใด = กลับไปถาม Supabase Auth ตามเดิม
 */
export const VERIFIED_USER_HEADER = "x-storeos-verified-user";
export const VERIFIED_USER_MAX_AGE_MS = 10_000;

export interface VerifiedUser {
  id: string;
  email?: string;
}

function signature(payload: string, accessToken: string, secret: string): Buffer {
  const tokenHash = createHash("sha256").update(accessToken).digest("hex");
  return createHmac("sha256", secret).update(`storeos-verified-user:v1:${tokenHash}:${payload}`).digest();
}

export function signVerifiedUser(user: VerifiedUser, accessToken: string, secret: string | undefined, now = Date.now()): string | null {
  if (!secret || !accessToken || !user.id) return null;
  const payload = Buffer.from(JSON.stringify({ id: user.id, email: user.email, at: now })).toString("base64url");
  return `${payload}.${signature(payload, accessToken, secret).toString("base64url")}`;
}

export function readVerifiedUser(
  value: string | null | undefined,
  accessToken: string | null | undefined,
  secret: string | undefined,
  now = Date.now(),
): VerifiedUser | null {
  if (!value || !accessToken || !secret) return null;
  const [payload, sig, extra] = value.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const given = Buffer.from(sig, "base64url");
  const expected = signature(payload, accessToken, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { id?: unknown; email?: unknown; at?: unknown };
    if (typeof data.id !== "string" || typeof data.at !== "number") return null;
    const age = now - data.at;
    // เผื่อนาฬิกาเครื่องคลาดเล็กน้อยระหว่าง middleware กับ function
    if (age > VERIFIED_USER_MAX_AGE_MS || age < -VERIFIED_USER_MAX_AGE_MS) return null;
    return { id: data.id, email: typeof data.email === "string" ? data.email : undefined };
  } catch {
    return null;
  }
}
