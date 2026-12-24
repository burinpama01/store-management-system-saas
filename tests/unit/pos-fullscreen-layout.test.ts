import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/**
 * หน้า POS ต้องพอดีจอเสมอ — ทั้งหน้าไม่เลื่อน เลื่อนได้เฉพาะรายการเมนู (และแผงออร์เดอร์)
 * เทสต์ชุดนี้ยึด "โซ่ความสูง" ไว้: พ่อสูงเท่าจอ → ลูกทุกชั้น h-full/flex-1 + min-h-0 →
 * มีตัวเลื่อนเฉพาะกล่องที่ตั้งใจ. ถ้าชั้นใดชั้นหนึ่งหลุด ทั้งหน้าจะกลับมาเลื่อนอีก
 * (อาการเดิม: shell รวมวาง POS สูง 100vh ต่อจากหัวข้อ+แท็บ จึงล้นจอ)
 */
describe("POS เต็มจอ — ไม่มีการเลื่อนทั้งหน้า", () => {
  const page = read("src/app/pos/page.tsx");
  const terminal = read("src/app/pos/PosTerminal.tsx");
  const workspace = read("src/app/pos/unified/UnifiedPosWorkspace.tsx");

  it("หน้า /pos สูงเท่าจอและไม่เลื่อนทั้งหน้า ทั้งเส้นทาง legacy และ POS รวม", () => {
    const wrappers = page.match(/style=\{themeStyle\}[^>]*>/g) ?? [];
    expect(wrappers.length).toBe(2);
    for (const wrapper of wrappers) {
      expect(wrapper).toContain("h-dvh");
      expect(wrapper).toContain("overflow-hidden");
    }
  });

  it("PosTerminal สูงตามกล่องแม่ (h-full) ไม่ผูก 100vh ตายตัว", () => {
    expect(terminal).toContain('className="storeos-pos flex h-full min-h-0 flex-col overflow-hidden');
    // h-screen บนรากของ POS คือต้นเหตุเดิมที่ดันให้ทั้งหน้าเลื่อนเมื่ออยู่ใน shell รวม
    expect(terminal).not.toContain('className="storeos-pos flex h-screen');
  });

  it("รายการเมนูเป็นกล่องที่เลื่อนได้ ส่วนหมวดหมู่/หัวข้ออยู่กับที่", () => {
    expect(terminal).toContain('{/* Product grid */}\n        <div className="flex-1 overflow-y-auto p-3 pb-24 lg:pb-3">');
    expect(terminal).toContain('className="min-w-0 flex-1 flex gap-2 overflow-x-auto px-3 py-2');
    // ปุ่มขนาดการ์ดต้องอยู่นอกส่วนเลื่อนของหมวด (เห็นเสมอ ไม่หายตอนเลื่อน)
    const scrollStart = terminal.indexOf('className="min-w-0 flex-1 flex gap-2 overflow-x-auto');
    const scrollClose = terminal.indexOf("\n          </div>\n", scrollStart);
    const tileButton = terminal.indexOf("writeTileSize(nextTileSize(tileSize))");
    expect(scrollClose).toBeGreaterThan(scrollStart);
    expect(tileButton).toBeGreaterThan(scrollClose);
  });

  it("shell เป็นคอลัมน์เต็มความสูง แถบหัวไม่ยืด และขึ้นแถวใหม่ได้เมื่อปุ่มไม่พอที่", () => {
    expect(workspace).toContain('className="unified-pos-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden"');
    expect(workspace).toContain(
      'className="flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 px-2 py-1"',
    );
  });

  it("ไม่มีหัวข้อสองชั้น — ชื่อร้านโชว์ที่แถบหัวของ PosTerminal ที่เดียว", () => {
    // shell เคยมี header ของตัวเอง (ชื่อร้าน + ป้าย POS รวม) ซ้อนบน topbar ของ POS
    // ที่โชว์ชื่อร้านอยู่แล้ว = เสียความสูงไปหนึ่งแถวเปล่า ๆ
    expect(workspace).not.toContain("<header");
    expect(workspace).toContain('<h1 className="sr-only">');
    // ปุ่มเสียงต้องใช้ได้ทุกแท็บ จึงย้ายมาอยู่ท้ายแถวแท็บ ไม่ใช่หายไป
    expect(workspace).toContain("<VoicePosController");
  });

  it("หน้าขายกินพื้นที่ที่เหลือทั้งหมด — ไม่ต้องสลับแท็บก่อนถึงจะขายได้", () => {
    expect(workspace).toContain('className="flex min-w-0 flex-1 flex-col overflow-hidden pt-1"');
    // min-h-0 จำเป็นทุกชั้น ไม่งั้นตัวเลื่อนข้างในดันความสูงจนล้นจอ
    expect(workspace).toContain('<div className="min-h-0 flex-1">{sell}</div>');
  });

  it("โต๊ะ/ครัว/บิล อยู่หลังปุ่มเดียวใน dialog และคง mounted ไว้ (realtime ไม่ขาดช่วง)", () => {
    // [hidden] มี specificity เท่ากับ .flex — พึ่งแอตทริบิวต์อย่างเดียวไม่พอ
    expect(workspace).toContain('${openSection ? "flex" : "hidden"}');
    expect(workspace).toContain('hidden={openSection === null}');
    for (const section of ["tables", "kitchen", "bills"]) {
      expect(workspace).toContain(`hidden={openSection !== "${section}"}`);
    }
    expect(workspace).toContain("<KitchenQueuePanel");
    expect(workspace).toContain("<BillsPanel");
  });

  it("ลูกค้า/คูปอง/จอลูกค้า พับเป็นปุ่ม ไม่กินความสูงของช่องรายการในออร์เดอร์", () => {
    // แผงเต็มแบบเดิมกินท้ายแผงออร์เดอร์จนช่องรายการเหลือแค่ไม่กี่บรรทัด
    expect(terminal).not.toContain("checkoutTools");
    expect(terminal).toContain("onOpenCustomerTools");
    expect(terminal).toContain('title="ลูกค้า / คูปอง / จอลูกค้า"');
    // ต้องนับเป็น utility sheet ด้วย ไม่งั้น drawer ออร์เดอร์บนมือถือจะยังกินโฟกัสทับ
    expect(terminal).toContain("ticketPanelOpen || billHistoryPanelOpen || customerToolsOpen");
  });

  it("ปุ่มที่พับยังโชว์ลูกค้า/คูปองที่เลือกไว้ (ข้อมูลต้องไม่หายไปกับการพับ)", () => {
    expect(terminal).toContain("selectedCustomerName={selectedCustomer?.name ?? null}");
    expect(terminal).toContain("selectedCustomerName || appliedCoupon");
  });

  it("หัวแผงออร์เดอร์เป็นแถวเดียว และส่วนลดท้ายบิลพับเป็นปุ่ม", () => {
    // เดิมหัวแผงซ้อนสามแถว (154px) กินความสูงพอ ๆ กับช่องรายการเอง
    expect(terminal).toContain('title="ตั๋วที่เปิดค้างไว้"');
    expect(terminal).toContain("onOpenDiscountTools");
    expect(terminal).toContain('title="ส่วนลดท้ายบิล"');
    expect(terminal).toContain("<BillDiscountPanel");
    // sheet ของส่วนลดต้องนับเป็น utility sheet ด้วย ไม่งั้น drawer มือถือกินโฟกัสทับ
    expect(terminal).toContain("|| discountFormOpen || tableMenuOpen;");
  });

  it("แถบด้านบนเหลือแถวเดียว — ปุ่มของหน้าขายไปอยู่แถวเดียวกับปุ่มโต๊ะ", () => {
    // เดิมแถบแท็บกับแถบหัวของ POS เป็นสองแถวซ้อนกัน
    expect(workspace).toContain("POS_TOPBAR_ACTIONS_ID");
    expect(terminal).toContain("createPortal(posActionButtons, topbarHost)");
    // ไม่มี shell รวม (เปิด POS เดี่ยว) ต้องยังมีแถบหัวของตัวเองให้กดปุ่มได้
    expect(terminal).toContain('<header className="topbar');
  });

  it("แถบหัวไม่มีโลโก้/ชื่อร้าน — ที่ตรงนั้นเป็นปุ่มสั่งงานด้วยเสียงแทน", () => {
    expect(terminal).not.toContain('className="store-dot shrink-0"');
    expect(terminal).not.toContain("ขายหน้าร้าน · POS");
    expect(workspace).toContain("<VoicePosController");
  });

  it("ปุ่มเดียวคุมทั้งโต๊ะ/ครัว/บิล — ไม่มีแท็บบนแถบหัวแล้ว", () => {
    expect(workspace).toContain("โต๊ะ / ครัว / บิล");
    expect(workspace).not.toContain('aria-label="ส่วนของ POS รวม"');
    // สองปุ่มเดิมบนแถบหัวของ POS ต้องไม่กลับมา
    expect(terminal).not.toContain('aria-label="เปิดโต๊ะ"');
    expect(terminal).not.toContain('aria-label="เช็คบิลโต๊ะ"');
    // เปิดโต๊ะ/เช็คบิลโต๊ะ สั่งจาก dialog ของ shell ผ่าน section-bus
    expect(workspace).toContain('emitPosCommand("open-table")');
    expect(workspace).toContain('emitPosCommand("settle-table")');
    expect(terminal).toContain("onPosCommand");
    // POS เดี่ยว (ไม่มี shell) ยังมีปุ่มโต๊ะของตัวเองให้กด
    expect(terminal).toContain("{topbarHost ? null : (");
  });

  it("จอมือถือ: ปุ่มสั่งงานด้วยเสียงใหญ่กดง่าย ปุ่มหน้าขายเลื่อนแนวนอนแทนการดันหลุดขอบ", () => {
    const voice = read("src/shared/components/VoiceCommandButton.tsx");
    expect(voice).toContain("min-h-14 min-w-14");
    expect(voice).toContain("sm:min-h-11 sm:min-w-11");
    // justify-end + overflow-x-auto ดันส่วนที่ล้นไปทางซ้ายซึ่งเลื่อนไปหาไม่ได้
    expect(workspace).toContain(
      'className="flex min-w-0 flex-1 basis-[200px] items-center gap-2 overflow-x-auto sm:ml-auto sm:max-w-full sm:flex-none"',
    );
  });

  it("แถบบริบทโชว์เฉพาะตอนเลือกโต๊ะ — ไม่กินแถวเพื่อบอกว่าไม่มีอะไรพิเศษ", () => {
    expect(workspace).toContain("{selectedTable && (");
    expect(workspace).not.toContain("ยังไม่เลือกโต๊ะ — ขายหน้าร้าน");
  });

  it("รายการในออร์เดอร์เป็นตัวเลื่อนเดียว — aside ไม่เลื่อนซ้อน", () => {
    expect(terminal).toMatch(/<aside className="hidden [^"]*min-h-0 overflow-hidden/);
    expect(terminal).toContain('<div className="flex-1 overflow-y-auto">');
  });
});
