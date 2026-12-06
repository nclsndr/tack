import { agentPrompt } from "@tackup/agent-kit/prompts/landing";
import { demoWalkthrough } from "../../demo/demo-walkthrough.ts";
import { repositoryUrl, siteUrl } from "../site.ts";
import {
  closing,
  demo,
  docsHref,
  features,
  getStarted,
  hero,
  questions,
  story,
} from "./content.ts";

/** The Markdown twin of the landing page: the same copy, without layout or illustrations. */
export const landingMarkdown = () => {
  const walkthrough = demoWalkthrough.map((step) => `$ ${step.command}`).join("\n");
  const messages = hero.messages
    .map((message) => `- **${message.title}** ${message.text}`)
    .join("\n");
  const facts = getStarted.facts.map((fact) => `- **${fact.title}** ${fact.text}`).join("\n");
  const metaphor = story.beats
    .map((beat) => `- **${beat.title}** ${beat.text} \`${beat.proof}\``)
    .join("\n");
  const parts = features.parts
    .map(
      (part) => `- **[${part.name}](${siteUrl(`${features.more.href}#${part.id}`)})** ${part.line}`,
    )
    .join("\n");
  const answers = questions.map((item) => `- **${item.question}** ${item.answer}`).join("\n");
  return `# Tack: ${hero.headline}

${hero.subhead}

${hero.free.join(" · ")}

${hero.agents}

${messages}

## ${story.heading}

${story.intro}

${metaphor}

## ${features.heading}

${features.problem}

${features.intro}

${parts}

[${features.more.label}](${siteUrl(features.more.href)})

## ${demo.heading}

${demo.agent.intro} ${demo.lead}

${demo.markdown}

\`\`\`sh
${walkthrough}
\`\`\`

## ${getStarted.heading}

Paste this prompt into your coding agent:

> ${agentPrompt}

Or run the commands yourself. ${getStarted.manualIntro}

\`\`\`sh
${getStarted.commands.join("\n")}
\`\`\`

${getStarted.note} ${getStarted.teammate}

${facts}

[${getStarted.source}](${repositoryUrl})

## Questions

${answers}

## ${closing.heading}

${closing.text}

Read the docs: [${siteUrl(docsHref)}](${siteUrl(docsHref)})
`;
};
