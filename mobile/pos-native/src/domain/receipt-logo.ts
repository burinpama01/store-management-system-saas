/** Logo box in dots: at most 160 dots (20 mm) tall and the paper width less margins, keeping the image's aspect ratio. */
export function receiptLogoSize(dots: number, image?: { width: number; height: number } | null) {
  const maxWidth = dots - 24; const maxHeight = 160;
  if (!image || !(image.width > 0) || !(image.height > 0)) return { width: maxWidth, height: maxHeight };
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
  return { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) };
}
