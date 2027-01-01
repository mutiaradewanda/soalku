import test from 'node:test';
import assert from 'node:assert/strict';

test('dataset exposes only reviewed items, supports grade ranges and 4-option SMA', async () => {
  const {loadRemoteDatasetQuestions,getRemoteDatasetSubjectsAsync,getRemoteSubjectQuestionsAsync} =
    await import('../src/react/services/referenceQuestionBank.ts?dataset-v2');
  const original=globalThis.fetch;
  const base={id:'verified', validation_status:'VERIFIED', subject:'Bahasa Jawa', level:'SMA', grade:10, grades:[10,11],
    question:'Contoh soal?',options:{A:'Siji',B:'Loro',C:'Telu',D:'Papat'},correct_answer:'C'};
  try {
    globalThis.fetch=async()=>Response.json({questions:[
      base,{...base,id:'approved',validation_status:'APPROVED',subject:'PJOK'},
      {...base,id:'structural',validation_status:'STRUCTURE_VALID'},
      {...base,id:'quarantine',validation_status:'QUARANTINE'},
      {...base,id:'legacy',validation_status:undefined},
      {...base,id:'wrong-grade',grades:[9,10]},
      {...base,id:'invalid-key',correct_answer:'E'}
    ]});
    const rows=await loadRemoteDatasetQuestions();
    assert.deepEqual(rows.map(r=>r.id),['verified','approved']);
    assert.equal(rows[0].opsi.length,4);
    assert.equal(rows[0].kunciJawaban,'C');
    assert.equal(rows[0].pembahasan,'Pembahasan belum tersedia di sumber.');
    assert.deepEqual(await getRemoteDatasetSubjectsAsync('SMA','Kelas 11 SMA'),[{subject:'Bahasa Jawa',count:1},{subject:'PJOK',count:1}]);
    assert.deepEqual(await getRemoteSubjectQuestionsAsync('SMA','Bahasa Jawa',10,'Kelas 12 SMA'),[]);
    assert.deepEqual(await getRemoteDatasetSubjectsAsync('SMA',''),[]);
  } finally {globalThis.fetch=original;}
});

test('remedial fallback stays within the exact verified topic, subject and grade', async () => {
  const {getRemoteTopicQuestionsAsync} = await import('../src/react/services/referenceQuestionBank.ts?remedial-topic');
  const original=globalThis.fetch;
  const base={id:'correct-topic', validation_status:'VERIFIED', subject:'Matematika', level:'SMP',grade:8,grades:[8,9],
    chapter:'Bilangan Berpangkat dan Bentuk Akar',question:'2^3?',options:{A:'6',B:'8',C:'9',D:'12'},correct_answer:'B'};
  try {
    globalThis.fetch=async()=>Response.json({questions:[base,
      {...base,id:'other-topic',chapter:'Persamaan dan Pertidaksamaan Linear Satu Variabel'},
      {...base,id:'other-grade',grade:7,grades:[7]},
      {...base,id:'other-level',level:'SMA',grade:10,grades:[10]},
      {...base,id:'other-subject',subject:'Informatika'},
      {...base,id:'unverified',validation_status:'STRUCTURE_VALID'}]});
    const rows=await getRemoteTopicQuestionsAsync('SMP','Matematika','Kelas 8 SMP',' bilangan berpangkat  dan bentuk akar ');
    assert.deepEqual(rows.map(r=>r.id),['correct-topic']);
    assert.equal(rows[0].opsi.find(o=>o.isBenar).teks,'8');
    assert.deepEqual(await getRemoteTopicQuestionsAsync('SMP','Matematika','Kelas 8 SMP','Bilangan Berpangkat'),[]);
    assert.deepEqual(await getRemoteTopicQuestionsAsync('SMP','Matematika','','Bilangan Berpangkat dan Bentuk Akar'),[]);
  } finally {globalThis.fetch=original;}
});
