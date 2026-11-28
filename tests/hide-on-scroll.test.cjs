const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const core = load('src/lib/hide-on-scroll-core.ts');
const MAX = 100;
const CONTENT = 3000;
const VIEW = 800;
const start = { translate: 0, lastY: 0, direction: 0, run: 0 };

function scrollTo(state, ys) {
  let current = state;
  let forced = false;
  for (const y of ys) {
    const step = core.stepHide(current, y, CONTENT, VIEW, MAX);
    current = step.state;
    forced = forced || step.forceShow;
  }
  return { state: current, forced };
}

test('small movements under the threshold do nothing', () => {
  const { state } = scrollTo({ ...start, lastY: 200 }, [203, 206, 208]);
  assert.equal(state.translate, 0);
});

test('after the threshold the bar follows the finger one to one', () => {
  const { state } = scrollTo({ ...start, lastY: 200 }, [210, 230, 260]);
  // 60 points scrolled, the first 9 ignored
  assert.equal(state.translate, 51);
});

test('the bar never goes beyond fully hidden', () => {
  const { state } = scrollTo({ ...start, lastY: 200 }, [400, 800]);
  assert.equal(state.translate, MAX);
});

test('scrolling back up brings it back, after the threshold in the new direction', () => {
  const hidden = scrollTo({ ...start, lastY: 200 }, [500]).state;
  assert.equal(hidden.translate, MAX);
  const { state } = scrollTo(hidden, [496, 490, 450]);
  assert.equal(state.direction, -1);
  assert.equal(state.translate, MAX - (50 - 9));
});

test('a direction change restarts the threshold', () => {
  const down = scrollTo({ ...start, lastY: 200 }, [260]).state;
  const { state } = scrollTo(down, [256, 253]);
  assert.equal(state.translate, down.translate);
});

test('at the very top the bar is fully shown', () => {
  const hidden = scrollTo({ ...start, lastY: 200 }, [300]).state;
  const { state, forced } = scrollTo(hidden, [0]);
  assert.equal(state.translate, 0);
  assert.equal(forced, true);
});

test('at the very bottom the bar is fully shown', () => {
  const hidden = scrollTo({ ...start, lastY: 200 }, [300]).state;
  const { state, forced } = scrollTo(hidden, [CONTENT - VIEW]);
  assert.equal(state.translate, 0);
  assert.equal(forced, true);
});

test('rubber-band overscroll at the top and bottom is ignored', () => {
  const top = scrollTo(start, [-20, -60, -10]).state;
  assert.equal(top.translate, 0);
  const bottom = scrollTo({ ...start, lastY: CONTENT - VIEW - 5 }, [CONTENT - VIEW + 30, CONTENT - VIEW + 80]).state;
  assert.equal(bottom.translate, 0);
});

test('content that fits on screen keeps the bar fixed', () => {
  const step = core.stepHide({ ...start, translate: 40 }, 30, 700, 800, MAX);
  assert.equal(step.state.translate, 0);
  assert.equal(step.forceShow, true);
});

test('release snaps to the nearest end', () => {
  assert.equal(core.settleTarget(20, MAX, 1), 0);
  assert.equal(core.settleTarget(80, MAX, -1), MAX);
  assert.equal(core.settleTarget(0, MAX, 1), 0);
  assert.equal(core.settleTarget(MAX, MAX, -1), MAX);
});

test('near the middle the scroll direction at release decides', () => {
  assert.equal(core.settleTarget(52, MAX, -1), 0);
  assert.equal(core.settleTarget(48, MAX, 1), MAX);
  assert.equal(core.settleTarget(50, MAX, 1), MAX);
});

test('the bar must show whenever the content is not taller than the screen', () => {
  assert.equal(core.fitsOnScreen(700, 800), true);
  assert.equal(core.fitsOnScreen(800, 800), true);
  assert.equal(core.fitsOnScreen(801, 800), false);
  // before the screen is measured nothing is decided
  assert.equal(core.fitsOnScreen(0, 0), false);
});
