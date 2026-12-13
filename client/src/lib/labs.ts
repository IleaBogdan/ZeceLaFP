import type { MentorReview } from "./mentor";

export type Homework = {
  name: string; type: "markdown" | "text" | "pdf"; text: string;
  size: number; page_count: number | null;
};
export type Lab = {
  id: string; title: string; code: string; homework: Homework | null;
  homework_path: string | null;
  revision: number; review: MentorReview | null; created_at: string; updated_at: string;
};
export type LabSummary = Pick<Lab, "id" | "title" | "revision" | "review" | "updated_at"> & { completed: boolean };
export type AnswerAttempt = {
  id: string; answer: string; assessment: "correct" | "partial" | "incorrect";
  feedback: string; created_at: string;
};
export type DiscussionTurn = { id: string; question: string; attempts: AnswerAttempt[] };
export type LabRun = {
  id: string; lab_id: string; revision: number; code: string; homework: Homework;
  turns: DiscussionTurn[]; version: number; completed_at: string | null; created_at: string;
};

export class LabRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function labRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, { ...options, cache: "no-store" });
  if (response.status === 401) {
    window.location.assign("/?auth=login&next=" + encodeURIComponent(window.location.pathname + window.location.search));
    throw new LabRequestError("Please sign in again.", 401);
  }
  const data = await response.json();
  if (!response.ok) throw new LabRequestError(data.error || "Your lab could not be saved or loaded. Please retry.", response.status);
  return data as T;
}

export function jsonRequest(method: string, data: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

export type MistakeCategory = "syntax" | "logic" | "types" | "runtime" | "edge_cases" | "requirements" | "other";
export type ReviewEvent = {
  id: string; revision: number; status: "good" | "hint" | "error";
  category: MistakeCategory | "none"; message: string; hint: string; lines: number[];
  complete: boolean; created_at: string;
};
export type ReviewSnapshot = ReviewEvent & { code: string };
export type LabReviewReport = {
  run: LabRun; events: ReviewEvent[];
  categories: { id: MistakeCategory; label: string; count: number; practice: string }[];
  most_frequent: MistakeCategory[];
  summary: {
    recorded_checks: number; flagged_checks: number; guidance_checks: number; positive_checks: number;
    questions: number; answer_attempts: number; first_try_answers: number;
  };
};
