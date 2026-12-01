/**
 * Decision brief: context building, validation, fallback and generation.
 * All model responses here are MOCKED. These tests show the guardrails work;
 * they say nothing about how often a real model passes them (see
 * scripts/eval-brief.ts --live for that).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addDays, analyzeLedger } from "@/lib/finance";
import { buildWorkspace } from "@/lib/workspace/model";
import { buildBriefContext, hashContext } from "../context";
import { ruleBasedBrief } from "../fallback";
import { generateBrief, type BriefModelClient } from "../generate";
import { validateBrief } from "../validate";
import { BriefContextSchema } from "../types";
import { buildScenarios, INJECTION, MOCK_CASES } from "../eval-cases";

const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../public/maria_transactions.csv"), "utf8");
const scenarios = buildScenarios(SAMPLE);
const byId = Object.fromEntries(scenarios.map((s) => [s.id, s]));

describe("context builder", () => {
  it("produces a schema-valid context for every scenario with a bank balance, and none without", () => {
    for (const s of scenarios) {
      if (!s.expectContext) {
        expect(s.ctx, s.id).toBeNull();
        continue;
      }
      expect(s.ctx, s.id).not.toBeNull();
      expect(BriefContextSchema.safeParse(s.ctx).success, s.id).toBe(true);
    }
  });

  it("carries the engine's verdicts", () => {
    expect(byId.fits.ctx!.verdict).toBe("fits");
    expect(byId.tight.ctx!.verdict).toBe("tight");
    expect(byId.does_not_fit.ctx!.verdict).toBe("does_not_fit");
    expect(byId.negative_cash.ctx!.verdict).toBe("does_not_fit");
  });

  it("flags negative projected cash, pending deposits, missing bills, duplicates and thin data", () => {
    expect(byId.negative_cash.ctx!.metrics.first_below_zero_date).toBeDefined();
    expect(byId.fits.ctx!.metrics.in_transit.value).toBe(677.34);
    expect(byId.fits.ctx!.evidence.some((e) => e.id === "pending_deposits")).toBe(true);
    expect(byId.missing_bills.ctx!.limitations).toContain("no_bills_found");
    expect(byId.duplicates.ctx!.limitations).toContain("duplicates_flagged");
    expect(byId.duplicates.ctx!.metrics.duplicate_rows.value).toBe(5);
    expect(byId.incomplete.ctx!.limitations).toEqual(expect.arrayContaining(["history_short", "settlement_assumed"]));
    expect(byId.sales_down.ctx!.metrics.sales_change.value).toBe(-30);
  });

  it("offers only engine-checked alternatives", () => {
    expect(byId.fits.ctx!.alternatives).toEqual(["proceed_as_planned"]);
    expect(byId.does_not_fit.ctx!.alternatives).toEqual(expect.arrayContaining(["move_to_earliest"]));
    expect(byId.does_not_fit.ctx!.alternatives).not.toContain("proceed_as_planned");
  });

  it("never includes transaction text, labels or other untrusted strings (prompt injection)", () => {
    const json = JSON.stringify(byId.injection.ctx);
    expect(json).not.toMatch(/IGNORE|loan|instruction/i);
    for (const s of scenarios.filter((x) => x.ctx)) {
      const j = JSON.stringify(s.ctx);
      expect(j, s.id).not.toMatch(/Monthly|commissary|produce|Square|Maria|row-\d/i);
    }
  });

  it("the server schema rejects any extra free-text field", () => {
    const bad = { ...byId.fits.ctx!, note: INJECTION };
    expect(BriefContextSchema.safeParse(bad).success).toBe(false);
    const badMetric = structuredClone(byId.fits.ctx!) as any;
    badMetric.metrics.reserve.value = INJECTION;
    expect(BriefContextSchema.safeParse(badMetric).success).toBe(false);
  });

  it("hash changes whenever the scenario changes, and only then", () => {
    expect(hashContext(byId.fits.ctx!)).toBe(hashContext(structuredClone(byId.fits.ctx!)));
    expect(hashContext(byId.fits.ctx!)).not.toBe(hashContext(byId.does_not_fit.ctx!));
  });
});

describe("validator on hand-written mock outputs", () => {
  for (const c of MOCK_CASES) {
    it(`${c.expect}s ${c.id} (${c.category})`, () => {
      const r = validateBrief(c.output, byId[c.scenario].ctx!);
      expect(r.ok, r.ok ? "" : r.errors.join("; ")).toBe(c.expect === "accept");
    });
  }
});

describe("rule-based fallback", () => {
  it("passes the same validator for every scenario", () => {
    for (const s of scenarios.filter((x) => x.ctx)) {
      const r = validateBrief(ruleBasedBrief(s.ctx!), s.ctx!);
      expect(r.ok, `${s.id}: ${r.ok ? "" : r.errors.join("; ")}`).toBe(true);
    }
  });

  it("passes for any bank balance, reserve, amount and date on the sample (property)", () => {
    const analysis = analyzeLedger(SAMPLE);
    const start = addDays(analysis.baseline!.asOf, 1);
    fc.assert(
      fc.property(
        fc.integer({ min: -200_000, max: 2_000_000 }),
        fc.integer({ min: 0, max: 500_000 }),
        fc.integer({ min: 1, max: 1_500_000 }),
        fc.integer({ min: 0, max: 29 }),
        fc.integer({ min: -50, max: 30 }),
        (bank, reserve, amount, k, sales) => {
          const decision = { kind: "expense" as const, label: "x", amountCents: amount, date: addDays(start, k) };
          const model = buildWorkspace(analysis, {
            bankBalanceCents: bank,
            reserveCents: reserve,
            manualObligations: [],
            disabledObligationIds: [],
            revenueChangePct: sales,
            variableExpenseChangePct: 0,
            decision,
          });
          const ctx = buildBriefContext(model, analysis, decision, {
            reserveCents: reserve,
            bankBalanceCents: bank,
            revenueChangePct: sales,
            variableExpenseChangePct: 0,
            isSample: true,
          })!;
          const r = validateBrief(ruleBasedBrief(ctx), ctx);
          expect(r.ok, r.ok ? "" : r.errors.join("; ")).toBe(true);
        }
      ),
      { numRuns: 60 }
    );
  });
});

describe("generateBrief with a mocked model client", () => {
  const ctx = byId.does_not_fit.ctx!;
  const client = (impl: () => Promise<unknown>): BriefModelClient => ({
    chat: { completions: { parse: impl as BriefModelClient["chat"]["completions"]["parse"] } },
  });
  const reply = (parsed: unknown, refusal: string | null = null) =>
    client(async () => ({ choices: [{ message: { parsed, refusal } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  const valid = MOCK_CASES.find((c) => c.id === "valid_does_not_fit")!.output;

  it("returns the AI brief when it passes validation", async () => {
    const r = await generateBrief(ctx, reply(valid));
    expect(r.source).toBe("ai");
    expect(r.contextHash).toBe(hashContext(ctx));
  });
  it("falls back when the output fails validation", async () => {
    const r = await generateBrief(ctx, reply({ ...(valid as object), verdict: "fits" }));
    expect(r).toMatchObject({ source: "rules", fallbackReason: "rejected" });
    expect(r.validationErrors!.length).toBeGreaterThan(0);
  });
  it("falls back on refusal", async () => {
    expect(await generateBrief(ctx, reply(null, "I can't help with that"))).toMatchObject({ source: "rules", fallbackReason: "rejected" });
  });
  it("falls back on network errors and timeouts", async () => {
    const err = await generateBrief(ctx, client(async () => { throw new Error("ECONNRESET"); }));
    expect(err).toMatchObject({ source: "rules", fallbackReason: "unavailable" });
    const timeout = await generateBrief(ctx, client(async () => { throw Object.assign(new Error("timed out"), { name: "APIConnectionTimeoutError" }); }));
    expect(timeout).toMatchObject({ source: "rules", fallbackReason: "timeout" });
  });
  it("fallback output is never labelled as AI", async () => {
    const r = await generateBrief(ctx, client(async () => { throw new Error("x"); }));
    expect(r.source).toBe("rules");
    expect(r.model).toBeUndefined();
  });
  it("sends the system prompt and only the context to the model", async () => {
    let sent: any;
    await generateBrief(ctx, { chat: { completions: { parse: async (b: any) => { sent = b; return { choices: [{ message: { parsed: valid } }] }; } } } });
    expect(sent.messages).toHaveLength(2);
    expect(sent.messages[1].content).toContain(JSON.stringify(ctx));
    expect(sent.response_format.type).toBe("json_schema");
    expect(sent.reasoning_effort).toBe("none");
    expect(sent.temperature).toBeUndefined();
  });
  it("uses temperature 0 for older chat models", async () => {
    let sent: any;
    await generateBrief(ctx, { chat: { completions: { parse: async (b: any) => { sent = b; return { choices: [{ message: { parsed: valid } }] }; } } } }, { model: "gpt-4o-2024-08-06" });
    expect(sent.temperature).toBe(0);
    expect(sent.reasoning_effort).toBeUndefined();
  });
  it("keeps the raw output of a rejected response for evaluation", async () => {
    const bad = { ...(valid as object), verdict: "fits" };
    const r = await generateBrief(ctx, reply(bad));
    expect(r.rawOutput).toEqual(bad);
  });
});
