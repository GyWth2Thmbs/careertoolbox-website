/*
 * Local QA for the Career Toolbox static site.
 * Run: npm install && npx playwright install chromium && npm run qa
 *
 * Starts a local static server, loads every page at 390x844 and 1280x800,
 * checks console errors, requests, images, links, touch sizes, overflow,
 * headings/landmarks, and writes screenshots plus a JSON report to qa/site/.
 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "qa", "site");
const PAGES = ["index.html", "privacy.html", "terms.html", "support.html"];
const EXPECTED_APPS = {
  hvac: "https://equipment-tracker-tau.vercel.app",
  plumbing: "https://plumbing-helper.vercel.app",
  electrical: "https://electrician-helper.vercel.app"
};
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

const normalizeUrl = (value) => String(value || "").replace(/\/+$/, "");
// Personal and internal names that must not appear in shipped files or pages.
// Written with character classes so this file stays clean under the same scan.
const REMOVED_NAMES = /n[i]k|cl[a]rk|m[a]v|b[u]ffy|w[i]zard|sl[i]der|co[u]gar|w[a]rl[o]ck|h[o]ndo|g[o]ose|ph[o]enix/i;
const SHIPPED_EXT = new Set([".html", ".js", ".mjs", ".css", ".json"]);
const SKIP_DIRS = new Set(["node_modules", ".git"]);
const failures = [];
const fail = (message) => {
  failures.push(message);
  console.log(`FAIL ${message}`);
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, "http://127.0.0.1");
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith("/")) rel += "index.html";
        const file = path.resolve(ROOT, "." + rel);
        if (!file.startsWith(ROOT + path.sep)) {
          res.writeHead(403).end("Forbidden");
          return;
        }
        const data = await fs.readFile(file);
        res.writeHead(200, {
          "content-type": TYPES[path.extname(file)] || "application/octet-stream",
          "cache-control": "no-store"
        });
        res.end(data);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function checkExternal(href) {
  const tryFetch = async (method) => {
    const response = await fetch(href, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; CareerToolboxSiteQA/1.0)" }
    });
    await response.body?.cancel();
    return response.status;
  };
  try {
    let status = await tryFetch("GET");
    if (status >= 400) {
      try { status = await tryFetch("HEAD"); } catch { /* keep GET status */ }
    }
    return { href, status, ok: status >= 200 && status < 400 };
  } catch (error) {
    return { href, status: null, ok: false, error: String(error.message || error) };
  }
}

// Scan the shipped text files for removed personal or internal names.
async function scanShippedFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await scanShippedFiles(path.join(dir, entry.name));
      continue;
    }
    if (!SHIPPED_EXT.has(path.extname(entry.name))) continue;
    const file = path.join(dir, entry.name);
    const text = await fs.readFile(file, "utf8");
    if (REMOVED_NAMES.test(text)) fail(`file ${path.relative(ROOT, file)} contains a removed personal or internal name`);
  }
}
await scanShippedFiles(ROOT);

