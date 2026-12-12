import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
const inter = localFont({ src: [
  { path: "./fonts/inter-400.ttf", weight: "400", style: "normal" },
  { path: "./fonts/inter-500.ttf", weight: "500", style: "normal" },
  { path: "./fonts/inter-600.ttf", weight: "600", style: "normal" },
  { path: "./fonts/inter-700.ttf", weight: "700", style: "normal" },
], variable: "--font-inter", display: "swap" });
const plex = localFont({ src: [
  { path: "./fonts/ibm-plex-mono-400.ttf", weight: "400", style: "normal" },
  { path: "./fonts/ibm-plex-mono-700.ttf", weight: "700", style: "normal" },
], variable: "--font-plex", display: "swap" });
export const metadata: Metadata = {
  title: "ZeceLaFP — Learn to solve it yourself",
  description: "A programming mentor for UBB FMI students learning Fundamentals of Programming.",
};
// Apply the saved theme before paint; no user-controlled content is interpolated.
const themeScript = `try{document.documentElement.dataset.theme=localStorage.getItem('zecelafp-theme')==='dark'?'dark':'light'}catch{}`;
export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en" className={`${inter.variable} ${plex.variable} antialiased`} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body>{children}</body></html>;
}
