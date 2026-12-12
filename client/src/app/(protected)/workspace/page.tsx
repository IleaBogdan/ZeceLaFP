import { requireUser } from "@/lib/auth";
import { LabManager } from "@/components/lab-manager";

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ lab?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const labId = typeof params.lab === "string" ? params.lab : undefined;
  return <LabManager key={labId ?? "labs"} email={user.email} labId={labId} />;
}
