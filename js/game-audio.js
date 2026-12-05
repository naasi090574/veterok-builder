import { actionCue, audioSettings } from './audio.js';
import { createAudioEngine } from './audio-engine.js';
import { icon } from './icons.js';
import { readLocal } from './storage.js';

const musicToken = Symbol('music');

export function gameAudio(game, stage, status, customControl, readAudio) {
  const config = audioSettings(game);
  const engine = createAudioEngine({
    library: config.library, volumes: config.volumes, readAudio,
    muted: config.muted || readLocal('settings', {}).sound === false,
    onError: () => { if (status) status.textContent = 'Не удалось воспроизвести звук.'; }
  });
  let activated = false, completed = false, unlocking, resumeMusic = false, visible = true, warmed = false;
  let button, finishToken, restartToken;

  function report() {
    if (!button) return;
    button.setAttribute('aria-pressed', String(engine.muted));
    button.setAttribute('aria-label', engine.muted ? 'Включить звук' : 'Выключить звук');
    button.title = button.getAttribute('aria-label') + ' (M)';
    button.innerHTML = customControl ? customControl.render(engine.muted) : engine.muted ? `${icon('sound', 20)}<span aria-hidden="true">×</span>` : icon('sound', 20);
  }

  function invoke(cue, bus, token) {
    if (!visible || !cue?.ref) return;
    const options = { token, bus: cue.voice ? 'voice' : bus, delay: cue.timing === 'delay' ? cue.delay : 0, priority: bus === 'finish' };
    if (unlocking) unlocking.then(ready => { if (ready && visible && !token?.cancelled) engine.play(cue.ref, options); });
    else if (!token?.cancelled) engine.play(cue.ref, options);
  }

  function cancel(token) {
    if (!token) return;
    token.cancelled = true;
    engine.cancel(token);
  }

  function music() {
    if (!visible || !activated || !config.music.enabled || (completed && !config.music.continue)) return;
    const cue = config.events.music;
    engine.play(cue?.ref, { token: musicToken, bus: 'music', loop: config.music.loop, fade: config.music.fade, music: true });
  }

  function activate() {
    if (!visible) return;
    if (activated && engine.running) {
      if (resumeMusic) { resumeMusic = false; music(); }
      return;
    }
    if (!unlocking) {
      unlocking = engine.unlock().then(ready => {
        unlocking = null;
        if (!ready || !visible) return false;
        if (!activated) {
          activated = true;
          invoke(config.events.start, 'action');
          music();
        } else if (resumeMusic) {
          resumeMusic = false;
          music();
        }
        return true;
      });
    }
  }

  function toggle() {
    const muted = !engine.muted;
    engine.setMuted(muted);
    if (!muted) engine.unlock().then(ready => { if (ready) music(); });
    report();
  }

  if (customControl) {
    button = customControl.node;
  } else if (config.button.visible) {
    const positions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    const position = positions.includes(config.button.position) ? config.button.position : 'top-right';
    const size = Math.min(72, Math.max(28, Number(config.button.size) || 40));
    button = document.createElement('button');
    button.type = 'button';
    button.className = `button sound-toggle sound-${position}`;
    button.style.setProperty('--sound-size', `${size}px`);
    stage.append(button);
  }
  button?.addEventListener('click', event => { event.stopPropagation(); toggle(); });
  report();
  document.addEventListener('keydown', event => {
    if (event.code !== 'KeyM' || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false])')) return;
    event.preventDefault();
    toggle();
  });
  window.addEventListener('pagehide', event => {
    if (event.persisted) {
      engine.stopAll();
      resumeMusic = true;
    } else engine.close();
  });

  return {
    activate,
    visibility(value) {
      visible = value;
      if (!visible) {
        engine.stopAll(0);
        engine.suspend();
        resumeMusic = activated;
      } else {
        if (!warmed && !engine.muted) {
          warmed = true;
          for (const cue of [config.events.start, config.events.group ?? config.events.breath]) {
            if (cue?.ref && (cue.ref.startsWith('custom:') || cue.ref.startsWith('builtin:'))) engine.preload(cue.ref).catch(() => {});
          }
        }
        if (activated) activate();
      }
    },
    event(name, token) {
      const cue = config.events[name];
      const bus = name === 'finish' ? 'finish' : 'action';
      if (token?.end && cue?.timing === 'end') token.end.push([cue, bus]);
      else invoke(cue, bus, token);
    },
    action(group, index, objectMode, replacement) {
      const token = { cancelled: false, end: [] };
      const { cue, bus } = actionCue(config, group, index, objectMode);
      for (const [sound, channel] of [[cue, bus], [replacement ? config.events.replacement : null, 'object']]) {
        if (sound?.timing === 'end') token.end.push([sound, channel]);
        else invoke(sound, channel, token);
      }
      return token;
    },
    end(token) {
      for (const [cue, bus] of token.end) invoke(cue, bus, token);
      token.end.length = 0;
    },
    cancel,
    complete(delay = 0, lastAction) {
      if (completed) return;
      completed = true;
      engine.stopEffects(lastAction);
      if (!config.music.continue) engine.cancel(musicToken, config.music.fade);
      finishToken = { cancelled: false };
      const cue = config.events.finish;
      invoke(delay && cue ? { ...cue, timing: 'delay', delay: delay + (cue.timing === 'delay' ? cue.delay : 0) } : cue, 'finish', finishToken);
    },
    reopen() {
      if (!completed) return;
      completed = false;
      cancel(finishToken);
      music();
    },
    restart() {
      completed = false;
      cancel(finishToken);
      cancel(restartToken);
      engine.stopAll();
      restartToken = { cancelled: false };
      invoke(config.events.restart, 'action', restartToken);
      music();
    }
  };
}
