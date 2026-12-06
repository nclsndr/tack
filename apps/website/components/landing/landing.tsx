import { agentPrompt } from "@tackup/agent-kit/prompts/landing";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Terminal } from "../terminal.tsx";
import { repositoryUrl } from "../site.ts";
import { closing, demo, docsHref, footer, getStarted, hero, questions } from "./content.ts";
import { CliDemo } from "./demo.tsx";
import { DraftingSheet } from "./drafting-sheet.tsx";
import { Features } from "./features.tsx";
import { HeroBeatsProvider, useHeroBeats } from "./hero-beats.tsx";
import { HeroFollow, HeroHeadline, HeroSheet, IntroFallback } from "./hero-intro.tsx";
import { HeroVisual } from "./hero-visual.tsx";
import { InlineCode } from "./inline-code.tsx";
import { landingMarkdown } from "./markdown.ts";
import { Mark } from "./mark.tsx";
import { Story } from "./story.tsx";

/** The features page, every feature by lens. */
const featuresHref = "/features";

/** Copies text to the clipboard and reports the result in a live region. */
function CopyButton({
  text,
  label,
  primary = false,
}: {
  readonly text: string;
  readonly label: string;
  readonly primary?: boolean;
}) {
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied.");
    } catch {
      setStatus("Select the text to copy it.");
    }
  };
  return (
    <span className="landing-copy">
      <button
        type="button"
        className={`landing-button landing-button-${primary === true ? "primary" : "quiet"}`}
        onClick={copy}
      >
        {label}
      </button>
      <span role="status" aria-live="polite" className="landing-copy-status">
        {status}
      </span>
    </span>
  );
}

/** Moves the selection through a tab list with the arrow, Home and End keys. */
function nextTab(event: KeyboardEvent, index: number, count: number) {
  if (event.key === "ArrowRight" || event.key === "ArrowDown") return (index + 1) % count;
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") return (index - 1 + count) % count;
  if (event.key === "Home") return 0;
  if (event.key === "End") return count - 1;
  return undefined;
}

/** A labelled set of tabs, each showing one panel. */
function Tabs({
  label,
  tabs,
  className,
}: {
  readonly label: string;
  readonly tabs: readonly { id: string; title: string; panel: ReactNode }[];
  readonly className: string;
}) {
  const [selected, setSelected] = useState(0);
  const select = (index: number) => {
    setSelected(index);
    document.getElementById(`${tabs[index]?.id}-tab`)?.focus();
  };
  return (
    <div className={className}>
      <div role="tablist" aria-label={label} className="landing-tablist">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            id={`${tab.id}-tab`}
            type="button"
            role="tab"
            aria-selected={index === selected}
            aria-controls={`${tab.id}-panel`}
            tabIndex={index === selected ? 0 : -1}
            className="landing-tab"
            onClick={() => setSelected(index)}
            onKeyDown={(event) => {
              const next = nextTab(event, index, tabs.length);
              if (next === undefined) return;
              event.preventDefault();
              select(next);
            }}
          >
            {tab.title}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          id={`${tab.id}-panel`}
          role="tabpanel"
          aria-labelledby={`${tab.id}-tab`}
          hidden={index !== selected}
          className="landing-tabpanel"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}

/** Where the header's Get started sends a visitor by default: the landing's own section. */
const getStartedHref = "/#get-started";

/**
 * Whether the page has scrolled past `marker`, a strip at its top: the header floats as a card from
 * then on. An observer watches the strip, so nothing runs on each scrolled frame.
 */
function useScrolledPast(marker: { readonly current: HTMLElement | null }) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const element = marker.current;
    if (element === null) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry !== undefined) setPast(entry.isIntersecting === false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [marker]);
  return past;
}

/** Without JavaScript nothing watches the scroll, so the card floats from the start. */
const headerFallback =
  ".landing-header-bar::before{opacity:1!important;transform:none!important;box-shadow:var(--landing-card-shadow-raised)!important}";

/**
 * The header stays at the top of the screen as the page scrolls, as the docs navigation does. At
 * the top of the page it sits flush on the hero; once the page leaves the top, a card pops out
 * behind it. It is the site header on the landing and on the features page, so its links name
 * their page and work from either one; on the landing they only scroll.
 */
