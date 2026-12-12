import Link from "next/link";
import { ThemeToggle } from "./theme-toggle";
const benefits = [
    ["Stay with the problem", "Keep prompts, examples, and lecture notes close without losing your place."],
    ["Write and test", "Work in a focused editor and see useful test results as you go."],
    ["Learn with a mentor", "Ask for a nudge, not an answer. Build confidence one step at a time."],
];
const steps = [
    ["Bring your assignment", "Upload a PDF or open a course quiz to get started."],
    ["Make your first attempt", "Write code and run tests in the same focused space."],
    ["Ask when you need a hint", "Use progressive prompts to find the next step yourself."],
];
const preview = ["def two_sum(nums, target):", "    seen = {}", "    for i, num in enumerate(nums):", "        complement = target - num", "        if complement in seen:", "            return [seen[complement], i]", "        seen[num] = i", "", "    return []"];
// Lightweight syntax highlighting for the static Python showcase.
function highlightPython(line: string) {
    const tokens = line.match(/\b[a-zA-Z_]\w*\b|\b\d+\b|[^\s]|\s+/g) ?? [];
    let previous = "";

    return tokens.map((token, i) => {
        let className = "";

        if (/^(def|for|in|if|return|else|elif|while)$/.test(token)) {
            className = "py-keyword";
        } else if (/^(True|False|None)$/.test(token)) {
            className = "py-constant";
        } else if (previous === "def" && /^[a-zA-Z_]\w*$/.test(token)) {
            className = "py-function";
        } else if (/^(enumerate|range|len|print|sum)$/.test(token)) {
            className = "py-builtin";
        } else if (/^\d+$/.test(token)) {
            className = "py-number";
        } else if (/^[a-zA-Z_]\w*$/.test(token)) {
            className = "py-variable";
        } else if (/^[()[\]{}]$/.test(token)) {
            className = "py-bracket";
        } else if (/^[=+\-*/<>]$/.test(token)) {
            className = "py-operator";
        }

        if (token.trim()) previous = token;
        return <span key={i} className={className || undefined}>{token}</span>;
    });
}

export function Landing() {
    return <main className="landing">
        <header className="landing-nav"><Link href="/" className="brand">ZeceLaFP</Link>
            <nav aria-label="Main navigation"><a href="#product">Product</a><a href="#how-it-works">How it works</a><a href="#for-students">For students</a></nav>
            <div className="nav-actions"><Link href="/?auth=login">Sign in</Link><Link href="/?auth=register" className="button primary">Get started</Link><ThemeToggle /></div>
        </header>
        <section className="hero section-wrap"><div className="hero-copy"><span className="eyebrow-pill">YOUR AI CODING WORKSPACE</span><h1>Learn to solve.<br />Not just to submit.</h1><p>A focused workspace for computer science students. Write your own code, test your thinking, and get the right hint when you need it.</p><div className="hero-actions"><Link className="button primary" href="/?auth=register">Start learning free&nbsp; →</Link><Link className="button" href="/workspace">Explore the workspace</Link></div><small>Built for thoughtful practice, not shortcuts.</small></div>
            <div className="workspace-preview" aria-label="Example of the coding workspace"><header><strong>Two Sum&nbsp; /&nbsp; Python</strong><span>●&nbsp; READY TO RUN</span></header><div className="preview-body"><div className="preview-code"><h3>SOLUTION.PY</h3><pre>{preview.map((line, i) => <span key={i}><span className="preview-line">{i + 1}</span>{highlightPython(line)}{"\n"}</span>)}</pre></div><aside><h3>✦ AI MENTOR</h3><h4>A small nudge</h4><p>What information could you store as you scan the list?</p><div className="preview-hint"><h3>HINT 1 OF 3</h3><p>Think about the value you need to find next.</p></div><Link href="/workspace">Request next hint&nbsp; →</Link></aside></div></div>
        </section>
        <section id="product" className="benefits section-wrap"><p className="eyebrow">A BETTER WAY TO PRACTICE</p><h2>Everything you need to think clearly.</h2><p className="section-description">One quiet place for the problem, your code, and the guidance that moves you forward.</p><div className="benefit-grid">{benefits.map(([title, description], i) => <article key={title}><span className="step-number">0{i + 1}</span><h3>{title}</h3><p>{description}</p></article>)}</div></section>
        <section id="how-it-works" className="how-it-works section-wrap"><div><p className="eyebrow">HOW IT WORKS</p><h2>From stuck to solved.</h2><p className="section-description">Practice at your pace, with support that meets you where you are.</p></div><ol>{steps.map(([title, description], i) => <li key={title}><span className="step-number">0{i + 1}</span><div><h3>{title}</h3><p>{description}</p></div></li>)}</ol></section>
        <section id="for-students" className="call-to-action section-wrap"><div><h2>Ready to make the next step?</h2><p className="section-description">Practice deliberately. Understand deeply. Keep moving.</p></div><Link href="/?auth=register" className="button primary">Create your workspace&nbsp; →</Link></section>
        <footer className="landing-footer section-wrap"><div><Link className="brand" href="/">ZeceLaFP</Link><p>Made for learning, one line at a time.</p><div className="footer-links"><span>Privacy</span><span>Terms</span><span>Contact</span></div></div></footer>
    </main>;
}
