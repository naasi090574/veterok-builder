const silhouettes = new Map();

function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = order => {
    const result = [];
    for (const point of order) {
      while (result.length >= 2) {
        const [a, b] = result.slice(-2);
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        result.pop();
      }
      result.push(point);
    }
    return result;
  };
  return chain(points).slice(0, -1).concat(chain(points.reverse()).slice(0, -1));
}

export function alphaHull(data, width, height) {
  const edges = [];
  for (let y = 0; y < height; y++) {
    let first = 0, last = width - 1;
    while (first < width && !data[4 * (y * width + first) + 3]) first++;
    if (first === width) continue;
    while (!data[4 * (y * width + last) + 3]) last--;
    edges.push([first / width, y / height], [first / width, (y + 1) / height],
      [(last + 1) / width, y / height], [(last + 1) / width, (y + 1) / height]);
  }
  return hull(edges);
}

function silhouette(image) {
  const key = image.currentSrc;
  if (silhouettes.has(key)) return silhouettes.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  let outline;
  try {
    context.drawImage(image, 0, 0);
    outline = alphaHull(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } catch { return null; }
  if (silhouettes.size >= 128) silhouettes.delete(silhouettes.keys().next().value);
  silhouettes.set(key, outline);
  return outline;
}

function imageGeometry(node, image) {
  const rect = image.getBoundingClientRect();
  const style = getComputedStyle(image);
  const piece = new DOMMatrixReadOnly(getComputedStyle(node).transform);
  const art = new DOMMatrixReadOnly(getComputedStyle(image.parentElement).transform);
  return {
    x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2,
    width: parseFloat(style.width), height: parseFloat(style.height),
    matrix: piece.multiply(art), rect
  };
}

function imageFor(node) {
  const image = node.querySelector('.piece-image');
  return image?.complete && image.naturalWidth ? image : null;
}

export function paintedBounds(node) {
  const image = imageFor(node);
  if (!image) return node.getBoundingClientRect();
  const { x, y, width, height, matrix, rect } = imageGeometry(node, image);
  const outline = silhouette(image);
  if (!outline) return rect;
  if (!outline.length) return null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [u, v] of outline) {
    const p = matrix.transformPoint({ x: (u - .5) * width, y: (v - .5) * height, z: 0, w: 0 });
    left = Math.min(left, x + p.x);
    top = Math.min(top, y + p.y);
    right = Math.max(right, x + p.x);
    bottom = Math.max(bottom, y + p.y);
  }
  return { left, top, right, bottom };
}

export function mergeBounds(areas) {
  const boxes = areas.filter(Boolean);
  if (!boxes.length) return null;
  return {
    left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
    top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom))
  };
}

export function insideMarquee(area, box) {
  // Subpixel tolerance for the frame's one-pixel border.
  return area && area.left >= box.left - .5 && area.right <= box.right + .5 &&
    area.top >= box.top - .5 && area.bottom <= box.bottom + .5;
}

let pixelContext;
function hitPiece(node, x, y) {
  const image = imageFor(node);
  if (!image) return true;
  const { x: cx, y: cy, width, height, matrix } = imageGeometry(node, image);
  const p = matrix.inverse().transformPoint({ x: x - cx, y: y - cy, z: 0, w: 0 });
  const u = p.x / width + .5, v = p.y / height + .5;
  if (u < 0 || u >= 1 || v < 0 || v >= 1 || !Number.isFinite(u + v)) return false;
  try {
    pixelContext ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    pixelContext.clearRect(0, 0, 1, 1);
    pixelContext.drawImage(image, Math.floor(u * image.naturalWidth), Math.floor(v * image.naturalHeight), 1, 1, 0, 0, 1, 1);
    return pixelContext.getImageData(0, 0, 1, 1).data[3] > 0;
  } catch { return true; }
}

export function pickCanvasPiece(stage, x, y) {
  const seen = new Set();
  for (const hit of document.elementsFromPoint(x, y)) {
    const node = hit.closest('[data-piece]');
    if (!node || !stage.contains(node) || seen.has(node)) continue;
    seen.add(node);
    if (hitPiece(node, x, y)) return node;
  }
  return null;
}
