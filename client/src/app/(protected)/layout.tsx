import { Suspense } from "react";
import { requireUser } from "@/lib/auth";

async function AuthenticatedContent({ children }: { children: React.ReactNode }) {
  await requireUser();
  return children;
}

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p className="p-8">Checking your session…</p>}>
    <AuthenticatedContent>{children}</AuthenticatedContent>
  </Suspense>;
}
