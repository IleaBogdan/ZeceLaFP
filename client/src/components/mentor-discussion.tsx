"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type HistoryTurn = { question: string; answer: string; feedback: string };
type DiscussionRequest = {
  action: "question" | "answer";
  history: HistoryTurn[];
  question?: string;
  answer?: string;
};
type Feedback = { assessment: "correct" | "partial" | "incorrect"; text: string };

export function MentorDiscussion({ code, homework }: { code: string; homework: string }) {
  const router = useRouter();
  const [solution] = useState(() => ({ code, homework }));
  const [history, setHistory] = useState<HistoryTurn[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [submittedAnswer, setSubmittedAnswer] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const request = useRef<AbortController | null>(null);
  const lastRequest = useRef<DiscussionRequest | null>(null);

  const send = useCallback(async (payload: DiscussionRequest) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    lastRequest.current = payload;
    setBusy(true);
    setError("");
    if (payload.action === "question") {
      setQuestion("");
      setAnswer("");
      setFeedback(null);
    }
    try {
      const response = await fetch("/api/mentor/discuss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, ...solution }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(50_000)]),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        router.replace("/?auth=login&next=/workspace");
        return;
      }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The mentor could not respond. Please retry.");
      if (payload.action === "question") {
        if (data.assessment !== "question" || typeof data.question !== "string" || !data.question.trim() || data.question.length > 320) {
          throw new Error("The mentor returned an invalid question. Please retry.");
        }
        setQuestion(data.question);
      } else {
        if (!["correct", "partial", "incorrect"].includes(data.assessment) || typeof data.feedback !== "string" || !data.feedback.trim() || data.feedback.length > 500) {
          throw new Error("The mentor returned invalid feedback. Please retry.");
        }
        setSubmittedAnswer(payload.answer ?? "");
        setFeedback({ assessment: data.assessment, text: data.feedback });
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error && reason.name !== "TimeoutError"
        ? reason.message : "The mentor took too long to respond. Please retry.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [solution, router]);

  useEffect(() => {
    void send({ action: "question", history: [] });
    return () => { request.current?.abort(); request.current = null; };
  }, [send]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answer.trim() || !question || busy) return;
    void send({ action: "answer", question, answer: answer.trim(), history });
  }

  function nextQuestion() {
    if (!feedback || feedback.assessment !== "correct" || busy) return;
    const completed = [...history, { question, answer: submittedAnswer, feedback: feedback.text }];
    if (completed.length === 3) { setDone(true); return; }
    setHistory(completed);
    void send({ action: "question", history: completed });
  }

  if (done) return <div className="mentor-discussion" role="status">
    <p>You’ve explained your solution and the choices behind it. Nice work!</p>
  </div>;

  return <div className="mentor-discussion">
    <small className="mentor-question-number">Let’s talk about your code · {history.length + 1}/3</small>
    <div role="status" aria-live="polite" aria-atomic="true">
      {question && <p id="mentor-question">{question}</p>}
      {busy && <p className="mentor-discussion-status">{question ? "Reading your explanation…" : "Preparing a question about your solution…"}</p>}
    </div>
    {question && <form onSubmit={submit}>
      <label className="mentor-answer-label" htmlFor="mentor-answer">Your explanation</label>
      <textarea id="mentor-answer" aria-describedby="mentor-question" rows={3} maxLength={2000}
        placeholder="Explain it in your own words…" value={answer}
        disabled={busy || feedback?.assessment === "correct"}
        onChange={(event) => setAnswer(event.target.value)} />
      {feedback && <div className={`mentor-answer-feedback ${feedback.assessment === "correct" ? "is-correct" : "needs-work"}`} role="status">
        <strong>{feedback.assessment === "correct" ? "That’s right" : feedback.assessment === "partial" ? "Almost there" : "Think it through"}</strong>
        <p>{feedback.text}</p>
      </div>}
      {feedback?.assessment === "correct"
        ? <button className="button mentor-hint" type="button" onClick={nextQuestion} disabled={busy}>{history.length === 2 ? "Finish" : "Next question"}</button>
        : <button className="button mentor-hint" type="submit" disabled={busy || !answer.trim()}>{busy ? "Checking…" : feedback ? "Try again" : "Answer"}</button>}
    </form>}
    {error && <div className="mentor-discussion-error" role="alert"><p>{error}</p>
      <button className="text-button" disabled={busy} onClick={() => { if (lastRequest.current) void send(lastRequest.current); }}>Retry</button>
    </div>}
  </div>;
}
