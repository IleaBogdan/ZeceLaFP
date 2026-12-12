"use client";

import { useEffect, useRef } from "react";
import type { usePythonRunner } from "./use-python-runner";

export function PythonConsole({ runner, input, onInputChange, sourceChanged, onClose, onGoToLine }: {
  runner: ReturnType<typeof usePythonRunner>;
  input: string;
  onInputChange: (value: string) => void;
  sourceChanged: boolean;
  onClose: () => void;
  onGoToLine: (line: number) => void;
}) {
  const output = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [runner.output]);

  const status = runner.status === "loading" ? "Loading Python…"
    : runner.status === "running" ? "Running…"
    : runner.status === "success" ? "Finished"
    : runner.status === "error" ? "Error"
    : runner.status === "stopped" ? "Stopped" : "Ready";

  return <section className="python-console" id="python-console" aria-label="Python console">
    <header className="console-toolbar">
      <strong>Console</strong>
      <span className={`console-status console-status-${runner.status}`} role="status">{status}{runner.duration !== null ? ` · ${(runner.duration / 1000).toFixed(2)}s` : ""}</span>
      {runner.busy && <button className="text-button" onClick={runner.stop}>Stop</button>}
      <button className="console-close" aria-label="Close console" onClick={onClose}>×</button>
    </header>
    <div className="console-content">
      <div className="console-input">
        <label htmlFor="python-input">Program input</label>
        <textarea id="python-input" value={input} onChange={(event) => onInputChange(event.target.value)}
          maxLength={100_000} spellCheck={false} placeholder={"For input(), enter one value per line\nExample:\n5\n10"} />
        <small>Enter values before running your code.</small>
      </div>
      <div className="console-output">
        <div className="console-output-heading"><span>Output</span>{sourceChanged && <small>From an earlier code version</small>}</div>
        <pre ref={output} tabIndex={0} aria-label="Program output">{runner.output || (runner.status === "loading"
          ? "Preparing Python. The first run may take a moment…"
          : runner.status === "running" ? "Waiting for output…"
          : runner.status === "idle" ? "Run your code to see output here."
          : runner.status === "success" ? "No output. Call your function or use print() to display a result." : "No output.")}</pre>
        {runner.message && <p className={runner.status === "error" ? "console-error" : "console-result"}>{runner.message}</p>}
        {runner.output.includes("EOFError") && <p className="console-error">Add the values your program needs under Program input, then run again.</p>}
        {runner.errorLine !== null && !sourceChanged && <button className="text-button console-line-link" onClick={() => onGoToLine(runner.errorLine!)}>Go to line {runner.errorLine} ↗</button>}
      </div>
    </div>
  </section>;
}
