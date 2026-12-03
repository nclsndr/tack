import { hero } from "./content.ts";
import { fanOutLayouts, type FanOutLayout } from "./fan-out.ts";
import { useHeroBeats } from "./hero-beats.tsx";
import { MarkGlyph } from "./mark.tsx";

/** A source: its path over the strand it starts, and whose it is under it. */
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
      <text className="fan-path" {...source.name} textAnchor={source.align}>
        {name}
      </text>
      <text className="fan-note" {...source.note} textAnchor={source.align}>
        {note}
      </text>
    </g>
  );
}

/** A strand at rest, and its light, which runs along it when its part is lit. */
function Strand({
  d,
  of,
  stage = 0,
}: {
  readonly d: string;
  readonly of: "team" | "yours" | "bundle";
  readonly stage?: 0 | 1 | 2;
}) {
  return (
    <>
      <path className="fan-strand" data-of={of} d={d} />
      <path className="fan-light" data-of={of} data-stage={stage} d={d} pathLength={1} />
    </>
  );
}

/** A keeper, the leather loop that strands pass through, level or upright. */
function Keeper({
  x,
  y,
  of,
  upright = false,
}: {
  readonly x: number;
  readonly y: number;
  readonly of: "place" | "bundle";
  readonly upright?: boolean;
}) {
  const [width, height] = upright === true ? [17, 7] : [7, 17];
  return (
    <rect
      className="fan-keeper"
      data-of={of}
      x={x - width / 2}
      y={y - height / 2}
      width={width}
      height={height}
      rx={3}
    />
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
  const { mark, cord } = layout;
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
      {layout.strands.map((strand) => (
        <Strand key={strand.d} {...strand} />
      ))}
      {cord.strands.map((d) => (
        <Strand key={d} d={d} of="bundle" />
      ))}
      <Source source={team} part="team" />
      <Source source={yours} part="yours" />
      <circle className="fan-mark" cx={mark.x} cy={mark.y} r={mark.radius} />
      <svg x={mark.x - 16} y={mark.y - 16} width={32} height={32} viewBox="0 0 32 32">
        <MarkGlyph className="fan-glyph" />
      </svg>
      {layout.keepers.map((keeper, index) => (
        <g key={keeper.y}>
          <Keeper {...keeper} of="place" />
          <text className="fan-name" {...layout.places[index]} textAnchor="middle">
            {hero.visual.places[index]}
          </text>
        </g>
      ))}
      {layout.agents.map((agent, index) => (
        <text key={agent.y} className="fan-agent" {...agent}>
          {hero.visual.agents[index % hero.visual.agents.length]}
        </text>
      ))}
      <g className="fan-bundle">
        <Keeper {...cord.keeper} of="bundle" upright={cord.upright} />
        <text className="fan-name" {...cord.name} textAnchor={cord.align}>
          {hero.visual.bundle.name}
        </text>
        <text className="fan-note" {...cord.note} textAnchor={cord.align}>
          {hero.visual.bundle.note}
        </text>
      </g>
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
