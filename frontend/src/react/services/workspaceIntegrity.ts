/** Keep independently available workspace data visible when a single API fails. */
export function workspaceErrorMessage(error: unknown, feature: string): string {
  const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
  if (status === 404) return `${feature} belum tersedia di server. Backend SoalKu perlu menggunakan API V9.`;
  return `${feature} gagal dimuat: ${error instanceof Error ? error.message : 'Coba lagi saat koneksi tersedia.'}`;
}

export function studentsForLevel<T extends { tingkat: string }>(students: readonly T[], level: string): T[] {
  return students.filter(student => level === 'SEMUA' || student.tingkat === level);
}

export type WorkspaceSectionStatus = 'loading' | 'ready' | 'error';
export type TeacherWorkspaceStatus = Record<'students' | 'tickets' | 'bank', WorkspaceSectionStatus>;
export type TeacherWorkspaceLoad = { owner: string; page: number; status: TeacherWorkspaceStatus };

/** Avoid showing an empty success state before a real response, including after an account/page change. */
export function teacherWorkspaceStatus(previous: TeacherWorkspaceLoad | null, owner: string | undefined, page: number,
  result?: { students?: unknown[]; tickets?: unknown[]; bank?: unknown[] }): TeacherWorkspaceStatus {
  if (result) return { students: result.students !== undefined ? 'ready' : 'error', tickets: result.tickets !== undefined ? 'ready' : 'error', bank: result.bank !== undefined ? 'ready' : 'error' };
  if (!owner || previous?.owner !== owner) return { students: 'loading', tickets: 'loading', bank: 'loading' };
  return { ...previous.status, students: previous.page === page ? previous.status.students : 'loading' };
}

export async function loadTeacherWorkspace<T, S, B>(sources: {
  tickets: () => Promise<T[]>;
  students: () => Promise<S[]>;
  bank: () => Promise<B[]>;
}) {
  const [tickets, students, bank] = await Promise.allSettled([sources.tickets(), sources.students(), sources.bank()] as const);
  const errors: string[] = [];
  if (tickets.status === 'rejected') errors.push(workspaceErrorMessage(tickets.reason, 'Kode undangan'));
  if (students.status === 'rejected') errors.push(workspaceErrorMessage(students.reason, 'Siswa binaan'));
  if (bank.status === 'rejected') errors.push(workspaceErrorMessage(bank.reason, 'Bank soal'));
  return {
    tickets: tickets.status === 'fulfilled' ? tickets.value : undefined,
    students: students.status === 'fulfilled' ? students.value : undefined,
    bank: bank.status === 'fulfilled' ? bank.value : undefined,
    errors,
  };
}

/** Reject unusable AI questions instead of guessing a correct answer. */
export function validateAiQuestion(question: unknown, level: 'SD'|'SMP'|'SMA'): boolean {
  if (!question || typeof question !== 'object') return false;
  const q = question as Record<string, unknown>;
  if (typeof q.pertanyaan !== 'string' || !q.pertanyaan.trim()) return false;
  if (!['MUDAH','SEDANG','SULIT'].includes(String(q.tingkatKesulitan))) return false;
  const count = level === 'SD' ? 3 : level === 'SMP' ? 4 : 5;
  if (!Array.isArray(q.opsi) || q.opsi.length !== count) return false;
  if (!q.opsi.every(o=>o && typeof o.teks === 'string' && o.teks.trim() && typeof o.isBenar === 'boolean')) return false;
  const distinct = new Set(q.opsi.map(o=>o.teks.trim().normalize('NFKC').toLowerCase()));
  return distinct.size === count && q.opsi.filter(o=>o.isBenar).length === 1;
}

/** Revisions must be complete and ID-matched before anything is saved. */
export function matchAiRevisions<T extends { id?: number }>(
  targets: readonly { id: number; tingkat: 'SD'|'SMP'|'SMA' }[],
  revisions: readonly T[],
): T[] {
  const byId = new Map(revisions.map(revision => [revision.id, revision]));
  if (revisions.length !== targets.length || byId.size !== revisions.length) {
    throw new Error('Respons revisi AI tidak lengkap atau mengandung ID ganda.');
  }
  return targets.map(target => {
    const revision = byId.get(target.id);
    if (!revision || !validateAiQuestion(revision, target.tingkat)) {
      throw new Error('Respons revisi AI tidak sesuai ID atau soal tidak valid. Tidak ada perubahan yang disimpan.');
    }
    return revision;
  });
}
