"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";
import { HomeworkMaterial } from "./homework-material";
import { Mentor } from "./mentor";
import { useMentor } from "./use-mentor";

export function Workspace({ email }: { email: string }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [code, setCode] = useState("");
  const [homework, setHomework] = useState("");
  const mentor = useMentor(code, homework);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [notice, setNotice] = useState("");
  const [profile, setProfile] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const highlight = useRef<HTMLPreElement>(null);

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
      setCode(code.slice(0, start) + "    " + code.slice(target.selectionEnd));
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 4;
        updateCursor(target);
      });
    }
  }

  return <main className="workspace">
    <header className="workspace-nav">
      <Link className="brand" href="/">ZeceLaFP</Link>
      <button ref={sidebarToggle} className="button sidebar-toggle" aria-expanded={sidebarOpen} aria-controls="homework-sidebar" onClick={() => setSidebarOpen(!sidebarOpen)}>
        <span aria-hidden="true">☰</span> {sidebarOpen ? "Hide material" : "Homework material"}
      </button>
      <h1 className="workspace-title">Workspace</h1>
      <div className="workspace-actions">
        <button className="button primary" onClick={() => setNotice("Code execution is not available yet.")}>▶ Run code</button>
        <ThemeToggle />
        <div className="profile-wrap">
          <button className="button profile-button" aria-expanded={profile} onClick={() => setProfile(!profile)}>Student ▾</button>
          {profile && <div className="profile-menu"><p>{email}</p><LogoutButton /></div>}
        </div>
      </div>
    </header>
    {notice && <div className="workspace-notice" role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
    <div className={`workspace-grid${sidebarOpen ? "" : " sidebar-closed"}`}>
      <aside id="homework-sidebar" className="homework-sidebar" hidden={!sidebarOpen} aria-labelledby="homework-heading">
        <header className="material-toolbar"><h2 id="homework-heading">Homework material</h2><button aria-label="Close homework material" className="sidebar-close" onClick={closeSidebar}>×</button></header>
        <HomeworkMaterial onMaterialChange={setHomework} />
      </aside>
      <section className="editor-panel" aria-label="Code editor">
        <header className="editor-toolbar"><span>solution.py</span><span>Python 3</span></header>
        <div className="editor-area">
          <div className="code-surface">
            <pre ref={highlight} aria-hidden="true" className="code-highlight">{code.split("\n").map((line, i) => <span className={`code-line${mentor.review?.lines.includes(i + 1) ? " code-line-error" : ""}`} key={i}><span className="line-number">{i + 1}</span><span className={/^\s*(def|for|if|return)\b/.test(line) ? "syntax-keyword" : ""}>{line || " "}</span></span>)}</pre>
            <textarea ref={editor} className="code-input" aria-label="Python code editor. Tab inserts four spaces; Shift Tab moves focus." placeholder="# Write your solution here" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={code}
              onChange={(event) => { setCode(event.target.value); updateCursor(event.target); }}
              onSelect={(event) => updateCursor(event.currentTarget)} onKeyDown={editorKey}
              onScroll={(event) => {
                if (highlight.current) {
                  highlight.current.scrollTop = event.currentTarget.scrollTop;
                  highlight.current.scrollLeft = event.currentTarget.scrollLeft;
                }
              }} />
          </div>
          <footer className="editor-status"><span>Python 3.11 · UTF-8</span><span>Ln {cursor.line}, Col {cursor.column}</span></footer>
        </div>
      </section>
      <Mentor mentor={mentor} hasHomework={Boolean(homework.trim())} hasCode={Boolean(code.trim())} onGoToLine={goToLine} />
    </div>
  </main>;
}
