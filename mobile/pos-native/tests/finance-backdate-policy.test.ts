import { describe, expect, it } from 'vitest';
import { financeDateDisposition as webDisposition, FINANCE_DIRECT_BACK_DAYS as webDays } from '../../../src/modules/accounting/backdate-policy';
import { financeDateDisposition, FINANCE_DIRECT_BACK_DAYS } from '../src/domain/finance-backdate-policy';

describe('native finance date policy parity', () => {
  it('allows only today and matches web for valid, invalid and rollover dates', () => {
    expect(FINANCE_DIRECT_BACK_DAYS).toBe(webDays);
    for (const today of ['2026-12-29', '2027-01-01', '2028-03-01', 'bad']) {
      for (const date of ['2026-12-29', '2026-12-28', '2026-12-30', '2026-12-31', '2027-01-01', '2028-02-29', '2028-02-30', 'bad']) {
        expect(financeDateDisposition(date,today)).toBe(webDisposition(date,today));
      }
    }
  });
});
