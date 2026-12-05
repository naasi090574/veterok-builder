import { audioSettings } from './audio.js';
import { playerImagePlan } from './player-assets.js';

const pick = (source, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(source ?? {}, key)).map(key => [key, source[key]]));
const cueKeys = ['ref', 'timing', 'delay', 'voice'];
const styleKeys = ['x', 'y', 'width', 'opacity', 'visible', 'text', 'mutedText', 'image', 'imageOff', 'background', 'transparent',
  'shape', 'radius', 'border', 'hover', 'press', 'fallback', 'mode', 'gap', 'effect', 'entry', 'intensity', 'delay', 'duration', 'persist',
  'font', 'size', 'color', 'bold', 'italic', 'spacing', 'line', 'align', 'outline', 'outlineColor', 'shadow'];
const effectKeys = ['kind', 'duration', 'speed', 'smoothness', 'asset'];
const motionKeys = ['area', 'rect', 'direction', 'sway', 'spin', 'jump', 'pulse', 'speed', 'spread', 'frequency', 'spinSpeed',
  'spinDirection', 'swayAmplitude', 'pulseDepth', 'jumpAmplitude', 'boundary', 'smoothness', 'synchronized'];

const motion = value => {
  const clean = pick(value, motionKeys);
  if (clean.rect) clean.rect = pick(clean.rect, ['x', 'y', 'w', 'h']);
  return clean;
};

export function playerProject(project) {
  const game = { ...pick(project, ['schemaVersion', 'title', 'format', 'background']), elements: [] };
  if (project.backdrop) game.backdrop = pick(project.backdrop, ['kind', 'asset', 'fit', 'scale', 'color']);
  if (project.motionDefaults) game.motionDefaults = motion(project.motionDefaults);
  if (project.breath) {
    game.breath = pick(project.breath, ['mode', 'count', 'grouping', 'block', 'interval', 'counter', 'reward', 'restart', 'undo', 'clean', 'order']);
    game.breath.effect = pick(project.breath.effect, effectKeys);
  }
  if (project.decor) {
    game.decor = { fonts: {} };
    for (const slot of ['breath', 'restart', 'sound', 'counter', 'reward']) {
      if (project.decor[slot]) game.decor[slot] = pick(project.decor[slot], styleKeys);
    }
    for (const asset of Object.keys(project.decor.fonts ?? {})) game.decor.fonts[asset] = '';
  }
  for (const item of project.elements) {
    if (item.hidden || (item.type === 'sound' && project.breath)) continue;
    const element = pick(item, ['id', 'type', 'text', 'x', 'y', 'size', 'opacity', 'rotation', 'flipX', 'flipY', 'asset',
      'motion', 'breaths', 'exit', 'breathEnabled', 'breathGroup']);
    if (item.audioCue !== undefined) element.audioCue = pick(item.audioCue, cueKeys);
    if (item.kinetics) element.kinetics = motion(item.kinetics);
    if (item.textStyle) element.textStyle = pick(item.textStyle, styleKeys);
    if (item.breathExit) element.breathExit = pick(item.breathExit, effectKeys);
    game.elements.push(element);
  }
  if (game.breath?.order) {
    const ids = new Set(game.elements.map(item => item.id));
    game.breath.order = game.breath.order.filter(id => ids.has(id));
  }
  if (project.audio) {
    const audio = audioSettings(project);
    const events = Object.fromEntries(Object.entries(audio.events).filter(([name]) => name !== 'music' || audio.music.enabled)
      .map(([name, cue]) => [name, pick(cue, cueKeys)]));
    const breaths = Object.fromEntries(Object.entries(audio.breaths).map(([number, cue]) => [number, pick(cue, cueKeys)]));
    const cues = [...Object.values(events), ...Object.values(breaths), ...game.elements.map(item => item.audioCue)];
    const refs = new Set(cues.map(cue => cue?.ref));
    game.audio = { muted: audio.muted,
      volumes: pick(audio.volumes, ['master', 'action', 'object', 'finish', 'music', 'voice']),
      music: pick(audio.music, ['enabled', 'loop', 'continue', 'fade']),
      button: pick(audio.button, ['visible', 'position', 'size']), events, breaths,
      library: audio.library.filter(sound => refs.has(`custom:${sound.id}`)).map(sound => pick(sound, ['id', 'asset'])) };
  }
  const plan = playerImagePlan(game);
  const imageIds = new Set([...plan.start, ...plan.later]);
  if (game.decor) {
    for (const [slot, value] of Object.entries(game.decor)) {
      if (slot !== 'fonts') for (const key of ['image', 'imageOff']) if (!imageIds.has(value[key])) delete value[key];
    }
    const used = new Set([...plan.startFonts, ...plan.laterFonts]);
    game.decor.fonts = Object.fromEntries([...used].map(id => [id, '']));
  }
  return { game, images: [...imageIds],
    audio: [...new Set((game.audio?.library ?? []).map(sound => sound.asset))] };
}
