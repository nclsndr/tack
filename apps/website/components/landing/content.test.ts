import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { existsSync } from "node:fs";
import {
  agentsFigure,
  groundRules,
  intro,
  lenses,
  sharedAgents,
} from "../features-page/content.ts";
import { repositoryUrl, siteUrl } from "../site.ts";
import {
  definingSentence,
  demo,
  features,
  footer,
  getStarted,
  hero,
  pageTitle,
  questions,
} from "./content.ts";
import { landingMarkdown } from "./markdown.ts";

/** A file of the repository, read from its root. */
const repoFile = (path: string) =>
  readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");

/** Text with its line breaks and runs of spaces folded into single spaces. */
const folded = (text: string) => text.replaceAll(/\s+/gu, " ");

/** The agent of every CLI adapter, from the features page's figure, which its test checks. */
const adapterAgents = agentsFigure.links.map((link) => link.agent);

describe("the hero", () => {
  it("names agents of CLI adapters under the lead line, then says there are more", () => {
    const [named = "", rest] = hero.agents.split(" and ");
    expect(rest).toBe("more.");
    for (const name of named.split(", ")) {
      expect(adapterAgents.filter((agent) => agent.startsWith(name))).toHaveLength(1);
    }
    expect(named.split(", ").length).toBeLessThan(adapterAgents.length);
  });

  it("draws only agents of CLI adapters in its visual", () => {
    for (const agent of hero.visual.agents) expect(adapterAgents).toContain(agent);
  });

  it("lights every part of its visual with at least one message", () => {
    const lit = new Set(hero.messages.flatMap((message) => [...message.lights]));
    expect([...lit].toSorted()).toEqual(["agents", "bundle", "team", "yours"]);
  });
});

describe("the features strip", () => {
  it("leads to each part of the features page, in its order and by its name", () => {
    expect(features.parts.map((part) => [part.id, part.name])).toEqual(
      lenses.map((lens) => [lens.id, lens.name]),
    );
  });

  it("names the agent harness of every CLI adapter in the Agent harnesses part", () => {
    const agents = features.parts.find((part) => part.id === "agents");
    for (const agent of adapterAgents) expect(agents?.line).toContain(agent);
  });

  it("counts the agent harnesses reached through a shared folder from the features page's table", () => {
    const agents = features.parts.find((part) => part.id === "agents");
    expect(agents?.line).toContain(`${sharedAgents.rows.length} more agent harnesses`);
  });
});

describe("the tagline, lead line and defining sentence", () => {
  const readme = folded(repoFile("README.md"));

  it("lead the README as they lead the landing page", () => {
    expect(readme).toContain(`<strong>${hero.headline}</strong>`);
    expect(readme).toContain(hero.subhead);
    expect(readme).toContain(hero.agents);
  });

  it.each(["package.json", "apps/cli/package.json"])("describe the package in %s", (path) => {
    expect(JSON.parse(repoFile(path)).description).toBe(definingSentence);
  });

  it("describe the package in the README npm shows", () => {
    expect(repoFile("apps/cli/npm-readme.md")).toContain(definingSentence);
  });

  it("say who runs Tack and what for, in the same words, in the page title too", () => {
    const line = "CLI your agents use to manage your skills and harness setup";
    for (const text of [hero.headline, pageTitle, definingSentence]) expect(text).toContain(line);
  });

  it("fit the description of a GitHub repository", () => {
    expect(definingSentence.length).toBeLessThanOrEqual(350);
  });

  it("open the docs overview", () => {
    const overview = folded(repoFile("apps/website/docs/docs/index.mdx"));
    expect(overview).toContain(`# Tack docs ${definingSentence}`);
  });
});

