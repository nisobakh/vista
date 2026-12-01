import { NextResponse } from "next/server";

/**
 * Disabled in Phase 2.
 *
 * The previous version sent the raw uploaded CSV to GPT-4o and displayed the
 * model's own weekly cash figures. That broke two rules in CLAUDE.md: numbers
 * must come from the deterministic engine (lib/finance), and raw financial
 * transactions must not be sent to an external AI service. The old prompt is
 * in git history (app/api/analyze/route.ts before Phase 2).
 *
 * Phase 3 will replace this with a grounded endpoint that receives only
 * engine outputs and returns schema-validated, evidence-cited explanations.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "AI analysis is turned off while it is rebuilt to explain Vista's calculated numbers. All figures in the app come from Vista's own calculations.",
    },
    { status: 410 }
  );
}
