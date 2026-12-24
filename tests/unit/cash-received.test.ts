import { describe, expect, it } from "vitest";
import { addCashNote, cashShortfall } from "@/modules/pos/cash-received";

describe("ช่องรับเงินสดหน้าชำระเงิน", () => {
  it("กดธนบัตร = บวกตามใบที่กด: บิล 108 กด 100 ขาด 8 · กด 20 ต่อเป็น 120", () => {
    const first = addCashNote("", 100);
    expect(first).toBe("100");
    expect(cashShortfall(first, 108)).toBe(8);
    const second = addCashNote(first, 20);
    expect(second).toBe("120");
    expect(cashShortfall(second, 108)).toBeNull();
  });

  it("ยังไม่กรอก = ไม่เตือน · กรอก 0 หรือไม่พอ = เตือน", () => {
    expect(cashShortfall("", 108)).toBeNull();
    expect(cashShortfall("0", 108)).toBe(108);
    expect(cashShortfall("108", 108)).toBeNull();
  });

  it("เศษสตางค์ไม่เพี้ยน", () => {
    expect(addCashNote("0.1", 20)).toBe("20.1");
    expect(cashShortfall("100", 100.1)).toBe(0.1);
    expect(addCashNote("abc", 50)).toBe("50");
  });
});
