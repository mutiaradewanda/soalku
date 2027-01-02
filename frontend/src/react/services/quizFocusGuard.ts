const FOCUS_SETTLE_MS = 250;
const DUPLICATE_EVENT_MS = 2000;
const NAVIGATION_RECOVERY_MS = 1000;

const FULLSCREEN_REASON = "Menekan tombol ESC atau keluar dari mode layar penuh saat ujian berlangsung.";
const HIDDEN_REASON = "Terdeteksi berpindah tab browser lain atau meminimalkan jendela ujian.";
const BLUR_REASON = "Terdeteksi kehilangan fokus jendela (membuka aplikasi lain atau Alt+Tab).";

type FocusWindow = Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout" | "matchMedia">;
type FocusDocument = Pick<Document, "addEventListener" | "removeEventListener" | "hidden" | "fullscreenElement">;

const CAPTURE = { capture: true } as const;

/** Observe one active timed attempt. Ignore document unload, not actual tab/app departures. */
export function observeQuizFocus(
  browser: FocusWindow,
  document: FocusDocument,
  onViolation: (reason: string) => void,
  onFullscreen: (active: boolean) => void,
  now: () => number = Date.now,
  isActive: () => boolean = () => true,
): () => void {
  let disposed = false;
  let lastViolationAt = -Infinity;
  let wasFullscreen = Boolean(document.fullscreenElement);
  let unloading = false;
  let pageHiddenByNavigation = false;
  let pendingReason: string | undefined;
  let pendingTimer: number | undefined;
  let recoveryTimer: number | undefined;

  function clearPending() {
    if (pendingTimer !== undefined) browser.clearTimeout(pendingTimer);
    pendingTimer = undefined;
    pendingReason = undefined;
  }

  function record(reason: string) {
    if (disposed || unloading || pageHiddenByNavigation || !isActive()) return;
    const time = now();
    // A single departure can emit blur + visibilitychange + fullscreenchange.
    if (time - lastViolationAt < DUPLICATE_EVENT_MS) return;
    lastViolationAt = time;
    onViolation(reason);
  }

  function flushPending() {
    const reason = pendingReason;
    clearPending();
    if (reason) record(reason);
  }

  function deferFocusLoss(reason: string) {
    if (disposed || unloading || pageHiddenByNavigation || pendingTimer !== undefined || !isActive()) return;
    pendingReason = reason;
    // Browser chrome/reload dialogs may blur the document just before beforeunload.
    pendingTimer = browser.setTimeout(flushPending, FOCUS_SETTLE_MS);
  }

  function clearRecovery() {
    if (recoveryTimer !== undefined) browser.clearTimeout(recoveryTimer);
    recoveryTimer = undefined;
  }

  function resumeDocument() {
    if (pageHiddenByNavigation) return;
    unloading = false;
    clearRecovery();
  }

  function beforeUnload() {
    if (disposed) return;
    unloading = true;
    clearPending();
    clearRecovery();
    // A canceled leave/reload dialog must not disable detection for the rest of the attempt.
    // A committed navigation also fires pagehide, which keeps the guard inactive.
    recoveryTimer = browser.setTimeout(resumeDocument, NAVIGATION_RECOVERY_MS);
  }

  function pageHide() {
    if (disposed) return;
    pageHiddenByNavigation = true;
    unloading = true;
    clearPending();
    clearRecovery();
  }

  function pageShow() {
    if (disposed) return;
    pageHiddenByNavigation = false;
    resumeDocument();
    wasFullscreen = Boolean(document.fullscreenElement);
    onFullscreen(wasFullscreen);
  }

  function returnedToPage() {
    if (disposed) return;
    // Count even short genuine blur/focus cycles rather than dropping a pending warning.
    if (!unloading && !pageHiddenByNavigation) flushPending();
    if (!document.hidden) resumeDocument();
  }

  function visibilityChange() {
    if (disposed) return;
    if (document.hidden) {
      if (unloading || pageHiddenByNavigation) return;
      clearPending();
      // Genuine tab switches are recorded immediately, before background throttling.
      record(HIDDEN_REASON);
    } else returnedToPage();
  }

  function blur() {
    if (disposed) return;
    if (browser.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches) deferFocusLoss(BLUR_REASON);
  }

  function fullscreenChange() {
    if (disposed) return;
    const active = Boolean(document.fullscreenElement);
    onFullscreen(active);
    if (!active && wasFullscreen) deferFocusLoss(FULLSCREEN_REASON);
    wasFullscreen = active;
  }

  function keyDown(event: KeyboardEvent) {
    if (disposed || event.key !== "Escape" || unloading || pageHiddenByNavigation || !isActive()) return;
    event.preventDefault();
    clearPending();
    record(FULLSCREEN_REASON);
  }

  // Capture the lifecycle event before the separate leave-page confirmation handler.
  browser.addEventListener("beforeunload", beforeUnload, CAPTURE);
  browser.addEventListener("pagehide", pageHide);
  browser.addEventListener("pageshow", pageShow);
  browser.addEventListener("focus", returnedToPage);
  browser.addEventListener("blur", blur);
  browser.addEventListener("keydown", keyDown, CAPTURE);
  document.addEventListener("visibilitychange", visibilityChange);
  document.addEventListener("fullscreenchange", fullscreenChange);

  return () => {
    disposed = true;
    clearPending();
    clearRecovery();
    browser.removeEventListener("beforeunload", beforeUnload, CAPTURE);
    browser.removeEventListener("pagehide", pageHide);
    browser.removeEventListener("pageshow", pageShow);
    browser.removeEventListener("focus", returnedToPage);
    browser.removeEventListener("blur", blur);
    browser.removeEventListener("keydown", keyDown, CAPTURE);
    document.removeEventListener("visibilitychange", visibilityChange);
    document.removeEventListener("fullscreenchange", fullscreenChange);
  };
}
