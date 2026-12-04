import test from 'node:test';
import assert from 'node:assert/strict';
import { decoration, decorationMarkup, effectiveBreathMode, paintCounter, rewardEnabled } from '../js/decor.js';

test('hidden breath control preserves the configured field or object mode', () => {
  const game = { decor: { breath: { visible: false, fallback: 'object' } } };
  assert.equal(effectiveBreathMode(game, 'button'), 'object');
  assert.equal(effectiveBreathMode(game, 'field'), 'field');
  assert.equal(effectiveBreathMode({}, 'button'), 'button');
  assert.equal(effectiveBreathMode({ decor: { breath: { visible: false } } }, 'button'), 'field');
  assert.equal(decorationMarkup(game, 'breath'), '');
  assert.match(decorationMarkup(game, 'breath', true), /decor-editing/);
});

test('decoration overrides one control without altering existing preferences', () => {
  const game = { breath: { restart: false, counter: false, reward: false }, decor: { breath: { text: '<img>' } } };
  assert.equal(decoration(game, 'restart').visible, false);
  assert.equal(decoration(game, 'counter').mode, 'none');
  assert.equal(rewardEnabled(decoration(game, 'reward')), false);
  assert.match(decorationMarkup(game, 'breath'), /&lt;img&gt;/);
  assert.match(decorationMarkup({}, 'restart'), /data-hud-service/);
  assert.doesNotMatch(decorationMarkup({}, 'restart'), /decor-editing/);
});

test('counter paints the current progress after advance, undo and reset', () => {
  const node = {};
  const config = { mode: 'number' };
  for (const value of [2, 1, 0]) {
    paintCounter(node, config, value, 6);
    assert.equal(node.textContent, `${value} из 6`);
  }
  paintCounter(node, { mode: 'stars' }, 1, 3);
  assert.equal(node.innerHTML, '<span>★</span><span>☆</span><span>☆</span>');
  paintCounter(node, { mode: 'bar' }, 1, 2);
  assert.match(node.innerHTML, /width:50%/);
});
