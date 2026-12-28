import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/features';

describe('ของที่ยังไม่อนุมัติปล่อยในแอป', () => {
  it('ผังโต๊ะและพิมพ์ด่วนของโต๊ะปิดอยู่ แม้เซิร์ฟเวอร์บอกว่าใช้ได้', () => {
    expect(FEATURES.floorPlan).toBe(false);
    expect(FEATURES.tableQuickPrint).toBe(false);
    const app = readFileSync('App.tsx', 'utf8');
    expect(app).toContain('quickPrint={FEATURES.tableQuickPrint && !isDemo && !!parity.tableQuickPrint}');
    expect(app).toContain('floorPlan={FEATURES.floorPlan && !isDemo && !!parity.floorPlan}');
  });
});
