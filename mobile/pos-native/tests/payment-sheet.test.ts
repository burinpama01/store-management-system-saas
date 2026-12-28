import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cashSummary } from '../src/domain/cash-summary';

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const start = app.indexOf("{sheet === 'payment' && <>");
const end = app.indexOf('</ScrollView>', start);
const scroll = app.slice(start, end);
const footer = app.slice(end, app.indexOf('</Modal>', end));

describe('หน้ารับชำระ', () => {
  it('ปุ่มปิดบิลอยู่ใต้ส่วนที่เลื่อน ไม่อยู่ข้างใน ทุกวิธีจ่าย', () => {
    expect(scroll).not.toContain('<Button primary');
    expect(footer).toContain("sheet === 'payment' && !isBeamPending(pending)");
    expect(footer).toContain('label={payAction.label} disabled={payAction.off}');
    for (const label of ['ปิดบิล รอแอปโอน', 'ได้รับเงินแล้ว ปิดบิล', 'สร้าง Beam QR', 'ยืนยันว่าได้รับเงินแล้ว']) expect(app.split(label)).toHaveLength(2);
  });
  it('ข้อความผิดพลาดของหน้านี้ขึ้นเหนือปุ่ม ไม่หลุดไปบนส่วนที่เลื่อนผ่านแล้ว', () => {
    expect(app).toContain("message && sheet !== 'payment'");
    expect(footer.indexOf('{message')).toBeLessThan(footer.indexOf('<Button primary'));
  });
  it('ปุ่มลูกค้าขึ้นชื่อเดียวกับในบิล', () => {
    expect(scroll).toContain('label="ลูกค้า / คูปอง" detail={salesDetail}');
    expect(app.split('detail={salesDetail}')).toHaveLength(3);
  });
  it('QR พร้อมเพย์ยังกดปิดบิลไม่ได้จนกว่า QR จะตรงยอด และทุกปุ่มล็อกเมื่อมีบิลค้าง', () => {
    expect(app).toContain('off: payOff || !ppQr || ppQr.totalSatang !== total');
    expect(app).toContain('const payOff = busy || workflowLocked || !!pending;');
  });
  it('เงินรับ/เงินทอนอยู่เหนือปุ่มยืนยันตลอด', () => {
    expect(footer).toContain('cashSummary(received, total, !!gpApp)');
    expect(cashSummary('500', 35532)).toBe('รับ ฿500.00 · ทอน ฿144.68');
    expect(cashSummary('300', 35532)).toBe('รับ ฿300.00 · ขาด ฿55.32');
    expect(cashSummary('355', 35532, true)).toBe('รับ ฿355.00 · ไม่ต้องทอน');
    expect(cashSummary('355', 35532)).toBe('รับ ฿355.00 · ขาด ฿0.32');
    expect(cashSummary('', 35532)).toBe('ยังไม่ได้กรอกเงินที่รับมา');
  });
});
