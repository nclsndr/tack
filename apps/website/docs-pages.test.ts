import { adapterDescriptors } from "@tackup/cli/core";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { commandGroups } from "./components/command-groups.ts";
import {
  executableCommands,
  generatedSections,
  headingSlug,
  loadCommandTree,
  regenerateOverview,
  regeneratePage,
} from "./components/command-reference.ts";
import { groundRules, lenses, sharedAgents } from "./components/features-page/content.ts";
import { definingSentence, getStarted, questions } from "./components/landing/content.ts";
import { makeDemoSession, shellWords } from "./demo/demo-shell.ts";
import config from "./rspress.config.ts";

const docsRoot = new URL("./docs/docs/", import.meta.url);

/** Every docs page, as its route under `/docs/` and its source text. */
const pages = readdirSync(docsRoot, { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".mdx"))
  .map((path) => ({
    route: `/docs/${path.replace(/\.mdx$/u, "").replace(/(^|\/)index$/u, "$1")}`,
    text: readFileSync(new URL(path, docsRoot), "utf8"),
  }));

const pageText = (route: string): string => {
  const page = pages.find((candidate) => candidate.route === route);
  if (page === undefined) throw new Error(`No docs page at ${route}`);
  return page.text;
};

/**
 * The Tack commands a page shows: the `commands` of each `<Terminal>`, the lines of `sh` fences
 * and inline code, each starting with `tack `.
 */
const commandsOf = (page: string): ReadonlyArray<string> => {
  // The outputs a page exports are what Tack printed, not commands it shows.
  const text = page.replaceAll(/^export const \w+ = \[[\s\S]*?\]\.join\("\\n"\);$/gmu, "");
  const terminals = [...text.matchAll(/commands=\{\[([^\]]*)\]\}/gu)].flatMap((match) =>
    [...(match[1] ?? "").matchAll(/"([^"]*)"|'([^']*)'/gu)].map(
      (quoted) => quoted[1] ?? quoted[2] ?? "",
    ),
  );
  const fences = [...text.matchAll(/```sh\n([\s\S]*?)```/gu)].flatMap((match) =>
    (match[1] ?? "").split("\n"),
  );
  const inline = [...text.matchAll(/`(tack [^`]+)`/gu)].map((match) => match[1] ?? "");
  return [...terminals, ...fences, ...inline]
    .map((line) => line.replace(/\s+#.*$/u, "").trim())
    .filter((line) => line.startsWith("tack "));
};

/** The words of a command before `--`, where a script's own arguments start. */
const tackWords = (command: string) => {
  const words = shellWords(command);
  const end = words.indexOf("--");
  return end === -1 ? words : words.slice(0, end);
};

const escape = String.fromCharCode(27);
const plain = (text: string) => text.replaceAll(new RegExp(`${escape}\\[[0-9;]*m`, "g"), "");

/** Each distinct command the docs pages show. */
const commands = [...new Set(pages.flatMap((page) => commandsOf(page.text)))];

/**
 * A demo session whose machine turned docs and scripts on, so their commands are in its grammar.
 */
const sessionWithExtensions = async () => {
  const session = makeDemoSession();
  await session.run("tack state init", 100);
  await session.run("tack extension enable docs", 100);
  await session.run("tack extension enable scripts", 100);
  return session;
};

describe("docs page commands", () => {
  it("finds the commands of every guide", () => {
    expect(commands.length).toBeGreaterThan(60);
  });

  it.each(commands)("%s is a real command with real flags", async (command) => {
    // `--json` is a root flag every command takes; its help would print JSON, not the text view.
    const words = tackWords(command).filter((word) => word !== "--json");
    const session = await sessionWithExtensions();
    const help = plain((await session.run([...words, "--help"].join(" "), 100)).output);
    const header = /^tack help · (.+) · ✓ success$/mu.exec(help);
    expect(header, help).not.toBeNull();
    const path = header?.[1] ?? "";
    if (path === "root") {
      // A bare root command, such as `tack --version`, has only root flags.
      expect(words.slice(1).every((word) => word.startsWith("--"))).toBe(true);
    } else {
      expect(words.slice(1).join(" ").startsWith(path)).toBe(true);
    }
    for (const flag of words.filter((word) => word.startsWith("--")))
      expect(help).toMatch(new RegExp(`${flag}\\b`, "u"));
  });
});

describe("docs navigation", () => {
  const sidebar = config.themeConfig?.sidebar?.["/docs/"] ?? [];
  const links = JSON.stringify(sidebar)
    .match(/"link":"[^"]+"/gu)
    ?.map((link) => link.slice('"link":"'.length, -1));

  it("links every page from the sidebar, and only pages that exist", () => {
    expect(links?.toSorted()).toEqual(pages.map((page) => page.route).toSorted());
  });

  it("links every relative page link to a page that exists, and to a heading it has", () => {
    for (const page of pages) {
      for (const match of page.text.matchAll(/\]\((\.{1,2}\/[^)#]*|)(#[^)]*)?\)/gu)) {
        const base = page.route.endsWith("/") ? page.route : page.route.replace(/[^/]*$/u, "");
        const target =
          match[1] === ""
            ? page.route
            : new URL(match[1] ?? "", `https://tack.test${base}`).pathname;
        expect(
          pages.map((candidate) => candidate.route),
          `${page.route} links ${match[1]}`,
        ).toContain(target);
        const anchor = match[2]?.slice(1);
        if (anchor !== undefined)
          expect(anchorsOf(pageText(target)), `${page.route} links ${match[0]}`).toContain(anchor);
      }
    }
  });

  it("redirects every moved page to a page that exists", () => {
    const redirects = readFileSync(new URL("./docs/public/_redirects", import.meta.url), "utf8")
      .split("\n")
      .filter((line) => line.startsWith("/"))
      .map((line) => line.split(" "));
    const routes = pages.map((page) => page.route);
    expect(redirects.length).toBeGreaterThan(0);
    for (const [from, to] of redirects) {
      const page = (to ?? "").replace(/\.md$/u, "").replace(/\/index$/u, "/");
      expect(routes, `${from} redirects to ${to}`).toContain(page);
      expect(routes).not.toContain((from ?? "").replace(/\.md$/u, ""));
    }
  });
});

