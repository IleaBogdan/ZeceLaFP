"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createMentorLoop, initialMentorState } from "@/lib/mentor";

export function useMentor(code: string, homework: string) {
  const router = useRouter();
  const [state, setState] = useState(initialMentorState);
  const [interval, setIntervalSeconds] = useState(10);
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
    loop.current?.update({ code, homework, revision: ++revision.current });
  }, [code, homework, router]);
  useEffect(() => { loop.current?.setSeconds(interval); }, [interval, router]);
  useEffect(() => { loop.current?.setPaused(paused); }, [paused, router]);

  return { ...state, interval, paused, setIntervalSeconds, setPaused };
}
