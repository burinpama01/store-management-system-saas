/** รายการตรวจ "QR พร้อมใช้" ในหน้าโต๊ะ & QR — ตรงกับเงื่อนไขที่หน้าลูกค้าและการส่งออเดอร์ใช้จริง */
export interface QrReadinessInput {
  /** แพ็กเกจของร้านมีฟีเจอร์ QR */
  planIncludesQr: boolean;
  qrOrderingEnabled: boolean;
  activeStations: number;
  /** สินค้าที่เปิดขายผ่าน QR และไม่หมด */
  qrProducts: number;
  /** สินค้าในกลุ่มบนที่ผูกกับครัวที่เปิดใช้อยู่ = ขึ้นในเมนูลูกค้าจริง */
  qrProductsWithStation: number;
  usableTables: number;
  qrOrderingMode: "table_bound" | "session_printed";
  tableOpenPolicy: "staff_only" | "customer_self";
}

export interface QrReadinessCheck {
  id: "enabled" | "station" | "product" | "table";
  done: boolean;
  title: string;
  /** สิ่งที่ต้องทำเมื่อยังไม่ผ่าน หรือข้อควรรู้เมื่อผ่านแล้ว */
  hint: string | null;
  href: string | null;
  linkLabel: string | null;
}

export interface QrReadiness {
  ready: boolean;
  checks: QrReadinessCheck[];
  /** วิธีเปิดโต๊ะให้ลูกค้าเริ่มสั่งได้ ตามการตั้งค่าของร้าน */
  openTableHint: string;
}

export function getQrReadiness(input: QrReadinessInput): QrReadiness {
  const enabled = input.planIncludesQr && input.qrOrderingEnabled;
  const missingStation = Math.max(0, input.qrProducts - input.qrProductsWithStation);
  const hasProduct = input.qrProductsWithStation > 0;
  const checks: QrReadinessCheck[] = [
    {
      id: "enabled",
      done: enabled,
      title: "เปิดระบบสั่งผ่าน QR",
      hint: enabled
        ? null
        : input.planIncludesQr
          ? "เปิด “เปิดใช้งาน QR Ordering” แล้วกดบันทึก"
          : "แพ็กเกจของร้านยังไม่มีระบบสั่งผ่าน QR",
      href: enabled ? null : input.planIncludesQr ? "/settings/store" : "/settings/billing",
      linkLabel: enabled ? null : input.planIncludesQr ? "ไปตั้งค่าร้าน" : "ดูแพ็กเกจ",
    },
    {
      id: "station",
      done: input.activeStations > 0,
      title: "มีครัวหรือบาร์รับออเดอร์",
      hint: input.activeStations > 0 ? null : "เพิ่มอย่างน้อย 1 ครัว เพื่อให้ออเดอร์มีที่ไป",
      href: input.activeStations > 0 ? null : "/settings/kitchen",
      linkLabel: input.activeStations > 0 ? null : "เพิ่มครัว",
    },
    {
      id: "product",
      done: hasProduct,
      title: hasProduct ? `มีสินค้าในเมนู QR ${input.qrProductsWithStation} รายการ` : "มีสินค้าในเมนู QR",
      hint:
        missingStation > 0
          ? `อีก ${missingStation} รายการยังไม่ผูกครัว ลูกค้าจะไม่เห็น`
          : hasProduct
            ? null
            : "เพิ่มสินค้า เปิดขายผ่าน QR และเลือกครัวที่ทำ",
      href: hasProduct && missingStation === 0 ? null : "/catalog",
      linkLabel: hasProduct && missingStation === 0 ? null : "ไปหน้าเมนูสินค้า",
    },
    {
      id: "table",
      done: input.usableTables > 0,
      title: input.usableTables > 0 ? `มีโต๊ะที่เปิดใช้ QR ${input.usableTables} โต๊ะ` : "มีโต๊ะที่เปิดใช้ QR",
      hint: input.usableTables > 0 ? null : "กด “เพิ่มโต๊ะ” ด้านล่าง แล้วติ๊ก “เปิดใช้” และ “QR”",
      href: null,
      linkLabel: null,
    },
  ];
  const openTableHint =
    input.qrOrderingMode === "session_printed"
      ? "ร้านนี้ใช้ QR แบบพิมพ์ต่อรอบ: เปิดโต๊ะที่ POS แล้วให้ลูกค้าสแกนใบที่พิมพ์ออกมา (QR ในหน้านี้ใช้สั่งไม่ได้)"
      : input.tableOpenPolicy === "customer_self"
        ? "ลูกค้าสแกนแล้วส่งออเดอร์แรกได้เลย ระบบเปิดโต๊ะให้เอง"
        : "พนักงานต้องเปิดโต๊ะที่ POS › โต๊ะ ก่อน ลูกค้าจึงสแกนสั่งได้";
  return { ready: checks.every((c) => c.done), checks, openTableHint };
}
