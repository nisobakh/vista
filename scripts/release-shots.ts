/**
 * Release screenshots and smoke checks across three viewports, in a clean
 * browser profile (no extensions):
 *   npx vite-node --config vitest.config.ts scripts/release-shots.ts
 * Needs the app on BASE_URL (default http://localhost:3100). Writes
 * screenshots/release/<viewport>/ and screenshots/release/report.json.
 *
 * Checks: console errors and hydration warnings, horizontal overflow, and
 * that every internal link on the public pages returns 200.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const ROOT = path.resolve(__dirname, "..", "screenshots", "release");
const VIEWPORTS = [
  { id: "desktop-1440x900", width: 1440, height: 900 },
  { id: "laptop-1280x800", width: 1280, height: 800 },
  { id: "mobile-390x844", width: 390, height: 844, mobile: true },
];

const problems: string[] = [];
const notes: string[] = [];

async function overflow(page: Page, label: string) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  if (sw > cw) problems.push(`${label}: horizontal overflow ${sw}px in ${cw}px`);
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  for (const vp of VIEWPORTS) {
    const dir = path.join(ROOT, vp.id);
    fs.mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
      isMobile: !!vp.mobile,
      hasTouch: !!vp.mobile,
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    page.on("console", (m) => {
      const t = m.text();
      if (m.type() === "error" || /hydrat/i.test(t)) problems.push(`${vp.id} console ${m.type()}: ${t.slice(0, 160)}`);
    });
    page.on("pageerror", (e) => problems.push(`${vp.id} page error: ${String(e).slice(0, 160)}`));
    const hideDevBadge = () => page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    const shot = async (name: string, fullPage = false) => {
      await hideDevBadge();
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage });
    };

    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await overflow(page, `${vp.id} landing`);
    await shot("01-landing", true);

    await page.goto(`${BASE}/dashboard?demo=true`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /You can spend about/ }).waitFor();
    await overflow(page, `${vp.id} workspace`);
    await shot("02-workspace");
    await shot("02b-workspace-full", true);

    // Stress scenario: the fryer paid today with sales down 30%.
    await page.getByRole("button", { name: /Used fryer, paid today/ }).click();
    const slider = page.getByRole("slider", { name: /Change in sales/ });
    await slider.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
    await page.locator("section[aria-labelledby=decision-heading]").scrollIntoViewIfNeeded();
    await shot("03-stress-scenario");

    await page.getByRole("button", { name: "Why Vista says this" }).click();
    await page.getByRole("dialog").waitFor();
    await shot("04-evidence-drawer");
    await page.keyboard.press("Escape");

    await page.goto(`${BASE}/onboard`, { waitUntil: "networkidle" });
    await overflow(page, `${vp.id} onboarding`);
    await shot("05-onboarding", true);

    await page.goto(`${BASE}/methodology`, { waitUntil: "networkidle" });
    await overflow(page, `${vp.id} methodology`);
    await shot("06-methodology", true);
    await ctx.close();
  }

  // Internal links on the public pages.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const hrefs = new Set<string>();
  for (const p of ["/", "/onboard", "/methodology", "/dashboard?demo=true"]) {
    await page.goto(`${BASE}${p}`, { waitUntil: "networkidle" });
    for (const h of await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")!))) if (h.startsWith("/")) hrefs.add(h);
  }
  for (const h of hrefs) {
    const r = await page.request.get(`${BASE}${h}`);
    if (r.status() !== 200) problems.push(`link ${h}: HTTP ${r.status()}`);
    else notes.push(`link ${h}: 200`);
  }
  await browser.close();
  fs.writeFileSync(path.join(ROOT, "report.json"), JSON.stringify({ base: BASE, problems, notes }, null, 2) + "\n");
  console.log(notes.join("\n"));
  console.log(problems.length ? `\nPROBLEMS:\n${problems.join("\n")}` : "\nNo console errors, hydration warnings, overflow or broken links.");
  process.exit(problems.length ? 1 : 0);
})();
