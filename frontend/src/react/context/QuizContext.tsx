import React, { createContext, useCallback, useContext, useState, useEffect, useRef } from "react";
import { ModeLatihan, SesiLatihan, SoalQuiz, JawabanUser } from "../types/quiz";
import { prioritizeWeaknessQuestions, uniqueQuestions } from "../services/learningIntegrity";
import { useAuth } from "./AuthContext";
import { bimbinganApi, kirimHasilTertunda, notifyBimbinganChanged } from "../services/bimbinganApi";
import { getRemoteMathQuestionsAsync, getRemoteTopicQuestionsAsync } from "../services/referenceQuestionBank";
import { useMateri } from "./MateriContext";
import { workspaceApi } from "../services/workspaceApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";
import { getSessionIdentity, apiFetch } from "../services/apiClient";
import { newRequestId } from "../services/sessionId";
import { clearViolations, violationCount, rememberViolation } from "../services/quizViolations";
import { clearQuizPosition, quizPositionKey } from "../services/quizPosition";
import { answersFromServer, clearDrafts, flushDrafts, pendingAnswers, queueDraft, timedCbtApi, type TimedCbt } from "../services/timedCbtApi";

interface QuizContextType {
  currentSession: SesiLatihan | null;
  isRestoringSession: boolean;
  restoreError: string | null;
  draftError: string | null;
  syncDraft: () => Promise<void>;
  syncViolations: (count:number)=>Promise<void>;
  startPrivateExam: (examId:string)=>Promise<SesiLatihan>;
  startTimedSession: (jumlahSoal: number, tingkat: SesiLatihan["tingkat"], source?: SesiLatihan) => Promise<SesiLatihan>;
  startSession: (
    mode: ModeLatihan,
    jumlahSoal?: number,
    tingkat?: "SD" | "SMP" | "SMA",
    customQuestions?: SoalQuiz[],
    customMapel?: string,
    customSubjek?: string
  ) => Promise<SesiLatihan>;
  startRemedialSession: (tingkat?: "SD" | "SMP" | "SMA", customTopik?: string, customMapel?: string) => Promise<SesiLatihan>;
  startGuruSession: (mode:ModeLatihan, jumlah:number, tingkat:SesiLatihan["tingkat"], mapel:string)=>Promise<SesiLatihan>;
  answerQuestion: (soalId: number, opsiIndex: number) => void;
  toggleRaguRagu: (soalId: number) => void;
  decrementTimer: () => void;
  finishSession: (isViolationAutoSubmit?: boolean, totalPelanggaran?: number) => Promise<SesiLatihan>;
  restartSession: () => Promise<SesiLatihan>;
  clearSession: () => void;
}

const QuizContext = createContext<QuizContextType | undefined>(undefined);

function timedOwner(session: SesiLatihan | null) {
  return session?.serverBacked === true && session.ownerId && session.syncId
    ? { ownerId: session.ownerId, syncId: session.syncId }
    : null;
}

function secondsLeft(session: SesiLatihan) {
  const deadline = session.waktuBerakhir ?? (session.waktuMulai + session.totalDetik * 1000);
  return Math.max(0, Math.ceil((deadline - Date.now() - (session.selisihWaktuServer ?? 0)) / 1000));
}

