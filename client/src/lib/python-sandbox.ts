// The iframe has an opaque origin; its worker cannot access the app's cookies or DOM.
// Student source is sent through postMessage, never interpolated into this HTML.
const workerSource = String.raw`
const send = self.postMessage.bind(self);
self.onmessage = async ({ data }) => {
  const { code, input } = data;
  let pending = "";
  let written = 0;
  let limited = false;
  let lastFlush = performance.now();
  const flush = () => {
    if (pending) send({ type: "output", text: pending });
    pending = "";
    lastFlush = performance.now();
  };
  const decoder = new TextDecoder();
  const write = (bytes) => {
    const text = decoder.decode(bytes, { stream: true });
    const available = Math.max(0, 64000 - written);
    pending += text.slice(0, available);
    written += text.length;
    if (written > 64000) {
      flush();
      if (!limited) send({ type: "output-limit" });
      limited = true;
      throw new Error("Output limit reached");
    }
    if (pending.length >= 1024 || performance.now() - lastFlush > 50) flush();
    return bytes.length;
  };
  let pyodide;
  try {
    importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js");
    pyodide = await loadPyodide({ indexURL: "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/" });
  } catch {
    send({ type: "failed", message: "Could not load Python. Check your internet connection and try again." });
    return;
  }
  try {
    const lines = input ? input.replace(/\r\n/g, "\n").split("\n") : [];
    if (input.endsWith("\n")) lines.pop();
    pyodide.setStdin({ stdin: () => { flush(); return lines.shift(); } });
    pyodide.setStdout({ write });
    pyodide.setStderr({ write });
    pyodide.globals.set("_student_source", code);
    const version = pyodide.runPython("import sys; sys.version.split()[0]");
    send({ type: "started", version });
    const result = pyodide.runPython(
      'def _run_student(source):\n' +
      '    import json, traceback, linecache, sys\n' +
      '    linecache.cache["solution.py"] = (len(source), None, source.splitlines(True), "solution.py")\n' +
      '    scope = {"__name__": "__main__", "__file__": "solution.py"}\n' +
      '    result = {"exitCode": 0, "line": None}\n' +
      '    try:\n' +
      '        exec(compile(source, "solution.py", "exec"), scope, scope)\n' +
      '    except SystemExit as error:\n' +
      '        result["exitCode"] = int(error.code) if isinstance(error.code, int) else (0 if error.code is None else 1)\n' +
      '        if error.code is not None and not isinstance(error.code, int):\n' +
      '            print(str(error.code), file=sys.stderr)\n' +
      '    except BaseException as error:\n' +
      '        result["exitCode"] = 1\n' +
      '        frames = [frame for frame in traceback.extract_tb(error.__traceback__) if frame.filename == "solution.py"]\n' +
      '        result["line"] = error.lineno if isinstance(error, SyntaxError) else (frames[-1].lineno if frames else None)\n' +
      '        traceback.print_exception(type(error), error, error.__traceback__.tb_next, file=sys.stderr)\n' +
      '    finally:\n' +
      '        sys.stdout.flush()\n' +
      '        sys.stderr.flush()\n' +
      '    return json.dumps(result)\n' +
      '_run_student(_student_source)'
    );
    pending += decoder.decode();
    flush();
    send({ type: "finished", ...JSON.parse(result) });
  } catch (error) {
    flush();
    send({ type: "failed", message: String(error.message || "Python execution failed.").slice(0, 2000) });
  }
};
`;

export const pythonSandbox = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net/pyodide/v0.27.7/full/; connect-src https://cdn.jsdelivr.net/pyodide/v0.27.7/full/; worker-src blob:; child-src blob:; base-uri 'none'; form-action 'none'">
</head><body><script>
(() => {
  let worker = null;
  let workerUrl = null;
  let runId = null;
  let started = false;
  let timer = null;
  const send = (data) => parent.postMessage({ ...data, id: runId }, "*");
  function dispose() {
    if (timer) clearTimeout(timer);
    if (worker) worker.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    worker = null;
    workerUrl = null;
  }
  function fail(message) { dispose(); send({ type: "failed", message }); }
  addEventListener("message", (event) => {
    if (event.source !== parent || !event.data) return;
    if (event.data.type === "stop" && event.data.id === runId) { dispose(); return; }
    if (event.data.type !== "run" || runId !== null) return;
    const { id, code, input } = event.data;
    if (typeof id !== "string" || typeof code !== "string" || typeof input !== "string") return;
    runId = id;
    if (code.length > 200000 || input.length > 100000) { fail("Code or input is too large."); return; }
    try {
      workerUrl = URL.createObjectURL(new Blob([${JSON.stringify(workerSource)}], { type: "text/javascript" }));
      worker = new Worker(workerUrl);
      timer = setTimeout(() => fail("Python took too long to load. Please try again."), 60000);
      worker.onmessage = ({ data }) => {
        if (!data || !worker) return;
        if (data.type === "started" && !started) {
          started = true;
          clearTimeout(timer);
          timer = setTimeout(() => fail("Stopped after 10 seconds. Check for an infinite loop."), 10000);
          send({ type: "started", version: data.version });
        } else if (data.type === "output" && typeof data.text === "string") {
          send({ type: "output", text: data.text.slice(0, 64000) });
        } else if (data.type === "output-limit") {
          fail("Output exceeded 64,000 characters. Execution stopped.");
        } else if (data.type === "finished") {
          dispose();
          send({ type: "finished", exitCode: data.exitCode, line: data.line });
        } else if (data.type === "failed") {
          fail(typeof data.message === "string" ? data.message.slice(0, 2000) : "Python execution failed.");
        }
      };
      worker.onerror = (event) => { event.preventDefault(); fail("Python could not start. Check your connection and try again."); };
      worker.postMessage({ code, input });
    } catch { fail("Your browser could not start the Python runner."); }
  });
  addEventListener("pagehide", dispose);
  parent.postMessage({ type: "python-ready" }, "*");
})();
</script></body></html>`;
