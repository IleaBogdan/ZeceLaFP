"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { Homework } from "@/lib/labs";

export function HomeworkMaterial({ labId, fileVersion, material, uploading, onUpload }: {
  labId: string; fileVersion: string | null; material: Homework | null; uploading: boolean;
  onUpload: (file: File) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const fileUrl = `/api/labs/${labId}/file`;
  const isPdf = material?.type === "pdf";

  useEffect(() => {
    setUrl("");
    setError("");
    if (!isPdf) return;
    const controller = new AbortController();
    let objectUrl = "";
    const preview = async () => {
      try {
        const response = await fetch(fileUrl, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("PDF preview is unavailable. You can still read the extracted text.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setUrl(objectUrl);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to preview PDF.");
      }
    };
    void preview();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [fileUrl, fileVersion, isPdf]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    setError("");
    if (!/\.(md|txt|pdf)$/i.test(file.name)) { setError("Choose an MD, TXT, or PDF file."); return; }
    if (!file.size || file.size > 20 * 1024 * 1024) { setError(file.size ? "Choose a file of 20 MB or less." : "This file is empty."); return; }
    try { await onUpload(file); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save homework."); }
  }

  return <div className="material-content" aria-busy={uploading}>
    <input ref={input} type="file" accept=".md,.txt,.pdf,text/markdown,text/plain,application/pdf" hidden onChange={upload} />
    {material ? <>
      <p className="document-name">{material.name}</p>
      <a className="text-button" href={fileUrl} download>Download original file ↗</a>
      {url ? <>
        <iframe title={material.name} src={url} />
        <details className="document-extracted"><summary>Extracted text</summary><pre className="document-text">{material.text}</pre></details>
      </> : <pre className="document-text" aria-label="Homework document contents">{material.text}</pre>}
    </> : <p className="material-empty">Upload your homework or notes to keep them beside your code.</p>}
    <button className="button" disabled={uploading} onClick={() => input.current?.click()}>
      {uploading ? "Saving document…" : material ? "Replace document" : "↑ Upload material"}
    </button>
    <small>MD, TXT, PDF · Up to 20 MB</small>
    {uploading && <p className="material-status" role="status">Saving your file and extracting text…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