/** The anchors a page's headings get, as the docs site writes them. */
const anchorsOf = (page: string) =>
  [...page.replaceAll(/```[\s\S]*?```/gu, "").matchAll(/^#{2,4} (.+)$/gmu)].map((match) =>
    headingSlug((match[1] ?? "").replaceAll(/\[([^\]]*)\]\([^)]*\)/gu, "$1").replaceAll("`", "")),
  );

describe("command reference", async () => {
  const tree = await loadCommandTree();
  const commandPage = (slug: string) => pageText(`/docs/reference/commands/${slug}`);

  it("places every executable command on exactly one group page", () => {
    const placed = commandGroups.flatMap((group) => group.commands).toSorted();
    expect(placed).toEqual(
      executableCommands(tree)
        .map((node) => node.grammar.commandPath.join(" "))
        .toSorted(),
    );
  });

  it.each(commandGroups)("documents each command of $slug in a section, in order", (group) => {
    expect(generatedSections(commandPage(group.slug)).map((section) => section.command)).toEqual(
      group.commands,
    );
  });

  it.each(commandGroups)(
    "keeps the generated parts of $slug as the grammar writes them",
    (group) => {
      // Run `bun run commands:reference` to rewrite them.
      const page = commandPage(group.slug);
      expect(page).toBe(regeneratePage(page, tree));
    },
  );

  it("keeps the overview's command tables as the grammar writes them", () => {
    const page = pageText("/docs/reference/commands");
    expect(page).toBe(regenerateOverview(page, tree));
    for (const group of commandGroups) expect(page).toContain(`](./commands/${group.slug})`);
  });
});

describe("guides", () => {
  const guides = pages.filter((page) => page.route.startsWith("/docs/guides/"));

  it.each(guides)("$route shows its own recording once", ({ route, text }) => {
    const name = route.slice("/docs/guides/".length);
    expect([...text.matchAll(/<GuideVideo name="([^"]+)"/gu)].map((match) => match[1])).toEqual([
      name,
    ]);
  });
});

