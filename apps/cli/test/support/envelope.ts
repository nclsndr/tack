import { Schema } from "effect";
import {
  PublicEnvelopeSchema,
  type PublicEnvelope,
} from "../../src/cli/envelope/public-outcome.ts";

const decodePublicEnvelope = Schema.decodeUnknownSync(PublicEnvelopeSchema);

/** Decodes printed text as the one public JSON envelope it must be. */
export const decodeEnvelope = (text: string): PublicEnvelope =>
  decodePublicEnvelope(JSON.parse(text));
