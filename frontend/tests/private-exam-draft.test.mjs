import test from 'node:test';
import assert from 'node:assert/strict';
import { newManualQuestion, resizeManualQuestions } from '../src/react/services/privateExamDraft.ts';

test('new manual questions match SD/SMP/SMA option counts', () => {
  for (const [level, count] of [['SD',3],['SMP',4],['SMA',5]]) {
    const question = newManualQuestion(level);
    assert.deepEqual(question.options, Array(count).fill(''));
    assert.equal(question.correct, 0);
  }
});

test('changing grade pads options without changing the existing question or correct key', () => {
  const original = {prompt:'Question',options:['a','b','c'],correct:2,explanation:'Explanation'};
  const resized = resizeManualQuestions([original], 'SMA');
  assert.deepEqual(resized,[{...original,options:['a','b','c','','']}]);
  assert.deepEqual(original.options,['a','b','c']);
});

test('changing grade cannot discard a populated option or correct key', () => {
  const original = {prompt:'Question',options:['a','b','c','d','e'],correct:4,explanation:''};
  assert.equal(resizeManualQuestions([original], 'SMP'),null);
  assert.equal(resizeManualQuestions([{...original,options:['a','b','c','d','']}], 'SMP'),null);
});

test('changing grade removes only unfilled trailing options and preserves answers', () => {
  const original = {prompt:'Question',options:['a','b','c','',''],correct:1,explanation:''};
  assert.deepEqual(resizeManualQuestions([original], 'SD'),[{...original,options:['a','b','c']}]);
});
