import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { approveConfirmText, approveEffectText, badgeText, canPickLeaveDate, canShowMonth, leaveDays, monthTh, pickLeaveDate, shiftMonth, workingTodayWarning } from '../src/domain/approvals';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../App.tsx');

describe('เลือกวันลา', () => {
  it('แตะวันแรกแล้ววันสุดท้าย ข้ามเดือน/ปีได้', () => {
    const first = pickLeaveDate({ from: '2026-12-22', to: '2026-12-22', open: false }, '2026-12-30');
    expect(first).toEqual({ from: '2026-12-30', to: '2026-12-30', open: true });
    const range = pickLeaveDate(first, '2027-01-02');
    expect(range).toEqual({ from: '2026-12-30', to: '2027-01-02', open: false });
    expect(leaveDays(range.from, range.to)).toBe(4);
    expect(pickLeaveDate(range, '2027-01-05')).toEqual({ from: '2027-01-05', to: '2027-01-05', open: true });
  });
  it('แตะก่อนวันแรกหรือเกิน 31 วัน = เริ่มใหม่', () => {
    const first = { from: '2026-12-10', to: '2026-12-10', open: true };
    expect(pickLeaveDate(first, '2026-12-05').from).toBe('2026-12-05');
    expect(pickLeaveDate(first, '2027-01-09')).toMatchObject({ from: '2026-12-10', to: '2027-01-09' });
    expect(pickLeaveDate(first, '2027-01-10').from).toBe('2027-01-10');
  });
  it('ย้อนหลังไม่เกิน 31 วัน ล่วงหน้าไม่เกิน 1 ปี', () => {
    const today = '2026-12-22';
    expect([canPickLeaveDate('2026-11-21', today), canPickLeaveDate('2026-11-20', today)]).toEqual([true, false]);
    expect([canPickLeaveDate('2027-12-22', today), canPickLeaveDate('2027-12-23', today)]).toEqual([true, false]);
    expect([canShowMonth('2026-11', today), canShowMonth('2026-10', today), canShowMonth('2028-01', today)]).toEqual([true, false, false]);
    expect([shiftMonth('2026-12', 1), shiftMonth('2027-01', -1), monthTh('2026-12')]).toEqual(['2027-01', '2026-12', 'ธ.ค. 2569']);
  });
});

describe('เตือนขอลาวันที่กำลังทำงาน', () => {
  const today = '2026-12-24';
  it('เตือนเฉพาะช่วงที่ครอบวันนี้และกะยังเปิดอยู่', () => {
    expect(workingTodayWarning({ from: today, to: today }, today, '08:58')).toContain('เข้างานแล้ว 08:58 น.');
    expect(workingTodayWarning({ from: '2026-12-23', to: '2026-12-26' }, today, '08:58')).not.toBeNull();
    expect(workingTodayWarning({ from: '2026-12-25', to: '2026-12-26' }, today, '08:58')).toBeNull();
    expect(workingTodayWarning({ from: '2026-12-22', to: '2026-12-23' }, today, '08:58')).toBeNull();
  });
  it('ไม่ได้เข้างาน ออกงานแล้ว หรือเซิร์ฟเวอร์รุ่นเก่า = ไม่เตือน', () => {
    expect(workingTodayWarning({ from: today, to: today }, today, null)).toBeNull();
    expect(workingTodayWarning({ from: today, to: today }, today, undefined)).toBeNull();
  });
  it('ข้อความตรงกับหน้าขอลาบนเว็บ และไม่ปิดปุ่มส่ง', () => {
    const flat = (text: string) => text.replace(/\s+/g, '');
    const web = flat(read('../../../src/app/(dashboard)/my-leave/MyLeaveView.tsx'));
    const [before, after] = workingTodayWarning({ from: today, to: today }, today, '08:58')!.split('08:58');
    expect(web).toContain(flat(before)); expect(web).toContain(flat(after));
    expect(read('../src/MyLeave.tsx')).toContain('<Btn label="ส่งคำขอ" disabled={busy}');
  });
});

describe('รออนุมัติ', () => {
  it('จุดแดง: 0 ไม่แสดง เกิน 99 ย่อ', () => {
    expect([badgeText(0), badgeText(3), badgeText(120)]).toEqual([null, '3', '99+']);
  });
  it('ถามย้ำเฉพาะเบิกเงิน และเตือนคนลาทับ', () => {
    expect(approveConfirmText({ kind: 'advance', amountSatang: 50000, payMethod: 'cash', employeeName: 'น้องเอ' })).toContain('จ่าย ฿500 ให้ น้องเอ เป็นเงินสดจากลิ้นชัก');
    expect(approveConfirmText({ kind: 'leave', employeeName: 'น้องบี' })).toBeNull();
    expect(approveEffectText({ kind: 'leave', overlap: 'ช่วงนี้มีคนลาอยู่แล้ว 1 คน: น้องดี' })).toContain('น้องดี');
  });
  it('หน้าและจุดแดงแสดงเฉพาะคนที่เซิร์ฟเวอร์บอกว่ามีสิทธิ์', () => {
    expect(app).toContain("{tab === 'approvals' && parity?.approvals && !isDemo && <Approvals");
    expect(app).toContain("{tab === 'leave' && parity?.leave && !isDemo && <MyLeave");
    expect(app).toContain('if (!parity?.approvals || isDemo || !session || !boot?.store) return;');
    expect(app.match(/parity\?\.approvals && !isDemo && <View><(Entry)?Button secondary label="รออนุมัติ"/g)).toHaveLength(1);
    // หน้าเพิ่มเติม: สิทธิ์และจุดแดงอยู่ใน MoreMenu
    expect(read('../src/domain/more-menu.ts')).toContain("[real('approvals'), { id: 'approvals'"); expect(read('../src/MoreMenu.tsx')).toContain("{item.id === 'approvals' && <Badge corner count={pendingApprovals} />}");
    // ปุ่มเพิ่มเติมรวมคำขอรออนุมัติกับงานสต็อก
    expect(app).toContain('const moreCount = pendingApprovals + stockTodo(stockBadge) + opsDue;'); expect(app).toContain("{id === 'more' && <Badge corner count={moreCount}");
  });
  it('คำขอของตัวเองไม่มีปุ่มปฏิเสธ/ยืนยัน', () => {
    expect(read('../src/Approvals.tsx')).toContain("{waiting && !item.isOwn && <View style={{ flexDirection: 'row'");
  });
  it('แนบรูปคำขอลาใช้คลังรูปเท่านั้น และแอปไม่ขอสิทธิ์ไมค์บน Android', () => {
    expect(read('../src/MyLeave.tsx')).not.toMatch(/launchCamera|requestCamera|requestMediaLibrary/);
    const { android } = JSON.parse(read('../app.json')).expo;
    expect(android.blockedPermissions).toEqual(expect.arrayContaining(['android.permission.RECORD_AUDIO']));
  });
});
