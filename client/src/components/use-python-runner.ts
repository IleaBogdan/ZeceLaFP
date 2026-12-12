"use client";

import { useEffect, useRef, useState } from "react";
import { pythonSandbox } from "@/lib/python-sandbox";

type RunStatus = "idle" | "loading" | "running" | "success" | "error" | "stopped";
type RunState = {
  status: RunStatus;
  output: string;
  message: string;
  source: string | null;
  errorLine: number | null;
  duration: number | null;
  version: string;
};

const initial: RunState = {
  status: "idle", output: "", message: "", source: null,
  errorLine: null, duration: null, version: "",
};

export function usePythonRunner() {
  const [state, setState] = useState<RunState>(initial);
  const active = useRef<{ dispose: () => void } | null>(null);

  useEffect(() => () => { active.current?.dispose(); }, []);

  function stop() {
    if (!active.current) return;
    active.current.dispose();
    setState((previous) => ({ ...previous, status: "stopped", message: "Execution stopped.", errorLine: null }));
  }

  function run(code: string, input: string) {
    if (active.current) return;
    if (!code.trim() || code.length > 200_000 || input.length > 100_000) {
      setState({ ...initial, status: "error", source: code, message: !code.trim()
        ? "Write some Python code first." : "Use at most 200,000 code characters and 100,000 input characters." });
      return;
    }
    const id = crypto.randomUUID();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.title = "Isolated Python runner";
    frame.hidden = true;
    frame.srcdoc = pythonSandbox;
    let output = "";
    let sent = false;
    let startedAt: number | null = null;
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout>;

    function dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      frame.contentWindow?.postMessage({ type: "stop", id }, "*");
      frame.remove();
      active.current = null;
    }
    function finish(status: RunStatus, message = "", line: number | null = null) {
      dispose();
      setState((previous) => ({ ...previous, status, output, message, errorLine: line,
        duration: startedAt === null ? null : Math.round(performance.now() - startedAt) }));
    }
    function onMessage(event: MessageEvent) {
      if (disposed || event.source !== frame.contentWindow || !event.data) return;
      const data = event.data;
      if (data.type === "python-ready" && !sent) {
        sent = true;
        frame.contentWindow?.postMessage({ type: "run", id, code, input }, "*");
        return;
      }
      if (data.id !== id) return;
      if (data.type === "started" && startedAt === null) {
        startedAt = performance.now();
        clearTimeout(timeout);
        timeout = setTimeout(() => finish("error", "Stopped after 10 seconds. Check for an infinite loop."), 10_000);
        setState((previous) => ({ ...previous, status: "running",
          version: typeof data.version === "string" ? data.version.slice(0, 30) : "" }));
      } else if (data.type === "output" && typeof data.text === "string") {
        const available = 64_000 - output.length;
        output += data.text.slice(0, available);
        if (data.text.length > available) {
          finish("error", "Output exceeded 64,000 characters. Execution stopped.");
        } else {
          setState((previous) => ({ ...previous, output }));
        }
      } else if (data.type === "finished") {
        if (!Number.isInteger(data.exitCode)) { finish("error", "The runner returned an invalid exit status."); return; }
        const line = Number.isInteger(data.line) && data.line >= 1 && data.line <= code.split("\n").length ? data.line : null;
        finish(data.exitCode === 0 ? "success" : "error", `Process exited with code ${data.exitCode}.`, line);
      } else if (data.type === "failed") {
        finish("error", typeof data.message === "string" ? data.message.slice(0, 2000) : "Python execution failed.");
      }
    }

    setState({ ...initial, source: code, status: "loading" });
    active.current = { dispose };
    window.addEventListener("message", onMessage);
    timeout = setTimeout(() => finish("error", "Python took too long to load. Check your connection and try again."), 65_000);
    try { document.body.appendChild(frame); }
    catch { finish("error", "Your browser could not start the Python runner."); }
  }

  return { ...state, busy: state.status === "loading" || state.status === "running", run, stop };
}
