import { requireUser } from "@/lib/auth";
import { LogoutButton } from "@/components/logout-button";
import Link from "next/link";

export default async function Dashboard() {
  const user = await requireUser();
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-6">
        <Link href="/" className="text-xl font-bold tracking-tight">ZeceLaFP<span className="text-emerald-700">.</span></Link>
        <LogoutButton />
      </header>
      <section className="py-16">
        <p className="text-sm font-semibold uppercase tracking-widest text-emerald-800">Your workspace</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">Ready to work through it?</h1>
        <p className="mt-4 text-zinc-600">Signed in as <span className="font-medium text-zinc-900">{user.email}</span>.</p>
        <div className="mt-10 rounded-2xl border border-zinc-200 bg-white p-8">
          <h2 className="text-lg font-semibold">Your programming workspace starts here.</h2>
          <p className="mt-2 max-w-xl text-zinc-600">The code editor and mentor will live here. Your account is ready for the next step.</p>
        </div>
      </section>
    </main>
  );
}
