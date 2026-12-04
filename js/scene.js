import { formats } from './model.js';
import { icon } from './icons.js';

export function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function artwork(element) {
  switch (element.type) {
    case 'dynamic': return '<span class="kite"><i></i><b></b></span>';
    case 'static': return '<span class="cloud"></span>';
    case 'reward': return `<span class="reward">${icon('star', 32)} ${escape(element.text)}</span>`;
    case 'sound': return icon('sound');
    default: return `<span>${escape(element.text)}</span>`;
  }
}

export function scene(game, { selected, editor = false, interactive = false } = {}) {
  const [width, height] = formats[game.format] ?? formats['16:9'];
  const elements = game.elements.filter(element => editor || element.type !== 'sound').map(element => {
    const tag = editor || (interactive && element.type === 'button') ? 'button' : 'div';
    const style = `--x:${Number(element.x)}%;--y:${Number(element.y)}%;--size:${Number(element.size)}%;--rotation:${Number(element.rotation)}deg;--opacity:${Number(element.opacity) / 100}`;
    return `<${tag} class="piece piece-${escape(element.type)} ${selected === element.id ? 'is-selected' : ''}" data-piece="${escape(element.id)}" style="${style}" ${tag === 'button' ? `type="button" aria-label="${escape(element.text)}"` : ''}>${artwork(element)}</${tag}>`;
  }).join('');
  return `<div class="scene scene-${escape(game.background)}" style="--ratio:${width}/${height};--scene-width:${width / height * 65}vh">
    <i class="scenery sun"></i><i class="scenery hill hill-back"></i><i class="scenery hill hill-front"></i><i class="scenery wind-line"></i>
    ${elements}
  </div>`;
}
