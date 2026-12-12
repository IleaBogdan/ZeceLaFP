import { AuthForm } from "@/components/auth-form";
import Link from "next/link";
import { Suspense } from "react";

export default function Home() {
  return (
    <main className="min-h-screen bg-[#f7f8f5] text-zinc-900">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-7">
        <Link href="/" className="text-2xl font-bold tracking-tight">ZeceLaFP<span className="text-emerald-700">.</span></Link>
        <span className="text-sm text-zinc-500">Built for UBB FMI</span>
      </header>
      <div className="mx-auto grid max-w-6xl items-center gap-16 px-6 py-16 lg:grid-cols-[1.2fr_1fr] lg:py-24">
        <section>
          <p className="mb-6 text-sm font-semibold uppercase tracking-widest text-emerald-800">Fundamentals of Programming</p>
          <h1 className="max-w-xl text-5xl leading-tight font-semibold tracking-tight sm:text-6xl">The next step.<br /><span className="text-emerald-800">Yours to discover.</span></h1>
          <p className="mt-7 max-w-lg text-lg leading-8 text-zinc-600">Work through your code with a mentor beside you. Get questions, feedback, and hints that help you build your own solution.</p>
          <div className="mt-10 flex flex-wrap gap-3 text-sm text-emerald-900">
            {["Think it through", "Learn from mistakes", "Build confidence"].map((text) => (
              <span key={text} className="rounded-full border border-emerald-900/15 px-4 py-2">{text}</span>
            ))}
          </div>
        </section>
        <Suspense fallback={<p>Loading sign-in…</p>}><AuthForm /></Suspense>
      </div>
      <footer className="mx-auto max-w-6xl px-6 py-8 text-sm text-zinc-500">A Hermes Hackathon project.</footer>
    </main>
  );
}
