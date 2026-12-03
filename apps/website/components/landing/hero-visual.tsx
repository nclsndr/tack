import { hero } from "./content.ts";
import { fanOutLayouts, type Box, type FanOutLayout } from "./fan-out.ts";
import { useHeroBeats } from "./hero-beats.tsx";
import { MarkGlyph } from "./mark.tsx";

/** The box's frame. */
const frame = (box: Box) => ({ x: box.x, y: box.y, width: box.width, height: box.height, rx: 5 });

/** A wire at rest, and the light that runs along it when its part is lit. */
function Wire({
  d,
  part,
  dashed = false,
}: {
  readonly d: string;
  readonly part: "team" | "yours" | "agents" | "bundle";
  readonly dashed?: boolean;
}) {
  return (
    <>
      <path className="fan-wire" data-dashed={dashed} d={d} />
      <path className="fan-light" data-part={part} d={d} pathLength={1} />
    </>
  );
}

/** A source: a dot in its colour, which each cell repeats, its name and whose it is. */
function Source({ box, part }: { readonly box: Box; readonly part: "team" | "yours" }) {
  const { name, note } = hero.visual[part];
  return (
    <g className="fan-node" data-part={part}>
      <rect {...frame(box)} />
      <circle className="fan-dot" data-of={part} cx={box.x + 18} cy={box.y + 23} r={4.5} />
      <text className="fan-name" x={box.x + 32} y={box.y + 28}>
        {name}
      </text>
      <text className="fan-note" x={box.x + 32} y={box.y + 48}>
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
      <Wire d={layout.wires.sources[0]} part="team" />
      <Wire d={layout.wires.sources[1]} part="yours" />
      {layout.wires.agents.map((d) => (
        <Wire key={d} d={d} part="agents" />
      ))}
      <Wire d={layout.wires.bundle} part="bundle" dashed />
      <Source box={team} part="team" />
      <Source box={yours} part="yours" />
      <circle className="fan-mark" cx={mark.x} cy={mark.y} r={mark.radius} />
      <svg x={mark.x - 16} y={mark.y - 16} width={32} height={32} viewBox="0 0 32 32">
        <MarkGlyph className="fan-glyph" />
      </svg>
      {layout.columns.map((column, index) => (
        <text key={column.x} className="fan-note" x={column.x} y={column.y} textAnchor="middle">
          {hero.visual.agents[index]}
        </text>
      ))}
      {layout.rows.map((row, index) => (
        <g key={row.label.y}>
          <text className="fan-note" x={row.label.x} y={row.label.y}>
            {hero.visual.places[index]}
          </text>
          {row.cells.map((cell) => (
            <g key={cell.x} className="fan-cell">
              <rect {...frame(cell)} />
              <circle
                className="fan-dot"
                data-of="team"
                cx={cell.x + cell.width / 2 - 8}
                cy={cell.y + cell.height / 2}
                r={4.5}
              />
              <circle
                className="fan-dot"
                data-of="yours"
                cx={cell.x + cell.width / 2 + 8}
                cy={cell.y + cell.height / 2}
                r={4.5}
              />
            </g>
          ))}
        </g>
      ))}
      <g className="fan-bundle">
        <rect {...frame(bundle)} />
        <circle
          className="fan-dot"
          data-of="bundle"
          cx={bundle.x + 18}
          cy={bundle.y + 20}
          r={4.5}
        />
        <text className="fan-name" x={bundle.x + 32} y={bundle.y + 25}>
          {hero.visual.bundle.name}
        </text>
        <text className="fan-note" x={bundle.x + 32} y={bundle.y + 44}>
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
