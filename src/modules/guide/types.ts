/** โครงบทเดียวกันทุกบท: ใครทำได้ → ก่อนเริ่ม → ขั้นตอน → ทำถูกแล้วจะเห็นอะไร → ถ้าติด */

/** หน้าขายมีสองหน้าตา: เว็บกับ Windows ใช้ชุดเดียวกัน ส่วนแอป StoreOS POS บนแท็บเล็ตใช้อีกชุด */
export type GuideSurface = "web" | "app";

export interface GuideSection {
  /** ใช้เป็น id ของหัวข้อ (ลิงก์ตรงมาที่หัวข้อได้) */
  id: string;
  title: string;
  /** ไม่ใส่ = เหมือนกันทุกเครื่อง */
  surface?: GuideSurface;
  intro?: string;
  /** ข้อความที่อยู่ใน **...** คือชื่อปุ่มหรือเมนูที่เห็นบนจอ */
  steps: string[];
  note?: string;
}

export interface GuideTrouble {
  problem: string;
  fix: string;
}

export interface GuideClip {
  /** ไฟล์ใน public/ — ยังไม่มีคลิป = ไม่ใส่ หน้าเว็บจะไม่แสดงช่องคลิป */
  src: string;
  poster?: string;
  seconds: number;
  /** คลิปทำบนเครื่องแบบไหน — คนใช้แอปต้องรู้ก่อนกดดูว่าหน้าจอไม่เหมือนของตัวเอง */
  scope: string;
}

export interface GuideChapter {
  slug: string;
  number: number;
  title: string;
  summary: string;
  who: string;
  plan: string;
  before: string[];
  sections: GuideSection[];
  expect: string[];
  trouble: GuideTrouble[];
  clip?: GuideClip;
}
