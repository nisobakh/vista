/**
 * Server-side brief generation: one structured-output call, validated, with a
 * rule-based fallback on any failure. The client interface is minimal so tests
 * and the eval harness can inject a mock.
 */
import { zodResponseFormat } from "openai/helpers/zod";
import { hashContext } from "./context";
import { ruleBasedBrief } from "./fallback";
import { PROMPT_VERSION, SYSTEM_PROMPT, userMessage } from "./prompt";
import { ModelBriefSchema, type BriefContext, type DecisionBrief } from "./types";
import { validateBrief } from "./validate";

/**
 * gpt-6-luna: OpenAI's listed replacement for the deprecated gpt-4o snapshots
 * (shutdown Jan 14, 2027), with Structured Outputs on Chat Completions.
 * Checked against developers.openai.com/api/docs on 2026-11-30.
 */
export const DEFAULT_MODEL = "gpt-6-luna";
export const TIMEOUT_MS = 15_000;
export const MAX_OUTPUT_TOKENS = 700;

/** The slice of the OpenAI client this module uses. */
export interface BriefModelClient {
  chat: {
    completions: {
      parse: (body: any, options?: { timeout?: number; signal?: AbortSignal }) => Promise<{
        choices: { message: { parsed: unknown | null; refusal?: string | null; content?: string | null } }[];
        model?: string;
        usage?: Usage | null;
      }>;
    };
  };
}

type Usage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  completion_tokens_details?: { reasoning_tokens?: number } | null;
};

export interface GenerateResult extends DecisionBrief {
  usage?: Usage | null;
  promptVersion: string;
  latencyMs?: number;
  /** Model id the provider reports having served (may be a dated snapshot). */
  servedModel?: string;
  /** The model's raw output when it was rejected. Server/eval use only; never returned to the browser. */
  rawOutput?: unknown;
}

/**
 * Sampling settings per model family. The gpt-6 models are reasoning models;
 * with reasoning off they answer directly, and temperature is not a documented
 * option, so it is not sent. Older chat models use temperature 0.
 */
export function modelSettings(model: string): Record<string, unknown> {
  return /^gpt-6/.test(model) ? { reasoning_effort: "none" } : { temperature: 0 };
}

function fallback(ctx: BriefContext, reason: DecisionBrief["fallbackReason"], errors?: string[]): GenerateResult {
  return {
    source: "rules",
    contextHash: hashContext(ctx),
    brief: ruleBasedBrief(ctx),
    fallbackReason: reason,
    validationErrors: errors,
    promptVersion: PROMPT_VERSION,
  };
}

export async function generateBrief(
  ctx: BriefContext,
  client: BriefModelClient,
  opts: { model?: string; timeoutMs?: number } = {}
): Promise<GenerateResult> {
  const model = opts.model ?? DEFAULT_MODEL;
  const started = Date.now();
  let response;
  try {
    response = await client.chat.completions.parse(
      {
        model,
        ...modelSettings(model),
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userMessage(ctx) },
        ],
        response_format: zodResponseFormat(ModelBriefSchema, "decision_brief"),
      },
      { timeout: opts.timeoutMs ?? TIMEOUT_MS }
    );
  } catch (e) {
    const name = (e as { name?: string })?.name ?? "";
    // The SDK's zod helper throws when the returned JSON doesn't match the schema.
    if (name === "ZodError")
      return { ...fallback(ctx, "rejected", [`schema: ${String((e as Error).message).slice(0, 200)}`]), latencyMs: Date.now() - started };
    return {
      ...fallback(ctx, /timeout|abort/i.test(name) ? "timeout" : "unavailable", [String((e as Error)?.message ?? e).slice(0, 200)]),
      latencyMs: Date.now() - started,
    };
  }
  const latencyMs = Date.now() - started;
  const served = { usage: response.usage, latencyMs, servedModel: response.model };
  const message = response.choices[0]?.message;
  if (!message || message.refusal)
    return { ...fallback(ctx, "rejected", [`model refused: ${message?.refusal ?? "no message"}`]), ...served, rawOutput: message?.refusal ?? null };
  const v = validateBrief(message.parsed, ctx);
  if (!v.ok) return { ...fallback(ctx, "rejected", v.errors), ...served, rawOutput: message.parsed ?? message.content ?? null };
  return {
    source: "ai",
    contextHash: hashContext(ctx),
    model,
    brief: v.brief,
    promptVersion: PROMPT_VERSION,
    ...served,
  };
}
