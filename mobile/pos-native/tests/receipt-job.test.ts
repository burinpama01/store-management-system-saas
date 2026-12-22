import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PrintGuard, claimPrintJob } from '../src/domain/receipt-job';
import { displayStatus } from '../src/domain/customer-display';

it('starts each print job once, even if the screen is rebuilt while printing', () => {
  expect(claimPrintJob('job-1')).toBe(true);
  expect(claimPrintJob('job-1')).toBe(false);
  expect(claimPrintJob('job-2')).toBe(true);
});
it('after payment asks to print instead of loading the receipt; bills list prints without opening', () => {
  const app = readFileSync('App.tsx', 'utf8'); const panel = readFileSync('src/PaidPanel.tsx', 'utf8'); const bills = readFileSync('src/PosWorkflow.tsx', 'utf8');
  expect(app).toContain("setSheet('paid');setPaidAt(Date.now())");
  expect(panel).not.toContain('order-detail');
  expect(panel).toContain('takeAutoPrint(bill.orderId)');
  expect(bills).toContain("order.status==='paid'?<Pressable");
});
it('tells the customer display the money arrived as soon as Beam confirms', () => {
  expect(displayStatus({ lineCount: 2, paying: true, paidAt: null, now: 0, beamPaid: true })).toBe('paid');
  expect(displayStatus({ lineCount: 2, paying: true, paidAt: null, now: 0 })).toBe('checkout');
});
it('a fast double tap prints one receipt; printing again works after it finishes', () => {
  const guard = new PrintGuard();
  expect(guard.begin('a')).toBe(true);
  expect(guard.begin('a')).toBe(false);
  expect(guard.begin('b')).toBe(true);
  guard.end('a');
  expect(guard.begin('a')).toBe(true);
});
