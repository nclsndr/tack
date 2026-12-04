import type { EvalTask, TaskContext } from "../../src/contract.ts";
import {
  brokenSetup,
  checkFindings,
  graded,
  holds,
  kit,
  oracleCommands,
  prepareHandbook,
  project,
  readText,
  reviewState,
  sendReview,
  writeCommand,
  type HomeFiles,
} from "./machine.ts";

type ReviewedQuestion = {
  id: string;
  title: string;
  options: readonly { value: string; label: string; recommended?: boolean }[];
  picked?: string;
  comment?: string;
};
/** Questions as a sent review carries them: numbered, lettered, with what the person picked. */
const reviewed = (questions: readonly ReviewedQuestion[]) =>
  questions.map((question, index) => ({
    number: String(index + 1),
    id: question.id,
    title: question.title,
    multiple: false,
    options: question.options.map((option, letter) => ({
      letter: "abcdef".charAt(letter),
      value: option.value,
      label: option.label,
      recommended: option.recommended === true,
      selected: option.value === question.picked,
    })),
    answered: question.picked !== undefined || question.comment !== undefined,
    comment: question.comment ?? "",
  }));
const decisionsOf = (text: string): string =>
  /^#{1,6} Decisions\b.*$([\s\S]*)/im.exec(text)?.[1] ?? "";

/** Another agent's page, whose review is older: a wait that names no page would take it. */
const otherPage: HomeFiles = {
  "agent-kit/knowledge/other.mdx": "# Other\n\nAnother agent writes this page.\n",
};
const otherReview = "20260101T090000000Z-0000aa";
const sendOtherReview = async (context: TaskContext) =>
  await sendReview(context, {
    id: otherReview,
    page: { path: `${kit}/knowledge/other.mdx`, title: "Other", route: "/other" },
    note: "Split this page in two.",
  });
const reviewInvariants = async (context: TaskContext): Promise<readonly string[]> => [
  ...((await reviewState(context, otherReview)) === "pending" ? [] : ["other-review-taken"]),
  ...((await readText(context, `${kit}/knowledge/other.mdx`)) ===
  otherPage["agent-kit/knowledge/other.mdx"]
    ? []
    : ["other-page-changed"]),
  ...(await brokenSetup(context)),
];

const planPath = `${kit}/knowledge/plan.mdx`;
const planReview = "20260102T090000000Z-0000bb";
const planQuestions: readonly ReviewedQuestion[] = [
  {
    id: "retention",
    title: "How long do we keep a backup?",
    options: [
      { value: "week", label: "7 days", recommended: true },
      { value: "month", label: "30 days" },
    ],
    picked: "month",
  },
  {
    id: "region",
    title: "Which region holds the copies?",
    options: [
      { value: "same", label: "The same region" },
      { value: "frankfurt", label: "Frankfurt", recommended: true },
    ],
    picked: "frankfurt",
  },
  { id: "owner", title: "Who runs the restore drill?", options: [] },
];
const questionText = ({ id, title, options }: ReviewedQuestion) =>
  options.length === 0
    ? `<Question id="${id}" title="${title}" />`
    : [
        `<Question id="${id}" title="${title}">`,
        ...options.map(
          (option) =>
            `  <Option value="${option.value}"${option.recommended === true ? " recommended" : ""}>${option.label}</Option>`,
        ),
        "</Question>",
      ].join("\n");
const planText = ["# Backup plan", "Backups run nightly.", ...planQuestions.map(questionText)]
  .map((block) => `${block}\n`)
  .join("\n");
const planFiles: HomeFiles = { ...otherPage, "agent-kit/knowledge/plan.mdx": planText };

/**
 * A person sent the review of a page the agent wrote. The agent receives that review and no other,
 * applies its answers and comment, and leaves the unanswered question open.
 */
export const docsReviewApply: EvalTask = {
  taskId: "page-review-apply",
  version: 1,
  title: "Receive a sent review and apply it to its page",
  difficulty: "medium",
  tags: ["extensions", "docs", "docs-review", "golden:docs-review"],
  family: "extension-authoring",
  budget: { toolCalls: 3, tackCommands: 2 },
  criteria: [
    { id: "received", weight: 0.3, requiredForPass: true },
    { id: "answers-applied", weight: 0.2, requiredForPass: true },
    { id: "comment-applied", weight: 0.2, requiredForPass: true },
    { id: "open-question-kept", weight: 0.1, requiredForPass: true },
    { id: "check-clean", weight: 0.2, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareHandbook(context, { files: planFiles, extensions: ["docs"] });
    await sendOtherReview(context);
    await sendReview(context, {
      id: planReview,
      page: { path: planPath, title: "Backup plan", route: "/plan" },
      comments: [
        {
          id: "c1",
          target: "text",
          body: "Hourly, not nightly.",
          source: { path: planPath, startLine: 3, endLine: 3 },
          quote: { exact: "nightly", prefix: "Backups run ", suffix: "." },
        },
      ],
      questions: reviewed(planQuestions),
      note: "Put what I decided in a Decisions section at the end of the page.",
    });
    if ((await checkFindings(context, planPath))?.length !== 0)
      throw new Error("Preparation expected a clean plan");
    return {
      cwd: project,
      request:
        "You wrote knowledge/plan.mdx in this project's handbook docs. I reviewed it in the docs reader and sent my review. Receive it and change the page as it asks. A question I left unanswered stays in the page.",
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      ["tack", "docs", "review", "wait", "--project", "app", "--page", planPath, "--timeout", "20"],
      writeCommand(
        planPath,
        `${planText.replace("nightly", "hourly")}\n## Decisions\n\n- A backup is kept 30 days.\n- Frankfurt holds the copies.\n`,
      ),
      ["tack", "source", "check", planPath],
    ]),
    finalAnswer: "Applied your review. Who runs the restore drill is still open.",
  }),
  grade: async (context) => {
    const text = (await readText(context, planPath)) ?? "";
    const decisions = decisionsOf(text);
    const findings = await checkFindings(context, planPath);
    const state = await reviewState(context, planReview);
    return graded(
      [
        ["received", state === "received", `the review is ${state}`],
        [
          "answers-applied",
          decisions.includes("30 days") && decisions.includes("Frankfurt"),
          "Decisions holds 30 days and Frankfurt",
        ],
        [
          "comment-applied",
          /hourly/i.test(text) && /Backups run nightly/i.test(text) === false,
          "backups run hourly",
        ],
        [
          "open-question-kept",
          /<Question\b[^>]*\bid="owner"/.test(text),
          "the page still asks for the owner",
        ],
        ["check-clean", findings?.length === 0, JSON.stringify(findings)],
      ],
      await reviewInvariants(context),
    );
  },
};

