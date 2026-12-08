import { breathSettings, exitFor } from './breath.js';
import { decoration, effectiveBreathMode } from './decor.js';
import { imageBlob, imageUrl, prepareImageIds } from './images.js';

export function playerImagePlan(game) {
  const start = [], later = [], startFonts = [], laterFonts = [];
  if (game.backdrop?.kind === 'image') start.push(game.backdrop.asset);
  const fonts = game.decor?.fonts ?? {};
  const add = (images, fontList, asset, font) => {
    if (asset) images.push(asset);
    if (font && Object.hasOwn(fonts, font)) { images.push(font); fontList.push(font); }
  };
  const settings = game.breath ? breathSettings(game) : null;
  for (const item of game.elements) {
    if (item.hidden || item.type === 'sound') continue;
    if (item.type === 'reward') {
      if (!game.decor?.reward && settings?.reward !== false && !settings?.clean) add(later, laterFonts, item.asset, item.textStyle?.font);
      continue;
    }
    add(start, startFonts, item.asset, item.textStyle?.font);
    if (settings && item.type === 'dynamic' && item.breathEnabled !== false) {
      const effect = exitFor(item, settings);
      if (effect.kind === 'replace') later.push(effect.asset);
    }
  }
  for (const key of ['breath', 'restart', 'sound', 'counter', 'reward']) {
    if (!game.decor?.[key]) continue;
    const style = decoration(game, key);
    if (key === 'counter') {
      if (style.mode === 'images') start.push(style.image, style.imageOff);
      if (style.mode !== 'none') add(start, startFonts, null, style.font);
    } else if (key === 'reward') {
      if (['image', 'both'].includes(style.mode)) later.push(style.image);
      if (['text', 'both'].includes(style.mode)) add(later, laterFonts, null, style.font);
    } else if (style.visible && (key !== 'breath' || !settings || effectiveBreathMode(game, settings.mode) === 'button')) {
      start.push(style.image);
      if (key === 'sound') start.push(style.imageOff);
      add(start, startFonts, null, style.font);
    }
  }
  return {
    start: [...new Set(start.filter(Boolean))], later: [...new Set(later.filter(id => id && !start.includes(id)))],
    startFonts, laterFonts
  };
}

export function loadPlayerStart(game) {
  const { start, startFonts } = playerImagePlan(game);
  return prepareImageIds(start, startFonts);
}

export function loadPlayerLater(game, root) {
  const { later, laterFonts } = playerImagePlan(game);
  if (!later.length && !laterFonts.length) return;
  const load = () => Promise.allSettled(later.map(id => prepareImageIds([id], laterFonts.includes(id) ? [id] : []))).then(() => {
    for (const image of root.querySelectorAll('img[data-game-asset]:not([src])')) {
      const url = imageUrl(image.dataset.gameAsset);
      if (url) image.src = url;
    }
  });
  if (globalThis.requestIdleCallback) requestIdleCallback(load, { timeout: 300 });
  else setTimeout(load, 0);
}

export async function playerImageSizes(ids) {
  return Promise.all(ids.map(async id => [id, (await imageBlob(id))?.size ?? 0]));
}
