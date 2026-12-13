"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSavedLab } from "./use-saved-lab";
import { LabHistory } from "./lab-history";
import { LabReview } from "./lab-review";
import type { Lab, LabRun } from "@/lib/labs";
import { useRef, useState, type KeyboardEvent } from "react";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";
import { HomeworkMaterial } from "./homework-material";
import { Mentor } from "./mentor";
import { useMentor } from "./use-mentor";
import { usePythonRunner } from "./use-python-runner";
import { PythonConsole } from "./python-console";

export function Workspace({ email, initialLab, initialRuns }: { email: string; initialLab: Lab; initialRuns: LabRun[] }) {
  const router = useRouter();
  const savedLab = useSavedLab(initialLab);
  const { lab, code, setCode } = savedLab;
  const homework = lab.homework?.text ?? "";
  const [runs, setRuns] = useState(initialRuns);
  const [reviewRun, setReviewRun] = useState<LabRun | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const mentor = useMentor(lab.code, homework, lab, !savedLab.uploading);
  const solutionApproved = savedLab.saved && mentor.review?.complete === true;
  const currentRun = runs.find(run => run.revision === lab.revision);
  const updateRun = (run: LabRun) => {
    if (run.completed_at && !runs.find(item => item.id === run.id)?.completed_at) setReviewRun(run);
    setRuns(current => [run, ...current.filter(item => item.id !== run.id)]);
  };
  async function leave(path: string) {
    try { await savedLab.save(); router.push(path); } catch { /* Save error remains visible. */ }
  }
  const editor = useRef<HTMLTextAreaElement>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [programInput, setProgramInput] = useState("");
  const runner = usePythonRunner();
  const runSourceChanged = runner.source !== null && runner.source !== code;
  const runtimeErrorLine = runSourceChanged ? null : runner.errorLine;
  const [profile, setProfile] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const highlight = useRef<HTMLPreElement>(null);

  function runCode() {
    setConsoleOpen(true);
    runner.run(code, programInput);
  }

  function goToLine(line: number) {
    const target = editor.current;
    if (!target) return;
    const offset = code.split("\n").slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    target.focus();
    target.setSelectionRange(offset, offset);
    target.scrollTop = Math.max(0, (line - 3) * 28);
    if (highlight.current) highlight.current.scrollTop = target.scrollTop;
    updateCursor(target);
  }

  function closeSidebar() {
    setSidebarOpen(false);
    sidebarToggle.current?.focus();
  }

  function updateCursor(target: HTMLTextAreaElement) {
    const before = target.value.slice(0, target.selectionStart).split("\n");
    setCursor({ line: before.length, column: before.at(-1)!.length + 1 });
  }

  function editorKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      const target = event.currentTarget;
      const start = target.selectionStart;
      const next = code.slice(0, start) + "    " + code.slice(target.selectionEnd);
      if (next.length > 20000) return;
      setCode(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 4;
        updateCursor(target);
      });
    }
  }

  return <main className="workspace">
    <header className="workspace-nav">
      <Link className="brand" href="/" onClick={(event) => { if (!event.metaKey && !event.ctrlKey) { event.preventDefault(); if (!savedLab.uploading) void leave("/"); } }}>ZeceLaFP</Link>
      <button ref={sidebarToggle} className="button sidebar-toggle" aria-expanded={sidebarOpen} aria-controls="homework-sidebar" onClick={() => setSidebarOpen(!sidebarOpen)}>
        <span aria-hidden="true">☰</span> {sidebarOpen ? "Hide material" : "Homework material"}
      </button>
      <h1 className="workspace-title">{lab.title}</h1>
      <button className="button" disabled={savedLab.uploading} onClick={() => void leave("/workspace")}>My labs</button>
      <div className="workspace-actions">
        <button className="button primary" disabled={runner.busy} onClick={runCode}>{runner.status === "loading" ? "Loading Python…" : runner.status === "running" ? "Running…" : "▶ Run code"}</button>
        {runner.busy && <button className="button" onClick={runner.stop}>■ Stop</button>}
        <ThemeToggle />
        <div className="profile-wrap">
          <button className="button profile-button" aria-expanded={profile} onClick={() => setProfile(!profile)}>Student ▾</button>
          {profile && <div className="profile-menu"><p>{email}</p><LogoutButton beforeLogout={savedLab.save} disabled={savedLab.uploading} /></div>}
        </div>
      </div>
    </header>
    {savedLab.error && <div className="lab-save-error" role="alert"><span>{savedLab.error}</span>
      <button className="text-button" onClick={() => void savedLab.save().catch(() => {})}>Retry saving</button>
      <a className="text-button" href={`data:text/plain;charset=utf-8,${encodeURIComponent(code)}`} download="solution.py">Download my code</a>
    </div>}
    <div className={`workspace-grid${sidebarOpen ? "" : " sidebar-closed"}`}>
      <aside id="homework-sidebar" className="homework-sidebar" hidden={!sidebarOpen} aria-labelledby="homework-heading">
        <header className="material-toolbar"><h2 id="homework-heading">{historyOpen ? "Saved answers" : "Homework material"}</h2><button aria-label="Close homework material" className="sidebar-close" onClick={closeSidebar}>×</button></header>
        <div className="lab-sidebar-tabs"><button className="text-button" aria-pressed={!historyOpen} onClick={() => setHistoryOpen(false)}>Homework</button>
          <button className="text-button" aria-pressed={historyOpen} onClick={() => setHistoryOpen(true)}>Answers ({runs.length})</button></div>
        {historyOpen ? <LabHistory runs={runs} onReview={setReviewRun} /> : <HomeworkMaterial labId={lab.id} fileVersion={lab.homework_path} material={lab.homework}
          uploading={savedLab.uploading} onUpload={savedLab.upload} />}
      </aside>
      <section className="editor-panel" aria-label="Code editor">
        <header className="editor-toolbar"><span>solution.py</span><div className="lab-save-status">
          <span role="status">{savedLab.uploading ? "Saving homework…" : savedLab.saving ? "Saving…" : savedLab.error ? "Not saved" : savedLab.saved ? "All changes saved" : "Unsaved changes"}</span>
          <button className="text-button" disabled={savedLab.saved || savedLab.saving || savedLab.uploading} onClick={() => void savedLab.save().catch(() => {})}>Save</button>
        </div></header>
        <div className="editor-area">
          <div className="code-surface">
            <pre ref={highlight} aria-hidden="true" className="code-highlight">{code.split("\n").map((line, i) => {
              const hasError = (savedLab.saved && mentor.review?.lines.includes(i + 1)) || runtimeErrorLine === i + 1;
              return <span className={`code-line${hasError ? " code-line-error" : solutionApproved ? " code-line-success" : ""}`} key={i}><span className="line-number">{i + 1}</span><span className={/^\s*(def|for|if|return)\b/.test(line) ? "syntax-keyword" : ""}>{line || " "}</span></span>;
            })}</pre>
            <textarea ref={editor} className="code-input" aria-label="Python code editor. Tab inserts four spaces; Shift Tab moves focus." placeholder="# Write your solution here" maxLength={20000} disabled={savedLab.uploading} spellCheck={false} autoCapitalize="off" autoCorrect="off" value={code}
              onChange={(event) => { setCode(event.target.value); updateCursor(event.target); }}
              onSelect={(event) => updateCursor(event.currentTarget)} onKeyDown={editorKey}
              onScroll={(event) => {
                if (highlight.current) {
                  highlight.current.scrollTop = event.currentTarget.scrollTop;
                  highlight.current.scrollLeft = event.currentTarget.scrollLeft;
                }
              }} />
          </div>
          {consoleOpen && <PythonConsole runner={runner} input={programInput} onInputChange={setProgramInput}
            sourceChanged={runSourceChanged} onClose={() => setConsoleOpen(false)} onGoToLine={goToLine} />}
          <footer className="editor-status"><span>Python {runner.version || "3"} · UTF-8</span>
            <button className="text-button" aria-expanded={consoleOpen} aria-controls="python-console" onClick={() => setConsoleOpen(!consoleOpen)}>{consoleOpen ? "Hide console" : "Console"}</button>
            <span>Ln {cursor.line}, Col {cursor.column}</span></footer>
        </div>
      </section>
      <Mentor mentor={mentor} hasHomework={Boolean(homework.trim())} hasCode={Boolean(code.trim())} labId={lab.id} labRevision={lab.revision} saved={savedLab.saved} currentRun={currentRun} onRunChange={updateRun} onShowReview={setReviewRun} onGoToLine={goToLine} />
    </div>
    {reviewRun && <LabReview key={reviewRun.id} run={reviewRun} title={lab.title} onClose={() => setReviewRun(null)} />}
  </main>;
}
