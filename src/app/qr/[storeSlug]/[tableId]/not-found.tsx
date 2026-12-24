import { ReloadButton } from "@/shared/components/ReloadButton";

/** ร้านปิดรับ QR ชั่วคราว / โต๊ะถูกลบ / QR เก่า — เดิมลูกค้าเจอหน้า 404 ภาษาอังกฤษ */
export default function QrTableNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-3 bg-white p-8 text-center">
      <p className="text-4xl" aria-hidden="true">🍽️</p>
      <h1 className="text-lg font-semibold text-gray-900">QR นี้ยังใช้สั่งอาหารไม่ได้</h1>
      <p className="text-base text-gray-600">ร้านอาจปิดอยู่หรือเปลี่ยน QR ของโต๊ะแล้ว แจ้งพนักงานเพื่อสั่งที่โต๊ะ หรือสแกน QR ใหม่</p>
      <ReloadButton />
    </main>
  );
}
