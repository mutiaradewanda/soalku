import type { TopikEvaluasi } from '../types/mentor';
import type { SoalQuiz } from '../types/quiz';

export function uniqueQuestions<T extends { id: number; pertanyaan: string; opsi: Array<{label: string}> }>(questions: T[]): T[] {
  const prompts = new Set<string>();
  const ids = new Set<number>();
  return questions.filter(q => {
    // Keep mathematical symbols and numbers: different expressions are different questions.
    const key = q.pertanyaan.normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
    if (!key || prompts.has(key) || ids.has(q.id)) return false;
    prompts.add(key);
    ids.add(q.id);
    return true;
  }).map(q => ({ ...q, opsi: q.opsi.map((o, i) => ({ ...o, label: String.fromCharCode(65 + i) })) }));
}

type Result = { idSesi: string; totalSoal: number; totalBenar: number };
export function uniqueResults<T extends Result>(rows: T[]): T[] {
  return [...new Map(rows.map(row => [row.idSesi, row])).values()];
}
export function summarizeHistory(rows: Result[]) {
  const unique = uniqueResults(rows);
  const totalSoal = unique.reduce((sum, row) => sum + row.totalSoal, 0);
  const totalBenar = unique.reduce((sum, row) => sum + row.totalBenar, 0);
  return { totalLatihan: unique.length, totalSoal, totalBenar, akurasiRataRata: totalSoal ? Math.round(100 * totalBenar / totalSoal) : 0 };
}
export function aggregateTopics(rows: (Result & {mapel: string; topik: string; tingkat: 'SD' | 'SMP' | 'SMA'; rincianTopik?: {topik:string;totalSoal:number;totalBenar:number}[]})[]): TopikEvaluasi[] {
  const groups = new Map<string, typeof rows>();
  for (const row of uniqueResults(rows)) {
    const details = row.rincianTopik?.length ? row.rincianTopik : [row];
    for (const detail of details) {
      const key = JSON.stringify([row.tingkat, row.mapel.trim().toLowerCase(), detail.topik.trim().toLowerCase()]);
      groups.set(key, [...(groups.get(key) ?? []), {...row, ...detail}]);
    }
  }
  return [...groups.values()].map((group, i) => {
    const row = group[0];
    const stats = summarizeHistory(group);
    return {
      id: i + 1, bagianMateriId: 0, namaTopik: row.topik, mataPelajaran: row.mapel, tingkat: row.tingkat,
      totalDikerjakan: stats.totalSoal, totalBenar: stats.totalBenar, persentaseAkurasi: stats.akurasiRataRata,
      statusPenguasaan: stats.akurasiRataRata >= 70 ? 'Tuntas & Sangat Baik' : 'Perlu Remedial',
      rekomendasiAksi: stats.akurasiRataRata >= 70 ? 'Telah mencapai KKM 70.' : 'Fokus pada soal yang belum dikuasai.',
      tipsPenguatan: 'Tinjau pembahasan soal sebelum mencoba kembali.',
    };
  });
}

/** Same question-weighted topic statistics as the evaluation report. */
export function summarizeStudentTopics(rows: Parameters<typeof aggregateTopics>[0]) {
  const summary = summarizeHistory(rows);
  const topics = aggregateTopics(rows).filter(topic => topic.totalDikerjakan > 0);
  const weakest = topics.filter(topic => topic.persentaseAkurasi < 70).sort((a, b) =>
    a.persentaseAkurasi - b.persentaseAkurasi || b.totalDikerjakan - a.totalDikerjakan ||
    a.namaTopik.localeCompare(b.namaTopik, 'id-ID'))[0];
  return {
    ...summary,
    topikKelemahan: weakest ? `${weakest.namaTopik} (${weakest.persentaseAkurasi}%)` : topics.length ? 'Tidak ada (Tuntas)' : 'Belum ada riwayat',
    statusRemedial: (weakest ? 'Perlu Remedial' : topics.length ? 'Tuntas' : 'Bimbingan') as 'Perlu Remedial' | 'Tuntas' | 'Bimbingan',
  };
}

type WeaknessAttempt = { soal: SoalQuiz; mapel: string; countSalah: number };

/** First retry unresolved questions, then reinforce topics below the report's KKM. */
export function prioritizeWeaknessQuestions(
  questions: SoalQuiz[], level: SoalQuiz['tingkat'], mapel: string,
  unresolved: WeaknessAttempt[], results: Parameters<typeof aggregateTopics>[0],
): SoalQuiz[] {
  const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
  const subject = normalize(mapel);
  const mistakes = new Map<string, number>();
  for (const row of unresolved) {
    if (row.soal.tingkat !== level || normalize(row.mapel) !== subject) continue;
    const prompt = normalize(row.soal.pertanyaan);
    mistakes.set(prompt, Math.max(mistakes.get(prompt) ?? 0, row.countSalah));
  }
  const topics = new Map(aggregateTopics(results)
    .filter(row => row.tingkat === level && normalize(row.mataPelajaran) === subject && row.persentaseAkurasi < 70)
    .map(row => [normalize(row.namaTopik), 100 - row.persentaseAkurasi]));
  const wrong = (q: SoalQuiz) => mistakes.get(normalize(q.pertanyaan)) ?? 0;
  const topic = (q: SoalQuiz) => topics.get(normalize(q.topik)) ?? 0;
  // Do not use the temporary session question IDs; they are reassigned every session.
  return [...questions].sort((a, b) => wrong(b) - wrong(a) || topic(b) - topic(a));
}

export type TeacherTopicTotal = { tingkat:TopikEvaluasi["tingkat"]; mapel:string; topik:string; totalSoal:number; totalBenar:number };

export function teacherReportTopics(rows:TeacherTopicTotal[]):TopikEvaluasi[] {
  // Each server row is already aggregated across every authorized session.
  return aggregateTopics(rows.map((row,i)=>({...row,idSesi:String(i)})));
}

const curriculumSubjects: Record<TopikEvaluasi['tingkat'], readonly string[]> = {
  SD: ['IPAS', 'Matematika', 'Bahasa Indonesia', 'Bahasa Inggris', 'Pendidikan Pancasila'],
  SMP: ['IPA Terpadu', 'Matematika', 'Bahasa Inggris', 'Bahasa Indonesia', 'IPS Terpadu', 'Informatika'],
  SMA: ['Matematika', 'Fisika', 'Kimia', 'Biologi', 'Ekonomi', 'Geografi', 'Sosiologi', 'Sejarah', 'Bahasa Indonesia', 'Bahasa Inggris', 'Informatika', 'PAI'],
};

export function evaluationSubjectOptions(level: TopikEvaluasi['tingkat'] | 'SEMUA', topics: readonly Pick<TopikEvaluasi, 'tingkat' | 'mataPelajaran'>[] = []): string[] {
  const standard = level === 'SEMUA' ? Object.values(curriculumSubjects).flat() : curriculumSubjects[level];
  return [...new Set([...standard, ...topics.filter(t => level === 'SEMUA' || t.tingkat === level).map(t => t.mataPelajaran).filter(Boolean)])];
}

export function examReadiness(topics:TopikEvaluasi[]):string {
  const attempted=topics.filter(t=>t.totalDikerjakan>0);
  if(!attempted.length)return "Belum ada data";
  return attempted.some(t=>t.persentaseAkurasi<70)?"Perlu remedial":"Tuntas KKM";
}
