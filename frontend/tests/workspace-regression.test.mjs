import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTeacherWorkspace, studentsForLevel, validateAiQuestion, workspaceErrorMessage } from '../src/react/services/workspaceIntegrity.ts';

test('teacher can see newly linked students even before they finish a quiz', () => {
  const students = [{id:'a',tingkat:'SMA',totalLatihan:0},{id:'b',tingkat:'SMA',totalLatihan:3},{id:'c',tingkat:'SMP',totalLatihan:4}];
  assert.deepEqual(studentsForLevel(students,'SMA').map(s=>s.id), ['a','b']);
  assert.equal(studentsForLevel([], 'SMA').length, 0);
});

test('a missing bank endpoint does not hide successfully loaded tickets or students', async () => {
  const result = await loadTeacherWorkspace({tickets:async()=>['ticket'],students:async()=>['student'],bank:async()=>{throw Object.assign(new Error('Not Found'),{status:404});}});
  assert.deepEqual(result.tickets,['ticket']);
  assert.deepEqual(result.students,['student']);
  assert.equal(result.bank,undefined);
  assert.match(result.errors.join(' '), /V9/);
});

test('an unavailable ticket endpoint does not prevent reading the question bank', async () => {
  const result = await loadTeacherWorkspace({tickets:async()=>{throw new Error('Timeout');},students:async()=>[],bank:async()=>['question']});
  assert.deepEqual(result.bank,['question']);
  assert.deepEqual(result.students,[]);
  assert.equal(result.tickets,undefined);
  assert.match(result.errors.join(' '), /Timeout/);
});

test('AI questions require exactly the grade option count and one explicit correct answer', () => {
  const question = {pertanyaan:'2+2?',tingkatKesulitan:'MUDAH',opsi:[{teks:'3',isBenar:false},{teks:'4',isBenar:true},{teks:'5',isBenar:false}]};
  assert.equal(validateAiQuestion(question,'SD'),true);
  assert.equal(validateAiQuestion(question,'SMA'),false);
  assert.equal(validateAiQuestion({...question,opsi:question.opsi.map(o=>({...o,isBenar:false}))},'SD'),false);
  assert.equal(validateAiQuestion({...question,opsi:question.opsi.map(o=>({...o,isBenar:true}))},'SD'),false);
  assert.equal(validateAiQuestion({...question,pertanyaan:''},'SD'),false);
});

test('not found on a V9 collection API explains version incompatibility', () => {
  assert.match(workspaceErrorMessage(Object.assign(new Error('Not Found'),{status:404}),'Modul'), /V9/);
  assert.match(workspaceErrorMessage(new Error('Timeout'),'Modul'), /Timeout/);
});

test('AI revision identifies each original question by ID, not response order', async () => {
  const { matchAiRevisions } = await import('../src/react/services/workspaceIntegrity.ts');
  const make = (id) => ({id,pertanyaan:'Soal '+id,tingkatKesulitan:'MUDAH',opsi:[{teks:'1',isBenar:true},{teks:'2',isBenar:false},{teks:'3',isBenar:false}]});
  const targets = [{id:1,tingkat:'SD'},{id:2,tingkat:'SD'}];
  assert.deepEqual(matchAiRevisions(targets,[make(2),make(1)]).map(q=>q.id),[1,2]);
  assert.throws(()=>matchAiRevisions(targets,[make(1),make(1)]),/revisi/i);
  assert.throws(()=>matchAiRevisions(targets,[make(1),make(3)]),/revisi/i);
  assert.throws(()=>matchAiRevisions(targets,[make(1)]),/revisi/i);
});

test('dataset failures are not cached as empty and a subsequent request can recover', async () => {
  const {getRemoteMathQuestionsAsync} = await import('../src/react/services/referenceQuestionBank.ts?retry');
  const oldFetch = globalThis.fetch;
  let requests = 0;
  try {
    globalThis.fetch = async () => {
      if (++requests === 1) return new Response('', {status:503});
      return Response.json({questions:[{id:'valid', validation_status:'VERIFIED', subject:'Matematika', grade:10, level:'SMA', question:'2 + 3?', options:{A:'1',B:'2',C:'3',D:'4',E:'5'}, correct_answer:'E'}]});
    };
    await assert.rejects(getRemoteMathQuestionsAsync('SMA',25,'Kelas 10 SMA'),/503/);
    assert.equal((await getRemoteMathQuestionsAsync('SMA',25,'Kelas 10 SMA'))[0].kunciJawaban,'E');
    assert.equal(requests,2);
  } finally {globalThis.fetch=oldFetch;}
});

test('dataset rejects unknown answers, mismatched levels, and wrong-grade questions', async () => {
  const {getRemoteMathQuestionsAsync,loadRemoteDatasetQuestions} = await import('../src/react/services/referenceQuestionBank.ts?validation');
  const oldFetch=globalThis.fetch;
  const q={id:'valid',validation_status:'VERIFIED',subject:'Matematika',grade:10,level:'SMA',question:'2 + 3?',options:{A:'1',B:'2',C:'3',D:'4',E:'5'},correct_answer:'E'};
  try {
    globalThis.fetch=async()=>Response.json({questions:[q,{...q,id:'invalid-answer',correct_answer:'F'},{...q,id:'wrong-level',level:'SMP'},{...q,id:'other-grade',grade:11},{...q,id:'unknown-subject',subject:'Unknown'}]});
    assert.deepEqual((await loadRemoteDatasetQuestions()).map(q=>q.id),['valid','other-grade']);
    assert.deepEqual((await getRemoteMathQuestionsAsync('SMA',25,'Kelas 10 SMA')).map(q=>q.id),['valid']);
    assert.deepEqual(await getRemoteMathQuestionsAsync('SMA',25,'Kelas 12 SMA'),[]);
  } finally {globalThis.fetch=oldFetch;}
});

test('workspace distinguishes loading, successful empty and independent failed sections', async () => {
  const { teacherWorkspaceStatus } = await import('../src/react/services/workspaceIntegrity.ts');
  assert.deepEqual(teacherWorkspaceStatus(null,'teacher',0),{students:'loading',tickets:'loading',bank:'loading'});
  const result=await loadTeacherWorkspace({tickets:async()=>[],students:async()=>['student'],bank:async()=>{throw Error('Timeout')}});
  const resolved={owner:'teacher',page:0,status:teacherWorkspaceStatus(null,'teacher',0,result)};
  assert.deepEqual(resolved.status,{students:'ready',tickets:'ready',bank:'error'});
  assert.deepEqual(teacherWorkspaceStatus(resolved,'teacher',1),{students:'loading',tickets:'ready',bank:'error'});
  assert.deepEqual(teacherWorkspaceStatus(resolved,'different-teacher',0),{students:'loading',tickets:'loading',bank:'loading'});
});
