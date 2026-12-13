import { requireUser } from "@/lib/auth";
import { LabManager } from "@/components/lab-manager";
import { PracticeTest } from "@/components/practice-test";

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ lab?: string | string[]; test?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  if (typeof params.test === "string") return <PracticeTest key={params.test} testId={params.test} />;
  const labId = typeof params.lab === "string" ? params.lab : undefined;
  return <LabManager key={labId ?? "labs"} email={user.email} labId={labId} />;
}
