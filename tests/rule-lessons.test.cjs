const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const { ruleLessonRows, ruleLessonId } = load('src/lib/rule-lessons.ts', {});

test('a rule lesson becomes a Learn lesson with its headings as sections and its reading time', () => {
  const rows = ruleLessonRows([{ rule: 'breakout', title: 'Breakout', body: '## What it is\nFirst.\n\nSecond.\n\n## Where it fails\nThird.', reading_minutes: 2 }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'rule-breakout');
  assert.equal(ruleLessonId('breakout'), 'rule-breakout');
  assert.equal(rows[0].reading_minutes, 2);
  assert.equal(rows[0].sections.length, 2);
  assert.equal(rows[0].sections[0].heading, 'What it is');
  assert.equal(rows[0].sections[0].body, 'First.\n\nSecond.');
  assert.equal(rows[0].sections[1].heading, 'Where it fails');
  assert.equal(rows[0].level, null, 'every experience level sees it');
});

test('no rule lessons gives no lessons', () => {
  assert.equal(ruleLessonRows([]).length, 0);
});
