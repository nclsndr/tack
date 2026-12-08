import { Schema } from "effect";

/** The project's docs need a fix first, such as invalid reader settings (`configuration`), or a saved source could not be read (`read`). */
export class ReaderSearchError extends Schema.TaggedError<ReaderSearchError>()(
  "ReaderSearchError",
  {
    kind: Schema.Literals(["configuration", "read"]),
    message: Schema.String,
  },
) {}

/** A path given to the figure check is missing (`path`), or a document could not be read (`read`). */
export class FigureCheckError extends Schema.TaggedError<FigureCheckError>()("FigureCheckError", {
  kind: Schema.Literals(["path", "read"]),
  message: Schema.String,
}) {}
