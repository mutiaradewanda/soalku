import test from 'node:test';
import assert from 'node:assert/strict';
import { quizPositionKey, readQuizPosition, writeQuizPosition, clearQuizPosition, quizPositionIndex } from '../src/react/services/quizPosition.ts';

function tabStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}

test('question position survives refresh and follows the same question ID if order changes', () => {
  const storage = tabStorage();
  const key = quizPositionKey({ownerId:'student-1',syncId:'session-1'});
  const questions = [{id:1},{id:2},{id:3},{id:4},{id:5}];
  assert.equal(quizPositionIndex(questions, readQuizPosition(key,storage)),0);
  writeQuizPosition(key,4,storage);
  assert.equal(quizPositionIndex(questions, readQuizPosition(key,storage)),3);
  assert.equal(quizPositionIndex([{id:4},{id:1},{id:2}], readQuizPosition(key,storage)),0);
  assert.equal(quizPositionIndex([{id:1},{id:3}], readQuizPosition(key,storage)),0);
  writeQuizPosition(key,2,storage);
  assert.equal(quizPositionIndex(questions, readQuizPosition(key,storage)),1);
});

test('positions are scoped to each student, session, and independent tab store', () => {
  const storage = tabStorage();
  const key = quizPositionKey({ownerId:'student-1',syncId:'session-1'});
  writeQuizPosition(key,3,storage);
  assert.equal(readQuizPosition(quizPositionKey({ownerId:'student-2',syncId:'session-1'}),storage),null);
  assert.equal(readQuizPosition(quizPositionKey({ownerId:'student-1',syncId:'session-2'}),storage),null);
  assert.equal(readQuizPosition(key,tabStorage()),null);
  assert.equal(quizPositionKey(null),null);
  assert.equal(quizPositionKey({ownerId:'student-1'}),null);
  assert.notEqual(quizPositionKey({ownerId:'a:b',syncId:'c'}),quizPositionKey({ownerId:'a',syncId:'b:c'}));
});

test('invalid positions and blocked browser storage never crash navigation', () => {
  const storage = tabStorage();
  const key = quizPositionKey({ownerId:'student-1',syncId:'session-1'});
  for (const bad of ['','0','-1','1.5','NaN','Infinity','9007199254740992','2foo']) {
    storage.setItem(key,bad);
    assert.equal(readQuizPosition(key,storage),null);
  }
  writeQuizPosition(key,3,storage);
  writeQuizPosition(key,-1,storage);
  assert.equal(readQuizPosition(key,storage),3);
  const blocked = {getItem(){throw new Error('blocked')},setItem(){throw new Error('blocked')},removeItem(){throw new Error('blocked')}};
  assert.equal(readQuizPosition(key,blocked),null);
  assert.doesNotThrow(()=>writeQuizPosition(key,2,blocked));
  assert.doesNotThrow(()=>clearQuizPosition(key,blocked));
});

test('completion clears the saved position without clearing another session', () => {
  const storage = tabStorage();
  const first = quizPositionKey({ownerId:'student-1',syncId:'session-1'});
  const second = quizPositionKey({ownerId:'student-1',syncId:'session-2'});
  writeQuizPosition(first,4,storage);
  writeQuizPosition(second,2,storage);
  clearQuizPosition(first,storage);
  assert.equal(readQuizPosition(first,storage),null);
  assert.equal(readQuizPosition(second,storage),2);
});