describe("features reference", () => {
  const text = pageText("/docs/features");

  it("has a section for each part of the features page, in its order", () => {
    const headings = [...text.matchAll(/^## (.+)$/gmu)].map((match) => match[1]);
    const names: ReadonlyArray<string> = lenses.map((lens) => lens.name);
    expect(headings.filter((heading) => heading !== undefined && names.includes(heading))).toEqual(
      names,
    );
  });

  it("lists what Tack does not do yet and does not do, as the features page does", () => {
    const section = (heading: string) =>
      text
        .split(`## ${heading}\n`)[1]
        ?.split("\n## ")[0]
        ?.split("\n")
        .flatMap((line) => /^- \*\*(.+?)\*\*/u.exec(line)?.[1] ?? []);
    expect(section(groundRules.notYetHeading)).toEqual(
      groundRules.notYet.map((limit) => limit.title),
    );
    expect(section(groundRules.limitsHeading)).toEqual(
      groundRules.limits.map((limit) => limit.title),
    );
  });

  it("names every adapter's project and user skill folders", () => {
    for (const adapter of adapterDescriptors) {
      expect(text).toContain(`\`${adapter.projectSkillDirectory.join("/")}\``);
      expect(text).toContain(`\`~/${adapter.userSkillDirectory.join("/")}\``);
    }
  });

  it("names the agent folders of exactly the adapters that take agents", () => {
    for (const adapter of adapterDescriptors) {
      if ("projectAgentDirectory" in adapter && adapter.projectAgentDirectory !== undefined) {
        expect(text).toContain(`\`${adapter.projectAgentDirectory.join("/")}\``);
        expect(text).toContain(`\`~/${adapter.userAgentDirectory?.join("/")}\``);
      }
    }
  });

  it("names exactly the agent harnesses that take hooks", () => {
    const takers = adapterDescriptors
      .filter(({ userHookSettings }) => userHookSettings !== undefined)
      .map(({ id }) => id);
    // The sentence names them by the harness each adapter serves.
    expect(takers).toEqual(["claude", "codex"]);
    expect(text.replaceAll(/\s+/gu, " ")).toContain("Claude Code and Codex also get [hooks]");
  });

  it("lists every agent reached through a shared folder, with its folder and scope", () => {
    for (const row of sharedAgents.rows) {
      const line = text.split("\n").find((candidate) => candidate.includes(`[${row.agent}]`));
      expect(line, row.agent).toBeDefined();
      expect(line).toContain(`(${row.href})`);
      expect(line).toContain(`\`${row.folder}\``);
      expect(line).toContain(row.scope);
    }
  });
});

describe("docs overview", () => {
  it("lists exactly the kinds `tack catalog --kind` takes in what Tack manages and what Tack is", () => {
    const choices = /^\| `--kind <choice>` .*One of (.+)\. \|$/mu.exec(
      pageText("/docs/reference/commands/selection").replaceAll(/ +\|$/gmu, " |"),
    )?.[1];
    const kinds = choices?.split(", ").map((kind) => kind.replaceAll("`", ""));
    const section = pageText("/docs/").split("## What Tack manages\n")[1]?.split("\n## ")[0] ?? "";
    const listed = [...section.matchAll(/^\| ([A-Z][a-z]+) +\|/gmu)]
      .map((match) => (match[1] ?? "").toLowerCase())
      .filter((name) => name !== "resource")
      .map((name) => (name === "docs" ? name : name.replace(/s$/u, "")));
    expect(kinds?.length).toBeGreaterThan(0);
    expect(listed.toSorted()).toEqual(kinds?.toSorted());
    // The sentence that says what Tack is names each of them too.
    const named = /combines the (.+) in the folders/u.exec(definingSentence)?.[1];
    for (const kind of kinds ?? []) expect(named).toContain(kind);
  });
});

describe("agent support", () => {
  const lines = pageText("/docs/harness-support").split("\n");
  /** The table rows whose first cell names `agent`, as their trimmed cells. */
  const rows = (agent: string) =>
    lines
      .filter((line) => line.startsWith(`| ${agent} `) || line.startsWith(`| [${agent}]`))
      .map((line) =>
        line
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
  const row = (agent: string) => rows(agent)[0];
  const names: Record<string, string> = {
    claude: "Claude Code",
    cline: "Cline",
    codex: "Codex",
    copilot: "GitHub Copilot CLI",
    cursor: "Cursor",
    gemini: "Gemini CLI",
    opencode: "OpenCode",
    pi: "Pi",
  };
  const code = (path: string) => `\`${path}\``;

  it.each(adapterDescriptors)("lists the $id adapter's folders", (adapter) => {
    const [skills, ...others] = rows(names[adapter.id] ?? adapter.id);
    const folders = (
      project: ReadonlyArray<string> | undefined,
      user: ReadonlyArray<string> | undefined,
    ) =>
      project === undefined || user === undefined
        ? []
        : [[code(adapter.id), code(project.join("/")), code(`~/${user.join("/")}`)]];
    expect(skills?.slice(1, 4)).toEqual(
      folders(adapter.projectSkillDirectory, adapter.userSkillDirectory)[0],
    );
    // The agents table, when the adapter links agents, then the hooks table, when it writes hooks.
    expect(others.map((cells) => cells.slice(1, 4))).toEqual([
      ...folders(adapter.projectAgentDirectory, adapter.userAgentDirectory),
      ...folders(
        adapter.projectHookSettings ?? adapter.sharedProjectHookSettings,
        adapter.userHookSettings,
      ),
    ]);
  });

  it.each(sharedAgents.rows)("lists $agent with its folder and scope", (shared) => {
    const cells = row(shared.agent);
    expect(cells?.[0]).toBe(`[${shared.agent}](${shared.href})`);
    expect(cells?.[1]).toBe(shared.scope === "User only" ? "-" : code(shared.folder));
    expect(cells?.[2]).toBe(shared.scope === "Project only" ? "-" : code(`~/${shared.folder}`));
    expect(cells?.[3]).toBe(`${shared.scope}${"note" in shared ? `, ${shared.note}` : ""}`);
  });
});

describe("network claims", () => {
  /** The commands that reach the network, which every sentence about it names. */
  const networkCommands = ["import add", "import check"];
  const copy = [
    ...pages.map(({ text }) => text),
    ...groundRules.rules.map(({ text }) => text),
    ...getStarted.facts.map(({ text }) => text),
    ...questions.map(({ answer }) => answer),
  ];
  const claims = copy
    .flatMap((text) => text.replaceAll(/\s+/gu, " ").split(/(?<=\.) /u))
    .filter((sentence) => /\breach(?:es)? the network\b/u.test(sentence));

  it("names every command that reaches the network wherever the site says which do", () => {
    expect(claims.length).toBeGreaterThan(0);
    for (const claim of claims)
      for (const command of networkCommands) expect(claim).toContain(command);
  });
});

describe("source format", () => {
  it("lists the hook settings files of exactly the adapters that take hooks", () => {
    const section =
      pageText("/docs/reference/tack-yaml").split("## Hooks\n")[1]?.split("\n## ")[0] ?? "";
    const rows = [...section.matchAll(/^\| `([a-z]+)` +\| `([^`]+)` +\| `([^`]+)`/gmu)].map(
      ([, ...cells]) => cells,
    );
    expect(rows).toEqual(
      adapterDescriptors.flatMap((adapter) => {
        const project = adapter.projectHookSettings ?? adapter.sharedProjectHookSettings;
        return adapter.userHookSettings === undefined || project === undefined
          ? []
          : [[adapter.id, `~/${adapter.userHookSettings.join("/")}`, project.join("/")]];
      }),
    );
  });
});

describe("docs privacy", () => {
  it("uses only the neutral example home", () => {
    for (const page of pages) {
      expect(page.text, page.route).not.toMatch(/\/Users\/(?!ada\b)|\/private\/|\/var\/folders/u);
    }
  });
});
