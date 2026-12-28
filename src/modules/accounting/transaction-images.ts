/**
 * รูปใบเสร็จของรายรับ/รายจ่ายทั่วไป — เก็บใน bucket ส่วนตัว purchase-evidence
 * อ่านรายการผ่าน client ของผู้ใช้เสมอ (RLS ตามรายการบัญชี: ค่าเช่าเห็นเฉพาะเจ้าของ/แอดมิน) แล้วค่อยเซ็นลิงก์ชั่วคราว
 */
import { evidenceJpeg } from "@/modules/purchasing/evidence-image";
import { PURCHASE_EVIDENCE_BUCKET, signEvidenceUrls } from "@/modules/purchasing/repository";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";

export const MAX_TRANSACTION_IMAGES = 5;

// ตารางใหม่ยังไม่อยู่ใน database.types
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = any;
type Failure = { ok: false; error: string };

/** จำนวนรูปต่อรายการ (เฉพาะรายการที่ผู้ใช้เห็น) — null = ยังใช้ไม่ได้ (ยังไม่ติดตั้งตาราง หรืออ่านไม่สำเร็จ) */
export async function countTransactionImages(transactionIds: string[]): Promise<Map<string, number> | null> {
  const db: LooseClient = await createSupabaseServerClient();
  // ไม่มีรายการก็ยังถาม 1 แถว เพื่อรู้ว่าตารางพร้อมใช้แล้วหรือยัง
  const query = db.from("transaction_images").select("transaction_id");
  const { data, error } = await (transactionIds.length > 0 ? query.in("transaction_id", transactionIds) : query.limit(1));
  if (error) return null;
  const counts = new Map<string, number>();
  if (transactionIds.length > 0) for (const row of data ?? []) counts.set(row.transaction_id, (counts.get(row.transaction_id) ?? 0) + 1);
  return counts;
}

async function imagePaths(storeId: string, transactionId: string): Promise<string[] | null> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db
    .from("transaction_images")
    .select("storage_path")
    .eq("store_id", storeId)
    .eq("transaction_id", transactionId)
    .order("created_at");
  return error ? null : (data ?? []).map((row: { storage_path: string }) => row.storage_path);
}

/** ลิงก์ชั่วคราวของรูปในรายการที่ผู้ใช้คนนี้เห็น — null = อ่านไม่สำเร็จ */
export async function getTransactionImageUrls(storeId: string, transactionId: string): Promise<string[] | null> {
  const paths = await imagePaths(storeId, transactionId);
  if (!paths) return null;
  const urls = await signEvidenceUrls(paths);
  const signed = paths.flatMap((path) => urls.get(path) ?? []);
  return signed.length === paths.length ? signed : null;
}

/**
 * เก็บรูป 1 รูป — ผู้เรียกต้องตรวจแล้วว่าผู้ใช้เห็นรายการนี้และแนบได้
 * imageId มาจากแอป: ส่งซ้ำเพราะเน็ตหลุด = รูปเดิม ไม่เพิ่มแถว
 */
export async function saveTransactionImage(input: {
  organizationId: string;
  storeId: string;
  transactionId: string;
  imageId: string;
  userId: string;
  bytes: Buffer;
}): Promise<{ ok: true; bytes: number } | Failure> {
  const service: LooseClient = await createSupabaseServiceClient();
  const existing = await service.from("transaction_images").select("id, transaction_id").eq("transaction_id", input.transactionId);
  if (existing.error) return { ok: false, error: "ระบบเก็บรูปใบเสร็จยังไม่พร้อมใช้ รายการบันทึกแล้วแต่ยังไม่มีรูป" };
  const rows: Array<{ id: string }> = existing.data ?? [];
  if (rows.some((row) => row.id === input.imageId)) return { ok: true, bytes: 0 };
  if (rows.length >= MAX_TRANSACTION_IMAGES) return { ok: false, error: `แนบรูปได้ไม่เกิน ${MAX_TRANSACTION_IMAGES} รูปต่อรายการ` };

  const jpeg = await evidenceJpeg(input.bytes);
  if (!jpeg) return { ok: false, error: "อ่านไฟล์รูปไม่ได้" };
  const path = `${input.organizationId}/${input.storeId}/transactions/${input.transactionId}/${input.imageId}.jpg`;
  const bucket = service.storage.from(PURCHASE_EVIDENCE_BUCKET);
  // upsert: รอบก่อนอาจอัปโหลดไฟล์แล้วแต่ลงแถวไม่ทัน — path เดิมคือรูปเดิมของผู้ใช้คนเดิม
  const upload = await bucket.upload(path, jpeg, { contentType: "image/jpeg", upsert: true });
  if (upload.error) return { ok: false, error: "อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง" };
  const { error } = await service.from("transaction_images").insert({
    id: input.imageId,
    organization_id: input.organizationId,
    store_id: input.storeId,
    transaction_id: input.transactionId,
    storage_path: path,
    bytes: jpeg.length,
    uploaded_by: input.userId,
  });
  if (error && error.code !== "23505") {
    await bucket.remove([path]);
    return { ok: false, error: "บันทึกรูปไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }
  return { ok: true, bytes: jpeg.length };
}

/** อ่านที่เก็บรูปไว้ก่อนลบรายการ (แถวรูปหายไปพร้อมรายการ) แล้วค่อยลบไฟล์หลังลบรายการสำเร็จ */
export async function transactionImageCleanup(storeId: string, transactionId: string): Promise<() => Promise<boolean>> {
  const paths = await imagePaths(storeId, transactionId);
  return async () => {
    if (!paths?.length) return true;
    const service = await createSupabaseServiceClient();
    const { error } = await service.storage.from(PURCHASE_EVIDENCE_BUCKET).remove(paths);
    return !error;
  };
}
