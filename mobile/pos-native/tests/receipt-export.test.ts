import { describe, expect, it } from 'vitest';
import { paperScale, pngSize, receiptFileName, receiptPdfHtml, receiptPdfPage, RECEIPT_PDF_WIDTH_PT } from '../src/domain/receipt-export';

describe('receipt export', () => {
  it('reads PNG size from the header and rejects other bytes', () => {
    const head = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 4, 128, 0, 0, 9, 196];
    expect(pngSize(head)).toEqual({ width: 1152, height: 2500 });
    expect(pngSize([1, 2, 3])).toBeNull();
    expect(pngSize(new Array(24).fill(0))).toBeNull();
  });
  it('makes an 80 mm wide page with the receipt aspect ratio', () => {
    expect(RECEIPT_PDF_WIDTH_PT).toBe(227);
    expect(receiptPdfPage({ width: 1000, height: 3000 })).toEqual({ width: 227, height: 681 });
  });
  it('builds HTML only from real base64', () => {
    expect(receiptPdfHtml('iVBORw0KGgo=')).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(() => receiptPdfHtml('"><script>')).toThrow();
  });
  it('names files from the bill number safely', () => {
    expect(receiptFileName('261217-094436-603Z')).toBe('receipt-261217-094436-603Z');
    expect(receiptFileName('../ก ข')).toBe('receipt-storeos');
  });
  it('shrinks the paper to the screen but never enlarges it', () => {
    expect(paperScale(300, 576)).toBeCloseTo(0.5208, 3);
    expect(paperScale(800, 384)).toBe(1);
    expect(paperScale(0, 384)).toBe(1);
  });
});
