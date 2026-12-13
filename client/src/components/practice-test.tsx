"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { jsonRequest, labRequest } from "@/lib/labs";
import type { PracticeTestData } from "@/lib/practice";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";

export function PracticeTest({ testId }: { testId: string }) {
  const router = useRouter();
  const [test, setTest] = useState<PracticeTestData | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const request = useRef<AbortController | null>(null);
  const endpoint = `practice-tests/${encodeURIComponent(testId)}`;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const load = async () => {
      try {
        const data = await labRequest<{ test: PracticeTestData }>(endpoint, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
        });
        if (!controller.signal.aborted) { setTest(data.test); setChoice(null); }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load your test.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [endpoint, reload]);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!test || choice === null || request.current || test.answered_count >= 3) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError("");
    try {
      const data = await labRequest<{ test: PracticeTestData }>(`${endpoint}/answers`, {
        ...jsonRequest("POST", { question_index: test.answered_count, choice }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
      });
      if (!controller.signal.aborted) { setTest(data.test); setChoice(null); }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Your answer could not be saved. Please retry.");
    } finally { if (!controller.signal.aborted) setSaving(false); request.current = null; }
  }

  async function openProblem() {
    if (request.current || !test?.problem) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setError("");
    try {
      const data = await labRequest<{ lab_id: string }>(`${endpoint}/problem`, {
        method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)]),
      });
      if (!controller.signal.aborted) router.push(`/workspace?lab=${data.lab_id}`);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "The programming problem could not be opened.");
    } finally { if (!controller.signal.aborted) setOpening(false); request.current = null; }
  }

  return <main className="labs-page">
    <header className="workspace-nav"><Link className="brand" href="/">ZeceLaFP</Link>
      <h1 className="workspace-title">Practice test</h1><div className="workspace-actions"><Link className="button" href="/workspace">My labs</Link><ThemeToggle /><LogoutButton /></div>
    </header>
    <div className="practice-content">
      {loading ? <p role="status">Loading your test…</p> : test && <>
        <header className="practice-heading"><span className="eyebrow-pill">BASED ON YOUR LABS</span><h2>{test.title}</h2><p>{test.focus}</p></header>
        <div className="practice-progress" aria-label={`${test.answered_count} of 3 quiz questions answered`}>
          <span className="is-active">1. Short quiz · {test.answered_count}/3</span><span className={test.problem ? "is-active" : ""}>2. Programming problem{test.problem ? " · Unlocked" : " · Locked"}</span>
        </div>
        <details className="practice-sources"><summary>Based on {test.sources.length} saved {test.sources.length === 1 ? "lab" : "labs"}</summary>
          <ul>{test.sources.map(source => <li key={source.id}>{source.title}</li>)}</ul>
        </details>
        <div className="practice-questions">{test.questions.map((question, index) => {
          const answered = Boolean(question.answer);
          const active = index === test.answered_count;
          return <section className={`practice-question${answered ? " is-answered" : ""}`} key={index} aria-labelledby={`practice-question-${index}`}>
            <div className="practice-question-heading"><small>QUESTION {index + 1} · {question.topic}</small>
              {answered && <span className={question.answer!.correct ? "quiz-correct" : "quiz-incorrect"}>{question.answer!.correct ? "Correct" : "Needs practice"}</span>}</div>
            {active || answered ? <>
              <h3 id={`practice-question-${index}`}>{question.question}</h3>
              <small className="practice-source">From {question.source_lab_title}</small>
              <form onSubmit={submit}>
                <fieldset disabled={!active || saving} aria-labelledby={`practice-question-${index}`}>
                  {question.choices.map((option, optionIndex) => <label key={optionIndex}
                    className={`practice-choice${answered && optionIndex === question.correct_index ? " is-correct" : answered && optionIndex === question.answer?.choice ? " is-incorrect" : ""}`}>
                    <input type="radio" name={`question-${index}`} value={optionIndex} checked={(answered ? question.answer?.choice : choice) === optionIndex}
                      onChange={() => setChoice(optionIndex)} />
                    <span><b>{String.fromCharCode(65 + optionIndex)}.</b> {option}</span>
                    {answered && optionIndex === question.correct_index && <small>Correct answer</small>}
                  </label>)}
                </fieldset>
                {active && <button className="button primary" disabled={saving || choice === null}>{saving ? "Saving answer…" : "Submit answer"}</button>}
              </form>
              {answered && <p className="practice-feedback">{question.explanation}</p>}
            </> : <p id={`practice-question-${index}`} className="practice-locked">Answer the previous question to continue.</p>}
          </section>;
        })}</div>
        {test.problem ? <section className="practice-problem" aria-labelledby="practice-problem-title">
          <div className="practice-score" role="status"><strong>Quiz complete · {test.score}/3 correct</strong><span>Your answers are saved. Now put the concepts into practice.</span></div>
          <small>PROGRAMMING PROBLEM</small><h2 id="practice-problem-title">{test.problem.title}</h2>
          <p className="practice-statement">{test.problem.statement}</p>
          <h3>Requirements</h3><ul>{test.problem.requirements.map((requirement, index) => <li key={index}>{requirement}</li>)}</ul>
          <h3>Examples</h3><div className="practice-examples">{test.problem.examples.map((example, index) => <div key={index}>
            <strong>Example {index + 1}</strong><small>Input</small><pre>{example.input}</pre><small>Expected output</small><pre>{example.output}</pre>
          </div>)}</div>
          <button className="button primary" disabled={opening} onClick={() => void openProblem()}>{opening ? "Opening workspace…" : test.lab_id ? "Continue solving →" : "Solve in workspace →"}</button>
          <p className="practice-workspace-note">Your code is saved automatically. Use the mentor’s hints and Run Code as you work.</p>
        </section> : <div className="practice-problem-locked"><strong>Programming problem</strong><p>Complete the three quiz questions to unlock it.</p></div>}
      </>}
      {error && <div className="practice-error form-error" role="alert"><p>{error}</p><button className="button" disabled={saving || opening} onClick={() => setReload(value => value + 1)}>Reload saved progress</button></div>}
    </div>
  </main>;
}
