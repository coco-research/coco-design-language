#!/usr/bin/env node
/**
 * Signal anti-drift checker and deterministic edition screenshot renderer.
 *
 * Verifies every Signal edition layer against the Signal anti-drift rules:
 *   1. No decorative gradients (linear/radial/conic) in edition layer CSS.
 *   2. No glass or blur (backdrop-filter, filter: blur).
 *   3. No colour-only states (every .mark carries shape + word).
 *   4. WCAG AA contrast (>= 4.5:1) on text, controls, and status marks in light & dark.
 *   5. Shared core type (--font/--mono) and spacing preserved; zero external network requests.
 *   6. Zero horizontal overflow at 1440px and 390px in both light and dark themes.
 *   7. prefers-reduced-motion disables motion cleanly; visible focus rings on controls.
 *
 * Usage:
 *   node scripts/check-editions.mjs [--editions native,stage] [--shoot] [--root <repoRoot>]
 */

import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function getArg(flag, fallback = null) {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
}
const doShoot = args.includes("--shoot");
const repoRoot = path.resolve(getArg("--root", path.join(__dirname, "..")));
const requested = getArg("--editions", null);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function discoverEditions(root) {
  const signalDir = path.join(root, "signal");
  const coreOrder = ["lite", "color", "consult", "native", "stage", "editorial", "ops", "switchboard", "warm", "crisp"];
  const present = new Set(["lite"]);
  for (const name of fs.readdirSync(signalDir)) {
    if (!name.endsWith(".css")) continue;
    const base = name.slice(0, -4);
    if (["fonts", "layout", "signal"].includes(base)) continue;
    present.add(base);
  }
  const ordered = coreOrder.filter((e) => present.has(e));
  for (const e of [...present].sort()) {
    if (!ordered.includes(e)) ordered.push(e);
  }
  return ordered;
}

