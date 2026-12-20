import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Download, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  prompt(): Promise<void>;
}

type PlatformGuide = "ios" | "mac" | "android";

const guides: Record<PlatformGuide, { title: string; steps: string[] }> = {
  ios: {
    title: "Pasang di iPhone atau iPad",
    steps: [
      "Buka SoalKu di Safari dan ketuk Bagikan.",
      "Pilih Tambahkan ke Layar Utama.",
      "Aktifkan Buka sebagai App Web jika tersedia, lalu ketuk Tambah.",
    ],
  },
  mac: {
    title: "Pasang di Safari Mac",
    steps: ["Buka menu File atau Bagikan.", "Pilih Tambahkan ke Dock jika tersedia."],
  },
  android: {
    title: "Pasang di Android",
    steps: ["Buka menu browser.", "Pilih Instal aplikasi atau Tambahkan ke layar utama jika tersedia."],
  },
};

const dismissalKey = "soalku_pwa_dismissed_until";

export const PwaInstallPrompt: React.FC = () => {
  const { pathname } = useLocation();
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guide, setGuide] = useState<PlatformGuide | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!window.isSecureContext) return;
    const browser = navigator as Navigator & { standalone?: boolean };
    const installed = window.matchMedia("(display-mode: standalone)").matches || browser.standalone === true;
    setStandalone(installed);
    if (installed) return;

    try {
      setDismissed(Date.now() < Number(localStorage.getItem(dismissalKey)));
    } catch {
      // The prompt remains usable when persistent storage is unavailable.
    }

    const agent = browser.userAgent;
    const iPadDesktopAgent = /Macintosh/i.test(agent) && browser.maxTouchPoints > 1;
    if (/iPhone|iPad|iPod/i.test(agent) || iPadDesktopAgent) {
      setGuide("ios");
    } else if (/Android/i.test(agent)) {
      setGuide("android");
    } else if (/Macintosh/i.test(agent) && /Safari/i.test(agent) && !/Chrome|Chromium|Edg|OPR|Firefox/i.test(agent)) {
      setGuide("mac");
    }

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPrompt(null);
      setStandalone(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    setShowGuide(false);
  }, [pathname]);

  const install = async () => {
    if (!prompt) {
      if (guide) setShowGuide(true);
      return;
    }
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setStandalone(true);
    } catch {
      if (guide) setShowGuide(true);
    } finally {
      setPrompt(null);
    }
  };

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(dismissalKey, String(Date.now() + 86400000));
    } catch {
      // A temporary dismissal still works.
    }
  };

  if (pathname !== "/" || standalone || dismissed || (!prompt && !guide)) return null;
  const platform = guide ? guides[guide] : null;

  return (
    <>
      <aside aria-label="Instalasi SoalKu" className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-6 sm:max-w-sm z-40">
        <div className="space-y-3 rounded-3xl bg-white border border-[#B8CFB3] p-4 shadow-2xl text-slate-800">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold text-sm text-slate-900">Pasang SoalKu</h2>
            <button type="button" aria-label="Tutup panduan instalasi" onClick={dismiss} className="p-2 text-slate-500">
              <X className="size-4" />
            </button>
          </div>
          <p className="text-xs text-slate-600">Buka SoalKu langsung dari layar utama atau desktop.</p>
          <div className="flex gap-2">
            <button type="button" onClick={dismiss} className="flex-1 rounded-xl border border-[#B8CFB3] px-3 py-2 text-xs font-semibold">Nanti Saja</button>
            <button type="button" onClick={() => void install()} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#60795e] px-3 py-2 text-xs font-bold text-white">
              <Download className="size-4" />
              {prompt ? "Pasang sekarang" : "Cara pasang"}
            </button>
          </div>
        </div>
      </aside>

      {showGuide && platform && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="pwa-install-title" className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 id="pwa-install-title" className="font-bold text-slate-900">{platform.title}</h2>
            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              {platform.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <button type="button" onClick={() => setShowGuide(false)} className="mt-5 w-full rounded-xl bg-[#60795e] px-4 py-2.5 text-sm font-bold text-white">
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default PwaInstallPrompt;
