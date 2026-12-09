#!/usr/bin/env node
/**
 * Phone audit: opens every page a visitor can reach without a running node on a phone profile and fails on what makes
 * a phone hard to use:
 * - an input, select or text area under 16 px (iOS Safari zooms the page when one is focused);
 * - a button, link, tab or form control smaller than 44×44 px (Apple's minimum touch target). Links inside a sentence
 *   (`p a`) are exempt, as in WCAG 2.5.8;
 * - a page wider than the screen, or content cut off at its edge (wider than the screen but clipped by a parent).
 *
 *   BROWSER=iphone|pixel [ADMIN_TOKEN=…] node scripts/e2e/phone-audit.mjs [baseUrl]
 *
 * SHOTS_DIR: where to save a full-page screenshot of each page.
 */
import { openBrowser } from "./browsers.mjs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3200";
const name = process.env.BROWSER ?? "iphone";
const shots = process.env.SHOTS_DIR;
let failed = 0;

const { browser, context } = await openBrowser(name);
const page = await context.newPage();

async function audit(label) {
  await page.waitForTimeout(1_200);
  const r = await page.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth - innerWidth, small: [], inputs: [] };
    const seen = new Set();
    for (const el of document.querySelectorAll("a, button, [role=tab], [role=button], input, select, textarea")) {
      if (el.type === "hidden") continue;
      // A checkbox, radio or file input is tapped through its label.
      const target = ["checkbox", "radio", "file"].includes(el.type) ? (el.closest("label") ?? el) : el;
      if (seen.has(target)) continue;
      seen.add(target);
      const b = target.getBoundingClientRect();
      const st = getComputedStyle(target);
      if (b.width === 0 || b.height === 0 || st.visibility === "hidden" || st.display === "none") continue;
      if (target.closest("[aria-hidden=true]")) continue;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) && !["checkbox", "radio", "file"].includes(el.type) && parseFloat(getComputedStyle(el).fontSize) < 16)
        out.inputs.push(`${el.tagName.toLowerCase()}[${el.getAttribute("placeholder") ?? el.getAttribute("name") ?? el.type ?? ""}] ${getComputedStyle(el).fontSize}`);
      if (target.tagName === "A" && target.closest("p")) continue;
      if (b.height < 44 || b.width < 44) {
        const text = (target.getAttribute("aria-label") || target.textContent || target.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 30);
        out.small.push(`${target.tagName.toLowerCase()} "${text}" ${Math.round(b.width)}×${Math.round(b.height)}`);
      }
    }
    // Content cut off at the screen's edge: wider than the screen but clipped by a parent, so the page does not scroll
    // sideways and scrollWidth misses it. Inside a horizontal scroller (overflow-x auto) it is fine.
    out.clipped = [];
    const cut = new Set();
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("[data-scene-root], [aria-hidden=true], .sr-only, script, style")) continue;
      const st = getComputedStyle(el);
      if (st.position === "fixed" || st.display === "none" || st.visibility === "hidden") continue;
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0 || (b.right <= innerWidth + 1 && b.left >= -1)) continue;
      let a = el.parentElement;
      let scroller = false;
      while (a && a !== document.body) {
        const o = getComputedStyle(a).overflowX;
        if (o === "auto" || o === "scroll") {
          scroller = true;
          break;
        }
        a = a.parentElement;
      }
      if (scroller) continue;
      cut.add(el);
      if (!cut.has(el.parentElement)) out.clipped.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} "${(el.textContent || "").trim().slice(0, 24)}" ${Math.round(b.left)}..${Math.round(b.right)}`);
    }
    // Text wider than its own box (a long word in a narrow card): visible overflow, not a scroller, not truncated.
    out.spill = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("[data-scene-root], [aria-hidden=true], .sr-only, script, style, svg")) continue;
      const st = getComputedStyle(el);
      if (st.overflowX !== "visible" || st.display === "inline" || st.display === "none" || st.visibility === "hidden") continue;
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (hasText && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
        out.spill.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 28)}" ${el.scrollWidth}>${el.clientWidth}`);
    }
    return out;
  });
  // A sticky header must stay on screen while the page scrolls (an overflow rule on html/body breaks every sticky).
  r.headerTop = await page.evaluate(async () => {
    const header = document.querySelector("header.sticky");
    if (!header || document.documentElement.scrollHeight < innerHeight + 300) return null;
    scrollTo(0, 300);
    await new Promise((done) => setTimeout(done, 300));
    const top = header.getBoundingClientRect().top;
    scrollTo(0, 0);
    return top;
  });
  const ok = r.overflow <= 0 && r.inputs.length === 0 && r.small.length === 0 && r.clipped.length === 0 && r.spill.length === 0 && (r.headerTop === null || Math.abs(r.headerTop) <= 1);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  [${name}] ${label}`);
  if (r.overflow > 0) console.log(`      wider than the screen by ${r.overflow} px`);
  if (r.inputs.length) console.log(`      inputs under 16 px: ${r.inputs.join(" | ")}`);
  if (r.small.length) console.log(`      targets under 44 px (${r.small.length}): ${r.small.slice(0, 12).join(" | ")}`);
  if (r.headerTop !== null && Math.abs(r.headerTop) > 1) console.log(`      the sticky header scrolled away (top ${Math.round(r.headerTop)} px after scrolling 300 px)`);
  if (r.spill.length) console.log(`      text wider than its box (${r.spill.length}): ${r.spill.slice(0, 6).join(" | ")}`);
  if (r.clipped.length) console.log(`      cut off at the screen edge (${r.clipped.length}): ${r.clipped.slice(0, 6).join(" | ")}`);
  if (shots) await page.screenshot({ path: `${shots}/phone-${name}-${label.replace(/\W+/g, "-")}.png`, fullPage: true, scale: "css" });
}

try {
  await page.goto(base);
  await audit("landing");
  await page.goto(`${base}/developers`);
  await audit("developers, signed out");
  await page.goto(`${base}/work`);
  await audit("work, sign-in");
  await page.getByPlaceholder("Display name").fill(`Phone ${Date.now() % 10_000}`);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByPlaceholder("Node password").waitFor({ timeout: 30_000 }).catch(() => undefined);
  await audit("work, node password");
  const project = page.locator('a[href^="/work/"]').first();
  if (await project.count()) {
    await project.click();
    await page.waitForURL(/\/work\/.+/, { timeout: 15_000 }).catch(() => undefined);
    await audit("work, project");
  }
  // The developer page with data: a key just made (shown once) and a webhook (its secret, buttons and deliveries).
  await page.goto(`${base}/developers`);
  // "Create new key" opens a dialog that asks for a name, then shows the key once.
  await page.getByRole("button", { name: /create new key/i }).click();
  await page.getByLabel("Key name").fill("phone audit");
  await page.getByRole("button", { name: "Create key" }).click();
  await page.getByText(/shown only once/).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.getByRole("button", { name: "Done" }).click().catch(() => undefined);
  await page.getByPlaceholder("https://example.com/hooks/taskfiber").fill("https://example.com/taskfiber-phone-audit");
  await page.getByRole("button", { name: "Save webhook" }).click();
  await page.getByRole("button", { name: "Send test event" }).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await audit("developers, keys and webhook");
  await page.goto(`${base}/requester/new`);
  await audit("requester, new project");
  // An uploaded file shows a table of its items, each with a select for its gold answer.
  const file = page.locator('input[type=file][accept*="csv"]');
  if (await file.count()) {
    const rows = ["prompt,response_a,response_b,gold", ...Array.from({ length: 14 }, (_, i) => `Question ${i},Answer one,Answer two,${i < 12 ? "A" : ""}`)];
    await file.setInputFiles({ name: "items.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join(String.fromCharCode(10))) });
    await page.locator("select").first().waitFor({ timeout: 10_000 }).catch(() => undefined);
    await audit("requester, new project with an uploaded file");
  }
  await page.goto(`${base}/api/demo/login`);
  await page.waitForURL(/\/requester/, { timeout: 20_000 }).catch(() => undefined);
  await audit("requester, projects");
  await page.goto(`${base}/developers`);
  await audit("developers, demo requester");
  await page.goto(`${base}/requester`);
  const mine = page.locator('a[href^="/requester/"]:not([href="/requester/new"])').first();
  if (await mine.count()) {
    await mine.click();
    await page.waitForURL(/\/requester\/.+/, { timeout: 15_000 }).catch(() => undefined);
    await audit("requester, project");
  }
  await page.goto(`${base}/admin`);
  await audit("admin, sign-in");
  // ADMIN_TOKEN (optional): sign in and audit the operator view too.
  if (process.env.ADMIN_TOKEN) {
    await page.getByPlaceholder("ADMIN_TOKEN").fill(process.env.ADMIN_TOKEN);
    await page.getByPlaceholder("ADMIN_TOKEN").press("Enter");
    await page.getByText(/payments|channels/i).first().waitFor({ timeout: 20_000 }).catch(() => undefined);
    await audit("admin, overview");
  }
  // Landscape: a phone turned sideways is wider than the sm breakpoint but still a touch screen.
  const v = page.viewportSize();
  await page.setViewportSize({ width: v.height + (v.height < 700 ? 180 : 0), height: v.width });
  for (const [label, path] of [["landscape, work", "/work"], ["landscape, new project", "/requester/new"]]) {
    await page.goto(`${base}${path}`);
    await audit(label);
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} pages failed` : "all passed");
process.exit(failed ? 1 : 0);
