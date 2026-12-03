import { hero } from "./content.ts";
import { fanOutLayouts, type FanOutLayout } from "./fan-out.ts";
import { useHeroBeats } from "./hero-beats.tsx";
import { MarkGlyph } from "./mark.tsx";

/** A line at rest, and the light that runs along it when its part is lit. */
function Wire({
  d,
  part,
}: {
  readonly d: string;
  readonly part: "team" | "yours" | "agents" | "bundle";
}) {
  return (
    <>
      <path className="fan-wire" data-part={part} d={d} />
      <path className="fan-light" data-part={part} d={d} pathLength={1} />
    </>
  );
}

/** A source: its path over the line it starts, and whose it is under it. */
function Source({
  source,
  part,
}: {
  readonly source: FanOutLayout["sources"][number];
  readonly part: "team" | "yours";
}) {
  const { name, note } = hero.visual[part];
  return (
    <g className="fan-source" data-part={part}>
      <Wire d={source.wire} part={part} />
      <text className="fan-path" {...source.name} textAnchor={source.align}>
        {name}
      </text>
      <text className="fan-note" {...source.note} textAnchor={source.align}>
        {note}
      </text>
    </g>
  );
}

/** The visual in one layout. The stylesheet lights the parts that `data-lit` names. */
function Drawing({
  layout,
  name,
  lit,
}: {
  readonly layout: FanOutLayout;
  readonly name: keyof typeof fanOutLayouts;
  readonly lit: string;
}) {
  const { mark, bundle } = layout;
  const [team, yours] = layout.sources;
  return (
    <svg
      className="fan-out"
      data-layout={name}
      data-lit={lit}
      viewBox={`-1 -1 ${layout.width + 2} ${layout.height + 2}`}
      aria-hidden="true"
      focusable="false"
    >
      <Source source={team} part="team" />
      <Source source={yours} part="yours" />
      {layout.lanes.map((lane, index) => (
        <g key={lane.radius} className="fan-lane">
          <path d={lane.d} />
          <text className="fan-note" {...lane.name} textAnchor={layout.laneAlign}>
            {hero.visual.places[index]}
          </text>
        </g>
      ))}
      {layout.spokes.map((spoke, index) => (
        <g key={spoke.d}>
          <Wire d={spoke.d} part="agents" />
          <text className="fan-name" {...spoke.name} textAnchor={layout.spokeAlign}>
            {hero.visual.agents[index]}
          </text>
        </g>
      ))}
      {layout.links.map((link) => (
        <g key={link.team} className="fan-link">
          <path data-of="team" d={link.team} />
          <path data-of="yours" d={link.yours} />
        </g>
      ))}
      <g className="fan-bundle">
        <Wire d={bundle.wire} part="bundle" />
        <text className="fan-name" {...bundle.name} textAnchor={bundle.align}>
          {hero.visual.bundle.name}
        </text>
        <text className="fan-note" {...bundle.note} textAnchor={bundle.align}>
          {hero.visual.bundle.note}
        </text>
      </g>
      <circle className="fan-compass" cx={mark.x} cy={mark.y} r={mark.radius + 10} />
      <circle className="fan-mark" cx={mark.x} cy={mark.y} r={mark.radius} />
      <svg x={mark.x - 16} y={mark.y - 16} width={32} height={32} viewBox="0 0 32 32">
        <MarkGlyph className="fan-glyph" />
      </svg>
    </svg>
  );
}

/**
 * The hero's visual: the team's source and yours go through Tack into each agent of each project
 * and worktree, and one bundle goes to CI. It loops through one beat per message, lighting the
 * parts that message is about; the visitor can pause it. A wide drawing sits beside the copy, and
 * a tall one stacks on a phone. The reins into the story leave from the wide one's mark.
 */
export function HeroVisual() {
  const { beat, playing, toggle, visual } = useHeroBeats();
  const lit = hero.messages[beat]?.lights.join(" ") ?? "";
  const { mark, width, height } = fanOutLayouts.wide;
  return (
    <div ref={visual} className="hero-visual" data-playing={playing}>
      <div role="img" aria-label={hero.visual.label} className="hero-visual-drawing">
        <Drawing layout={fanOutLayouts.wide} name="wide" lit={lit} />
        <Drawing layout={fanOutLayouts.tall} name="tall" lit={lit} />
        <span
          className="hero-visual-origin"
          aria-hidden="true"
          style={{
            left: `${((mark.x + 1) / (width + 2)) * 100}%`,
            top: `${((mark.y + 1) / (height + 2)) * 100}%`,
          }}
        />
      </div>
      <button type="button" className="hero-visual-toggle" onClick={toggle}>
        {playing === true ? hero.visual.pause : hero.visual.play}
      </button>
    </div>
  );
}
