import sharp from "sharp";

/** รูปหลักฐาน: ด้านยาว 2000px คุณภาพ 82 — ยังอ่านตัวเลขในบิลได้ชัด · เข้ารหัสใหม่จึงไม่ติดพิกัดจากกล้อง · null = ไม่ใช่รูป */
export async function evidenceJpeg(bytes: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(bytes)
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    return null;
  }
}
