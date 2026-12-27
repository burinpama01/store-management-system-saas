import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { emptyDraft, addLine, restoreDraft } from '../src/domain/cart';
import { cashAmount, startParking, finishParking, startResuming, finishResuming, releaseWorkflow, workflowBlocked } from '../src/domain/workflow';
const ticketId = 'aaaaaaaa-1111-4111-8111-111111111111';
const claimId = 'bbbbbbbb-1111-4111-8111-111111111111';
const item = { key: 'k', productId: 'p', name: 'กาแฟ', quantity: 1, unitSatang: 4500, variantId: null, optionIds: [], note: '' };
it('parses decimal money without truncation or exponent', () => {
  expect(cashAmount('45.25')).toBe(4525); expect(cashAmount('0')).toBe(0);
  for (const value of ['-1', '1e3', '1.001', '12abc', '', '10000000.01']) expect(() => cashAmount(value)).toThrow();
});
it('persists stable park intent and locks mutations until server confirms', () => {
  const draft = addLine(emptyDraft('store','user'), item);
  const waiting = startParking(draft, 'บิลลูกค้า', ticketId, false);
  expect(workflowBlocked(waiting)).toBe(true);
  expect(restoreDraft(JSON.stringify(waiting), 'store','user')?.parking?.id).toBe(ticketId);
  expect(() => startParking(waiting,'new',claimId,false)).toThrow();
  expect(() => finishParking(waiting, claimId)).toThrow();
  expect(finishParking(waiting,ticketId).lines).toHaveLength(0);
});
it('never parks a pending checkout or a claimed ticket', () => {
  const draft = addLine(emptyDraft('store','user'), item);
  expect(() => startParking(draft,'bill',ticketId,true)).toThrow();
  expect(() => startParking({...draft,checkoutOperationId:claimId},'bill',ticketId,false)).toThrow();
});
it('resumes only into an empty draft and reuses a durable operation id', () => {
  const draft = emptyDraft('store','user');
  expect(() => startResuming(addLine(draft,item),{id:ticketId,updatedAt:'2026-10-06T00:00:00Z'},claimId,false)).toThrow();
  const waiting = startResuming(draft,{id:ticketId,updatedAt:'2026-10-06T00:00:00Z'},claimId,false);
  expect(restoreDraft(JSON.stringify(waiting),'store','user')?.resuming?.claimId).toBe(claimId);
  expect(() => finishResuming(waiting,{id:ticketId,checkoutOperationId:ticketId,lines:[item]})).toThrow();
  const resumed = finishResuming(waiting,{id:ticketId,checkoutOperationId:claimId,lines:[item]});
  expect(resumed.checkoutOperationId).toBe(claimId); expect(resumed.lines).toEqual([item]);
  expect(workflowBlocked(resumed)).toBe(false);
});
it('rejects tampered persistent workflow metadata', () => {
  expect(restoreDraft(JSON.stringify({...emptyDraft('store','user'),checkoutOperationId:'bad'}),'store','user')).toBeNull();
  expect(restoreDraft(JSON.stringify({...emptyDraft('store','user'),parking:{id:ticketId,label:'ok'},resuming:{id:ticketId,updatedAt:'x',claimId}}),'store','user')).toBeNull();
});

it('ปฏิเสธแน่นอนแล้วเลิกล็อก: ตะกร้าอยู่ครบ เรียกหรือพักใหม่ได้ และข้อมูลที่บันทึกยังโหลดกลับได้', () => {
  const parked = releaseWorkflow(startParking(addLine(emptyDraft('store','user'), item), 'G', ticketId, false));
  expect(workflowBlocked(parked)).toBe(false); expect(parked.lines).toEqual([item]);
  const resumed = releaseWorkflow(startResuming(emptyDraft('store','user'), {id:ticketId,updatedAt:'2026-10-06T00:00:00Z'}, claimId, false));
  expect(workflowBlocked(resumed)).toBe(false); expect(resumed.lines).toEqual([]);
  expect(restoreDraft(JSON.stringify(resumed),'store','user')).toEqual(resumed);
  expect(() => startResuming(resumed, {id:ticketId,updatedAt:'2026-10-06T00:00:00Z'}, claimId, false)).not.toThrow();
});
it('แอปปลดล็อกเฉพาะเมื่อเซิร์ฟเวอร์ยืนยัน notCreated และข้อความบิลพักอยู่บนสุด', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  expect(app).toContain('if (error instanceof ApiError && error.notCreated) await change(releaseWorkflow(intent), null);');
  expect(app.split('.catch(error => releaseRefused(intent, error))')).toHaveLength(3);
  const page = readFileSync(new URL('../src/PosWorkflow.tsx', import.meta.url), 'utf8');
  expect(page.indexOf('{message ?')).toBeLessThan(page.indexOf("input('ชื่อบิลพัก'"));
});
it('คำขอเรียกบิลเก็บเฉพาะ id เวลา และรหัสคำขอ แม้ส่งการ์ดบิลพักมาทั้งใบ', () => {
  const card = { id: ticketId, updatedAt: '2026-10-06T00:00:00Z', label: 'G', totalSatang: 46800, lineCount: 5, resumable: true };
  expect(startResuming(emptyDraft('store','user'), card, claimId, false).resuming).toEqual({ id: ticketId, updatedAt: card.updatedAt, claimId });
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  expect(app).toContain("const { id, updatedAt, claimId } = intent.resuming!;");
});
