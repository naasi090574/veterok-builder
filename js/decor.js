import { imageUrl } from './images.js';
import { escape } from './scene.js';

export const labels = { breath: 'Подуть', restart: 'Начать заново', sound: 'Звук', counter: 'Счётчик', reward: 'Поощрение' };
export const fonts = { system: 'Системный', serif: 'С засечками', monospace: 'Моноширинный' };
export const textDefaults = { font: 'system', size: 4, color: '#19483e', bold: false, italic: false, spacing: 0, line: 120, align: 'center', outline: 0, outlineColor: '#ffffff', shadow: false };
const button = { ...textDefaults, size: 2.5, width: 23, opacity: 100, background: '#ecfbf6', radius: 5, shape: 'rounded', hover: true, press: true };
export function decoration(game, key) {
  const values = {
    breath: { ...button, visible: true, x: 50, y: 89, text: labels.breath, fallback: 'field' },
    restart: { ...button, visible: game.breath?.restart ?? true, x: 82, y: 89, text: labels.restart },
    sound: { ...button, visible: game.audio?.button?.visible ?? false, x: 91, y: 10, width: 13, text: 'Звук', mutedText: 'Без звука' },
    counter: { ...textDefaults, mode: game.breath?.counter === false ? 'none' : 'number', x: 50, y: 9, width: 34, size: 3, gap: 1, opacity: 100 },
    reward: { ...textDefaults, mode: game.breath?.reward === false ? 'none' : 'text', effect: 'none', text: 'Молодец!', x: 50, y: 50, width: 60, opacity: 100, delay: 0, duration: 3, persist: true, entry: 'fade', intensity: 30 }
  };
  return { ...values[key], ...game.decor?.[key] };
}
export function effectiveBreathMode(game, mode) {
  const config = decoration(game, 'breath');
  if (mode !== 'button' || config.visible) return mode;
  return config.fallback === 'object' ? 'object' : 'field';
}

export function family(font) {
  if (/^[a-f0-9-]{36}$/.test(font)) return `"veterok-${font}", sans-serif`;
  return font === 'serif' || font === 'monospace' ? font : 'system-ui';
}
const number = (value, min, max) => Math.min(max, Math.max(min, Number(value) || 0));
const color = value => /^#[0-9a-f]{6}$/i.test(value) ? value : '#19483e';
export function typography(config, scale = false) {
  const size = number(config.size, 0.5, 20);
  const align = ['left', 'center', 'right'].includes(config.align) ? config.align : 'center';
  return `font-family:${escape(family(config.font))};font-size:${scale ? `calc(${size / 22} * var(--text-scale, 22) * 1cqw)` : `${size}cqw`};color:${color(config.color)};font-weight:${config.bold ? 700 : 400};font-style:${config.italic ? 'italic' : 'normal'};letter-spacing:${number(config.spacing, -1, 3)}cqw;line-height:${number(config.line, 50, 300)}%;text-align:${align};-webkit-text-stroke:${number(config.outline, 0, 1)}cqw ${color(config.outlineColor)};paint-order:stroke fill;text-shadow:${config.shadow ? '0 .3cqw .6cqw #182d3066' : 'none'}`;
}
const image = asset => asset ? `<img data-game-asset="${escape(asset)}" ${imageUrl(asset) ? `src="${escape(imageUrl(asset))}"` : ''} alt="" draggable="false">` : '';
export function soundFace(config, muted) {
  return image(muted ? config.imageOff || config.image : config.image) + escape(muted ? config.mutedText : config.text);
}

export function paintCounter(node, config, done, total) {
  if (!node) return;
  if (config.mode === 'number') node.textContent = `${done} из ${total}`;
  if (config.mode === 'bar') {
    node.innerHTML = `<span class="decor-progress"><i style="width:${total ? 100 * done / total : 0}%"></i></span>`;
  }
  if (['stars', 'circles', 'images'].includes(config.mode)) {
    node.innerHTML = Array.from({ length: total }, (_, index) => {
      const active = index < done;
      const symbol = config.mode === 'stars' ? (active ? '★' : '☆') : (active ? '●' : '○');
      return `<span>${config.mode === 'images' ? image(active ? config.image : config.imageOff) || symbol : symbol}</span>`;
    }).join('');
  }
}

