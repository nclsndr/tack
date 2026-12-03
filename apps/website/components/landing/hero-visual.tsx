import { hero } from "./content.ts";
import { fanOutLayouts, type FanOutLayout } from "./fan-out.ts";
import { useHeroBeats } from "./hero-beats.tsx";
import { MarkGlyph } from "./mark.tsx";

type Part = "team" | "yours" | "agents" | "bundle";

/** A line at rest, and the light that runs along it when its part is lit. */
function Wire({
  d,
  part,
  className = "fan-wire",
  next = false,
}: {
  readonly d: string;
  readonly part: Part;
  readonly className?: string;
  /** Whether the line carries on from another, so its light starts after that one's. */
  readonly next?: boolean;
}) {
  return (
    <>
      <path className={className} d={d} />
      <path className="fan-light" data-part={part} data-next={next} d={d} pathLength={1} />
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
      <circle cx={source.start.x} cy={source.start.y} r={3} />
      <text className="fan-path" {...source.name} textAnchor={source.align}>
        {name}
      </text>
      <text className="fan-note" {...source.note} textAnchor={source.align}>
        {note}
      </text>
    </g>
  );
}

/** How far each arm of a corner mark reaches. */
const arm = 10;

/** The bundle, framed by the drafting marks of the page's other frames. */
function Bundle({ box }: { readonly box: FanOutLayout["bundle"] }) {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const { name, note } = hero.visual.bundle;
  return (
    <g className="fan-bundle">
      <path
        className="fan-corners"
        d={[
          `M ${box.x} ${box.y + arm} V ${box.y} H ${box.x + arm}`,
          `M ${right - arm} ${box.y} H ${right} V ${box.y + arm}`,
          `M ${right} ${bottom - arm} V ${bottom} H ${right - arm}`,
          `M ${box.x + arm} ${bottom} H ${box.x} V ${bottom - arm}`,
        ].join(" ")}
      />
      <text className="fan-name" x={box.x + 20} y={box.y + 33}>
        {name}
      </text>
      <text className="fan-note" x={right - 20} y={box.y + 33} textAnchor="end">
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
  const { mark, wires } = layout;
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
      {wires.guides.map((d) => (
        <path key={d} className="fan-guide" d={d} />
      ))}
      <Wire d={wires.sources[0]} part="team" />
      <Wire d={wires.sources[1]} part="yours" />
      {wires.agents.map((d) => (
        <Wire key={d} d={d} part="agents" />
      ))}
      {wires.runs.map((d) => (
        <Wire key={d} d={d} part="agents" next />
      ))}
      <Wire d={wires.bundle} part="bundle" className="fan-wire fan-wire-dashed" />
      <Source source={team} part="team" />
      <Source source={yours} part="yours" />
      <circle className="fan-compass" cx={mark.x} cy={mark.y} r={mark.radius + 9} />
      <circle className="fan-mark" cx={mark.x} cy={mark.y} r={mark.radius} />
      <svg x={mark.x - 16} y={mark.y - 16} width={32} height={32} viewBox="0 0 32 32">
        <MarkGlyph className="fan-glyph" />
      </svg>
      {layout.agents.map((agent, index) => (
        <text key={agent.x} className="fan-name" {...agent} textAnchor="middle">
          {hero.visual.agents[index]}
        </text>
      ))}
      {layout.places.map((place, index) => (
        <text key={place.y} className="fan-note" {...place}>
          {hero.visual.places[index]}
        </text>
      ))}
      {layout.crossings.map((crossing) => (
        <g key={`${crossing.x} ${crossing.y}`} className="fan-buckle">
          <circle data-of="team" cx={crossing.x} cy={crossing.y} r={5.5} />
          <circle data-of="yours" cx={crossing.x} cy={crossing.y} r={2.25} />
        </g>
      ))}
      <Bundle box={layout.bundle} />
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
