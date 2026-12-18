import { describe, expect, it } from 'vitest';
import { backAction, homeTabFor } from '../src/domain/back';

const base = { screen: 'sale', tab: 'sale', searching: false, homeTab: 'sale', busy: false };

describe('Android back button', () => {
  it('หน้าแรก/เลือกร้าน = ปล่อยระบบปิดแอป', () => {
    expect(backAction({ ...base, screen: 'home' })).toEqual({ kind: 'exit' });
    expect(backAction({ ...base, screen: 'store-picker' })).toEqual({ kind: 'exit' });
  });
  it('ปิดช่องค้นหาก่อน', () => {
    expect(backAction({ ...base, searching: true })).toEqual({ kind: 'search' });
  });
  it('แท็บอื่นกลับแท็บหลัก', () => {
    expect(backAction({ ...base, screen: 'orders', tab: 'orders' })).toEqual({ kind: 'tab', tab: 'sale' });
    expect(backAction({ ...base, screen: 'sale', tab: 'sale', homeTab: 'attendance' })).toEqual({ kind: 'tab', tab: 'attendance' });
  });
  it('แท็บหลักกลับหน้าแรกของร้าน (ไม่ปิดแอปทันที)', () => {
    expect(backAction(base)).toEqual({ kind: 'home' });
  });
  it('ระหว่างทำรายการ ไม่พาออกจากหน้า', () => {
    expect(backAction({ ...base, screen: 'orders', tab: 'orders', busy: true })).toEqual({ kind: 'tab', tab: 'orders' });
  });
  it('แท็บหลักของพนักงานหน้างาน = ลงเวลา (ยกเว้นโหมดสาธิต)', () => {
    expect(homeTabFor({ attendanceHome: true, attendance: true }, false)).toBe('attendance');
    expect(homeTabFor({ attendanceHome: true, attendance: false }, false)).toBe('sale');
    expect(homeTabFor({ attendanceHome: true, attendance: true }, true)).toBe('sale');
    expect(homeTabFor(null, false)).toBe('sale');
  });
});
