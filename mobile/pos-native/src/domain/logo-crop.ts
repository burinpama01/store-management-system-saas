/** ตำแหน่งตัวโลโก้ในไฟล์ storeos-logo.png (สัดส่วนของด้านภาพ — วัดจากพิกเซลจริง ที่เหลือเป็นขอบขาว) */
export const LOGO_ART = { left: 0.278, top: 0.245, right: 0.722, bottom: 0.725 };
const MARGIN = 0.012;

/** กรอบที่ตัดขอบขาวออกแต่ไม่กินตัวโลโก้: ขนาดกรอบ + ขนาด/ตำแหน่งภาพเต็มข้างใน */
export function logoCrop(height: number) {
  const size = height / (LOGO_ART.bottom - LOGO_ART.top + MARGIN * 2);
  return { width: size * (LOGO_ART.right - LOGO_ART.left + MARGIN * 2), height, image: { width: size, height: size, left: -(LOGO_ART.left - MARGIN) * size, top: -(LOGO_ART.top - MARGIN) * size } };
}
