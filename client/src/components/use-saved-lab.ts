"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { jsonRequest, labRequest, type Lab } from "@/lib/labs";

export function useSavedLab(initial: Lab) {
  const [lab, setLab] = useState(initial);
  const [code, setCodeState] = useState(initial.code);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const stored = useRef(initial);
  const draft = useRef(initial.code);
  const pending = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const dirty = code !== lab.code;

  const setCode = useCallback((value: string) => {
    draft.current = value;
    setCodeState(value);
  }, []);

  const save = useCallback(async () => {
    if (pending.current) return pending.current;
    if (draft.current === stored.current.code) return;
    setSaving(true);
    setError("");
    const operation = (async () => {
      try {
        while (draft.current !== stored.current.code) {
          const sent = draft.current;
          const data = await labRequest<{ lab: Lab }>(`labs/${stored.current.id}`, {
            ...jsonRequest("PUT", { code: sent, revision: stored.current.revision }),
            signal: AbortSignal.timeout(20_000),
          });
          stored.current = data.lab;
          if (mounted.current) setLab(data.lab);
        }
      } catch (reason) {
        if (mounted.current) setError(reason instanceof Error ? reason.message : "Unable to save your lab. Please retry.");
        throw reason;
      } finally {
        pending.current = null;
        if (mounted.current) setSaving(false);
      }
    })();
    pending.current = operation;
    return operation;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => { void save().catch(() => {}); }, 800);
    return () => clearTimeout(timer);
  }, [dirty, save]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (draft.current !== stored.current.code) { event.preventDefault(); event.returnValue = ""; }
    };
    const flush = () => { if (document.visibilityState === "hidden") void save().catch(() => {}); };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [save]);

  const upload = useCallback(async (file: File) => {
    setUploading(true);
    setError("");
    try {
      await save();
      const body = new FormData();
      body.append("file", file);
      body.append("revision", String(stored.current.revision));
      const data = await labRequest<{ lab: Lab }>(`labs/${stored.current.id}/homework`, {
        method: "POST", body, signal: AbortSignal.timeout(125_000),
      });
      stored.current = data.lab;
      if (mounted.current) setLab(data.lab);
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : "Unable to save homework. Please retry.");
      throw reason;
    } finally { if (mounted.current) setUploading(false); }
  }, [save]);

  return { lab, code, setCode, save, upload, saving, uploading, error, saved: code === lab.code && !uploading };
}