export function decorationMarkup(game, key, editor = false) {
  const config = decoration(game, key);
  const control = ['breath', 'restart', 'sound'].includes(key);
  if (control ? !config.visible : config.mode === 'none' && (key !== 'reward' || config.effect === 'none')) return '';
  const position = `--hud-x:${number(config.x, 0, 100)}%;--hud-y:${number(config.y, 0, 100)}%;--hud-width:${number(config.width, 3, 100)}%;--hud-gap:${number(config.gap, 0, 10)}cqw;opacity:${number(config.opacity, 0, 100) / 100};`;
  const shape = control ? `background:${config.transparent ? 'transparent' : color(config.background)};border-radius:${number(config.shape === 'pill' ? 50 : config.shape === 'square' ? 0 : config.radius, 0, 50)}cqw;outline:${number(config.border, 0, 1)}cqw solid ${color(config.outlineColor)};box-shadow:${config.shadow ? '0 .4cqw 1cqw #173e4655' : 'none'};` : '';
  const tag = control ? 'button' : 'div';
  const action = key === 'breath' ? 'data-breath-trigger' : 'data-hud-service';
  let content = control ? (key === 'sound' ? soundFace(config, !!editor?.muted) : image(config.image) + escape(config.text)) : '';
  if (key === 'reward') content = (['image', 'both'].includes(config.mode) ? image(config.image) : '') +
    (['text', 'both'].includes(config.mode) ? escape(config.text) : '');
  if (editor && !content && key === 'reward') content = escape(labels[key]);
  return `<${tag} class="decor-item decor-${key}${control ? ' decor-control' : ''}${key === 'sound' ? ' sound-toggle' : ''}${editor ? ' decor-editing' : ''}${editor?.selected ? ' decor-selected' : ''}" data-decoration="${key}" ${editor ? `title="Перетащите для перемещения" ${control ? `type="button" aria-label="Настроить: ${labels[key]}" aria-pressed="${!!editor.selected}"` : ''}` : control ? `type="button" aria-label="${labels[key]}" ${action}` : key === 'reward' ? 'hidden' : 'aria-hidden="true"'} data-hover="${!!config.hover}" data-press="${!!config.press}" style="${position}${typography(config)};${shape}">${content}</${tag}>`;
}

export function rewardEnabled(config) {
  return config.mode !== 'none' || config.effect !== 'none';
}

export function rewardPlayer(stage, game) {
  const config = decoration(game, 'reward');
  const node = stage.querySelector('[data-decoration=reward]');
  let timer, hideTimer, pending = false;
  return complete => {
    if (!complete) {
      clearTimeout(timer);
      clearTimeout(hideTimer);
      if (node) node.hidden = true;
      stage.querySelector('.decor-particles')?.remove();
      pending = false;
    } else if (!pending && node) {
      pending = true;
      timer = setTimeout(() => {
        node.hidden = false;
        node.animate({
          opacity: [config.entry === 'instant' ? config.opacity / 100 : 0, config.opacity / 100],
          scale: config.entry === 'grow' ? [.55, 1] : [1, 1],
          rotate: config.entry === 'sway' ? ['-9deg', '4deg', '0deg'] : ['0deg', '0deg']
        }, config.entry === 'instant' ? 0 : 550);
        if (['confetti', 'stars', 'fireworks'].includes(config.effect)) {
          const particles = document.createElement('div');
          particles.className = 'decor-particles';
          particles.setAttribute('aria-hidden', 'true');
          for (let i = 0; i < number(config.intensity, 3, 100); i++) {
            const particle = document.createElement('i');
            particle.textContent = config.effect === 'stars' ? '★' : config.effect === 'fireworks' ? '✦' : '▪';
            particle.style.cssText = `--dx:${Math.cos(i * 2.4) * (18 + i % 25)}cqw;--dy:${Math.sin(i * 2.4) * (10 + i % 15)}cqw;color:hsl(${i * 43} 82% 55%);animation-delay:${i % 7 * 30}ms`;
            particles.append(particle);
          }
          particles.style.left = `${config.x}%`;
          particles.style.top = `${config.y}%`;
          stage.append(particles);
          particles.lastChild?.addEventListener('animationend', () => setTimeout(() => particles.remove(), 200), { once: true });
        }
        if (!config.persist) hideTimer = setTimeout(() => {
          node.hidden = true;
          stage.querySelector('.decor-particles')?.remove();
        }, number(config.duration, .1, 60) * 1000);
      }, number(config.delay, 0, 30) * 1000);
    }
  };
}
