"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Lab } from "@/lib/labs";
import { createMentorLoop, DEFAULT_REVIEW_INTERVAL, initialMentorState } from "@/lib/mentor";

export function useMentor(code: string, homework: string, lab: Lab, enabled: boolean) {
  const router = useRouter();
  const [state, setState] = useState(initialMentorState);
  const [interval, setIntervalSeconds] = useState(DEFAULT_REVIEW_INTERVAL);
  const [paused, setPaused] = useState(false);
  const loop = useRef<ReturnType<typeof createMentorLoop> | null>(null);
  const revision = useRef(0);

  useEffect(() => {
    const controller = createMentorLoop({
      onChange: setState,
      onUnauthorized: () => router.replace("/?auth=login&next=/workspace"),
      isVisible: () => document.visibilityState === "visible",
    });
    loop.current = controller;
    return () => { controller.stop(); loop.current = null; };
  }, [router]);

  useEffect(() => {
    loop.current?.update({ code, homework, revision: ++revision.current, lab_id: lab.id, lab_revision: lab.revision },
      lab.review);
  }, [code, homework, lab.id, lab.revision, lab.review, router]);
  useEffect(() => { loop.current?.setSeconds(interval); }, [interval, router]);
  useEffect(() => { loop.current?.setPaused(paused || !enabled); }, [paused, enabled, router]);

  return { ...state, interval, paused, setIntervalSeconds, setPaused };
}