export function Header({
  current,
  startHref = getStartedHref,
}: {
  readonly current?: "features";
  /** Where Get started leads; the landing's own section unless a page has its own. */
  readonly startHref?: string;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const floating = useScrolledPast(marker);
  return (
    <>
      <span ref={marker} className="landing-header-marker" aria-hidden="true" />
      <noscript>
        <style>{headerFallback}</style>
      </noscript>
      <header className="landing-header" data-floating={floating === true ? "true" : "false"}>
        <div className="landing-header-bar landing-shell">
          <a href="/" className="landing-wordmark" aria-label="Tack home">
            <Mark className="landing-mark" />
            <span>tack</span>
          </a>
          <nav aria-label="Main" className="landing-nav">
            <a href="/#demo">Demo</a>
            <a href={featuresHref} aria-current={current === "features" ? "page" : undefined}>
              Features
            </a>
            <a href={docsHref}>Docs</a>
            <a href={repositoryUrl}>GitHub</a>
          </nav>
          <a href={startHref} className="landing-button landing-button-primary">
            Get started
          </a>
        </div>
      </header>
    </>
  );
}

/** The hero's three messages, in audience order. The one the visual shows now is lit. */
function HeroMessages() {
  const { beat } = useHeroBeats();
  return (
    <ul className="hero-messages">
      {hero.messages.map((message, index) => (
        <li key={message.title} className="hero-message" data-lit={index === beat}>
          <h2>{message.title}</h2>
          <p>
            <InlineCode text={message.text} />
          </p>
        </li>
      ))}
    </ul>
  );
}

/**
 * The opening, on a blueprint sheet: the headline, one line, the two buttons and the free line
 * beside the visual, then the three messages the visual's beats light. The intro is timed in
 * `hero-intro-timeline.ts`.
 */
function Hero() {
  return (
    <section className="landing-hero" aria-labelledby="hero-title">
      <IntroFallback />
      <HeroSheet />
      <div className="landing-shell landing-hero-grid">
        <div className="landing-hero-copy">
          <HeroHeadline id="hero-title" text={hero.headline} />
          <HeroFollow part="lead">
            <p className="landing-lead">{hero.subhead}</p>
          </HeroFollow>
          <HeroFollow part="actions">
            <div className="landing-actions">
              <a href="#get-started" className="landing-button landing-button-primary">
                Get started
              </a>
              <CopyButton text={agentPrompt} label="Copy the agent prompt" />
            </div>
            <ul className="landing-free" aria-label="Facts">
              {hero.free.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
            <p className="landing-agents">{hero.agents}</p>
          </HeroFollow>
        </div>
        <HeroFollow part="visual">
          <HeroVisual />
        </HeroFollow>
        <HeroFollow part="messages" className="landing-hero-messages">
          <HeroMessages />
        </HeroFollow>
      </div>
    </section>
  );
}

/** The live demo, right before Get started: it opens with the prompt that section offers. */
function Demo() {
  return (
    <section id="demo" className="landing-section demo-section" aria-labelledby="demo-title">
      <div className="landing-shell">
        <h2 id="demo-title">{demo.heading}</h2>
        <p className="demo-lead">
          {demo.agent.intro} {demo.lead}
        </p>
        <CliDemo />
      </div>
    </section>
  );
}

/**
 * The sections after the hero, on one blueprint sheet that carries on from the hero's: the pinned
 * story plate, the metaphor of what Tack does, then the features, one line per part, each leading
 * to its section of the features page, then the demo.
 */
function AfterHero() {
  return (
    <DraftingSheet>
      <Story />
      <Features />
      <Demo />
    </DraftingSheet>
  );
}

function GetStarted() {
  return (
    <section id="get-started" className="landing-section" aria-labelledby="start-title">
      <div className="landing-shell landing-start">
        <div>
          <p className="landing-label">Get started</p>
          <h2 id="start-title">{getStarted.heading}</h2>
          <p className="landing-note">{getStarted.note}</p>
          <p className="landing-note">
            <InlineCode text={getStarted.teammate} />
          </p>
          <p className="landing-note">
            <a href={repositoryUrl} className="landing-button landing-button-quiet">
              {getStarted.source}
            </a>
          </p>
        </div>
        <Tabs
          label="Ways to start"
          className="landing-start-tabs"
          tabs={[
            {
              id: "start-agent",
              title: "Ask your agent",
              panel: (
                <>
                  <blockquote className="landing-prompt">
                    <InlineCode text={agentPrompt} />
                  </blockquote>
                  <CopyButton text={agentPrompt} label="Copy the prompt" primary />
                </>
              ),
            },
            {
              id: "start-manual",
              title: "Do it yourself",
              panel: (
                <>
                  <p>{getStarted.manualIntro}</p>
                  <Terminal commands={getStarted.commands} />
                  <CopyButton text={getStarted.commands.join("\n")} label="Copy the commands" />
                </>
              ),
            },
          ]}
        />
        <ul className="landing-reassurance" aria-label="Facts">
          {getStarted.facts.map((fact) => (
            <li key={fact.title}>
              <strong>{fact.title}</strong>
              <span>
                <InlineCode text={fact.text} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Questions() {
  return (
    <section className="landing-section" aria-labelledby="questions-title">
      <div className="landing-shell landing-questions">
        <h2 id="questions-title">Questions</h2>
        <div>
          {questions.map((item) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="landing-section landing-closing" aria-labelledby="closing-title">
      <div className="landing-shell">
        <h2 id="closing-title">{closing.heading}</h2>
        <p>{closing.text}</p>
        <a href="#get-started" className="landing-button landing-button-primary">
          Get started
        </a>
      </div>
    </section>
  );
}

/** The site footer, on the landing and on the features page. */
export function Footer() {
  return (
    <footer className="landing-footer">
      <div className="landing-shell landing-footer-row">
        <a href="/" className="landing-wordmark" aria-label="Tack home">
          <Mark className="landing-mark" />
          <span>tack</span>
        </a>
        <p>{closing.footerLine}</p>
        <nav aria-label="Footer" className="landing-footer-links">
          {footer.links.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}

/** The Tack landing page. It is always dark, whatever theme the docs use. */
export function Landing() {
  if (import.meta.env.SSG_MD === true) return <>{landingMarkdown()}</>;
  return (
    <div className="tack-theme-dark landing">
      <a href="#main" className="landing-skip">
        Skip to content
      </a>
      <Header />
      <main id="main">
        <HeroBeatsProvider>
          <Hero />
          <AfterHero />
        </HeroBeatsProvider>
        <GetStarted />
        <Questions />
        <Closing />
      </main>
      <Footer />
    </div>
  );
}
