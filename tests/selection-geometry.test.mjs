import test from 'node:test';
import assert from 'node:assert/strict';
import { alphaHull, insideMarquee } from '../js/selection-geometry.js';
import { centeredMarqueeGroup, cloneComposition, singleMarqueeGroup } from '../js/composition-groups.js';

test('transparent PNG margins are excluded and faint pixels still count', () => {
  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  rgba[(3 * 8 + 4) * 4 + 3] = 1;
  assert.deepEqual(alphaHull(rgba, 8, 8), [[.5, .375], [.625, .375], [.625, .5], [.5, .5]]);
  assert.deepEqual(alphaHull(new Uint8ClampedArray(rgba.length), 8, 8), []);
});

test('a partial intersection does not select an object', () => {
  const box = { left: 10, right: 30, top: 10, bottom: 30 };
  assert.ok(insideMarquee({ left: 15, right: 20, top: 10, bottom: 25 }, box));
  assert.equal(insideMarquee({ left: 15, right: 32, top: 10, bottom: 25 }, box), false);
});

test('duplicating an incomplete group keeps spacing near the edge and drops original membership', () => {
  const originals = [{ x: 87, y: 30, breathGroup: 1 }, { x: 99, y: 41, breathGroup: 1 }];
  const copies = cloneComposition(originals, null, () => 'copy');
  assert.equal(copies[1].x - copies[0].x, 12);
  assert.equal(copies[1].y - copies[0].y, 11);
  assert.ok(copies.every(item => !Object.hasOwn(item, 'breathGroup')));
});

test('a marquee can expand only when every hit belongs to one group', () => {
  const pieces = [{ id: 'a', breathGroup: 1 }, { id: 'b', breathGroup: 1 },
    { id: 'c', breathGroup: 2 }, { id: 'stem' }];
  assert.equal(singleMarqueeGroup(pieces, ['a']), 1);
  assert.equal(singleMarqueeGroup(pieces, ['a', 'b']), 1);
  assert.equal(singleMarqueeGroup(pieces, ['a', 'c']), null);
  assert.equal(singleMarqueeGroup(pieces, ['a', 'stem']), null);
  assert.equal(singleMarqueeGroup(pieces, []), null);
});

test('one visible group center wins over a nearby fringe and decorative objects', () => {
  const box = { left: 18, right: 52, top: 10, bottom: 40 };
  const elements = [{ id: 'fringe', breathGroup: 1 }, { id: 'neighbor', breathGroup: 1 },
    { id: 'target', breathGroup: 2 }, { id: 'hidden', breathGroup: 2 }, { id: 'stem' }];
  const areas = new Map([
    ['fringe', { left: 19, right: 23, top: 22, bottom: 27 }],
    ['neighbor', { left: 0, right: 8, top: 16, bottom: 33 }],
    ['target', { left: 26, right: 54, top: 7, bottom: 43 }],
    ['stem', { left: 29, right: 34, top: 20, bottom: 36 }]
  ]);
  assert.equal(centeredMarqueeGroup(elements, areas, box), 2);
  assert.equal(centeredMarqueeGroup(elements, areas, { ...box, left: 0 }), null);
});
