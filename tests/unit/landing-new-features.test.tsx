// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingNewFeatures } from "@/shared/components/marketing/LandingNewFeatures";
import { LANDING_NEW_FEATURES, landingPlanLabel } from "@/shared/components/marketing/landing-new-features";

vi.stubGlobal("React", React);
afterEach(cleanup);

const items = LANDING_NEW_FEATURES.flatMap((group) => group.items);

describe("ฟีเจอร์ใหม่บนหน้าแรก", () => {
  it("ป้ายแพ็กเกจตรงกับสิทธิ์จริง", () => {
    expect(landingPlanLabel()).toBeNull();
    expect(landingPlanLabel("advancedReports")).toBe("Standard ขึ้นไป");
    expect(landingPlanLabel("byoPaymentGateway")).toBe("Premium ขึ้นไป");
    expect(landingPlanLabel("customerDisplay")).toBe("Enterprise");
    expect(landingPlanLabel("memberPrivileges")).toBe("Enterprise");
  });

  it("ทุกรายการที่มีด่านแพ็กเกจต้องมีป้าย และชื่อไม่ซ้ำ", () => {
    for (const item of items.filter((entry) => entry.requires)) expect(landingPlanLabel(item.requires), item.title).toBeTruthy();
    expect(new Set(items.map((item) => item.title)).size).toBe(items.length);
  });

  it("ระบุเทมเพลตและการตรวจเมนูซ้ำพร้อมด่าน AI", () => {
    const quick = items.find(item => item.title === "เทมเพลตเมนูเริ่มขาย");
    const scan = items.find(item => item.title === "AI สแกนเมนูและตรวจเมนูซ้ำ");
    expect(quick?.detail).toContain("เปอร์เซ็นต์");
    expect(quick?.requires).toBeUndefined();
    expect(scan?.detail).toContain("ข้ามรายการเดิม");
    expect(scan?.requires).toBe("aiVision");
  });

  it("แสดงครบทุกรายการ และไม่โฆษณาของที่ยังไม่ปล่อย", () => {
    const { container } = render(<LandingNewFeatures />);
    for (const item of items) expect(screen.getByRole("heading", { name: item.title })).toBeTruthy();
    expect(container.textContent).not.toMatch(/iPad|iOS|App Store|ใบกำกับภาษี|AI Live|พยากรณ์/);
  });

  it("ฟีเจอร์ของรอบ 0.160 ติดป้ายตามด่านจริง และบอกข้อจำกัดที่ลูกค้าต้องรู้", () => {
    const find = (title: string) => {
      const item = items.find((entry) => entry.title === title);
      if (!item) throw new Error(`ไม่พบ ${title}`);
      return { ...item, label: landingPlanLabel(item.requires) };
    };
    expect(find("สมุดหุ้นส่วน").label).toBe("Premium ขึ้นไป");
    expect(find("เรียกพนักงานและขอเช็คบิลจาก QR โต๊ะ").label).toBe("Premium ขึ้นไป");
    expect(find("แนบบิลซื้อ ต้นทุนเมนูอัปเดตเอง").label).toBe("Standard ขึ้นไป");
    expect(find("รายงานรายจ่ายแยกหมวด").label).toBe("Standard ขึ้นไป");
    for (const title of ["ดูโต๊ะว่างก่อนมาร้าน", "สมาชิกสั่งซ้ำจากออเดอร์เดิม", "คูปองส่งฟรีและลดค่าส่ง"]) {
      expect(find(title).label).toBe("Enterprise");
    }
    for (const title of ["หักค่า GP แอปเดลิเวอรี", "แปลนร้านในหน้าขาย", "ซ่อนค่าเช่าจากพนักงาน"]) {
      expect(find(title).label).toBeNull();
    }
    // แอป Android ยังปิดแปลนร้านและพิมพ์ด่วน จึงต้องบอกว่าใช้บนเว็บ
    expect(find("แปลนร้านในหน้าขาย").detail).toContain("บนเว็บ");
    expect(find("พิมพ์ด่วนรายโต๊ะ").detail).toContain("บนเว็บ");
  });

  it("ฟีเจอร์ของรอบ 0.161 อยู่แพ็กเกจที่เจ้าของเลือก (2 ม.ค. 2027) และบอกว่าร้านเปิดใช้เอง", () => {
    const find = (title: string) => {
      const item = items.find((entry) => entry.title === title);
      if (!item) throw new Error(`ไม่พบ ${title}`);
      return item;
    };
    for (const title of ["ตัดสต็อกวัตถุดิบตามสูตร", "เตือนวัตถุดิบใกล้หมด", "รายการออกไปซื้อในเช็กลิสต์", "ของเสียเป็นบาท", "คลังวัตถุดิบและบิลซื้อ"]) {
      expect(landingPlanLabel(find(title).requires), title).toBe("Standard ขึ้นไป");
    }
    for (const title of ["ตัดสต็อกวัตถุดิบตามสูตร", "เตือนวัตถุดิบใกล้หมด", "รายการออกไปซื้อในเช็กลิสต์", "ของเสียเป็นบาท"]) {
      expect(find(title).detail, title).toMatch(/เปิดใช้เอง|เปิดแจ้งเตือนเอง|เมื่อร้านเปิด/);
    }
    expect(find("เตือนวัตถุดิบใกล้หมด").detail).toMatch(/มือถือ LINE และ Telegram เริ่มที่ Premium/);
    expect(landingPlanLabel("lineNotify")).toBe("Premium ขึ้นไป");
    expect(find("คลังวัตถุดิบและบิลซื้อ").detail).toMatch(/มล\..*ลิตร.*กรัม.*กก\./);
    // v0.161.0 ตัดสต็อกได้แล้ว ข้อความเก่าต้องไม่เหลือ
    expect(items.map((item) => item.detail).join("\n")).not.toContain("ยังไม่หักสต็อก");
  });

  it("ไม่โฆษณาหน้าที่อยู่ในแอป POS รุ่นที่ร้านยังไม่มี (หลัง 1.1.1)", () => {
    // นับสต็อกตามรอบ ใช้เอง เช็กลิสต์ในแอป และถ่ายบิลรวม: ปล่อยแอปแล้วจึงเพิ่มข้อความและแก้เทสต์นี้
    expect(items.map((item) => `${item.title} ${item.detail}`).join("\n")).not.toMatch(/ตรวจนับ|(?<!ไม่ต้อง)นับสต็อก|ใช้เองของพนักงาน|เช็กลิสต์ในแอป|แยกรายการจากบิลรวม/);
  });

  it("ไม่โฆษณาของที่ยังไม่ยืนยันหรือยังไม่ทำ", () => {
    const text = items.map((item) => `${item.title} ${item.detail}`).join("\n");
    expect(text).not.toMatch(/โดเมน|แบ่งกำไร|กำไรสุทธิ|จองโต๊ะ/);
  });
});
