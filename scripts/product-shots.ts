/**
 * Regenerates the product images used on the landing page from the running
 * app (sample data only):  npx vite-node --config vitest.config.ts scripts/product-shots.ts
 * Needs the app on BASE_URL (default http://localhost:3100).
 */
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const OUT = path.resolve(__dirname, "..", "public", "product");

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  // Hero: the workspace as it opens.
  const a = await browser.newPage({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await a.goto(`${BASE}/dashboard?demo=true`, { waitUntil: "networkidle" });
  await a.getByRole("heading", { name: /You can spend about/ }).waitFor();
  await a.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await a.waitForTimeout(400);
  await a.screenshot({ path: path.join(OUT, "vista-workspace.jpg"), type: "jpeg", quality: 82 });

  // Simulator: the used fryer, paid today (a shortfall), chart beside the verdict.
  const b = await browser.newPage({ viewport: { width: 1120, height: 1000 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await b.goto(`${BASE}/dashboard?demo=true`, { waitUntil: "networkidle" });
  await b.addStyleTag({ content: "nextjs-portal{display:none!important} header{position:static!important}" });
  await b.getByRole("button", { name: /Used fryer, paid today/ }).click();
  await b.waitForTimeout(400);
  const box = (await b.locator("section[aria-labelledby=decision-heading]").boundingBox())!;
  await b.screenshot({
    path: path.join(OUT, "vista-stress.jpg"),
    type: "jpeg",
    quality: 82,
    clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: 760 },
  });
  console.log("clip", Math.round((box.width + 16) * 2), "x", 1520);
  await browser.close();
})();
