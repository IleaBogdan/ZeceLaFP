"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";

type Material = {
  name: string;
  type: "markdown" | "text" | "pdf";
  text: string;
  page_count: number | null;
  url?: string;
};

export function HomeworkMaterial({ onMaterialChange }: { onMaterialChange: (text: string) => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [material, setMaterial] = useState<Material | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => { if (material?.url) URL.revokeObjectURL(material.url); }, [material]);
  useEffect(() => () => request.current?.abort(), []);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || request.current) return;
    setError("");
    if (!/\.(md|txt|pdf)$/i.test(file.name)) {
      setError("Choose an MD, TXT, or PDF file.");
      return;
    }
    if (!file.size || file.size > 20 * 1024 * 1024) {
      setError(file.size ? "Choose a file of 20 MB or less." : "This file is empty.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
    onMaterialChange("");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/documents/extract", {
        method: "POST", body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(125_000)]),
      });
      if (response.status === 401) {
        router.replace("/?auth=login&next=/workspace");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to read this document.");
      const document = data.document as Material | undefined;
      if (!document || typeof document.text !== "string" || !["markdown", "text", "pdf"].includes(document.type)) {
        throw new Error("Unable to read the server response. Please retry.");
      }
      if (controller.signal.aborted) return;
      setMaterial({
        ...document,
        url: document.type === "pdf" ? URL.createObjectURL(new Blob([file], { type: "application/pdf" })) : undefined,
      });
      onMaterialChange(document.text);
    } catch (reason) {
      if (!controller.signal.aborted) {
        onMaterialChange(material?.text ?? "");
        setError(reason instanceof Error && reason.name !== "TimeoutError" ? reason.message : "The upload timed out. Please retry with a smaller file.");
      }
    } finally {
      if (!controller.signal.aborted) setUploading(false);
      request.current = null;
    }
  }

  return <div className="material-content" aria-busy={uploading}>
    <input ref={input} type="file" accept=".md,.txt,.pdf,text/markdown,text/plain,application/pdf" hidden onChange={upload} />
    {material ? <>
      <p className="document-name">{material.name}</p>
      {material.url ? <>
        <a className="text-button" href={material.url} target="_blank" rel="noreferrer">Open PDF ↗</a>
        <iframe title={material.name} src={material.url} />
        <details className="document-extracted"><summary>Extracted text</summary><pre className="document-text">{material.text}</pre></details>
      </> : <pre className="document-text" aria-label="Homework document contents">{material.text}</pre>}
    </> : <p className="material-empty">Upload your homework or notes to keep them beside your code.</p>}
    <button className="button" disabled={uploading} onClick={() => input.current?.click()}>
      {uploading ? "Reading document…" : material ? "Replace document" : "↑ Upload material"}
    </button>
    <small>MD, TXT, PDF · Up to 20 MB</small>
    {uploading && <p className="material-status" role="status">Uploading and extracting text…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
