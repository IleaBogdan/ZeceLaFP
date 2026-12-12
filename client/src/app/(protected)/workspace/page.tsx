import { requireUser } from "@/lib/auth";
import { Workspace } from "@/components/workspace";
export default async function WorkspacePage() {
  const user = await requireUser();
  return <Workspace email={user.email} />;
}
