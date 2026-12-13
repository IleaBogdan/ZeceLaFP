"use client";

import type { LabRun } from "@/lib/labs";

export function AnswerHistory({ run }: { run: LabRun }) {
  return <div className="lab-answers">
    {run.turns.map((turn, index) => <details key={turn.id} open={Boolean(run.completed_at)}>
      <summary>Question {index + 1}: {turn.question}</summary>
      {turn.attempts.length === 0 ? <p>Not answered yet.</p> : turn.attempts.map((attempt, number) => <div className="saved-answer" key={attempt.id}>
        <small>Answer {number + 1} · {attempt.assessment === "correct" ? "Correct" : attempt.assessment === "partial" ? "Partially correct" : "Needs work"}</small>
        <p className="answer-text">{attempt.answer}</p>
        <p className="answer-feedback">{attempt.feedback}</p>
      </div>)}
    </details>)}
  </div>;
}

export function LabHistory({ runs, onReview }: { runs: LabRun[]; onReview: (run: LabRun) => void }) {
  if (!runs.length) return <p className="material-empty">Your questions, answers and feedback will appear here after the mentor approves a solution.</p>;
  return <div className="lab-history">{runs.map((run) => <section key={run.id}>
    <h3>{run.completed_at ? "Completed discussion" : "Discussion in progress"}</h3>
    <small>{new Date(run.created_at).toLocaleString()} · Revision {run.revision}</small>
    {run.completed_at && <button className="button lab-review-open" onClick={() => onReview(run)}>View lab review ↗</button>}
    <AnswerHistory run={run} />
    <details><summary>Saved solution</summary><pre className="document-text">{run.code}</pre></details>
    <a className="text-button" href={`/api/labs/${run.lab_id}/runs/${run.id}/file`} download>Download {run.homework.name}</a>
  </section>)}</div>;
}