const server = await startServer();
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}/`;
await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  pages: {},
  screenshots: [],
  internalLinks: [],
  externalLinks: [],
  summary: {}
};

// Read the one data file in a browser context so the check uses what the site uses.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(BASE + "index.html", { waitUntil: "networkidle" });
  report.config = await page.evaluate(() => window.CAREER_TOOLBOX);
  await context.close();
}

for (const key of Object.keys(EXPECTED_APPS)) {
  const actual = report.config?.apps?.[key]?.url;
  if (normalizeUrl(actual) !== normalizeUrl(EXPECTED_APPS[key])) {
    fail(`site-data.js app "${key}" is ${actual}, expected ${EXPECTED_APPS[key]}`);
  }
}

const viewports = [
  { name: "phone", width: 390, height: 844, screenshot: true },
  { name: "desktop", width: 1280, height: 800, screenshot: false }
];

const allInternal = new Map();
const allExternal = new Map();

for (const pageName of PAGES) {
  report.pages[pageName] = {};
  for (const viewport of viewports) {
    const tag = `${pageName} @ ${viewport.width}x${viewport.height}`;
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      reducedMotion: "reduce"
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const requestFailures = [];
    const externalRequests = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (error) => pageErrors.push(String(error.message || error)));
    page.on("requestfailed", (request) => requestFailures.push(`${request.method()} ${request.url()} ${request.failure()?.errorText || ""}`));
    page.on("request", (request) => {
      const requestUrl = request.url();
      if (/^https?:/i.test(requestUrl) && !requestUrl.startsWith(BASE)) externalRequests.push(requestUrl);
    });

    const response = await page.goto(BASE + pageName, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);

    const data = await page.evaluate(() => {
      const isClipped = (el) => {
        let node = el.parentElement;
        while (node && node !== document.documentElement) {
          const style = getComputedStyle(node);
          if (["hidden", "clip", "auto", "scroll"].includes(style.overflowX)) return true;
          node = node.parentElement;
        }
        return false;
      };
      const visible = (el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      };
      const describe = (el) => {
        const id = el.id ? `#${el.id}` : "";
        const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
        return `${el.tagName.toLowerCase()}${id}${cls}`;
      };
      const viewportWidth = window.innerWidth;

      const clippedOverflow = [...document.querySelectorAll("body *")].filter((el) => {
        if (!visible(el)) return false;
        const rect = el.getBoundingClientRect();
        return (rect.right > viewportWidth + 1 || rect.left < -1) && !isClipped(el);
      }).map((el) => `${describe(el)} (${Math.round(el.getBoundingClientRect().left)}..${Math.round(el.getBoundingClientRect().right)})`);

      const images = [...document.images].map((img) => ({
        src: img.getAttribute("src"),
        alt: img.getAttribute("alt"),
        loaded: img.complete && img.naturalWidth > 0,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      }));

      const interactive = [...document.querySelectorAll("a[href], button")].filter(visible).map((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 80),
          height: Math.round(rect.height * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          inlineInProse: Boolean(el.closest(".prose p, .prose li")),
          skipLink: el.classList.contains("skip-link"),
          display: style.display
        };
      });

      const links = [...document.querySelectorAll("a[href]")].map((a) => ({
        rawHref: a.getAttribute("href"),
        href: a.href,
        text: (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 80),
        target: a.getAttribute("target"),
        rel: a.getAttribute("rel")
      }));

      const installButtons = [...document.querySelectorAll("[data-install-open]")].map((el) => ({
        key: el.getAttribute("data-install-open"),
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || "").replace(/\s+/g, " ").trim(),
        ariaHaspopup: el.getAttribute("aria-haspopup")
      }));

      const h1s = [...document.querySelectorAll("h1")].map((h) => h.innerText.replace(/\s+/g, " ").trim());
      const h1Texts = [...document.querySelectorAll("h1")].map((h) => (h.textContent || "").replace(/\s+/g, " ").trim());

      return {
        title: document.title,
        lang: document.documentElement.lang,
        h1s,
        h1Texts,
        landmarks: {
          header: document.querySelectorAll("body > header").length,
          main: document.querySelectorAll("main").length,
          footer: document.querySelectorAll("body > footer").length,
          nav: document.querySelectorAll("nav").length
        },
        images,
        clippedOverflow,
        interactive,
        links,
        installButtons,
        contactSlots: [...document.querySelectorAll("[data-contact-email]")].map((el) => el.textContent.trim()),
        htmlText: document.documentElement.outerHTML,
        mailtoLinks: [...document.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute("href"))
      };
    });

    // Record the first visible element's focus outline.
    await page.keyboard.press("Tab");
    const focusCheck = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return { ok: false, text: "no active element" };
      const style = getComputedStyle(el);
      const outlineWidth = parseFloat(style.outlineWidth) || 0;
      return {
        ok: style.outlineStyle !== "none" && outlineWidth >= 2,
        element: el.tagName.toLowerCase(),
        text: (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60),
        outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`
      };
    });

    const consoleOk = consoleErrors.length === 0 && pageErrors.length === 0 && requestFailures.length === 0 && externalRequests.length === 0;
    const overflowOk = data.clippedOverflow.length === 0;
    const imagesOk = data.images.every((img) => img.loaded && img.alt !== null);
    const h1Ok = data.h1s.length === 1;
    const landmarksOk = data.landmarks.header === 1 && data.landmarks.main === 1 && data.landmarks.footer === 1 && data.landmarks.nav >= 1;
    const smallTargets = data.interactive.filter((item) => !item.skipLink && item.height < 44);
    const tooSmall = viewport.width <= 420 ? smallTargets : [];

    if (response.status() !== 200) fail(`${tag}: HTTP ${response.status()}`);
    if (!consoleOk) fail(`${tag}: console=${JSON.stringify(consoleErrors)} pageErrors=${JSON.stringify(pageErrors)} failed=${JSON.stringify(requestFailures)} externalRequests=${JSON.stringify(externalRequests)}`);
    if (!overflowOk) fail(`${tag}: horizontal overflow ${JSON.stringify(data.clippedOverflow)}`);
    if (!imagesOk) fail(`${tag}: image problem ${JSON.stringify(data.images)}`);
    if (!h1Ok) fail(`${tag}: expected one h1, got ${JSON.stringify(data.h1s)}`);
    if (!landmarksOk) fail(`${tag}: landmarks ${JSON.stringify(data.landmarks)}`);
    if (data.lang !== "en") fail(`${tag}: html lang is ${data.lang}`);
    if (tooSmall.length) fail(`${tag}: touch targets under 44px ${JSON.stringify(tooSmall)}`);
    if (!focusCheck.ok) fail(`${tag}: focus outline not visible ${JSON.stringify(focusCheck)}`);
    if (pageName === "index.html" && !data.images.some((img) => img.alt)) fail(`${tag}: no image has alt text`);
    if (/h[u]b/i.test(data.htmlText)) fail(`${tag}: public page markup contains a removed internal app name`);
    if (REMOVED_NAMES.test(data.htmlText)) fail(`${tag}: public page markup contains a removed personal or internal name`);

    // Install panel: each Open button opens one accessible dialog driven by
    // site-data.js. The dialog links must keep the app URL, target and rel.
    if (pageName === "index.html") {
      if (data.installButtons.length !== Object.keys(EXPECTED_APPS).length) {
        fail(`${tag}: expected ${Object.keys(EXPECTED_APPS).length} Open buttons, got ${JSON.stringify(data.installButtons)}`);
      }
      for (const key of Object.keys(EXPECTED_APPS)) {
        const button = data.installButtons.find((item) => item.key === key);
        if (!button) {
          fail(`${tag}: missing Open button ${key}`);
          continue;
        }
        if (button.tag !== "button") fail(`${tag}: Open ${key} is a ${button.tag}, expected a button`);
        if (button.ariaHaspopup !== "dialog") fail(`${tag}: Open ${key} button is missing aria-haspopup="dialog"`);
        const expectedUrl = report.config?.apps?.[key]?.url;
        const expectedName = report.config?.apps?.[key]?.name || "";
        const expectedLogo = report.config?.apps?.[key]?.logo || "";

        await page.locator(`[data-install-open="${key}"]`).click();
        await page.waitForTimeout(80);

        const panel = await page.evaluate(() => {
          const dialog = document.getElementById("install-panel");
          if (!dialog) return null;
          const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
          const labelId = dialog.getAttribute("aria-labelledby");
          const title = labelId ? document.getElementById(labelId) : null;
          const linkEls = [...dialog.querySelectorAll("[data-install-link]")];
          const art = dialog.querySelector("[data-install-art]");
          const close = dialog.querySelector("[data-install-close]");
          const visible = (el) => {
            const style = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && r.width > 0 && r.height > 0;
          };
          const rect = dialog.getBoundingClientRect();
          const targets = [...dialog.querySelectorAll("button, a[href]")].filter(visible).map((el) => ({
            text: clean(el.innerText || el.getAttribute("aria-label")).slice(0, 60),
            height: Math.round(el.getBoundingClientRect().height * 10) / 10
          }));
          return {
            open: dialog.open,
            role: dialog.getAttribute("role") || (dialog.tagName.toLowerCase() === "dialog" ? "dialog" : ""),
            labelledBy: Boolean(labelId && title),
            titleText: title ? clean(title.textContent) : "",
            links: linkEls.map((el) => ({
              href: el.href,
              target: el.getAttribute("target"),
              rel: el.getAttribute("rel"),
              text: clean(el.innerText)
            })),
            artSrc: art ? art.getAttribute("src") : null,
            artAlt: art ? clean(art.getAttribute("alt")) : "",
            artLoaded: art ? Boolean(art.complete && art.naturalWidth > 0) : false,
            closeLabel: close ? clean(close.innerText || close.getAttribute("aria-label")) : "",
            focusInside: Boolean(document.activeElement && dialog.contains(document.activeElement)),
            scrollsSideways: dialog.scrollWidth > dialog.clientWidth + 1,
            offscreen: rect.left < -1 || rect.right > window.innerWidth + 1,
            targets
          };
        });

        if (!panel) {
          fail(`${tag}: install panel is missing`);
          continue;
        }
        if (!panel.open) fail(`${tag}: install panel did not open for ${key}`);
        if (panel.role !== "dialog") fail(`${tag}: install panel is not a dialog`);
        if (!panel.labelledBy) fail(`${tag}: install panel is missing aria-labelledby`);
        if (!panel.titleText.toLowerCase().includes(expectedName.toLowerCase())) {
          fail(`${tag}: panel title "${panel.titleText}" does not name ${expectedName}`);
        }
        if (panel.links.length !== 2) fail(`${tag}: expected 2 app links in the panel for ${key}, got ${panel.links.length}`);
        const primary = panel.links[0];
        const secondary = panel.links[panel.links.length - 1];
        if (!primary || normalizeUrl(primary.href) !== normalizeUrl(expectedUrl)) {
          fail(`${tag}: panel primary link for ${key} is ${primary?.href}, expected ${expectedUrl}`);
        } else {
          if (primary.target !== "_blank") fail(`${tag}: panel primary link for ${key} does not open in a new tab`);
          if (!String(primary.rel || "").includes("noopener")) fail(`${tag}: panel primary link for ${key} is missing rel=noopener`);
          if (!/open the app and install/i.test(primary.text)) fail(`${tag}: panel primary button text is "${primary.text}"`);
          allExternal.set(primary.href, { href: primary.href, target: primary.target, rel: primary.rel, from: pageName });
        }
        if (!secondary || normalizeUrl(secondary.href) !== normalizeUrl(expectedUrl)) {
          fail(`${tag}: panel secondary link for ${key} is ${secondary?.href}, expected ${expectedUrl}`);
        } else {
          if (!/just open in the browser/i.test(secondary.text)) fail(`${tag}: panel secondary link text is "${secondary.text}"`);
          if (!String(secondary.rel || "").includes("noopener")) fail(`${tag}: panel secondary link for ${key} is missing rel=noopener`);
        }
        if (expectedLogo && !String(panel.artSrc || "").endsWith(expectedLogo)) {
          fail(`${tag}: panel logo for ${key} is ${panel.artSrc}, expected ${expectedLogo}`);
        }
        if (!panel.artLoaded || !panel.artAlt) fail(`${tag}: panel logo for ${key} is missing or has no alt text`);
        if (!panel.closeLabel) fail(`${tag}: panel close button has no label`);
        if (!panel.focusInside) fail(`${tag}: focus did not move into the panel for ${key}`);
        if (panel.scrollsSideways) fail(`${tag}: install panel scrolls sideways for ${key}`);
        if (panel.offscreen) fail(`${tag}: install panel is off screen for ${key}`);
        if (viewport.width <= 420) {
          const small = panel.targets.filter((item) => item.height < 44);
          if (small.length) fail(`${tag}: panel target under 44px ${JSON.stringify(small)}`);
        }

        // HVAC panel screenshots at 390 and 1280.
        if (key === "hvac") {
          const shot = path.join(OUT, `install-hvac-${viewport.width}.png`);
          await page.screenshot({ path: shot });
          report.screenshots.push(path.relative(ROOT, shot));
        }

        // Escape closes the panel and returns focus to the Open button.
        await page.keyboard.press("Escape");
        await page.waitForTimeout(80);
        const afterEscape = await page.evaluate((k) => {
          const dialog = document.getElementById("install-panel");
          const trigger = document.querySelector(`[data-install-open="${k}"]`);
          return {
            open: Boolean(dialog && dialog.open),
            focusInside: Boolean(dialog && document.activeElement && dialog.contains(document.activeElement)),
            focusBack: Boolean(trigger && document.activeElement === trigger)
          };
        }, key);
        if (afterEscape.open || afterEscape.focusInside) fail(`${tag}: Escape did not close the install panel for ${key}`);
        if (!afterEscape.focusBack) fail(`${tag}: focus did not return to the ${key} Open button after Escape`);

        // The Close button and a tap outside both close the panel and return focus.
        if (key === "hvac") {
          await page.locator(`[data-install-open="${key}"]`).click();
          await page.waitForTimeout(80);
          await page.locator("[data-install-close]").click();
          await page.waitForTimeout(80);
          const afterClose = await page.evaluate((k) => {
            const dialog = document.getElementById("install-panel");
            const trigger = document.querySelector(`[data-install-open="${k}"]`);
            return { open: Boolean(dialog && dialog.open), focusBack: Boolean(trigger && document.activeElement === trigger) };
          }, key);
          if (afterClose.open) fail(`${tag}: Close button did not close the install panel`);
          if (!afterClose.focusBack) fail(`${tag}: focus did not return to the Open button after Close`);

          await page.locator(`[data-install-open="${key}"]`).click();
          await page.waitForTimeout(80);
          await page.mouse.click(4, 4);
          await page.waitForTimeout(80);
          const afterOutside = await page.evaluate((k) => {
            const dialog = document.getElementById("install-panel");
            const trigger = document.querySelector(`[data-install-open="${k}"]`);
            return { open: Boolean(dialog && dialog.open), focusBack: Boolean(trigger && document.activeElement === trigger) };
          }, key);
          if (afterOutside.open) fail(`${tag}: tapping outside did not close the install panel`);
          if (!afterOutside.focusBack) fail(`${tag}: focus did not return to the Open button after tapping outside`);
        }
      }
    }

    if (pageName === "index.html" && viewport.name === "phone") {
      const tagline = data.h1Texts[0] || "";
      if (tagline !== "Your Experience. Your Knowledge. Your Career.") {
        fail(`${tag}: tagline text is "${tagline}"`);
      }
      for (const key of Object.keys(EXPECTED_APPS)) {
        if (!data.installButtons.some((button) => button.key === key)) fail(`${tag}: missing Open button ${key}`);
      }
      const dental = data.images.filter((img) => /dental/i.test(img.src || ""));
      if (dental.length) fail(`${tag}: dental asset is shown on the home page`);
    }

    if (report.config?.contactEmailIsPlaceholder) {
      if (data.mailtoLinks.length) fail(`${tag}: contact email is not confirmed but mailto links exist`);
    } else if (report.config?.contactEmail) {
      const expectedMailto = `mailto:${report.config.contactEmail}`;
      if (data.contactSlots.some((text) => text !== report.config.contactEmail)) {
        fail(`${tag}: contact email text ${JSON.stringify(data.contactSlots)} does not match ${report.config.contactEmail}`);
      }
      if (data.mailtoLinks.some((href) => href !== expectedMailto)) {
        fail(`${tag}: unexpected mailto links ${JSON.stringify(data.mailtoLinks)}`);
      }
      for (let i = 0; i < data.contactSlots.length; i += 1) {
        if (!data.mailtoLinks.includes(expectedMailto)) fail(`${tag}: contact email is not a mailto link`);
      }
      if (/placeholder/i.test(data.htmlText)) fail(`${tag}: placeholder text remains in page markup`);
    }

    for (const link of data.links) {
      if (/^https?:/i.test(link.href)) {
        if (link.href.startsWith(BASE)) {
          allInternal.set(link.href, { href: link.href, from: pageName });
        } else {
          allExternal.set(link.href, { href: link.href, target: link.target, rel: link.rel, from: pageName });
        }
      }
    }

    // Clear the test Tab focus so the skip link is not visible in screenshots.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    const shotBase = pageName === "index.html" ? "home" : pageName.replace(".html", "");
    const shot = path.join(OUT, `${shotBase}-${viewport.width}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    report.screenshots.push(path.relative(ROOT, shot));

    report.pages[pageName][viewport.name] = {
      url: BASE + pageName,
      status: response.status(),
      title: data.title,
      h1s: data.h1s,
      landmarks: data.landmarks,
      images: data.images,
      interactiveCount: data.interactive.length,
      minTargetHeight: Math.min(...data.interactive.filter((i) => !i.skipLink).map((i) => i.height)),
      smallTargets: tooSmall,
      overflow: data.clippedOverflow,
      consoleErrors,
      pageErrors,
      requestFailures,
      externalRequests,
      focusCheck,
      contactSlots: data.contactSlots,
      mailtoLinks: data.mailtoLinks,
      installButtons: data.installButtons
    };

    console.log(`${consoleOk && overflowOk && imagesOk && h1Ok && landmarksOk && tooSmall.length === 0 && focusCheck.ok ? "PASS" : "CHECK"} ${tag}: h1=${data.h1s.length} imgs=${data.images.length} links=${data.links.length} minTarget=${Math.min(...data.interactive.filter((i) => !i.skipLink).map((i) => i.height))}px overflow=${data.clippedOverflow.length} console=${consoleErrors.length + pageErrors.length}`);
    await context.close();
  }
}

