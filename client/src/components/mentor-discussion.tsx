"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { jsonRequest, labRequest, type LabRun } from "@/lib/labs";
import { AnswerHistory } from "./lab-history";

type DiscussionRequest = { action: "question" | "answer"; question_id?: string; answer?: string; attempt_id?: string };

export function MentorDiscussion({ labId, revision, initialRun, onRunChange, onShowReview }: {
  labId: string; revision: number; initialRun?: LabRun; onRunChange: (run: LabRun) => void;
  onShowReview: (run: LabRun) => void;
}) {
  const [run, setRun] = useState<LabRun | null>(initialRun ?? null);
  const [answer, setAnswer] = useState(initialRun?.turns.at(-1)?.attempts.at(-1)?.answer ?? "");
  const [busy, setBusy] = useState(!initialRun?.turns.length);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const lastRequest = useRef<DiscussionRequest | null>(null);
  const onChange = useRef(onRunChange);
  const initial = useRef(initialRun);
  useEffect(() => { onChange.current = onRunChange; }, [onRunChange]);

  const send = useCallback(async (payload: DiscussionRequest) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    lastRequest.current = payload;
    setBusy(true);
    setError("");
    try {
      const data = await labRequest<{ run: LabRun }>("mentor/discuss", {
        ...jsonRequest("POST", { ...payload, lab_id: labId, revision }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(50_000)]),
      });
      if (controller.signal.aborted) return;
      setRun(data.run);
      onChange.current(data.run);
      if (payload.action === "question") setAnswer(data.run.turns.at(-1)?.attempts.at(-1)?.answer ?? "");
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error && reason.name !== "TimeoutError"
        ? reason.message : "The mentor took too long to respond. Retry to recover your saved answer.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [labId, revision]);

  useEffect(() => {
    if (!initial.current?.turns.length) void send({ action: "question" });
    return () => { request.current?.abort(); request.current = null; };
  }, [send]);

  const current = run?.turns.at(-1);
  const feedback = current?.attempts.at(-1);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim() || !current || busy) return;
    void send({ action: "answer", question_id: current.id, answer: answer.trim(), attempt_id: crypto.randomUUID() });
  }

  if (run?.completed_at) return <div className="mentor-discussion">
    <p role="status">Lab completed. Your answers and feedback are saved.</p>
    <button className="button mentor-hint" onClick={() => onShowReview(run)}>View lab review ↗</button>
    <AnswerHistory run={run} />
  </div>;

  return <div className="mentor-discussion">
    <small className="mentor-question-number">Let’s talk about your code · {run?.turns.length || 1}/3</small>
    <div role="status" aria-live="polite" aria-atomic="true">
      {current && <p id="mentor-question">{current.question}</p>}
      {busy && <p className="mentor-discussion-status">{lastRequest.current?.action === "answer" ? "Reading your explanation…" : "Preparing a question about your solution…"}</p>}
    </div>
    {current && <form onSubmit={submit}>
      <label className="mentor-answer-label" htmlFor="mentor-answer">Your explanation</label>
      <textarea id="mentor-answer" aria-describedby="mentor-question" rows={3} maxLength={2000}
        placeholder="Explain it in your own words…" value={answer}
        disabled={busy || feedback?.assessment === "correct"}
        onChange={(event) => setAnswer(event.target.value)} />
      {feedback && <div className={`mentor-answer-feedback ${feedback.assessment === "correct" ? "is-correct" : "needs-work"}`} role="status">
        <strong>{feedback.assessment === "correct" ? "That’s right" : feedback.assessment === "partial" ? "Almost there" : "Think it through"}</strong>
        <p>{feedback.feedback}</p>
      </div>}
      {feedback?.assessment === "correct"
        ? <button className="button mentor-hint" type="button" onClick={() => void send({ action: "question" })} disabled={busy}>Next question</button>
        : <button className="button mentor-hint" type="submit" disabled={busy || !answer.trim()}>{busy ? "Checking…" : feedback ? "Try again" : "Answer"}</button>}
    </form>}
    {error && <div className="mentor-discussion-error" role="alert"><p>{error}</p>
      <button className="text-button" disabled={busy} onClick={() => { if (lastRequest.current) void send(lastRequest.current); }}>Retry</button>
    </div>}
  </div>;
}
