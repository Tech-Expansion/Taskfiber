/**
 * One place that opens the browser an E2E script runs in, so every script can run in every engine TaskFiber supports.
 * BROWSER (or the `name` argument):
 * - chrome, edge: the system's Chrome or Edge (playwright-core channels, no download);
 * - firefox, webkit: Playwright's builds (`npx playwright-core install firefox webkit`; with 1.65.2: Firefox 159 and
 *   WebKit 27.2, the engine of Safari);
 * - iphone: WebKit with the iPhone 13 profile (390×844, touch, mobile viewport);
 * - pixel: Chrome with the Pixel 7 profile (Android).
 * REDUCED_MOTION=1: every context prefers reduced motion (still 3D scenes).
 * CHROME_ARGS: one extra Chrome flag, e.g. --host-resolver-rules=MAP <host> <ip> while a new hostname is still
 * negatively cached by the local resolver.
 */
import { chromium, devices, firefox, webkit } from "playwright-core";

export const BROWSERS = ["chrome", "edge", "firefox", "webkit", "iphone", "pixel"];

/**
 * @param {string} [name]
 * @param {{ args?: string[], firefoxUserPrefs?: Record<string, unknown>, context?: import("playwright-core").BrowserContextOptions, headed?: boolean }} [opts]
 */
export async function openBrowser(name = process.env.BROWSER ?? "chrome", opts = {}) {
  if (!BROWSERS.includes(name)) throw new Error(`BROWSER must be one of ${BROWSERS.join(", ")}; got ${name}`);
  const headless = !opts.headed;
  const chromeArgs = [...(process.env.CHROME_ARGS ? [process.env.CHROME_ARGS] : []), ...(opts.args ?? [])];
  let browser;
  let profile = { viewport: { width: 1400, height: 900 } };
  if (name === "chrome" || name === "edge" || name === "pixel") {
    browser = await chromium.launch({ channel: name === "edge" ? "msedge" : "chrome", headless, args: chromeArgs });
  } else if (name === "firefox") {
    browser = await firefox.launch({ headless, firefoxUserPrefs: opts.firefoxUserPrefs });
  } else {
    browser = await webkit.launch({ headless });
  }
  if (name === "iphone") profile = devices["iPhone 13"];
  if (name === "pixel") profile = devices["Pixel 7"];
  // REDUCED_MOTION=1: the page sees prefers-reduced-motion (the 3D scenes draw one still frame), to compare their cost.
  if (process.env.REDUCED_MOTION === "1") profile = { ...profile, reducedMotion: "reduce" };
  const context = await browser.newContext({ ...profile, ...(opts.context ?? {}) });
  const isPhone = name === "iphone" || name === "pixel";
  /** Another context with the same device profile (e.g. with `reducedMotion`). */
  const newContext = (extra = {}) => browser.newContext({ ...profile, ...extra });
  return { browser, context, name, isPhone, newContext };
}
