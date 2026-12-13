"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { labRequest, jsonRequest, type Lab, type LabRun, type LabSummary } from "@/lib/labs";
import type { PracticeTestData, PracticeTestSummary } from "@/lib/practice";
import { Workspace } from "./workspace";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";

export function LabManager({ email, labId }: { email: string; labId?: string }) {
  const router = useRouter();
  const [labs, setLabs] = useState<LabSummary[]>([]);
  const [tests, setTests] = useState<PracticeTestSummary[]>([]);
  const [testError, setTestError] = useState("");
  const [generating, setGenerating] = useState(false);
  const generation = useRef<AbortController | null>(null);
  const testId = useRef<string | null>(null);
  const [selected, setSelected] = useState<{ lab: Lab; runs: LabRun[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);
  const createId = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setTestError("");
    const load = async () => {
      try {
        if (labId) {
          const data = await labRequest<{ lab: Lab; runs: LabRun[] }>(`labs/${encodeURIComponent(labId)}`, { signal: controller.signal });
          if (!controller.signal.aborted) setSelected(data);
        } else {
          const [labResult, testResult] = await Promise.allSettled([
            labRequest<{ labs: LabSummary[] }>("labs", { signal: controller.signal }),
            labRequest<{ tests: PracticeTestSummary[] }>("practice-tests", { signal: controller.signal }),
          ]);
          if (controller.signal.aborted) return;
          if (testResult.status === "fulfilled") setTests(testResult.value.tests);
          else setTestError(testResult.reason instanceof Error ? testResult.reason.message : "Unable to load saved tests.");
          if (labResult.status === "rejected") throw labResult.reason;
          setLabs(labResult.value.labs);
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load labs.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [labId, reload]);

  useEffect(() => () => generation.current?.abort(), []);

  async function makeTest() {
    if (generation.current || !labs.length) return;
    const controller = new AbortController();
    generation.current = controller;
    testId.current ??= crypto.randomUUID();
    setGenerating(true);
    setTestError("");
    try {
      const data = await labRequest<{ test: PracticeTestData }>("practice-tests", {
        ...jsonRequest("POST", { id: testId.current }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(95_000)]),
      });
      if (!controller.signal.aborted) router.push(`/workspace?test=${data.test.id}`);
    } catch (reason) {
      if (!controller.signal.aborted) setTestError(reason instanceof Error && reason.name !== "TimeoutError"
        ? reason.message : "Your test is taking longer than expected. Retry to recover it if it was saved.");
    } finally {
      if (!controller.signal.aborted) setGenerating(false);
      generation.current = null;
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || creating || generating) return;
    setCreating(true);
    setError("");
    createId.current ??= crypto.randomUUID();
    try {
      const data = await labRequest<{ lab: Lab }>("labs", jsonRequest("POST", { id: createId.current, title: title.trim() }));
      router.push(`/workspace?lab=${data.lab.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create the lab.");
    } finally { setCreating(false); }
  }

  if (labId && selected && !loading && !error) return <Workspace key={selected.lab.id}
    email={email} initialLab={selected.lab} initialRuns={selected.runs} />;

  return <main className="labs-page">
    <header className="workspace-nav"><Link className="brand" href="/">ZeceLaFP</Link>
      <h1 className="workspace-title">My labs</h1><div className="workspace-actions"><ThemeToggle /><LogoutButton /></div>
    </header>
    <div className="labs-content">
      <div className="labs-heading"><div><h2>Your labs</h2><p>Pick up where you left off, or start a new homework.</p></div>
        {!labId && <button className="button primary make-test-button" disabled={generating || loading || !labs.length} onClick={() => void makeTest()}>
          {generating ? "Preparing your test…" : "Make a test"}
        </button>}
      </div>
      {!labId && <p className="make-test-description">Three quiz questions and a new programming problem, based on your saved labs and previous mistakes.</p>}
      {generating && <p className="practice-generation" role="status">Reviewing your lab history and preparing your questions and problem…</p>}
      {!labId && testError && <div className="form-error" role="alert"><p>{testError}</p><button className="text-button" disabled={generating} onClick={() => setReload(value => value + 1)}>Reload saved tests</button></div>}
      {labId && <Link className="button" href="/workspace">Back to my labs</Link>}
      {!labId && <form className="new-lab-form" onSubmit={create}>
        <label htmlFor="lab-title">Lab name</label>
        <input id="lab-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required placeholder="e.g. Lab 5 — Functions" />
        <button className="button primary" disabled={creating || generating || loading || !title.trim()}>{creating ? "Creating…" : "+ New lab"}</button>
      </form>}
      {error && <div className="form-error" role="alert"><p>{error}</p><button className="button" onClick={() => setReload(value => value + 1)}>Retry loading</button></div>}
      {loading ? <p role="status">Loading your labs…</p> : !labId && <div className="lab-list">
        {!labs.length && !error && <p>No labs yet. Create your first one above.</p>}
        {labs.map(lab => <Link className="lab-card" key={lab.id} href={`/workspace?lab=${lab.id}`}>
          <h3>{lab.title}</h3><span>{lab.completed ? "Completed · Answers saved" : lab.review?.complete ? "Solution complete · Discuss with mentor" : "In progress"}</span>
          <small>Saved {new Date(lab.updated_at).toLocaleString()}</small>
        </Link>)}
      </div>}
      {!labId && !loading && tests.length > 0 && <section className="saved-practice-tests" aria-labelledby="saved-tests-heading">
        <h2 id="saved-tests-heading">Your practice tests</h2>
        <div className="lab-list">{tests.map(test => <Link className="lab-card" key={test.id} href={`/workspace?test=${test.id}`}>
          <h3>{test.title}</h3><span>{test.answered_count < 3 ? `Quiz in progress · ${test.answered_count}/3 answered` : `Quiz: ${test.score}/3 · ${test.lab_id ? "Continue practice" : "Problem unlocked"}`}</span>
          <small>{new Date(test.created_at).toLocaleString()}</small>
        </Link>)}</div>
      </section>}
    </div>
  </main>;
}
