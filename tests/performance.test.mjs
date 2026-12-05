import test from 'node:test';
import assert from 'node:assert/strict';
import { alphaBounds } from '../js/image-optimization.js';
import { playerImagePlan } from '../js/player-assets.js';

test('transparent crop preserves a single low-alpha pixel at the edge', () => {
  const values = new Uint8ClampedArray(6 * 4 * 4);
  values[(1 * 6 + 4) * 4 + 3] = 240;
  values[(3 * 6 + 1) * 4 + 3] = 1;
  assert.deepEqual(alphaBounds(values, 6, 4), { left: 1, top: 1, right: 4, bottom: 3 });
  assert.equal(alphaBounds(new Uint8ClampedArray(4), 1, 1), null);
});

test('player skips unused material and reads duplicated sprites once', () => {
  const game = {
    backdrop: { kind: 'image', asset: 'background' },
    breath: { mode: 'field', effect: { kind: 'replace', asset: 'replacement' } },
    elements: [{ type: 'dynamic', asset: 'feather' }, { type: 'dynamic', asset: 'feather' },
      { type: 'dynamic', hidden: true, asset: 'unused-art' }, { type: 'text', textStyle: { font: 'used-font' } }],
    decor: { breath: { image: 'unused-button' }, reward: { mode: 'image', image: 'reward' },
      fonts: { 'used-font': 'Used', 'unused-font': 'Unused' } }
  };
  assert.deepEqual(playerImagePlan(game), {
    start: ['background', 'feather', 'used-font'], later: ['replacement', 'reward'],
    startFonts: ['used-font'], laterFonts: []
  });
});
