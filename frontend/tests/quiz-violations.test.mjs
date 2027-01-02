import test from 'node:test';
import assert from 'node:assert/strict';
import { violationCount, rememberViolation, clearViolations } from '../src/react/services/quizViolations.ts';
const values = new Map();
globalThis.localStorage = {getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k)};
const a={ownerId:'a',syncId:'one'}, b={ownerId:'b',syncId:'one'}, c={ownerId:'a',syncId:'two'};
test('violation counts are monotonic across refresh, server replies, and isolated attempts', () => {
  assert.equal(rememberViolation(a,1),1);
  assert.equal(rememberViolation(a,2),2);
  assert.equal(violationCount(a,0),2);
  assert.equal(rememberViolation(a,1),2);
  assert.equal(violationCount(b,0),0);
  assert.equal(violationCount(c,0),0);
  assert.equal(violationCount(a,3),3);
  clearViolations(a);
  assert.equal(violationCount(a,0),0);
});

test('reloading the module reads persisted strikes, and a higher server count wins', async () => {
  const attempt={ownerId:'reloaded',syncId:'attempt'};
  rememberViolation(attempt,2);
  const reloaded=await import('../src/react/services/quizViolations.ts?reload');
  assert.equal(reloaded.violationCount(attempt,0),2);
  assert.equal(reloaded.violationCount(attempt,3),3);
  reloaded.clearViolations(attempt);
  assert.equal(reloaded.violationCount(attempt,0),0);
  clearViolations(attempt);
});

test('storage unavailable still keeps the in-memory count and never goes below server strikes', () => {
  const storage=globalThis.localStorage;
  globalThis.localStorage={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');},removeItem(){throw Error('disabled');}};
  const attempt={ownerId:'unavailable',syncId:'attempt'};
  try {
    assert.equal(rememberViolation(attempt,2),2);
    assert.equal(violationCount(attempt,1),2);
    assert.equal(violationCount(attempt,3),3);
    clearViolations(attempt);
  } finally {globalThis.localStorage=storage;}
});
