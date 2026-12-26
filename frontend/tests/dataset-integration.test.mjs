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
