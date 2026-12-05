export function normalizeRotation(degrees) {
  return Math.round(degrees) % 360 || 0;
}

export function rotationGesture(center, pointer) {
  const bearing = point => Math.atan2(point.y - center.y, point.x - center.x);
  let previous = bearing(pointer);
  let accumulated = 0;

  return (point, step = 1) => {
    if (Math.hypot(point.x - center.x, point.y - center.y) < 6) {
      previous = null;
    } else {
      const current = bearing(point);
      if (previous !== null) {
        const delta = current - previous;
        accumulated += Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI;
      }
      previous = current;
    }
    return Math.round(accumulated / step) * step;
  };
}
