import test from 'node:test';
import assert from 'node:assert/strict';
import { actionCue, audioSettings, removeSound } from '../js/audio.js';

const cue = ref => ({ ref });

test('one group selects one sound with per-breath and per-object precedence', () => {
  const base = audioSettings({ audio: {
    events: { breath: cue('builtin:breath-short'), group: cue('builtin:wind-light'), object: cue('builtin:balloon') },
    breaths: { 3: cue('builtin:magic') }
  } });
  const a = { audioCue: cue('builtin:bubble') }, b = { audioCue: cue('builtin:bell') };
  assert.equal(actionCue(base, [a, b], 2, false).cue.ref, 'builtin:bubble');
  assert.equal(actionCue(base, [a, b], 3, false).cue.ref, 'builtin:magic');
  assert.equal(actionCue(base, [{}], 1, false).cue.ref, 'builtin:wind-light');
  assert.equal(actionCue(base, [{}], 1, true).cue.ref, 'builtin:balloon');
  assert.equal(actionCue(base, [{ audioCue: cue('') }], 1, true).cue, null);
});

test('explicit silence is preserved and deletion clears only matching project assignments', () => {
  const custom = 'custom:sample';
  const audio = audioSettings({ audio: { library: [{ id: 'sample', asset: 'file' }],
    events: { breath: cue(custom), group: cue(''), start: cue('builtin:magic') }, breaths: { 1: cue(custom) } } });
  const game = { audio, elements: [{ audioCue: cue(custom) }, { audioCue: cue('builtin:bubble') }] };
  assert.equal(actionCue(audio, [{}], 2, false).cue.ref, '');
  removeSound(game, 'sample');
  assert.equal(audio.library.length, 0);
  assert.equal(audio.events.breath.ref, '');
  assert.equal(audio.events.start.ref, 'builtin:magic');
  assert.equal(audio.breaths[1].ref, '');
  assert.equal(game.elements[0].audioCue.ref, '');
  assert.equal(game.elements[1].audioCue.ref, 'builtin:bubble');
});

test('old projects remain silent by default and music is opt-in', () => {
  const audio = audioSettings({ elements: [] });
  assert.equal(audio.music.enabled, false);
  assert.equal(audio.button.visible, false);
  assert.equal(actionCue(audio, [{}], 1, false).cue, undefined);
});
