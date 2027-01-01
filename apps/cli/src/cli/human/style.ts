import { referenceFor, type ReferenceIndex } from "../../features/sources/resource-reference.ts";
import { sourceQualifier } from "../../domain/references/resource-reference.ts";

type Paint = (text: string) => string;

/** A resource address as the views receive it: always an exact identity. */
export type ReferenceAddress = {
  readonly sourceRegistrationId: string;
  readonly kind: string;
  readonly name: string;
};

/** Shared presentation settings for dedicated and generic human views. */
export type Style = {
  readonly bold: Paint;
  readonly dim: Paint;
  readonly red: Paint;
  readonly yellow: Paint;
  readonly green: Paint;
  readonly cyan: Paint;
  readonly width: number;
  readonly path: (absolutePath: string) => string;
  /** The shortest unambiguous reference for a resource: `review`, or `brain:review` on a clash. */
  readonly reference: (address: ReferenceAddress) => string;
  /** The source's label when it names it unambiguously, otherwise its registration ID. */
  readonly source: (registrationId: string) => string;
  /** Called with the commands a view lists under Next, so a caller can read what a view suggests. */
  readonly hint: (commands: ReadonlyArray<string>) => void;
  /** The directory `--state-dir` named, which every command listed under Next names again. */
  readonly stateDirectory?: string | undefined;
};

const paint =
  (enabled: boolean, open: number, close: number): Paint =>
  (value) =>
    enabled ? `\u001b[${open}m${value}\u001b[${close}m` : value;

const unpainted: Paint = (value) => value;

/**
 * The same style without color, for text a screen measures and cuts itself, such as the explorer's
 * panes.
 */
export const withoutColor = (style: Style): Style => ({
  ...style,
  bold: unpainted,
  dim: unpainted,
  red: unpainted,
  yellow: unpainted,
  green: unpainted,
  cyan: unpainted,
});

/** The same style with its references read from another catalog, such as one a report carries. */
export const withReferences = (style: Style, references: ReferenceIndex): Style => ({
  ...style,
  reference: (address) => referenceFor(references, address),
  source: (registrationId) => sourceQualifier(references, registrationId),
});

/** Builds style values once, leaving view functions pure. */
export const makeStyle = (options: {
  readonly color: boolean;
  readonly homeDirectory: string | undefined;
  /** The home folder with its symbolic links resolved, as project roots are; the same by default. */
  readonly canonicalHome?: string | undefined;
  readonly width: number;
  /** The catalog the references are read from; without it a reference keeps the registration ID. */
  readonly references?: ReferenceIndex;
  /** The directory `--state-dir` named. */
  readonly stateDirectory?: string | undefined;
}): Style => {
  const index = options.references;
  const homes = [options.homeDirectory, options.canonicalHome].filter((home) => home !== undefined);
  return {
    bold: paint(options.color, 1, 22),
    dim: paint(options.color, 2, 22),
    red: paint(options.color, 31, 39),
    yellow: paint(options.color, 33, 39),
    green: paint(options.color, 32, 39),
    cyan: paint(options.color, 36, 39),
    width: Math.max(40, Math.min(options.width, 160)),
    path: (absolutePath) => {
      const home = homes.find((each) => absolutePath.startsWith(`${each}/`));
      return home === undefined ? absolutePath : `~${absolutePath.slice(home.length)}`;
    },
    reference: (address) =>
      index === undefined
        ? `${address.sourceRegistrationId}:${address.name}`
        : referenceFor(index, address),
    source: (registrationId) =>
      index === undefined ? registrationId : sourceQualifier(index, registrationId),
    hint: () => undefined,
    stateDirectory: options.stateDirectory,
  };
};
