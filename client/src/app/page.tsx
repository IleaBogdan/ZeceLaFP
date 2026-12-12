import { Suspense } from "react";
import { PublicPage } from "@/components/public-page";
export default function Home() {
  return <Suspense fallback={<main className="page-loading">Loading your workspace…</main>}><PublicPage /></Suspense>;
}
