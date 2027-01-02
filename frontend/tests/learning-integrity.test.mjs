import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueQuestions, summarizeHistory, aggregateTopics, prioritizeWeaknessQuestions } from '../src/react/services/learningIntegrity.ts';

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

test('teacher weakness matches aggregate topic accuracy instead of the worst single session', async () => {
  const { summarizeStudentTopics } = await import('../src/react/services/learningIntegrity.ts');
  const sample = [
    {idSesi:'exam',totalSoal:1,totalBenar:0,mapel:'Matematika',topik:'Fungsi Linear',tingkat:'SMA'},
    {idSesi:'remedial',totalSoal:1,totalBenar:1,mapel:'Matematika',topik:'Fungsi Linear',tingkat:'SMA'},
    {idSesi:'practice',totalSoal:10,totalBenar:2,mapel:'Matematika',topik:'Sistem Persamaan Linear',tingkat:'SMA'},
  ];
  const result = summarizeStudentTopics(sample);
  assert.equal(result.akurasiRataRata,25);
  assert.equal(result.topikKelemahan,'Sistem Persamaan Linear (20%)');
  assert.equal(result.statusRemedial,'Perlu Remedial');
  assert.equal(summarizeStudentTopics(sample.slice(0,2)).topikKelemahan,'Fungsi Linear (50%)');
});

test('no completed topics is guidance, and one weak topic is not erased by a high overall score', async () => {
  const { summarizeStudentTopics } = await import('../src/react/services/learningIntegrity.ts');
  assert.equal(summarizeStudentTopics([]).statusRemedial,'Bimbingan');
  const high = [{idSesi:'mix',totalSoal:10,totalBenar:9,mapel:'Matematika',topik:'Campuran',tingkat:'SMA',rincianTopik:[{topik:'Sulit',totalSoal:1,totalBenar:0},{topik:'Mudah',totalSoal:9,totalBenar:9}]}];
  assert.equal(summarizeStudentTopics(high).statusRemedial,'Perlu Remedial');
  assert.equal(summarizeStudentTopics(high).topikKelemahan,'Sulit (0%)');
  assert.equal(summarizeStudentTopics([{...high[0],rincianTopik:undefined}]).statusRemedial,'Tuntas');
});

test('dataset focus reinforces a topic below KKM even after its last wrong answer was corrected', () => {
  const q = (id, topik) => ({id, tingkat:'SMP', topik, pertanyaan:`Soal ${id}`});
  const pool = [q(1,'Persamaan Linear'), q(2,'Persamaan Linear'), q(3,'Bilangan Berpangkat'), q(4,'Bilangan Berpangkat')];
  const results = [{idSesi:'s1', tingkat:'SMP', mapel:'Matematika', topik:'Campuran', totalSoal:19, totalBenar:18,
    rincianTopik:[{topik:'Persamaan Linear',totalSoal:16,totalBenar:16},{topik:'Bilangan Berpangkat',totalSoal:3,totalBenar:2}]}];
  assert.deepEqual(prioritizeWeaknessQuestions(pool,'SMP','Matematika',[],results).map(q=>q.id),[3,4,1,2]);
  assert.deepEqual(pool.map(q=>q.id),[1,2,3,4]);
});

test('focus retries unresolved prompts first and does not mix subjects or levels', () => {
  const pool = [{id:1,tingkat:'SD',topik:'Bilangan',pertanyaan:'7 + 8?'},
    {id:2,tingkat:'SD',topik:'Pecahan',pertanyaan:'1/2 + 1/4?'},
    {id:3,tingkat:'SD',topik:'Pecahan',pertanyaan:'1/3 + 1/6?'}];
  const history = [{soal:{...pool[2],id:99,pertanyaan:' 1/3   + 1/6? '},mapel:' matematika ',countSalah:2},
    {soal:{...pool[0],tingkat:'SMP'}, mapel:'Matematika',countSalah:10},
    {soal:pool[0],mapel:'IPA',countSalah:10}];
  const results = [{idSesi:'s1',tingkat:'SD',mapel:'Matematika',topik:'Pecahan',totalSoal:1,totalBenar:0},
    {idSesi:'s2',tingkat:'SMP',mapel:'Matematika',topik:'Bilangan',totalSoal:1,totalBenar:0},
    {idSesi:'s3',tingkat:'SD',mapel:'IPA',topik:'Bilangan',totalSoal:1,totalBenar:0}];
  assert.deepEqual(prioritizeWeaknessQuestions(pool,'SD','Matematika',history,results).map(q=>q.id),[3,2,1]);
  assert.deepEqual(prioritizeWeaknessQuestions(pool,'SD','Matematika',[],[]).map(q=>q.id),[1,2,3]);
});

test('exam readiness reflects data availability and the weakest topic, not a static exam label', async () => {
  const { examReadiness, teacherReportTopics } = await import('../src/react/services/learningIntegrity.ts');
  assert.equal(examReadiness([]),'Belum ada data');
  const topics=teacherReportTopics([{tingkat:'SMA',mapel:'Matematika',topik:'Aljabar',totalSoal:202,totalBenar:101}]);
  assert.equal(topics[0].totalDikerjakan,202);
  assert.equal(topics[0].persentaseAkurasi,50);
  assert.equal(examReadiness(topics),'Perlu remedial');
  assert.equal(examReadiness(teacherReportTopics([{tingkat:'SMP',mapel:'IPA',topik:'Energi',totalSoal:10,totalBenar:7}])),'Tuntas KKM');
});

test('report subject filters follow each curriculum even with no history and preserve additional subjects', async () => {
  const { evaluationSubjectOptions } = await import('../src/react/services/learningIntegrity.ts');
  const topics=[{tingkat:'SD',mataPelajaran:'Muatan Lokal'},{tingkat:'SMA',mataPelajaran:'Seni Budaya'},{tingkat:'SMA',mataPelajaran:'Matematika'}];
  assert.ok(evaluationSubjectOptions('SD').includes('IPAS'));
  assert.ok(evaluationSubjectOptions('SMP').includes('IPA Terpadu'));
  const sma=evaluationSubjectOptions('SMA',topics);
  assert.ok(['Fisika','Kimia','Biologi','Ekonomi','Geografi','Sosiologi','Sejarah','PAI','Seni Budaya'].every(s=>sma.includes(s)));
  assert.ok(!sma.includes('IPA Terpadu') && !sma.includes('Muatan Lokal'));
  assert.equal(sma.filter(s=>s==='Matematika').length,1);
  const all=evaluationSubjectOptions('SEMUA',topics);
  assert.ok(['IPAS','IPA Terpadu','Fisika','Muatan Lokal','Seni Budaya'].every(s=>all.includes(s)));
  assert.equal(all.length,new Set(all).size);
});
