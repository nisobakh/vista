import { NextResponse } from "next/server";
import OpenAI from "openai";
import { BriefContextSchema } from "@/lib/brief/types";
import { generateBrief, DEFAULT_MODEL } from "@/lib/brief/generate";
import { hashContext } from "@/lib/brief/context";
import { ruleBasedBrief } from "@/lib/brief/fallback";

/**
 * POST /api/brief — explain an already-calculated decision.
 *
 * Off by default. Live generation requires VISTA_LIVE_AI=on AND OPENAI_API_KEY
 * on the server. Even when on, the only server-side limit here is an
 * in-memory counter per instance, which is NOT sufficient abuse protection
 * on serverless hosting (each instance has its own memory). Keep
 * VISTA_LIVE_AI off in any public deployment until a shared limiter
 * (e.g. a KV store) or an auth gate exists. See BUILD_PLAN.md.
 *
 * The request carries only engine metrics and ids (BriefContextSchema is
 * strict: no free text, no transactions). Responses are validated before
 * they are returned; anything invalid becomes the rule-based brief.
 */

const MAX_BODY_BYTES = 16 * 1024;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 20; // per client IP, per server instance
const hits = new Map<string, number[]>();

function liveEnabled() {
  return process.env.VISTA_LIVE_AI === "on" && !!process.env.OPENAI_API_KEY;
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

export async function GET() {
  return NextResponse.json({ live: liveEnabled() });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Request too large." }, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const parsed = BriefContextSchema.safeParse((body as { context?: unknown })?.context);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid decision context.", issues: parsed.error.issues.slice(0, 5).map((i) => i.path.join(".")) }, { status: 400 });
  }
  const ctx = parsed.data;

  if (!liveEnabled()) {
    return NextResponse.json(
      { source: "rules", contextHash: hashContext(ctx), brief: ruleBasedBrief(ctx), fallbackReason: "disabled" },
      { status: 200 }
    );
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) {
    return NextResponse.json(
      { source: "rules", contextHash: hashContext(ctx), brief: ruleBasedBrief(ctx), fallbackReason: "rate_limited" },
      { status: 429 }
    );
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
  const result = await generateBrief(ctx, client, { model: process.env.VISTA_AI_MODEL || DEFAULT_MODEL });
  // Don't leak raw validation details or provider errors to the client beyond a count.
  const { validationErrors, rawOutput, usage, servedModel, ...rest } = result;
  void rawOutput; void usage; void servedModel;
  if (validationErrors?.length) console.warn("[brief] fallback", result.fallbackReason, validationErrors);
  return NextResponse.json({ ...rest, validationErrorCount: validationErrors?.length ?? 0 });
}