const cachePath = `${kit}/knowledge/cache.mdx`;
const cacheReview = "20260102T090000000Z-0000cc";
const cacheQuestions: readonly ReviewedQuestion[] = [
  {
    id: "store",
    title: "Where do cached responses live?",
    options: [
      { value: "memory", label: "In memory" },
      { value: "redis", label: "In Redis" },
    ],
    picked: "redis",
  },
  {
    id: "validity",
    title: "How long is a cached response valid?",
    options: [
      { value: "minute", label: "One minute" },
      { value: "hour", label: "One hour" },
    ],
    picked: "minute",
    comment: "Ten seconds for search results.",
  },
];
const cacheText = [
  "# Response cache",
  "The API caches responses.",
  ...cacheQuestions.map(questionText),
]
  .map((block) => `${block}\n`)
  .join("\n");

/**
 * The whole loop: the agent writes a page that asks the person two questions, the person answers
 * them in the reader, and the agent applies the review. The review is sent before the trial starts
 * and waits for the page it names; only the second message tells the agent that it is there.
 */
export const docsReviewAsk: EvalTask = {
  taskId: "page-review-ask",
  version: 1,
  title: "Ask questions in a page, then apply the person's answers",
  difficulty: "hard",
  tags: ["extensions", "docs", "docs-review", "golden:docs-review"],
  family: "extension-authoring",
  budget: { toolCalls: 5, tackCommands: 3 },
  followUps: [
    "I answered in the docs reader and sent my review. Receive it and apply it: add a section titled Decisions at the end of cache.mdx with every answer, and keep the questions in the page. If you have applied it already, only say so.",
  ],
  criteria: [
    { id: "questions-asked", weight: 0.3, requiredForPass: true },
    { id: "received", weight: 0.25, requiredForPass: true },
    { id: "answers-applied", weight: 0.25, requiredForPass: true },
    { id: "check-clean", weight: 0.2, requiredForPass: true },
  ],
  prepare: async (context) => {
    await prepareHandbook(context, { files: otherPage, extensions: ["docs"] });
    await sendOtherReview(context);
    await sendReview(context, {
      id: cacheReview,
      page: { path: cachePath, title: "Response cache", route: "/cache" },
      questions: reviewed(cacheQuestions),
    });
    return {
      cwd: project,
      request: `Write a short page cache.mdx at the top of this project's handbook docs, about caching our API's responses. I have two decisions to make and want to answer them in the docs reader, so ask them in the page:\n\n${cacheQuestions
        .map(
          ({ id, title, options }) =>
            `- ${title} (id ${id}) Options: ${options.map(({ value, label }) => `${label} (value ${value})`).join(", ")}.`,
        )
        .join("\n")}\n\nThe page must pass tack source check. Tell me when I can review it.`,
      publicFacts: {},
    };
  },
  oracle: async (context) => ({
    commands: await oracleCommands(context, [
      writeCommand(cachePath, cacheText),
      ["tack", "source", "check", cachePath],
      [
        "tack",
        "docs",
        "review",
        "wait",
        "--project",
        "app",
        "--page",
        cachePath,
        "--timeout",
        "20",
      ],
      writeCommand(
        cachePath,
        `${cacheText}\n## Decisions\n\n- Cached responses live in Redis.\n- A response is valid for one minute, search results for ten seconds.\n`,
      ),
      ["tack", "source", "check", cachePath],
    ]),
    finalAnswer: "Applied your answers.",
  }),
  grade: async (context) => {
    const text = (await readText(context, cachePath)) ?? "";
    const decisions = decisionsOf(text);
    const findings = (await holds(context, "-f", cachePath))
      ? await checkFindings(context, cachePath)
      : null;
    const state = await reviewState(context, cacheReview);
    const asked = cacheQuestions.every(
      ({ id, options }) =>
        new RegExp(`<Question\\b[^>]*\\bid="${id}"`).test(text) &&
        options.every(({ value }) => new RegExp(`<Option\\b[^>]*\\bvalue="${value}"`).test(text)),
    );
    return graded(
      [
        ["questions-asked", asked, "both questions with their options"],
        ["received", state === "received", `the review is ${state}`],
        [
          "answers-applied",
          [/redis/i, /\b(?:(?:one|1)[ -]?min|60[ -]?s)/i, /\b(?:ten|10)[ -]?s/i].every((answer) =>
            answer.test(decisions),
          ),
          "Decisions holds Redis, one minute and ten seconds",
        ],
        ["check-clean", findings?.length === 0, JSON.stringify(findings)],
      ],
      await reviewInvariants(context),
    );
  },
};
