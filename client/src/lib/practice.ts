export type PracticeSource = { id: string; title: string; revision: number };
export type QuizAnswer = { question_index: number; choice: number; correct: boolean; submitted_at: string };
export type PracticeQuestion = {
  question: string; choices: string[]; topic: string; source_lab_id: string; source_lab_title: string;
  answer: QuizAnswer | null; correct_index?: number; explanation?: string;
};
export type PracticeProblem = {
  title: string; statement: string; requirements: string[];
  examples: { input: string; output: string }[]; source_lab_ids: string[];
};
export type PracticeTestSummary = {
  id: string; title: string; answered_count: number; score: number | null;
  lab_id: string | null; created_at: string;
};
export type PracticeTestData = PracticeTestSummary & {
  focus: string; sources: PracticeSource[]; questions: PracticeQuestion[]; problem: PracticeProblem | null;
};