function fromTimedServer(data: TimedCbt, ownerId: string): SesiLatihan {
  const { id, tingkat, mapel, subjek, daftarSoal } = data;
  const owner = { ownerId, syncId: id };
  if (data.selesaiAt) {
    clearDrafts(owner);
    clearViolations(owner);
    clearQuizPosition(quizPositionKey(owner));
  }
  const jawabanMap = answersFromServer(daftarSoal, data.jawaban, data.selesaiAt ? {} : pendingAnswers(owner));
  const started = Date.parse(data.mulaiAt);
  const deadline = data.berakhirAt ? Date.parse(data.berakhirAt) : undefined;
  const offset = Date.parse(data.serverTime) - Date.now();
  const resultVisible=!data.ujianPrivatId||data.kunciDirilis===true;
  const totalBenar = data.selesaiAt && resultVisible ? daftarSoal.filter(({ id, kunciJawabanIndex }) =>
    jawabanMap[id].selectedOpsiIndex === kunciJawabanIndex).length : 0;

  return {
    ...owner,
    idSesi: `#CBT-${tingkat}-${id.slice(0, 8)}`,
    mode: data.mode ?? "BERWAKTU",
    serverBacked: true,
    ujianPrivatId:data.ujianPrivatId,kunciDirilis:data.kunciDirilis,
    tingkat, mapel, subjek, daftarSoal, jawabanMap,
    waktuMulai: started,
    waktuBerakhir: deadline,
    selisihWaktuServer: offset,
    waktuDetikSisa: deadline===undefined?0:Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000)),
    totalDetik: deadline===undefined?0:(deadline - started) / 1000,
    waktuSelesai: data.selesaiAt ? Date.parse(data.selesaiAt) : undefined,
    status: data.selesaiAt ? "SELESAI" : "BERLANGSUNG",
    totalDijawab: Object.values(jawabanMap).filter((answer) => answer.selectedOpsiIndex !== null).length,
    totalRagu: Object.values(jawabanMap).filter((answer) => answer.isRaguRagu).length,
    totalBenar,
    totalSalah: data.selesaiAt && resultVisible ? daftarSoal.length - totalBenar : 0,
    skor: Math.round((totalBenar / daftarSoal.length) * 100),
    streakBenar: 0,
    xpDidapat: data.selesaiAt && resultVisible && !data.ujianPrivatId && !data.isAutoSubmitPelanggaran ? 50 + totalBenar * 30 : 0,
    totalPelanggaran: data.totalPelanggaran,
    isAutoSubmitPelanggaran: data.isAutoSubmitPelanggaran,
  };
}

