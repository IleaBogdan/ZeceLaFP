"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { ThemeToggle } from "./theme-toggle";
import { LogoutButton } from "./logout-button";

const initialCode = `def two_sum(nums, target):
    seen = {}
    for i, num in enumerate(nums):
        complement = target - num
        if complement in seen:
            return [seen[complement], i]
        seen[num] = 0

    return []`;
const hints = [
  ["What does your map store?", "Trace the second test. When you add a number to seen, which index should be saved alongside it?", "Take a moment to trace it first."],
  ["Follow the second iteration.", "For [3, 2, 4], write down the value and position of each number. What should the map contain after you visit 2?", "Compare that with the value currently being stored."],
  ["Does the stored position change?", "Your loop tracks both a number and its position. Which of those does the problem ask you to return?", "Try your change against both examples."],
];

export function Workspace({ email }: { email: string }) {
  const [mode, setMode] = useState<"homework" | "quiz">("homework");
  const [tab, setTab] = useState<"problem" | "material">("problem");
  const [code, setCode] = useState(initialCode);
  const [hint, setHint] = useState(0);
  const [notice, setNotice] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [profile, setProfile] = useState(false);
  const [document, setDocument] = useState<{ name: string; url: string } | null>(null);
  const [cursor, setCursor] = useState({ line: 7, column: 22 });
  const upload = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const highlight = useRef<HTMLPreElement>(null);
  const dirty = code !== initialCode;
  useEffect(() => () => { if (document) URL.revokeObjectURL(document.url); }, [document]);

  function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setNotice("Please choose a PDF file."); return; }
    if (file.size > 20 * 1024 * 1024) { setNotice("Please choose a PDF smaller than 20 MB."); return; }
    setDocument({ name: file.name, url: URL.createObjectURL(file) });
    setTab("material");
    setNotice("PDF opened for reference. It stays in this browser; quiz generation is not available yet.");
    event.target.value = "";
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
      requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 4; updateCursor(target); });
    }
  }
  return <main className="workspace">
    <header className="workspace-nav"><Link className="brand" href="/">ZeceLaFP</Link>
      <div className="mode-switch" aria-label="Workspace mode">{([['homework', 'Homework Mode'], ['quiz', 'Course Quiz Mode']] as const).map(([value, label]) => <button key={value} aria-pressed={mode === value} onClick={() => { setMode(value); if (value === 'quiz') { setTab('material'); setNotice('Upload your course slides to read alongside your code. Quiz generation is not available yet.'); } }}>{label}</button>)}</div>
      <strong className="workspace-title">{mode === "quiz" ? "Course Quiz" : "Two Sum"}</strong>
      <div className="workspace-actions"><button className="button upload-button" onClick={() => upload.current?.click()}>↑&nbsp; Upload PDF / Assignment</button><input ref={upload} type="file" accept="application/pdf,.pdf" hidden onChange={selectFile} /><button className="button primary" onClick={() => { setCollapsed(false); setNotice("Code execution is not connected yet. The displayed test results are from the Two Sum example, not your current code."); }}>▶&nbsp; Run Code</button><ThemeToggle /><div className="profile-wrap"><button className="button profile-button" aria-expanded={profile} onClick={() => setProfile(!profile)}>Student&nbsp; ▾</button>{profile && <div className="profile-menu"><p>{email}</p><LogoutButton /></div>}</div></div>
    </header>
    {notice && <div className="workspace-notice" role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}
    <div className="workspace-grid">
      <aside className="problem-panel"><div className="panel-tabs" role="tablist" aria-label="Assignment"><button id="problem-tab" role="tab" aria-selected={tab === 'problem'} aria-controls="problem-content" onClick={() => setTab('problem')}>Problem</button><button id="material-tab" role="tab" aria-selected={tab === 'material'} aria-controls="material-content" onClick={() => setTab('material')}>Course material</button></div>
        {tab === 'problem' ? <div id="problem-content" role="tabpanel" aria-labelledby="problem-tab" className="problem-content"><p className="problem-category">HOMEWORK&nbsp; /&nbsp; ARRAYS</p><h1>Two Sum</h1><span className="badge difficulty">Easy</span><p className="problem-description">Given an array of integers nums and an integer target, return the indices of the two numbers such that they add up to target.</p><p className="problem-assumption">You may assume that each input has exactly one solution, and you may not use the same element twice.</p><h2>Examples</h2><div className="example-card"><h3>EXAMPLE 1</h3><pre>{'Input:  nums = [2, 7, 11, 15]\n        target = 9\nOutput: [0, 1]'}</pre></div><h2 className="constraints-title">Constraints</h2><ul className="constraints"><li>2 ≤ nums.length ≤ 10⁴</li><li>Exactly one valid answer exists.</li></ul><div className="refresher"><h3>Need a refresher?</h3><button className="text-button" onClick={() => setTab('material')}>Open lecture slides&nbsp; ↗</button></div></div>
        : <div id="material-content" role="tabpanel" aria-labelledby="material-tab" className="material-content"><h2>Course material</h2>{document ? <><p className="document-name">{document.name}</p><a className="text-button" href={document.url} target="_blank" rel="noreferrer">Open PDF in a new tab ↗</a><iframe title={document.name} src={document.url} /><button className="button" onClick={() => upload.current?.click()}>Replace PDF</button></> : <><p>Keep your assignment and lecture slides next to your code.</p><button className="button" onClick={() => upload.current?.click()}>↑ Upload a PDF</button><small>PDF files up to 20 MB. Previewed locally.</small></>}</div>}
      </aside>
      <section className="editor-panel" aria-label="Code and test results"><header className="editor-toolbar"><span>●&nbsp; solution.py</span><span>Python 3&nbsp; ▾</span></header><div className="editor-area"><div className="code-surface"><pre ref={highlight} aria-hidden="true" className="code-highlight">{code.split('\n').map((line, i) => <span className={`code-line ${!dirty && i === 6 ? 'issue-line' : ''}`} key={i}><span className="line-number">{i + 1}</span><span className={/^\s*(def|for|if|return)\b/.test(line) ? 'syntax-keyword' : ''}>{line || ' '}</span>{!dirty && i === 6 && <span className="inline-hint">●&nbsp; Check the stored index</span>}</span>)}</pre><textarea ref={editor} className="code-input" aria-label="Python code editor. Tab inserts four spaces; Shift Tab moves focus." spellCheck={false} autoCapitalize="off" autoCorrect="off" value={code} onChange={(event) => { setCode(event.target.value); updateCursor(event.target); }} onSelect={(event) => updateCursor(event.currentTarget)} onKeyDown={editorKey} onScroll={(event) => { if (highlight.current) { highlight.current.scrollTop = event.currentTarget.scrollTop; highlight.current.scrollLeft = event.currentTarget.scrollLeft; } }} /></div><footer className="editor-status"><span>Python 3.11&nbsp;&nbsp; · &nbsp;&nbsp; UTF-8</span><span>Ln {cursor.line}, Col {cursor.column}</span></footer></div>
        <section className="test-console"><button className="console-heading" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><strong>Test results</strong><span>{dirty ? 'Example results · code changed' : '1 passed · 1 failed · example'}</span><span className="console-chevron">{collapsed ? '⌃' : '⌄'}</span></button>{!collapsed && <div className="test-cases"><details className="test-case passed"><summary><span>✓&nbsp; Test case 1</span><span>Passed</span></summary><pre>{'Input: [2, 7, 11, 15], target = 9\nExpected: [0, 1]     Received: [0, 1]'}</pre></details><details className="test-case failed" open><summary><span>×&nbsp; Test case 2</span><span>Failed</span></summary><pre>{'Input: [3, 2, 4], target = 6\nExpected: [1, 2]     Received: [0, 2]'}</pre></details></div>}</section>
      </section>
      <aside className="mentor-panel"><header className="mentor-toolbar"><h2>✦&nbsp; AI Mentor</h2><span className="badge">●&nbsp; Preview</span></header><div className="mentor-content"><h3>A little help, when you need it.</h3><p className="mentor-description">Hints guide your thinking without giving away the solution.</p><div className="observation"><h4>LATEST OBSERVATION</h4><strong>{dirty ? 'Your code has changed.' : 'Your second test is close.'}</strong><p>{dirty ? 'The example hints below refer to the original Two Sum code. Live feedback is not connected yet.' : 'The returned value contains a valid number, but one index is unexpected.'}</p></div><div className="hint-card" aria-live="polite"><h4>✦ HINT {hint + 1} OF 3</h4><h3>{hints[hint][0]}</h3><p>{hints[hint][1]}</p><small>{hints[hint][2]}</small></div><button className="button next-hint" disabled={hint === hints.length - 1} onClick={() => setHint(hint + 1)}>{hint === hints.length - 1 ? 'All example hints shown' : 'Request Next Hint  →'}</button><div className="mentor-footer"><strong>Your code, your thinking.</strong><p>The mentor offers a nudge—not the answer.</p></div><small className="mentor-disclaimer">Example hints for the Two Sum walkthrough.</small></div></aside>
    </div>
  </main>;
}