function staticCssAudit(root, editions) {
  const violations = [];
  for (const ed of editions) {
    if (ed === "lite") continue;
    const cssPath = path.join(root, "signal", `${ed}.css`);
    if (!fs.existsSync(cssPath)) {
      violations.push(`${ed}: missing signal/${ed}.css`);
      continue;
    }
    const lines = fs.readFileSync(cssPath, "utf-8").split("\n");
    lines.forEach((line, idx) => {
      const stripped = line.replace(/\/\*.*?\*\//g, "");
      if (/\bbackdrop-filter\b|-webkit-backdrop-filter/i.test(stripped)) {
        violations.push(`signal/${ed}.css:${idx + 1}: forbidden glass (backdrop-filter)`);
      }
      if (/filter\s*:\s*[^;]*blur\(/i.test(stripped)) {
        violations.push(`signal/${ed}.css:${idx + 1}: forbidden blur`);
      }
      if (/(?<!repeating-)linear-gradient\(|radial-gradient\(|conic-gradient\(/i.test(stripped)) {
        violations.push(`signal/${ed}.css:${idx + 1}: forbidden decorative gradient`);
      }
      if (/text-shadow\s*:\s*(?!none\b)/i.test(stripped)) {
        violations.push(`signal/${ed}.css:${idx + 1}: forbidden text-shadow`);
      }
      if (/@import\s+url\(\s*['"]?https?:/i.test(stripped)) {
        violations.push(`signal/${ed}.css:${idx + 1}: forbidden external @import`);
      }
    });
  }
  return violations;
}

function startStaticServer(root) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const fullPath = path.resolve(root, "." + cleanPath);
      if (!fullPath.startsWith(root + path.sep) && fullPath !== root) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [process.env.PLAYWRIGHT_MODULE, "playwright"].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch {}
  }
  throw new Error("Playwright not found. Install playwright or set PLAYWRIGHT_MODULE.");
}

async function run() {
  const allEditions = discoverEditions(repoRoot);
  const editions = requested ? requested.split(",").map((s) => s.trim()).filter(Boolean) : allEditions;
  const staticViolations = staticCssAudit(repoRoot, editions);
  if (staticViolations.length > 0) {
    console.error("STATIC_CSS_FAIL:");
    for (const v of staticViolations) console.error("  -", v);
    process.exit(1);
  }
  console.log(`STATIC_CSS_PASS (${editions.length} editions: ${editions.join(", ")})`);

  const { chromium } = loadPlaywright();
  const executablePath = process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)
    ? process.env.CHROME_PATH
    : undefined;

  const { server, port } = await startStaticServer(repoRoot);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ["--no-sandbox"],
  });

  const failures = [];
  const summary = [];
  const shotsDir = path.join(repoRoot, "docs", "editions");
  if (doShoot) fs.mkdirSync(shotsDir, { recursive: true });

  try {
    for (const edition of editions) {
      const edSummary = { edition, minContrastLight: null, minContrastDark: null, marks: 0, overflows: 0, externalReqs: 0, focusOk: true, reducedMotionOk: true };
      for (const theme of ["light", "dark"]) {
        for (const vp of [
          { name: "1440", width: 1440, height: 900 },
          { name: "390", width: 390, height: 844 },
        ]) {
          const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
            deviceScaleFactor: 2,
          });
          const page = await context.newPage();
          const externalReqs = [];
          const httpErrors = [];
          page.on("request", (req) => {
            const u = req.url();
            if (!u.startsWith(baseUrl) && !u.startsWith("data:") && !u.startsWith("blob:")) {
              externalReqs.push(u);
            }
          });
          page.on("response", (res) => {
            if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
          });

          await page.goto(`${baseUrl}/docs/reference.html?edition=${encodeURIComponent(edition)}&theme=${theme}`, {
            waitUntil: "networkidle",
          });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(260);

          if (vp.name === "390") {
            await page.evaluate(() => {
              const tb = document.querySelector(".topbar");
              if (tb) tb.removeAttribute("hidden");
              const rail = document.querySelector(".rail");
              if (rail) rail.classList.add("rail-sheet");
            });
            await page.waitForTimeout(60);
          }

          const audit = await page.evaluate(() => {
            function parseRgba(str) {
              if (!str || str === "transparent") return [0, 0, 0, 0];
              const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
              if (!m) return null;
              return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), m[4] === undefined ? 1 : parseFloat(m[4])];
            }
            function composite(fg, bg) {
              const a = fg[3];
              return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
            }
            function effectiveBg(el) {
              const layers = [];
              let cur = el;
              while (cur && cur.nodeType === 1) {
                const bg = parseRgba(getComputedStyle(cur).backgroundColor);
                if (bg && bg[3] > 0) layers.push(bg);
                cur = cur.parentElement;
              }
              let res = [255, 255, 255, 1];
              for (let i = layers.length - 1; i >= 0; i--) res = composite(layers[i], res);
              return res;
            }
            function lum(rgb) {
              const lin = (c) => {
                const s = c / 255;
                return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
              };
              return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
            }
            function contrast(fg, bg) {
              const l1 = lum(fg);
              const l2 = lum(bg);
              return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            }
            function visible(el) {
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) return false;
              const cs = getComputedStyle(el);
              return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0;
            }

            const overflow = document.documentElement.scrollWidth > window.innerWidth;
            const bodyFont = getComputedStyle(document.body).fontFamily;
            const monoSample = getComputedStyle(document.querySelector(".key")).fontFamily;
            const lowContrast = [];
            let minContrast = 99;
            const forbiddenFx = [];
            const marks = [];

            for (const el of document.querySelectorAll("*")) {
              if (!visible(el)) continue;
              const cs = getComputedStyle(el);
              if (cs.backdropFilter && cs.backdropFilter !== "none") {
                forbiddenFx.push(`${el.tagName}: backdrop-filter ${cs.backdropFilter}`);
              }
              if (cs.filter && /blur\(/i.test(cs.filter)) {
                forbiddenFx.push(`${el.tagName}: filter ${cs.filter}`);
              }
              if (cs.backgroundImage && /(?<!repeating-)linear-gradient|radial-gradient|conic-gradient/i.test(cs.backgroundImage)) {
                forbiddenFx.push(`${el.tagName}: gradient ${cs.backgroundImage}`);
              }
              if (el.classList.contains("mark")) {
                const txt = (el.textContent || "").trim();
                const hasShape = /[●◐○◇▲]/.test(txt);
                const hasWord = /[A-Za-z]{2,}/.test(txt);
                marks.push({ txt, ok: hasShape && hasWord });
              }
              const directText = Array.from(el.childNodes)
                .filter((n) => n.nodeType === 3)
                .map((n) => n.textContent.trim())
                .filter(Boolean)
                .join(" ");
              if (!directText || el.classList.contains("skip")) continue;
              const fgRaw = parseRgba(cs.color);
              if (!fgRaw) continue;
              const bgEff = effectiveBg(el);
              const fgEff = composite(fgRaw, bgEff);
              const ratio = Number(contrast(fgEff, bgEff).toFixed(2));
              if (ratio < minContrast) minContrast = ratio;
              const fontSize = parseFloat(cs.fontSize);
              const fontWeight = parseInt(cs.fontWeight, 10) || 400;
              const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
              const minReq = isLarge ? 3.0 : 4.5;
              if (ratio < minReq) {
                lowContrast.push({
                  sel: `${el.tagName.toLowerCase()}.${typeof el.className === "string" ? el.className : ""}`,
                  text: directText.slice(0, 50),
                  ratio,
                  minReq,
                  fg: cs.color,
                  bg: `rgb(${Math.round(bgEff[0])},${Math.round(bgEff[1])},${Math.round(bgEff[2])})`,
                });
              }
            }
            return { overflow, bodyFont, monoSample, minContrast, lowContrast, forbiddenFx, marks };
          });

          if (audit.overflow) {
            edSummary.overflows++;
            failures.push(`${edition}/${theme}/${vp.name}: horizontal overflow`);
          }
          if (externalReqs.length > 0) {
            edSummary.externalReqs += externalReqs.length;
            failures.push(`${edition}/${theme}/${vp.name}: external requests ${externalReqs.join(", ")}`);
          }
          if (httpErrors.length > 0) {
            failures.push(`${edition}/${theme}/${vp.name}: HTTP errors ${httpErrors.join(", ")}`);
          }
          if (audit.forbiddenFx.length > 0) {
            failures.push(`${edition}/${theme}/${vp.name}: forbidden fx ${audit.forbiddenFx.join("; ")}`);
          }
          if (!/Schibsted Grotesk/i.test(audit.bodyFont) || !/Geist Mono/i.test(audit.monoSample)) {
            failures.push(`${edition}/${theme}/${vp.name}: font drift (${audit.bodyFont} / ${audit.monoSample})`);
          }
          for (const m of audit.marks) {
            if (!m.ok) failures.push(`${edition}/${theme}/${vp.name}: mark missing shape+word (${m.txt})`);
          }
          if (vp.name === "1440") {
            edSummary.marks = audit.marks.length;
            if (theme === "light") edSummary.minContrastLight = audit.minContrast;
            else edSummary.minContrastDark = audit.minContrast;
            for (const lc of audit.lowContrast) {
              failures.push(`${edition}/${theme}/${vp.name}: contrast ${lc.ratio}:1 < ${lc.minReq}:1 on ${lc.sel} '${lc.text}' (${lc.fg} on ${lc.bg})`);
            }

            // Focus ring + reduced motion spot check at 1440 light
            if (theme === "light") {
              await page.keyboard.press("Tab");
              await page.keyboard.press("Tab");
              const focusHasRing = await page.evaluate(() => {
                const el = document.activeElement;
                if (!el) return false;
                const cs = getComputedStyle(el);
                return (cs.boxShadow && cs.boxShadow !== "none") || (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0);
              });
              if (!focusHasRing) {
                edSummary.focusOk = false;
                failures.push(`${edition}/${theme}: focused control missing focus ring`);
              }
              await page.emulateMedia({ reducedMotion: "reduce" });
              const reducedOk = await page.evaluate(() => {
                const cs = getComputedStyle(document.querySelector(".page > *"));
                return parseFloat(cs.animationDuration) <= 0.002;
              });
              if (!reducedOk) {
                edSummary.reducedMotionOk = false;
                failures.push(`${edition}/${theme}: prefers-reduced-motion not respected`);
              }
              await page.emulateMedia({ reducedMotion: "no-preference" });
            }
          }

          if (doShoot && !["lite", "color", "consult"].includes(edition)) {
            const fname = vp.name === "1440" ? `${edition}-${theme}.png` : `${edition}-390-${theme}.png`;
            // Clear focus before screenshot
            await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
            await page.screenshot({ path: path.join(shotsDir, fname), fullPage: false });
          }

          await context.close();
        }
      }
      summary.push(edSummary);
      console.log(
        `EDITION ${edition}: light_min=${edSummary.minContrastLight}:1 dark_min=${edSummary.minContrastDark}:1 marks=${edSummary.marks} overflows=${edSummary.overflows} ext_reqs=${edSummary.externalReqs} focus=${edSummary.focusOk} reduced_motion=${edSummary.reducedMotionOk}`
      );
    }
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length > 0) {
    console.error("ANTI_DRIFT_FAIL:");
    for (const f of failures) console.error("  -", f);
    process.exit(1);
  }
  console.log(`ANTI_DRIFT_PASS: ${summary.length} editions verified clean.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