export const QuizProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { materiList } = useMateri();
  const siswaId = user && user.role !== "guru" ? user.id : undefined;

  useEffect(() => {
    if (!siswaId) return;
    const sync = () => { void kirimHasilTertunda(siswaId); };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [siswaId]);

  const [storedSession, setCurrentSession] = useState<SesiLatihan | null>(null);
  const currentSession = siswaId && storedSession?.ownerId === siswaId ? storedSession : null;
  const sessionRef = useRef(currentSession);
  sessionRef.current = currentSession;
  const studentRef = useRef(siswaId);
  studentRef.current = siswaId;
  const [restoredFor, setRestoredFor] = useState<string>();
  const [draftError, setDraftError] = useState<string | null>(null);
  const [restoreError,setRestoreError]=useState<string|null>(null);
  const isRestoringSession = Boolean(siswaId && restoredFor !== siswaId);

  const syncDraft = useCallback(async () => {
    const key = timedOwner(sessionRef.current);
    if (!key || key.ownerId !== studentRef.current) return;
    try {
      await flushDrafts(key);
      if (sessionRef.current?.syncId === key.syncId) setDraftError(null);
    } catch (error) {
      if (sessionRef.current?.syncId === key.syncId) {
        setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    setDraftError(null);
    setRestoreError(null);
    if (!siswaId) {
      setRestoredFor(siswaId);
      return;
    }
    let active = true;
    const resume = async () => {
      try {
        const remote = await timedCbtApi.active() ?? await timedCbtApi.latest();
        if (remote && active) {
          setCurrentSession(fromTimedServer(remote, siswaId));
          if (!remote.selesaiAt) {
            await flushDrafts({ ownerId: siswaId, syncId: remote.id }).catch((error) => {
              console.warn("Draf CBT tersimpan lokal tetapi belum tersinkron.", error);
              if (active) setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
            });
          }
        }
      } catch (error) {
        if(active)setRestoreError(workspaceErrorMessage(error,"Sesi CBT"));
      } finally {
        if (active) setRestoredFor(siswaId);
      }
    };
    void resume();
    const syncOnConnect = () => void syncDraft().catch(() => {});
    window.addEventListener("online", syncOnConnect);
    return () => {
      active = false;
      window.removeEventListener("online", syncOnConnect);
    };
  }, [siswaId, syncDraft]);

  const prepareSession = async (
    mode: ModeLatihan,
    jumlahSoal?: number,
    tingkat: "SD" | "SMP" | "SMA" = "SMP",
    customQuestions?: SoalQuiz[],
    customMapel?: string,
    customSubjek?: string
  ): Promise<SesiLatihan> => {
    // Default jumlah butir soal: SD = 10 soal, SMP = 20 soal, SMA = 25 soal
    const targetCount = jumlahSoal ?? (tingkat === "SD" ? 10 : tingkat === "SMP" ? 20 : 25);
    if (targetCount < 1) throw new Error("Belum ada soal untuk latihan ini.");

    let pool: SoalQuiz[] = [];
    let detectedMapel = customMapel;
    let detectedSubjek = customSubjek;

    if (customQuestions) {
      if(!customQuestions.length)throw new Error("Belum ada soal untuk sumber ini.");
      pool = [...customQuestions];
      if (!detectedMapel && pool[0]?.topik) {
        detectedMapel = pool[0].topik;
      }
    } else {
      const relevant = materiList.filter(m=>m.tingkat === tingkat && m.bagianMateri.some(b=>b.generatedSoal?.length));
      // One subject per session so history and remedial analytics stay accurate.
      const selected = relevant[0];
      if (selected) {
        pool = selected.bagianMateri.flatMap(b=>(b.generatedSoal??[]).map(q=>({
          id:q.id, tingkat:selected.tingkat, bagianMateriId:b.id, topik:b.judulBagian,
          pertanyaan:q.pertanyaan, opsi:q.opsi.map(o=>({label:o.label,teks:o.teks})),
          kunciJawabanIndex:q.opsi.findIndex(o=>o.isBenar),
          pembahasan:q.pembahasan||`Pembahasan materi ${selected.judul}.`, kesulitan:q.tingkatKesulitan
        })));
        detectedMapel=selected.mataPelajaran||selected.judul;
        detectedSubjek=selected.judul;
      }
      if (pool.length === 0) {
        // Ambil soal Matematika langsung dari dataset remote (Google Drive / Supabase)
        const remoteMath = await getRemoteMathQuestionsAsync(tingkat, mode === "FOKUS_KELEMAHAN" ? 10000 : targetCount, user && user.role !== "guru" ? user.grade : undefined);
        if (remoteMath.length > 0) {
          pool = remoteMath.map((ref, idx) => {
            const opsiList = ref.opsi;
            const correctIdx = opsiList.findIndex((o) => o.isBenar);
            return {
              id: 90000 + idx + 1,
              tingkat,
              bagianMateriId: 900,
              topik: ref.topikUtama || "Matematika",
              pertanyaan: ref.pertanyaan,
              opsi: opsiList.map((o) => ({ label: o.label, teks: o.teks })),
              kunciJawabanIndex: correctIdx !== -1 ? correctIdx : 0,
              pembahasan: ref.pembahasan,
              kesulitan: ref.tingkatKesulitan,
            };
          });
        }
        if (!detectedMapel) detectedMapel = "Matematika";
      }
    }

    // Jangan mengulang soal untuk mengisi kuota. Jumlah aktual dapat lebih sedikit.
    pool = uniqueQuestions(pool);

    if(mode==="ACAK") {
      for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]];}
    } else if(mode==="FOKUS_KELEMAHAN" && pool.length) {
      // Fetch the authoritative history at start, not asynchronously during restore.
      // A historical weak topic can remain below KKM after its last missed question is corrected.
      const [unresolved, results] = await Promise.all([timedCbtApi.weaknesses(), bimbinganApi.riwayat()]);
      pool = prioritizeWeaknessQuestions(pool, tingkat, detectedMapel ?? "", unresolved, results);
    }

    if (pool.length === 0) {
      throw new Error("Belum ada soal untuk sesi ini. Muat modul yang berisi soal, lalu coba lagi.");
    }
    const selectedQuestions = pool.filter(q=>q.kunciJawabanIndex>=0 && q.kunciJawabanIndex<q.opsi.length).slice(0, Math.min(50,targetCount)).map((q,i)=>({...q,id:i+1}));
    if(!selectedQuestions.length) throw new Error("Tidak ada soal dengan kunci valid.");

    // Timer hanya untuk mode ujian berwaktu.
    const totalWaktu = mode === "BERWAKTU" ? 900 : 0;

    const initialJawaban: Record<number, JawabanUser> = {};
    selectedQuestions.forEach((q) => {
      initialJawaban[q.id] = {
        soalId: q.id,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };
    });

    const session: SesiLatihan = {
      syncId: newRequestId(),
      ownerId: user?.id,
      idSesi: `#CBT-${tingkat}-${Math.floor(1000 + Math.random() * 9000)}`,
      mode,
      tingkat,
      mapel:
        detectedMapel ||
        (tingkat === "SD" ? "IPAS & Matematika" : "IPA Terpadu • Biologi Sistem Pencernaan"),
      subjek:
        detectedSubjek || (user && user.role!=="guru" ? user.grade : tingkat),
      waktuDetikSisa: totalWaktu,
      totalDetik: totalWaktu,
      daftarSoal: selectedQuestions,
      jawabanMap: initialJawaban,
      status: "BERLANGSUNG",
      skor: 0,
      totalBenar: 0,
      totalSalah: 0,
      totalRagu: 0,
      totalDijawab: 0,
      streakBenar: 0, // Initial display streak
      xpDidapat: 0,
      waktuMulai: Date.now(),
    };

    return session;
  };

  const startSession: QuizContextType["startSession"] = async (...args) => {
    const token = getSessionIdentity();
    if (!siswaId || !token) throw new Error("Masuk sebagai siswa untuk memulai CBT.");
    let remote = await timedCbtApi.active();
    if (!remote) {
      const session = await prepareSession(...args);
      if (siswaId!==studentRef.current || token!==getSessionIdentity()) throw new Error("Akun telah berubah.");
      remote = await timedCbtApi.start(session.syncId!, session);
    }
    if (siswaId !== studentRef.current || token!==getSessionIdentity()) throw new Error("Akun siswa telah berubah.");
    const session = fromTimedServer(remote, siswaId);
    setCurrentSession(session);
    const key = timedOwner(session);
    if (key && Object.keys(pendingAnswers(key)).length > 0) {
      void flushDrafts(key).catch((error) => {
        console.warn("Gagal menyinkronkan draf CBT.", error);
        if (studentRef.current === key.ownerId) setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
      });
    } else {
      setDraftError(null);
    }
    return session;
  };

  const startPrivateExam=async(examId:string)=>{
    const token=getSessionIdentity();if(!siswaId||!token)throw new Error("Masuk sebagai siswa.");
    const remote=await apiFetch<TimedCbt>(`/api/siswa/ujian-privat/${encodeURIComponent(examId)}/mulai`,{method:"PUT"});
    if(siswaId!==studentRef.current||token!==getSessionIdentity())throw new Error("Akun telah berubah.");
    const session=fromTimedServer(remote,siswaId);setCurrentSession(session);return session;
  };

  const startTimedSession: QuizContextType["startTimedSession"] = (jumlah, tingkat, source) =>
    startSession("BERWAKTU",jumlah,tingkat,source?.daftarSoal,source?.mapel,source?.subjek);

  const startGuruSession:QuizContextType["startGuruSession"] = async (mode,jumlah,tingkat,mapel)=>{
    const rows = await workspaceApi.approved();
    if (!rows.length) throw new Error("Belum ada soal guru yang disetujui untuk bimbinganmu.");
    if(!mapel)throw new Error("Pilih mata pelajaran terlebih dahulu.");
    const questions:SoalQuiz[]=rows.filter(q=>q.tingkat===tingkat&&q.mataPelajaran===mapel).map((q,i)=>({
      id:i+1, tingkat:q.tingkat, mapel, bagianMateriId:1, topik:q.topik, pertanyaan:q.pertanyaan,
      opsi:q.opsi.map(o=>({label:o.label as SoalQuiz["opsi"][number]["label"],teks:o.teks})),
      kunciJawabanIndex:q.opsi.findIndex(o=>o.isBenar), pembahasan:q.pembahasan, kesulitan:q.tingkatKesulitan, tipsAdaptif:q.tipsAdaptif
    }));
    return startSession(mode,jumlah,tingkat,questions,mapel,"Bank soal guru");
  };

  const answerQuestion = (soalId: number, opsiIndex: number) => {
    const session = sessionRef.current;
    if (!session || session.status === "SELESAI" || (session.mode === "BERWAKTU" && secondsLeft(session) === 0)) return;
    const owner = timedOwner(session);
    if (owner && session.mode==="BERWAKTU" && violationCount(owner,session.totalPelanggaran??0)>=3) return;
    if (owner) {
      queueDraft(owner, soalId, { selectedOpsiIndex: opsiIndex });
      void syncDraft().catch(() => {});
    }
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI") return prev;

      const currentJawaban = prev.jawabanMap[soalId] || {
        soalId,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };

      const updatedJawabanMap = {
        ...prev.jawabanMap,
        [soalId]: {
          ...currentJawaban,
          selectedOpsiIndex: opsiIndex,
        },
      };

      const totalDijawab = Object.values(updatedJawabanMap).filter(
        (j) => j.selectedOpsiIndex !== null
      ).length;

      return {
        ...prev,
        jawabanMap: updatedJawabanMap,
        totalDijawab,
      };
    });
  };

  const toggleRaguRagu = (soalId: number) => {
    const session = sessionRef.current;
    if (!session || session.status === "SELESAI" || (session.mode === "BERWAKTU" && secondsLeft(session) === 0)) return;
    const owner = timedOwner(session);
    if (owner && session.mode==="BERWAKTU" && violationCount(owner,session.totalPelanggaran??0)>=3) return;
    const isRaguRagu = !session.jawabanMap[soalId]?.isRaguRagu;
    if (owner) {
      queueDraft(owner, soalId, { isRaguRagu });
      void syncDraft().catch(() => {});
    }
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI") return prev;

      const current = prev.jawabanMap[soalId] || {
        soalId,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };

      const updated = {
        ...current,
        isRaguRagu,
      };

      const updatedMap = {
        ...prev.jawabanMap,
        [soalId]: updated,
      };

      const totalRagu = Object.values(updatedMap).filter((j) => j.isRaguRagu).length;

      return {
        ...prev,
        jawabanMap: updatedMap,
        totalRagu,
      };
    });
  };

  const decrementTimer = useCallback(() => {
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI" || prev.mode !== "BERWAKTU") return prev;
      const remaining = secondsLeft(prev);
      return remaining === prev.waktuDetikSisa ? prev : { ...prev, waktuDetikSisa: remaining };
    });
  }, []);

  const violationRequests = useRef(new Map<string,Promise<void>>());
  const syncViolations = useCallback(async (count:number) => {
    const session=sessionRef.current;
    const owner=timedOwner(session);
    const token=getSessionIdentity();
    if(!owner||session?.mode!=="BERWAKTU"||session.status!=="BERLANGSUNG")return;
    if(!token)throw new Error("Masuk kembali untuk menyinkronkan pelanggaran.");
    // A visibility event sends immediately; the restore/retry effect may join that request.
    const key=JSON.stringify([token,owner.syncId,count]);
    const existing=violationRequests.current.get(key);
    if(existing)return existing;
    const request=(async()=>{
      const remote=await timedCbtApi.violation(owner.syncId,count);
      if(token!==getSessionIdentity()||studentRef.current!==owner.ownerId||
          sessionRef.current?.syncId!==owner.syncId||sessionRef.current.status!=="BERLANGSUNG")return;
      if(remote.selesaiAt){
        setCurrentSession(fromTimedServer(remote,owner.ownerId));
        notifyBimbinganChanged();
      }else{
        rememberViolation(owner,remote.totalPelanggaran);
        setCurrentSession(prev=>prev?.syncId===owner.syncId&&prev.ownerId===owner.ownerId&&prev.status==="BERLANGSUNG"
          ? {...prev,totalPelanggaran:Math.max(prev.totalPelanggaran??0,remote.totalPelanggaran)}:prev);
      }
    })().finally(()=>violationRequests.current.delete(key));
    violationRequests.current.set(key,request);
    return request;
  },[]);

  const finishSession: QuizContextType["finishSession"] = async (isViolationAutoSubmit=false,totalPelanggaran=0) => {
    const session=sessionRef.current;
    if(!session)throw new Error("Tidak ada sesi aktif.");
    if(session.status==="SELESAI")return session;
    const owner=timedOwner(session);const token=getSessionIdentity();
    if(!owner||!token)throw new Error("Sesi belum tersimpan di server.");
    await syncDraft();
    if(token!==getSessionIdentity()||owner.ownerId!==studentRef.current)throw new Error("Akun telah berubah.");
    const count=session.mode==="BERWAKTU"?violationCount(owner,Math.max(session.totalPelanggaran??0,totalPelanggaran)):0;
    const remote=await timedCbtApi.finish(owner.syncId,isViolationAutoSubmit||count>=3,count);
    if(owner.ownerId!==studentRef.current||token!==getSessionIdentity())throw new Error("Akun telah berubah.");
    const finished=fromTimedServer(remote,owner.ownerId);
    setCurrentSession(finished);
    notifyBimbinganChanged();
    return finished;
  };

  const restartSession = async (): Promise<SesiLatihan> => {
    if (!currentSession) throw new Error("Tidak ada sesi untuk diulang");
    if(currentSession.ujianPrivatId)throw new Error("Ujian privat hanya dapat dikerjakan sekali.");
    if (currentSession.mode === "BERWAKTU") {
      return startTimedSession(currentSession.daftarSoal.length, currentSession.tingkat, currentSession);
    }
    return startSession(
      currentSession.mode,
      currentSession.daftarSoal.length,
      currentSession.tingkat,
      currentSession.daftarSoal,
      currentSession.mapel,
      currentSession.subjek
    );
  };

  const startRemedialSession: QuizContextType["startRemedialSession"] = async (tingkat="SMP",customTopik,customMapel) => {
    const token=getSessionIdentity();
    if(!siswaId||!token)throw new Error("Masuk sebagai siswa.");
    const rows=await timedCbtApi.weaknesses();
    const assertOwner=()=>{if(studentRef.current!==siswaId||token!==getSessionIdentity())throw new Error("Akun telah berubah.");};
    assertOwner();
    const normalize=(value:string)=>value.normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/\s+/g,' ');
    const topic=normalize(customTopik??"");
    const subject=normalize(customMapel??"");
    const matches=rows.filter(r=>r.soal.tingkat===tingkat&&(!subject||normalize(r.mapel)===subject)&&(!topic||normalize(r.soal.topik)===topic||(!subject&&normalize(r.mapel)===topic)));
    if(!matches.length) {
      // Report accuracy is cumulative. If the last missed item has been corrected,
      // reinforce the same topic with the student's current-grade verified dataset.
      const kelas=user&&user.role!=="guru"?user.grade:"";
      if(customMapel&&customTopik&&kelas) {
        const refs=await getRemoteTopicQuestionsAsync(tingkat,customMapel,kelas,customTopik);
        assertOwner();
        if(refs.length) {
          const questions:SoalQuiz[]=refs.map((q,i)=>({
            id:i+1,tingkat,kelas,mapel:q.mataPelajaran,bagianMateriId:900,topik:q.topikUtama,
            pertanyaan:q.pertanyaan,opsi:q.opsi.map(o=>({label:o.label,teks:o.teks})),
            kunciJawabanIndex:q.opsi.findIndex(o=>o.isBenar),pembahasan:q.pembahasan,kesulitan:q.tingkatKesulitan,
          }));
          return startSession("FOKUS_KELEMAHAN",questions.length,tingkat,questions,customMapel,`Remedial ${customTopik}`);
        }
      }
      throw new Error("Belum ada soal remedial atau soal dataset terverifikasi yang cocok untuk topik ini.");
    }
    const mapel=matches[0].mapel;
    const questions=matches.filter(r=>normalize(r.mapel)===normalize(mapel)).map((r,i)=>({...r.soal,id:i+1,mapel,insightKelemahan:"Target remedial: soal yang sebelumnya belum dikuasai."}));
    return startSession("FOKUS_KELEMAHAN",questions.length,tingkat,questions,mapel,`Remedial ${customTopik||mapel}`);
  };

  const clearSession=()=>{
    setCurrentSession(null);
  };

  return (
    <QuizContext.Provider
      value={{
        currentSession,
        isRestoringSession,
        restoreError,
        draftError,
        syncDraft,
        startPrivateExam,
        startTimedSession,
        startSession,
        startRemedialSession,
        startGuruSession,
        answerQuestion,
        toggleRaguRagu,
        decrementTimer,
        finishSession,
        syncViolations,
        restartSession,
        clearSession,
      }}
    >
      {children}
    </QuizContext.Provider>
  );
};

export const useQuiz = () => {
  const context = useContext(QuizContext);
  if (!context) {
    throw new Error("useQuiz harus digunakan di dalam QuizProvider");
  }
  return context;
};
