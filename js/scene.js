import { textDefaults, typography } from './decor.js';
import { formats } from './model.js';
import { imageUrl } from './images.js';
import { icon } from './icons.js';

export function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function artwork(element) {
  if (element.asset) return `<img class="piece-image" data-game-asset="${escape(element.asset)}" ${imageUrl(element.asset) ? `src="${escape(imageUrl(element.asset))}"` : ''} alt="${escape(element.text)}" draggable="false">`;
  switch (element.type) {
    case 'dynamic': return '<span class="kite"><i></i><b></b></span>';
    case 'static': return '<span class="cloud"></span>';
    case 'reward': return `<span class="reward">${icon('star', 32)} ${escape(element.text)}</span>`;
    case 'text': return element.textStyle ? `<span class="styled-text" style="${typography({ ...textDefaults, ...element.textStyle }, true)}">${escape(element.text)}</span>` : `<span>${escape(element.text)}</span>`;
    case 'sound': return icon('sound');
    default: return `<span>${escape(element.text)}</span>`;
  }
}

export function pieceStyle(element) {
  return `--x:${Number(element.x)}%;--y:${Number(element.y)}%;--size:${Number(element.size)}%;--text-scale:${Number(element.size)};--rotation:${Number(element.rotation)}deg;--opacity:${Number(element.opacity) / 100};--flip-x:${element.flipX ? -1 : 1};--flip-y:${element.flipY ? -1 : 1}`;
}

export function scene(game, { selected, editor = false, interactive = false, targets, breathNumbers, composition = false, overlay = '' } = {}) {
  const [width, height] = formats[game.format] ?? formats['16:9'];
  const visible = game.elements.filter(element => !element.hidden && (editor || element.type !== 'sound'));
  const isSelected = element => selected instanceof Set ? selected.has(element.id) : selected === element.id;
  const elements = visible.map(element => {
    const tag = editor || targets?.has(element.id) || (interactive && element.type === 'button') ? 'button' : 'div';
    const active = isSelected(element);
    const scalable = ['dynamic', 'static', 'text'].includes(element.type) && !element.locked;
    const handles = editor && !composition && active && scalable ? ['nw', 'ne', 'sw', 'se'].map(corner =>
      `<i class="resize-handle resize-${corner}" data-resize="${corner}" aria-hidden="true"></i>`).join('') : '';
    const number = breathNumbers?.get(element.id);
    const badge = editor && number ? `<span class="breath-badge" aria-hidden="true">${number}</span>` : '';
    return `<${tag} class="piece piece-${escape(element.type)} ${active && !composition ? 'is-selected' : ''} ${element.asset ? 'has-image' : ''}" data-piece="${escape(element.id)}" style="${pieceStyle(element)}" ${tag === 'button' ? `type="button" aria-label="${escape(element.text)}" ${editor ? `aria-pressed="${active}"` : ''}` : ''}><span class="piece-art">${artwork(element)}</span>${badge}${handles}</${tag}>`;
  }).join('');
  const rotateHandles = editor && !composition ? visible.filter(element => isSelected(element) && !element.locked &&
    ['dynamic', 'static', 'text'].includes(element.type)).map(element =>
    `<span class="rotate-handle ${element.x > 70 ? 'rotate-handle-left' : ''}" data-rotate="${escape(element.id)}" style="${pieceStyle(element)}" title="Перетащите для вращения · Shift: шаг 15°" aria-hidden="true">${icon('redo', 16)}</span>`).join('') : '';
  const backdrop = game.backdrop;
  const color = /^#[0-9a-f]{6}$/i.test(backdrop?.color) ? backdrop.color : 'transparent';
  const fit = backdrop?.fit === 'cover' ? 'cover' : 'contain';
  const scale = Math.max(25, Math.min(200, Number(backdrop?.scale) || 100)) / 100;
  const backgroundUrl = imageUrl(backdrop?.asset);
  const background = backdrop?.kind === 'image' ? `<img class="scene-background" alt="" draggable="false" ${backgroundUrl ? `src="${escape(backgroundUrl)}"` : ''} style="object-fit:${fit};transform:scale(${scale})">` : '';
  const scenery = backdrop ? '' : '<i class="scenery sun"></i><i class="scenery hill hill-back"></i><i class="scenery hill hill-front"></i><i class="scenery wind-line"></i>';
  return `<div class="scene scene-${backdrop ? 'custom' : escape(game.background)}" style="--ratio:${width}/${height};--ratio-number:${width / height};--scene-width:${width / height * 65}vh;--backdrop:${color}">
    ${scenery}${background}${elements}${rotateHandles}${overlay}
  </div>`;
}
