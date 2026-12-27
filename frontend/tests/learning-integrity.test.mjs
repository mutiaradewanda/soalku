import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueQuestions, summarizeHistory, aggregateTopics } from '../src/react/services/learningIntegrity.ts';

test('a short pool is never padded with duplicate prompts; labels are sequential', () => {
  const question = (id, pertanyaan) => ({ id, pertanyaan, opsi: [{ label:'A', teks:'1' }, { label:'E', teks:'2' }], kunciJawabanIndex:1 });
  const result = uniqueQuestions([question(1, 'D = 0?'), question(2, ' d = 0? '), question(3, 'D = 4?')]);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].opsi.map(o => o.label), ['A','B']);
  assert.equal(result[0].kunciJawabanIndex, 1);
});

const rows = [5,4,5,20].map((totalSoal,i) => ({idSesi:`session-${i}`, totalSoal,totalBenar:[1,4,1,1][i], mapel:'Matematika',topik:'Fungsi Kuadrat',tingkat:'SMA'}));
test('replayed results count once and accuracy is weighted by questions', () => {
  const duplicate = [...rows, rows[0], rows[3]];
  assert.deepEqual(summarizeHistory(duplicate), { totalLatihan:4,totalSoal:34,totalBenar:7,akurasiRataRata:21 });
  assert.equal(aggregateTopics(duplicate)[0].totalDikerjakan, 34);
  assert.equal(aggregateTopics(duplicate)[0].totalBenar, 7);
});

test('a multi-topic session counts once but reports each topic separately', () => {
  const mixed=[{idSesi:'mix',totalSoal:5,totalBenar:3,mapel:'Informatika',topik:'Campuran',tingkat:'SMA',
    rincianTopik:[{topik:'Jaringan',totalSoal:3,totalBenar:2},{topik:'Komputasi',totalSoal:2,totalBenar:1}]}];
  assert.deepEqual(summarizeHistory(mixed),{totalLatihan:1,totalSoal:5,totalBenar:3,akurasiRataRata:60});
  assert.deepEqual(aggregateTopics(mixed).map(x=>[x.namaTopik,x.totalDikerjakan,x.totalBenar]),[['Jaringan',3,2],['Komputasi',2,1]]);
});