describe("the problem the site states", () => {
  /** Every line of copy on the landing page, the features page, the docs' own and the README. */
  const copy = [
    JSON.stringify([hero, features, questions, intro, lenses]),
    folded(repoFile("README.md")),
    folded(repoFile("apps/website/docs/docs/features.mdx")),
  ];

  it.each(["own folder", "its own place", "wherever your agents look"])(
    "is never that each agent looks in %s",
    (phrase) => {
      for (const text of copy) expect(text).not.toContain(phrase);
    },
  );

  it.each(["in one repository", "one folder of", "a repository you own", "One repository holds"])(
    "never puts the whole setup in a single source: %s",
    (phrase) => {
      for (const text of [...copy, definingSentence]) expect(text).not.toContain(phrase);
    },
  );

  it("says Tack combines personal and team sources, in the lead line and the defining sentence", () => {
    for (const text of [hero.subhead, definingSentence]) {
      expect(text).toMatch(/combine/iu);
      expect(text).toMatch(/team/u);
    }
  });

  it("names the team's pain, then one developer's, on the features page and in the README", () => {
    const team = "A team's skills end up copied";
    const alone = "Working alone,";
    for (const text of [intro.problem, folded(repoFile("README.md"))]) {
      expect(text).toContain(team);
      expect(text.indexOf(alone)).toBeGreaterThan(text.indexOf(team));
    }
  });
});

describe("the claims the site does not make", () => {
  const copy = [
    JSON.stringify([hero, features, questions, intro, lenses, groundRules]),
    definingSentence,
    folded(repoFile("README.md")),
    folded(repoFile("apps/website/docs/docs/index.mdx")),
    folded(repoFile("apps/website/docs/docs/features.mdx")),
  ];

  it.each([
    ["that it is the best", /\bbest\b(?!-)/iu],
    [
      "that an agent waits for a yes, which Tack does not enforce",
      /\b(?:after you (?:confirm|approve)|waits? for you)/iu,
    ],
  ])("is never %s", (_claim, pattern) => {
    for (const text of copy) expect(text).not.toMatch(pattern);
  });

  it("says which parts of a harness's config Tack leaves, in the question and the limits alike", () => {
    const answer = questions.find((item) => item.question.includes("whole harness config"))?.answer;
    const limit = groundRules.limits.find((item) => item.title.includes("other settings"))?.text;
    const docs = folded(repoFile("apps/website/docs/docs/features.mdx"));
    expect(docs).toContain(limit);
    for (const part of [/permissions/iu, /models/u, /AGENTS\.md/u]) {
      expect(answer).toMatch(part);
      expect(limit).toMatch(part);
    }
    expect(answer).toContain("does not write MCP servers yet");
    expect(groundRules.notYet.map((item) => item.title)).toContain("Write MCP server definitions.");
  });
});

describe("the landing page's problem", () => {
  it("is the features page's, the team's pain then one developer's, in the page and its twin", () => {
    expect(features.problem).toBe(intro.problem);
    expect(landingMarkdown()).toContain(intro.problem);
  });
});

describe("the install", () => {
  it("reads as published in the README", () => {
    expect(folded(repoFile("README.md"))).not.toContain("not yet published");
  });
});

describe("the landing page's twin", () => {
  const twin = landingMarkdown();

  it("carries the hero's messages and its free line", () => {
    for (const message of hero.messages) {
      expect(twin).toContain(`**${message.title}** ${message.text}`);
    }
    expect(twin).toContain(hero.free.join(" · "));
  });

  it("carries the facts of Get started and the way to the source", () => {
    for (const fact of getStarted.facts) expect(twin).toContain(`**${fact.title}** ${fact.text}`);
    expect(twin).toContain(`[${getStarted.source}](${repositoryUrl})`);
  });

  it("shows the demo after the features, right before Get started, as the page does", () => {
    const headings = [...twin.matchAll(/^## (.+)$/gmu)].map(([, heading]) => heading);
    const at = headings.indexOf(features.heading);
    expect(headings.slice(at, at + 3)).toEqual([
      features.heading,
      demo.heading,
      getStarted.heading,
    ]);
  });
});

describe("the footer", () => {
  it("links to the docs, the comparison and the repository", () => {
    expect(footer.links).toEqual([
      { label: "Docs", href: "/docs/" },
      { label: "Compare", href: "/docs/compare" },
      { label: "GitHub", href: repositoryUrl },
    ]);
  });

  it("leads to a comparison page that exists", () => {
    expect(existsSync(new URL("../../docs/docs/compare.mdx", import.meta.url))).toBe(true);
    expect(siteUrl("/docs/compare")).toBe("https://tackup.dev/docs/compare");
  });
});
