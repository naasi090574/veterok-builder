export const collectionDefaults = Object.freeze({
  sensitivity: 'normal', threshold: 32, minArea: 16, separation: 1, padding: 6
});

const maxRegions = 150;

export function alphaProfile({ data, width, height }) {
  const histogram = new Uint32Array(256);
  const border = new Uint32Array(256);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      histogram[alpha]++;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border[alpha]++;
    }
  }
  const total = width * height;
  const borderTotal = width === 1 || height === 1 ? total : 2 * (width + height) - 4;
  return {
    min: histogram.findIndex(count => count > 0),
    max: histogram.findLastIndex(count => count > 0),
    transparent: histogram[0] / total,
    partial: (total - histogram[0] - histogram[255]) / total,
    border, borderTotal
  };
}

export function searchCollection(image, profile, options = collectionDefaults) {
  const { width, height, data } = image;
  const total = width * height;
  const { threshold, minArea, separation, sensitivity } = options;
  if (profile.max < threshold || profile.min >= threshold) return { boxes: [], reason: 'threshold' };

  const labels = new Int16Array(total);
  const queue = new Uint32Array(total);
  const alpha = pixel => data[pixel * 4 + 3];
  const strong = pixel => alpha(pixel) >= threshold;
  const offsets = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1];
  let label = 0;

  // A thin bridge between silhouettes is excluded from the seed mask.
  // The original pixels, including narrow strokes, return in the growth pass.
  function core(pixel) {
    if (!strong(pixel)) return false;
    const x = pixel % width, y = Math.floor(pixel / width);
    if (separation && (x < separation || x + separation >= width || y < separation || y + separation >= height)) return false;
    for (let step = 1; step <= separation; step++) {
      if (!strong(pixel - step) || !strong(pixel + step) ||
          !strong(pixel - step * width) || !strong(pixel + step * width)) return false;
    }
    return true;
  }

  function neighbors(pixel, visit) {
    const x = pixel % width;
    if (x > 0 && x < width - 1 && pixel >= width && pixel < total - width) {
      for (const offset of offsets) visit(pixel + offset);
      return;
    }
    const y = Math.floor(pixel / width);
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        const next = ny * width + nx;
        if (next !== pixel) visit(next);
      }
    }
  }

  function seed(predicate) {
    for (let first = 0; first < total; first++) {
      if (labels[first] || !predicate(first)) continue;
      let end = 1;
      queue[0] = first;
      labels[first] = -1;
      function visit(next) {
        if (labels[next] || !predicate(next)) return;
        labels[next] = -1;
        queue[end++] = next;
      }
      for (let index = 0; index < end; index++) neighbors(queue[index], visit);
      if (end < minArea) continue;
      if (label === maxRegions) return false;
      label++;
      for (let index = 0; index < end; index++) labels[queue[index]] = label;
    }
    for (let i = 0; i < total; i++) if (labels[i] < 0) labels[i] = 0;
    return true;
  }

  function grow(predicate, reach = Infinity) {
    let end = 0;
    for (let pixel = 0; pixel < total; pixel++) if (labels[pixel] > 0) queue[end++] = pixel;
    let active;
    function visit(next) {
      if (labels[next] || !predicate(next)) return;
      labels[next] = active;
      queue[end++] = next;
    }
    let head = 0;
    while (head < end && reach-- > 0) {
      const frontier = end;
      for (; head < frontier; head++) {
        const pixel = queue[head];
        active = labels[pixel];
        neighbors(pixel, visit);
      }
    }
  }

  if (!seed(core)) return { boxes: [], reason: 'many' };
  if (separation) {
    grow(strong);
    // Recover narrow independent objects that have no eroded core at all.
    if (!seed(strong)) return { boxes: [], reason: 'many' };
  }
  if (!label) return { boxes: [], reason: 'small' };

  const noise = { low: 8, normal: 4, high: 0 }[sensitivity];
  let floor = Math.min(noise, threshold - 1);
  for (let opacity = 1; opacity < threshold; opacity++) {
    if (profile.border[opacity] >= profile.borderTotal * 0.6) floor = Math.max(floor, opacity);
  }
  const range = { low: 5, normal: 16, high: 40 }[sensitivity];
  const reach = Math.min(96, Math.max(range, Math.round(Math.min(width, height) * range / 700)));
  const detailThreshold = Math.max(floor + 1, Math.ceil(threshold / 3));
  grow(pixel => alpha(pixel) >= detailThreshold);
  grow(pixel => alpha(pixel) > floor, reach);

  const bounds = Array.from({ length: label }, () => ({ left: width, top: height, right: -1, bottom: -1 }));
  let covered = 0;
  for (let pixel = 0; pixel < total; pixel++) {
    if (!labels[pixel]) continue;
    covered++;
    const box = bounds[labels[pixel] - 1];
    const x = pixel % width, y = Math.floor(pixel / width);
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  }
  const boxes = bounds.map(({ left, top, right, bottom }, index) => ({
    x: left, y: top, w: right - left + 1, h: bottom - top + 1, label: index + 1
  })).sort((a, b) => a.y - b.y || a.x - b.x);
  return { boxes, labels, covered, reason: label === 1 ? 'single' : null };
}
