/** Width and height in pixels from a PNG's IHDR chunk, or null when the bytes are not a PNG. */
export function pngSize(bytes: ArrayLike<number>): { width: number; height: number } | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return null;
  const u32 = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const width = u32(16); const height = u32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** 80 mm in PDF points: the receipt keeps its paper width instead of sitting on an A4 page. */
export const RECEIPT_PDF_WIDTH_PT = Math.round((80 / 25.4) * 72);

/** One tall page the shape of the receipt, so the PDF reads like the paper slip. */
export function receiptPdfPage(image: { width: number; height: number }) {
  return { width: RECEIPT_PDF_WIDTH_PT, height: Math.max(1, Math.ceil((RECEIPT_PDF_WIDTH_PT * image.height) / image.width)) };
}

/** Self-contained HTML for expo-print: the captured receipt image filling the page, no margins. */
export function receiptPdfHtml(base64Png: string) {
  if (!/^[A-Za-z0-9+/]+=*$/.test(base64Png)) throw new Error('ภาพใบเสร็จไม่ถูกต้อง');
  return `<!doctype html><html><head><meta charset="UTF-8"><style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:100%}</style></head><body><img src="data:image/png;base64,${base64Png}"></body></html>`;
}

/** File name safe for iOS share targets: the bill number with anything unusual replaced. */
export function receiptFileName(orderNumber: string) {
  const safe = orderNumber.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `receipt-${safe || 'storeos'}`;
}

/** Scale that fits a paper `dots` wide into the space on screen; never enlarges past real size. */
export function paperScale(available: number, dots: number) {
  if (!(available > 0) || !(dots > 0)) return 1;
  return Math.min(1, available / dots);
}
