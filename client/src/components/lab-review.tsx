"use client";

import { useEffect, useRef, useState } from "react";
import { labRequest, type LabRun, type LabReviewReport, type ReviewSnapshot } from "@/lib/labs";
import { AnswerHistory } from "./lab-history";

function CodeSnapshot({ code, lines = [], label }: { code: string; lines?: number[]; label: string }) {
  return <section className="review-code-pane" aria-label={label}>
    <h3>{label}</h3>
    <pre tabIndex={0}>{code.split("\n").map((line, index) => <span key={index}
      className={`review-code-line${lines.includes(index + 1) ? " is-mistake" : ""}`}>
      <span className="review-line-number" aria-hidden="true">{index + 1}</span>
      <code>{line || " "}</code>
    </span>)}</pre>
  </section>;
}

export function LabReview({ run, title, onClose }: { run: LabRun; title: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useRef(new Map<string, ReviewSnapshot>());
  const [report, setReport] = useState<LabReviewReport | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [compare, setCompare] = useState(false);
  const [snapshot, setSnapshot] = useState<ReviewSnapshot | null>(null);
  const [snapshotError, setSnapshotError] = useState("");
  const [snapshotReload, setSnapshotReload] = useState(0);
  const endpoint = `labs/${run.lab_id}/runs/${run.id}/review`;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    const load = async () => {
      try {
        const data = await labRequest<LabReviewReport>(endpoint, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]) });
        if (controller.signal.aborted) return;
        setReport(data);
        setSelectedId(data.events.find(event => event.status === "error")?.id ?? data.events[0]?.id ?? null);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load your lab review.");
      }
    };
    void load();
    return () => controller.abort();
  }, [endpoint, reload]);

  useEffect(() => {
    setSnapshotError("");
    if (!selectedId) { setSnapshot(null); return; }
    const cached = cache.current.get(selectedId);
    if (cached) { setSnapshot(cached); return; }
    const controller = new AbortController();
    setSnapshot(null);
    const load = async () => {
      try {
        const data = await labRequest<{ event: ReviewSnapshot }>(`${endpoint}/${selectedId}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
        });
        if (controller.signal.aborted) return;
        cache.current.set(selectedId, data.event);
        setSnapshot(data.event);
      } catch (reason) {
        if (!controller.signal.aborted) setSnapshotError(reason instanceof Error ? reason.message : "Unable to load this code snapshot.");
      }
    };
    void load();
    return () => controller.abort();
  }, [endpoint, selectedId, snapshotReload]);

  const selected = report?.events.find(event => event.id === selectedId);
  const visibleEvents = report?.events.filter(event => !mistakesOnly || event.status === "error") ?? [];
  const position = visibleEvents.findIndex(event => event.id === selectedId);
  const categories = report?.categories ?? [];
  const focus = categories.filter(category => report?.most_frequent.includes(category.id));
  const highestCount = Math.max(1, ...categories.map(category => category.count));
  const checkNumber = selected && report ? report.events.indexOf(selected) + 1 : 0;
  const categoryLabel = categories.find(category => category.id === selected?.category)?.label;

  function filterMistakes(value: boolean) {
    setMistakesOnly(value);
    const events = report?.events.filter(event => !value || event.status === "error") ?? [];
    if (!events.some(event => event.id === selectedId)) setSelectedId(events[0]?.id ?? null);
  }

  return <dialog ref={dialog} className="lab-review-dialog" aria-labelledby="lab-review-title" onClose={onClose}>
    <header className="lab-review-heading">
      <div><small>COMPLETED LAB</small><h2 id="lab-review-title">Lab review</h2><p>{title}</p></div>
      <button className="button" autoFocus onClick={onClose} aria-label="Close lab review">Close ×</button>
    </header>
    <div className="lab-review-body">
      {error ? <div role="alert" className="form-error"><p>{error}</p><button className="button" onClick={() => setReload(value => value + 1)}>Retry</button></div>
        : !report ? <p role="status">Loading your learning journey…</p> : <>
        <div className="review-stats">
          <div><small>Reviews with an issue</small><strong>{report.summary.recorded_checks ? report.summary.flagged_checks : "—"}</strong><span>across {report.summary.recorded_checks} recorded checks</span></div>
          <div><small>Most often flagged</small><strong className="review-focus-label">{focus.length ? focus.map(category => category.label).join(" / ") : report.summary.recorded_checks ? "None flagged" : "No history yet"}</strong><span>{focus.length ? "A useful focus for your next lab" : "Based on recorded mentor observations"}</span></div>
          <div><small>Questions answered first try</small><strong>{report.summary.first_try_answers}/{report.summary.questions}</strong><span>{report.summary.answer_attempts} answer attempts in total</span></div>
        </div>
        {report.summary.recorded_checks === 0 ? <p className="review-notice">No review history is available for this completion. Your final code and answers are saved, but earlier mistakes cannot be reconstructed.</p>
          : <section className="review-breakdown" aria-labelledby="review-breakdown-title">
            <h3 id="review-breakdown-title">Where you got stuck</h3>
            <div className="review-category-chart">{categories.map(category => <div className="review-category" key={category.id}>
              <span>{category.label}</span><div className="review-bar-track" aria-hidden="true"><div className={`review-bar review-category-${category.id}`} style={{ width: `${100 * category.count / highestCount}%` }} /></div>
              <strong aria-label={`${category.count} flagged checks`}>{category.count}</strong>
            </div>)}</div>
            <p className="review-count-note">Counts show flagged code versions, not unique bugs. One unresolved issue can appear in more than one check. Guidance on unfinished code is not counted as a mistake.</p>
          </section>}
        {!!report.events.length && <section className="review-replay" aria-labelledby="review-replay-title">
          <header className="review-section-heading"><h3 id="review-replay-title">Replay your progress</h3>
            <label><input type="checkbox" checked={mistakesOnly} onChange={event => filterMistakes(event.target.checked)} /> Mistakes only</label></header>
          <div className="review-replay-grid">
            <nav className="review-timeline" aria-label="Recorded mentor checks">
              {visibleEvents.length === 0 && <p>No mistakes were flagged in the recorded checks.</p>}
              {visibleEvents.map(event => <button key={event.id} type="button" aria-current={event.id === selectedId ? "step" : undefined}
                className={`review-timeline-item is-${event.status}`} onClick={() => setSelectedId(event.id)}>
                <span className="review-event-dot" aria-hidden="true" />
                <span><strong>{event.complete ? "Solution complete" : event.status === "error" ? categories.find(category => category.id === event.category)?.label ?? "Issue spotted" : event.status === "good" ? "Good progress" : "Guidance"}</strong>
                  <small>Revision {event.revision} · {new Date(event.created_at).toLocaleTimeString()}</small>
                  <span>{event.message}</span></span>
              </button>)}
            </nav>
            <div className="review-selected-step">
              {selected ? <>
                <div className="review-step-navigation"><button className="button" disabled={position <= 0} onClick={() => setSelectedId(visibleEvents[position - 1].id)}>← Previous</button>
                  <span>Check {checkNumber} of {report.events.length}</span>
                  <button className="button" disabled={position < 0 || position >= visibleEvents.length - 1} onClick={() => setSelectedId(visibleEvents[position + 1].id)}>Next →</button></div>
                <div className={`review-observation is-${selected.status}`}>
                  <small>{selected.status === "error" ? categoryLabel : selected.complete ? "Completed solution" : "Mentor observation"} · noticed {new Date(selected.created_at).toLocaleString()}</small>
                  <h4>{selected.message}</h4>{selected.hint && <p>{selected.hint}</p>}
                  {!!selected.lines.length && <small>Highlighted lines: {selected.lines.join(", ")}</small>}
                </div>
                <label className="review-compare-toggle"><input type="checkbox" checked={compare} onChange={event => setCompare(event.target.checked)} /> Compare with the completed solution</label>
                <div className={`review-code-comparison${compare ? " has-comparison" : ""}`}>
                  {snapshotError ? <div role="alert" className="form-error"><p>{snapshotError}</p><button className="button" onClick={() => setSnapshotReload(value => value + 1)}>Retry snapshot</button></div>
                    : snapshot?.id === selectedId ? <CodeSnapshot code={snapshot.code} lines={selected.lines} label={`Code at revision ${selected.revision}`} />
                      : <p role="status">Loading code snapshot…</p>}
                  {compare && <CodeSnapshot code={report.run.code} label="Completed solution" />}
                </div>
              </> : <p>Select a recorded check to see your code at that moment.</p>}
            </div>
          </div>
        </section>}
        {!!focus.length && <section className="review-practice"><h3>For your next lab</h3>{focus.map(category => <p key={category.id}><strong>{category.label}:</strong> {category.practice}</p>)}</section>}
        {!report.events.length && <CodeSnapshot code={report.run.code} label="Completed solution" />}
        <details className="review-question-history"><summary>Your questions, answers and feedback</summary><AnswerHistory run={report.run} /></details>
        <p className="review-count-note">This review covers the mentor checks recorded for this homework since your previous completion. It does not record every keystroke or every program execution.</p>
      </>}
    </div>
  </dialog>;
}
