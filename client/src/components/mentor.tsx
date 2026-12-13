"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import type { useMentor } from "./use-mentor";
import type { LabRun } from "@/lib/labs";
import { MentorDiscussion } from "./mentor-discussion";

export function Mentor({ mentor, hasHomework, hasCode, labId, labRevision, saved, currentRun, onRunChange, onShowReview, onGoToLine }: {
  mentor: ReturnType<typeof useMentor>;
  hasHomework: boolean;
  hasCode: boolean;
  labId: string;
  labRevision: number;
  saved: boolean;
  currentRun?: LabRun;
  onRunChange: (run: LabRun) => void;
  onShowReview: (run: LabRun) => void;
  onGoToLine: (line: number) => void;
}) {
  const [revealed, setRevealed] = useState(-1);
  const [expanded, setExpanded] = useState(true);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const floating = useRef<HTMLElement>(null);
  const offset = useRef(0);
  const drag = useRef<{ pointerId: number; startY: number; startOffset: number } | null>(null);

  function moveTo(value: number) {
    const element = floating.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const rect = element.getBoundingClientRect();
    const bounds = parent.getBoundingClientRect();
    const baseTop = rect.top - offset.current;
    const top = Math.max(12, bounds.top + 12);
    const bottom = Math.max(top, Math.min(window.innerHeight, bounds.bottom) - rect.height - 12);
    offset.current = Math.max(top - baseTop, Math.min(bottom - baseTop, value));
    element.style.transform = `translateY(${offset.current}px)`;
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startOffset: offset.current };
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (current?.pointerId === event.pointerId) {
      moveTo(current.startOffset + event.clientY - current.startY);
    }
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    moveTo(offset.current + (event.key === "ArrowUp" ? -1 : 1) * (event.shiftKey ? 40 : 16));
  }

  useEffect(() => {
    const element = floating.current;
    if (!element) return;
    const keepInBounds = () => moveTo(offset.current);
    const observer = new ResizeObserver(keepInBounds);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    window.addEventListener("resize", keepInBounds);
    return () => { observer.disconnect(); window.removeEventListener("resize", keepInBounds); };
  }, []);
  const { review, phase, seconds, error } = mentor;
  const complete = saved && review?.complete === true;
  const needsHint = review?.status === "error" && revealed !== review.revision;
  const [acknowledged, setAcknowledged] = useState(-1);
  useEffect(() => {
    if (!review || needsHint || complete) return;
    const timer = setTimeout(() => setAcknowledged(review.revision), 5000);
    return () => clearTimeout(timer);
  }, [review, needsHint, complete]);
  const showFeedback = review && acknowledged !== review.revision;
  const avatar = complete ? "happy" : needsHint ? "sad" : phase === "reviewing" ? "review"
    : showFeedback ? review.status === "good" ? "happy" : "idea" : "review";
  const label = complete ? "Solution looks complete" : needsHint ? "Something to check" : phase === "reviewing" ? "Reviewing your code…"
    : showFeedback ? review.status === "good" ? "Good progress" : "A hint for you" : "Your mentor";
  const message = !saved ? "Your work is being saved before the next review." : error || (!hasHomework ? "Upload your homework and I’ll guide you as you write your own solution."
    : !hasCode ? "I have your homework. Write your first lines when you’re ready."
    : review ? needsHint ? review.message : review.hint || review.message
    : phase === "reviewing" ? "I’m checking your code against the homework. Keep thinking!"
    : "Take your time. I’ll check your progress at the next review.");

  return <aside ref={floating} className="mentor-floating" aria-label="Programming mentor" data-avatar={avatar} data-dragging={dragging}>
    <div className="mentor-bubble" id="mentor-bubble" hidden={!expanded}>
      <header><strong>{label}</strong><div className="mentor-header-actions">
        <button className="mentor-options-button" aria-label="Mentor options" title="Mentor options" aria-expanded={optionsOpen}
          aria-controls="mentor-options" onClick={() => setOptionsOpen(!optionsOpen)}>⚙</button>
        <button className="mentor-dismiss" aria-label="Collapse mentor" onClick={() => setExpanded(false)}>−</button>
      </div></header>
      {complete && review ? <MentorDiscussion key={`${labId}:${labRevision}`} labId={labId} revision={labRevision} initialRun={currentRun} onRunChange={onRunChange} onShowReview={onShowReview} />
        : <div role="status" aria-live="polite" aria-atomic="true"><p>{message}</p></div>}
      {!!review?.lines.length && <div className="mentor-lines" aria-label="Lines to check">
        {review.lines.map((line) => <button key={line} onClick={() => onGoToLine(line)}>Line {line} ↗</button>)}
      </div>}
      {needsHint ? <button className="button mentor-hint" onClick={() => { setRevealed(review.revision); setAcknowledged(-1); }}>Give me a hint</button>
        : showFeedback && !complete && <button className="text-button mentor-understood" onClick={() => setAcknowledged(review.revision)}>Got it</button>}
      {optionsOpen && <div className="mentor-controls" id="mentor-options">
        <label htmlFor="mentor-interval">Review every <strong>{mentor.interval}s</strong></label>
        <input id="mentor-interval" type="range" min="5" max="60" step="5" value={mentor.interval}
          onChange={(event) => mentor.setIntervalSeconds(Number(event.target.value))} aria-label="Seconds between mentor reviews" />
        <div className="mentor-timing"><span>{complete ? "Waiting for changes" : mentor.paused ? "Paused" : phase === "reviewing" ? "Checking…" : !hasHomework || !hasCode ? "Waiting for your code" : mentor.retrySeconds > 0 ? `Server cooldown · retry in ${mentor.retrySeconds}s` : `Next check in ${seconds}s`}</span>
          {!complete && <button onClick={() => mentor.setPaused(!mentor.paused)}>{mentor.paused ? "Resume" : "Pause"}</button>}</div>
      </div>}
    </div>
    <div className="mentor-character-wrap">
      <button className="mentor-drag-handle" aria-label="Move mentor up or down" title="Drag up or down, or use the arrow keys"
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
        onLostPointerCapture={() => { drag.current = null; setDragging(false); }} onKeyDown={moveWithKeyboard}>↕</button>
      <button className="mentor-character" aria-label={expanded ? "Collapse mentor hints" : "Open mentor hints"}
      aria-controls="mentor-bubble" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Image src={`/mentor/${avatar}.webp`} width={128} height={128} alt={`${avatar} mentor`} unoptimized draggable={false} />
      </button>
    </div>
  </aside>;
}
