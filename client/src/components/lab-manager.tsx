"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { labRequest, jsonRequest, type Lab, type LabRun, type LabSummary } from "@/lib/labs";
import { Workspace } from "./workspace";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";

export function LabManager({ email, labId }: { email: string; labId?: string }) {
  const router = useRouter();
  const [labs, setLabs] = useState<LabSummary[]>([]);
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
    const load = async () => {
      try {
        if (labId) {
          const data = await labRequest<{ lab: Lab; runs: LabRun[] }>(`labs/${encodeURIComponent(labId)}`, { signal: controller.signal });
          if (!controller.signal.aborted) setSelected(data);
        } else {
          const data = await labRequest<{ labs: LabSummary[] }>("labs", { signal: controller.signal });
          if (!controller.signal.aborted) setLabs(data.labs);
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load labs.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    };
    void load();
    return () => controller.abort();
  }, [labId, reload]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || creating) return;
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
      <h2>Your labs</h2><p>Pick up where you left off, or start a new homework.</p>
      {labId && <Link className="button" href="/workspace">Back to my labs</Link>}
      {!labId && <form className="new-lab-form" onSubmit={create}>
        <label htmlFor="lab-title">Lab name</label>
        <input id="lab-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required placeholder="e.g. Lab 5 — Functions" />
        <button className="button primary" disabled={creating || loading || !title.trim()}>{creating ? "Creating…" : "+ New lab"}</button>
      </form>}
      {error && <div className="form-error" role="alert"><p>{error}</p><button className="button" onClick={() => setReload(value => value + 1)}>Retry loading</button></div>}
      {loading ? <p role="status">Loading your labs…</p> : !labId && <div className="lab-list">
        {!labs.length && !error && <p>No labs yet. Create your first one above.</p>}
        {labs.map(lab => <Link className="lab-card" key={lab.id} href={`/workspace?lab=${lab.id}`}>
          <h3>{lab.title}</h3><span>{lab.completed ? "Completed · Answers saved" : lab.review?.complete ? "Solution complete · Discuss with mentor" : "In progress"}</span>
          <small>Saved {new Date(lab.updated_at).toLocaleString()}</small>
        </Link>)}
      </div>}
    </div>
  </main>;
}
