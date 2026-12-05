const limits = { background: 1920, object: 1024, crop: 768, overlay: 1280 };
const encode = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));

export function alphaBounds(data, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!data[(y * width + x) * 4 + 3]) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { left, top, right, bottom };
}

export async function optimizedImage(blob, intent = 'object') {
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    let { width, height } = bitmap;
    let source = bitmap;
    let left = 0, top = 0;
    if (intent === 'crop' && width * height <= 16_000_000) {
      const probe = Object.assign(document.createElement('canvas'), { width, height });
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      const bounds = alphaBounds(ctx.getImageData(0, 0, width, height).data, width, height);
      if (bounds) {
        const padding = 6;
        left = Math.max(0, bounds.left - padding);
        top = Math.max(0, bounds.top - padding);
        const w = Math.min(width, bounds.right + padding + 1) - left;
        const h = Math.min(height, bounds.bottom + padding + 1) - top;
        if (w * h <= width * height * .88 && Math.max(width - w, height - h) >= 16) {
          source = probe; width = w; height = h;
        } else left = top = 0;
      }
    }
    const scale = Math.min(1, (limits[intent] ?? limits.object) / Math.max(width, height));
    const trimmed = source !== bitmap;
    if (scale === 1 && !trimmed && (blob.type === 'image/webp' || blob.size < 96 * 1024)) return blob;
    const canvas = Object.assign(document.createElement('canvas'), {
      width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))
    });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, left, top, width, height, 0, 0, canvas.width, canvas.height);
    const webp = await encode(canvas, 'image/webp', .94);
    if (webp?.type === 'image/webp' && (scale < 1 || trimmed || webp.size < blob.size * .82)) return webp;
    return scale < 1 || trimmed ? await encode(canvas, 'image/png') ?? blob : blob;
  } finally { bitmap.close(); }
}
