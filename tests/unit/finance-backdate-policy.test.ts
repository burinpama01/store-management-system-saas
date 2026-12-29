import { describe, expect, it } from 'vitest';
import { financeDateDisposition, canApproveFinanceBackdate } from '@/modules/accounting/backdate-policy';
describe('finance calendar date policy',()=>{
  it.each([['2026-12-29','direct'],['2026-12-28','approval'],['2026-12-26','approval'],['2026-12-25','approval'],['2026-12-24','approval'],['2026-12-30','invalid'],['2026-02-30','invalid'],['bad','invalid']])('%s -> %s',(date,out)=>expect(financeDateDisposition(date,'2026-12-29')).toBe(out));
  it('date rollover works across year',()=>{expect(financeDateDisposition('2027-01-01','2027-01-01')).toBe('direct');expect(financeDateDisposition('2026-12-31','2027-01-01')).toBe('approval');expect(financeDateDisposition('2026-12-28','2027-01-01')).toBe('approval');});
  it('requires exact role plus permission',()=>{for(const role of ['staff','cashier','manager','super_admin'])expect(canApproveFinanceBackdate(role,true)).toBe(false);expect(canApproveFinanceBackdate('owner',true)).toBe(true);expect(canApproveFinanceBackdate('admin',true)).toBe(true);expect(canApproveFinanceBackdate('admin',false)).toBe(false);});
});
