import { z } from 'zod';

/**
 * What the model returns. Deliberately loose (no bounds): a value slightly out of
 * range must not cost the whole one-call scan — helpers.ts clamps and verifies.
 */
export const ConventionExtraction = z.object({
  candidates: z.array(
    z.object({
      category: z.string(),
      rule: z.string(),
      evidence_path: z.string(),
      evidence_snippet: z.string(),
      confidence: z.number(),
    }),
  ),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;
export type ExtractedCandidate = ConventionExtraction['candidates'][number];
