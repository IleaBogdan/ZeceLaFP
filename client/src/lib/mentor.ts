export type MentorReview = {
  status: "good" | "hint" | "error";
  complete: boolean;
  message: string;
  hint: string;
  lines: number[];
};

export type Snapshot = { homework: string; code: string; revision: number; lab_id?: string; lab_revision?: number };
export type MentorState = {
  phase: "idle" | "waiting" | "reviewing" | "paused" | "error" | "complete";
  seconds: number;
  error: string;
  review: (MentorReview & { revision: number; receivedAt: number }) | null;
};

export const initialMentorState: MentorState = {
  phase: "idle", seconds: 10, error: "", review: null,
};

export function parseReview(value: unknown, lineCount: number): MentorReview {
  const data = value as Partial<MentorReview> | null;
  if (!data || !["good", "hint", "error"].includes(data.status ?? "") ||
      typeof data.message !== "string" || !data.message || data.message.length > 180 ||
      typeof data.hint !== "string" || data.hint.length > 320 ||
      (data.status !== "good" && !data.hint) || !Array.isArray(data.lines) ||
      data.lines.some((line) => !Number.isInteger(line) || line < 1 || line > lineCount)) {
    throw new Error("The mentor returned an invalid review. Retrying shortly.");
  }
  return { status: data.status as MentorReview["status"], message: data.message,
    complete: data.complete === true && data.status === "good" && data.lines.length === 0,
    hint: data.hint, lines: data.status === "error" ? [...new Set(data.lines)].slice(0, 3) : [] };
}

// Scheduling is independent of React renders: typing does not postpone every review.
// Only one request runs at a time; responses belong to an exact code/material revision.
export function createMentorLoop(options: {
  onChange: (state: MentorState) => void;
  onUnauthorized: () => void;
  isVisible?: () => boolean;
  fetcher?: typeof fetch;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const fetcher = options.fetcher ?? fetch;
  let state: MentorState = { ...initialMentorState };
  let snapshot: Snapshot = { homework: "", code: "", revision: 0 };
  let seconds = 10;
  let deadline = now() + seconds * 1000;
  let blockedUntil = 0;
  let lastReviewed = -1;
  let paused = false;
  let stopped = false;
  let active: AbortController | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const ready = () => Boolean(snapshot.homework.trim() && snapshot.code.trim());
  const complete = () => state.review?.complete === true && state.review.revision === snapshot.revision;
  function startTimer() {
    if (!stopped && timer === null) timer = setInterval(() => { void tick(); }, 1000);
  }
  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }
  function emit(patch: Partial<MentorState>) {
    if (stopped) return;
    state = { ...state, ...patch };
    options.onChange(state);
  }

  async function tick() {
    if (stopped) return;
    if (complete()) { stopTimer(); return; }
    if (paused || options.isVisible?.() === false) {
      deadline = now() + seconds * 1000;
      emit({ phase: "paused", seconds });
      return;
    }
    if (!ready()) { emit({ phase: "idle", seconds }); return; }
    if (active) { emit({ phase: "reviewing" }); return; }
    const remaining = Math.max(0, Math.ceil((Math.max(deadline, blockedUntil) - now()) / 1000));
    emit({ seconds: remaining, phase: state.error ? "error" : "waiting" });
    if (remaining > 0) return;
    deadline = now() + seconds * 1000;
    // Reuse a review for unchanged code, instead of paying for duplicate AI calls.
    if (lastReviewed === snapshot.revision) { emit({ seconds }); return; }
    const sent = { ...snapshot };
    const controller = new AbortController();
    active = controller;
    emit({ phase: "reviewing", error: "" });
    try {
      const response = await fetcher("/api/mentor/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(50_000)]),
      });
      if (stopped || controller.signal.aborted) return;
      if (response.status === 401) { paused = true; options.onUnauthorized(); return; }
      const data = await response.json();
      if (snapshot.revision !== sent.revision || paused || options.isVisible?.() === false) return;
      if (!response.ok) {
        const retry = Number(response.headers.get("Retry-After"));
        blockedUntil = now() + Math.max(5, Math.min(300, retry || (response.status === 409 ? seconds : 60))) * 1000;
        emit({ error: typeof data.error === "string" ? data.error : "The mentor is unavailable. Retrying shortly." });
        return;
      }
      if (data.revision !== sent.revision) throw new Error("The review did not match your code. Retrying shortly.");
      const review = parseReview(data.review, sent.code.split("\n").length);
      lastReviewed = sent.revision;
      emit({ review: { ...review, revision: sent.revision, receivedAt: now() }, error: "" });
      if (review.complete) stopTimer();
    } catch (error) {
      if (!stopped && !controller.signal.aborted && snapshot.revision === sent.revision) {
        blockedUntil = Math.max(blockedUntil, now() + 60_000);
        if (snapshot.revision === sent.revision) emit({ error: error instanceof Error && error.name !== "TimeoutError"
          ? error.message : "The mentor timed out. Retrying shortly." });
      }
    } finally {
      active = null;
      deadline = Math.max(deadline, now() + 1000);
      if (!stopped) emit({ phase: complete() ? "complete" : paused ? "paused" : state.error ? "error" : "waiting",
        ...(complete() ? { seconds: 0 } : {}) });
    }
  }
  startTimer();
  return {
    update(next: Snapshot, restored?: MentorReview | null) {
      if (next.code === snapshot.code && next.homework === snapshot.homework && next.lab_id === snapshot.lab_id && next.lab_revision === snapshot.lab_revision) return;
      const reset = complete() || next.homework !== snapshot.homework || !ready();
      snapshot = { ...next };
      if (reset) deadline = now() + seconds * 1000;
      emit({ review: null, error: "", seconds: reset ? seconds : state.seconds,
        phase: active ? "reviewing" : paused ? "paused" : ready() ? "waiting" : "idle" });
      if (restored) {
        lastReviewed = next.revision;
        emit({ review: { ...restored, revision: next.revision, receivedAt: now() },
          ...(restored.complete ? { phase: "complete", seconds: 0 } : {}) });
      }
      if (complete()) stopTimer(); else startTimer();
    },
    setSeconds(value: number) {
      seconds = Math.max(5, Math.min(60, Math.round(value) || 10));
      deadline = now() + seconds * 1000;
      emit({ seconds: complete() ? 0 : seconds });
    },
    setPaused(value: boolean) {
      paused = value;
      deadline = now() + seconds * 1000;
      if (paused) active?.abort();
      emit({ phase: complete() ? "complete" : paused ? "paused" : ready() ? "waiting" : "idle", seconds: complete() ? 0 : seconds });
    },
    stop() { stopped = true; stopTimer(); active?.abort(); },
  };
}