// Internal link check.
for (const [href] of allInternal) {
  const url = new URL(href);
  const targetPath = url.pathname === "/" ? "/index.html" : url.pathname;
  let status = null;
  let hashOk = true;
  try {
    const res = await fetch(BASE.replace(/\/$/, "") + targetPath, { signal: AbortSignal.timeout(15000) });
    status = res.status;
    const html = await res.text();
    if (url.hash) {
      const id = decodeURIComponent(url.hash.slice(1));
      hashOk = new RegExp(`id=["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`).test(html);
    }
  } catch (error) {
    status = String(error.message || error);
  }
  const ok = status === 200 && hashOk;
  report.internalLinks.push({ href: targetPath + url.hash, status, hashOk, ok });
  if (!ok) fail(`internal link ${href} -> status=${status} hashOk=${hashOk}`);
}

// External link check (the three app links).
for (const [href, info] of allExternal) {
  const result = await checkExternal(href);
  report.externalLinks.push({ ...info, ...result });
  if (!result.ok) fail(`external link ${href} -> ${result.status ?? result.error}`);
}

const expectedExternal = Object.values(EXPECTED_APPS).map(normalizeUrl);
const unexpectedExternal = [...allExternal.keys()].filter((href) => !expectedExternal.includes(normalizeUrl(href)));
if (unexpectedExternal.length) fail(`unexpected external links: ${unexpectedExternal.join(", ")}`);

report.failures = failures;
report.summary = {
  finishedAt: new Date().toISOString(),
  pagesChecked: PAGES.length,
  viewports: viewports.map((v) => `${v.width}x${v.height}`),
  internalLinksChecked: report.internalLinks.length,
  externalLinksChecked: report.externalLinks.length,
  screenshots: report.screenshots.length,
  failures: failures.length,
  ok: failures.length === 0
};
await fs.writeFile(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));

await browser.close();
await new Promise((resolve) => server.close(resolve));

console.log(`\nInternal links: ${report.internalLinks.length} checked; external app links: ${report.externalLinks.length} checked.`);
for (const link of report.externalLinks) console.log(`  app ${link.href} -> ${link.status ?? link.error}`);
console.log(`Screenshots: ${report.screenshots.join(", ")}`);
console.log(failures.length ? `\nQA FAILED: ${failures.length} problem(s).` : "\nQA PASSED: no failures.");
process.exit(failures.length ? 1 : 0);
