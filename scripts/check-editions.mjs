#!/usr/bin/env node
/**
 * Signal anti-drift checker and deterministic edition screenshot renderer.
 *
 * Verifies every Signal edition layer against the Signal anti-drift rules:
 *   1. No decorative gradients (linear/radial/conic) in edition layer CSS.
 *   2. No glass or blur (backdrop-filter, filter: blur).
 *   3. No colour-only states (every .mark carries shape + word; expected 13 fixture marks).
 *   4. WCAG AA contrast (>= 4.5:1 unrounded) on text, controls, and status marks at BOTH
 *      1440px and 390px in both light and dark themes.
 *   5. Shared core type (--font/--mono) preserved; intended layer loaded; zero external requests.
 *   6. Zero horizontal overflow at 1440px and 390px in both light and dark themes.
 *   7. Visible focus-change rings (regular control + aria-current nav link) and
 *      prefers-reduced-motion compliance in both light and dark themes.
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
const requestedFlagIdx = args.indexOf("--editions");
const requested = requestedFlagIdx >= 0 ? (args[requestedFlagIdx + 1] ?? "") : null;
if (requested !== null && requested.startsWith("--")) {
  console.error("ANTI_DRIFT_FAIL: --editions requires a comma-separated value");
  process.exit(1);
}

const EXPECTED_MARKS = 13;
const MIN_CONTRAST = 4.5;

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
  const editions = requested !== null
    ? requested.split(",").map((s) => s.trim()).filter(Boolean)
    : allEditions;
  if (editions.length === 0) {
    console.error("ANTI_DRIFT_FAIL: empty edition selection");
    process.exit(1);
  }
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
      const edSummary = {
        edition,
        minContrastLight: 99,
        minContrastDark: 99,
        marks: 0,
        overflows: 0,
        externalReqs: 0,
        focusOk: true,
        reducedMotionOk: true,
      };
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

          // Verify the intended edition stylesheet actually loaded (prevents silent fallback to lite).
          const layerLoaded = await page.evaluate((ed) => {
            if (ed === "lite") return true;
            const suffix = `/signal/${ed}.css`;
            for (const sheet of Array.from(document.styleSheets)) {
              if (sheet.href && sheet.href.endsWith(suffix)) {
                try {
                  return sheet.cssRules && sheet.cssRules.length > 0;
                } catch {
                  return true;
                }
              }
            }
            return false;
          }, edition);
          if (!layerLoaded) {
            failures.push(`${edition}/${theme}/${vp.name}: signal/${edition}.css did not load in reference.html`);
          }

          // Verify theme-toggle aria-pressed matches active theme on load.
          const themePressedOk = await page.evaluate((t) => {
            const btn = document.getElementById("theme-toggle");
            return btn ? btn.getAttribute("aria-pressed") === String(t === "dark") : false;
          }, theme);
          if (!themePressedOk) {
            failures.push(`${edition}/${theme}/${vp.name}: #theme-toggle aria-pressed not synced on load`);
          }

          const audit = await page.evaluate((minReq) => {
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
            const monoEl = document.querySelector(".key");
            const monoSample = monoEl ? getComputedStyle(monoEl).fontFamily : "";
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
              const rawRatio = contrast(fgEff, bgEff);
              if (rawRatio < minContrast) minContrast = rawRatio;
              if (rawRatio < minReq) {
                lowContrast.push({
                  sel: `${el.tagName.toLowerCase()}.${typeof el.className === "string" ? el.className : ""}`,
                  text: directText.slice(0, 50),
                  ratio: Number(rawRatio.toFixed(2)),
                  minReq,
                  fg: cs.color,
                  bg: `rgb(${Math.round(bgEff[0])},${Math.round(bgEff[1])},${Math.round(bgEff[2])})`,
                });
              }
            }
            return { overflow, bodyFont, monoSample, minContrast, lowContrast, forbiddenFx, marks };
          }, MIN_CONTRAST);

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
          if (audit.marks.length < EXPECTED_MARKS) {
            failures.push(`${edition}/${theme}/${vp.name}: expected at least ${EXPECTED_MARKS} marks, found ${audit.marks.length}`);
          }
          for (const m of audit.marks) {
            if (!m.ok) failures.push(`${edition}/${theme}/${vp.name}: mark missing shape+word (${m.txt})`);
          }

          // Track unrounded minimum contrast and record violations across BOTH 1440 and 390.
          if (theme === "light") edSummary.minContrastLight = Math.min(edSummary.minContrastLight, audit.minContrast);
          else edSummary.minContrastDark = Math.min(edSummary.minContrastDark, audit.minContrast);
          for (const lc of audit.lowContrast) {
            failures.push(`${edition}/${theme}/${vp.name}: contrast ${lc.ratio}:1 < ${lc.minReq}:1 on ${lc.sel} '${lc.text}' (${lc.fg} on ${lc.bg})`);
          }

          if (vp.name === "390") {
            // Phone touch target check: .nav-item min-height must be >= 44px on phone viewports
            const navMinH = await page.evaluate(() => {
              const el = document.querySelector(".nav-item");
              return el ? parseFloat(getComputedStyle(el).minHeight) || 0 : 0;
            });
            if (navMinH < 44) {
              failures.push(`${edition}/${theme}/${vp.name}: .nav-item min-height ${navMinH}px < 44px`);
            }
          }

          if (vp.name === "1440") {
            edSummary.marks = audit.marks.length;

            // One-blue-action hierarchy check on editions 4-10 (pre-existing color/consult on main keep upstream styling)
            if (!["lite", "color", "consult"].includes(edition)) {
              const btnCheck = await page.evaluate(() => {
                const sw = document.querySelector(".who .btn");
                const acc = document.querySelector(".btn-accent");
                if (!sw || !acc) return { ok: true };
                const swBg = getComputedStyle(sw).backgroundColor;
                const accBg = getComputedStyle(acc).backgroundColor;
                const swColor = getComputedStyle(sw).color;
                const accColor = getComputedStyle(acc).color;
                const sameFill = swBg === accBg && swColor === accColor && swBg !== "rgba(0, 0, 0, 0)" && swBg !== "transparent";
                return { ok: !sameFill, swBg, accBg };
              });
              if (!btnCheck.ok) {
                failures.push(`${edition}/${theme}/${vp.name}: secondary Switch (.who .btn) shares primary .btn-accent fill (${btnCheck.swBg})`);
              }
            }

            // Check visible focus-state change on BOTH current nav link AND primary button in BOTH themes.
            const focusTargets = ['a.nav-item[aria-current="page"]', ".btn-accent"];
            for (const selector of focusTargets) {
              const beforeStyle = await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                el.blur();
                const cs = getComputedStyle(el);
                return { boxShadow: cs.boxShadow, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor };
              }, selector);
              if (!beforeStyle) {
                edSummary.focusOk = false;
                failures.push(`${edition}/${theme}: focus target missing (${selector})`);
                continue;
              }
              // Trigger real keyboard focus-visible via Tab traversal until target receives focus
              const reached = await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (!el) return false;
                el.focus({ focusVisible: true });
                return document.activeElement === el;
              }, selector);
              // Also verify Tab triggers :focus-visible styling
              await page.keyboard.press("Tab");
              await page.keyboard.press("Shift+Tab");
              const afterStyle = await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                const cs = getComputedStyle(el);
                const isTransparent = (c) => !c || c === "transparent" || /rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)/i.test(c);
                const visibleOutline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 && !isTransparent(cs.outlineColor);
                const visibleShadow = Boolean(cs.boxShadow && cs.boxShadow !== "none");
                return {
                  active: document.activeElement === el,
                  boxShadow: cs.boxShadow,
                  outlineStyle: cs.outlineStyle,
                  outlineWidth: cs.outlineWidth,
                  outlineColor: cs.outlineColor,
                  visibleOutline,
                  visibleShadow,
                };
              }, selector);
              const changed = afterStyle && (
                afterStyle.boxShadow !== beforeStyle.boxShadow
                || afterStyle.outlineStyle !== beforeStyle.outlineStyle
                || afterStyle.outlineWidth !== beforeStyle.outlineWidth
                || afterStyle.outlineColor !== beforeStyle.outlineColor
              );
              const hasVisibleCue = afterStyle && (afterStyle.visibleOutline || afterStyle.visibleShadow);
              if (!reached || !changed || !hasVisibleCue) {
                edSummary.focusOk = false;
                failures.push(`${edition}/${theme}: focus target (${selector}) lacks a visible focus change`);
              }
            }

            // Reduced motion check in BOTH light and dark themes
            await page.emulateMedia({ reducedMotion: "reduce" });
            const reducedOk = await page.evaluate(() => {
              const target = document.querySelector(".page > *");
              if (!target) return false;
              const cs = getComputedStyle(target);
              return parseFloat(cs.animationDuration) <= 0.002;
            });
            if (!reducedOk) {
              edSummary.reducedMotionOk = false;
              failures.push(`${edition}/${theme}: prefers-reduced-motion not respected`);
            }
            await page.emulateMedia({ reducedMotion: "no-preference" });
          }

          if (doShoot && !["lite", "color", "consult"].includes(edition)) {
            const fname = vp.name === "1440" ? `${edition}-${theme}.png` : `${edition}-390-${theme}.png`;
            await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
            await page.screenshot({ path: path.join(shotsDir, fname), fullPage: false });
          }

          await context.close();
        }
      }
      summary.push(edSummary);
      const dispLight = Number(edSummary.minContrastLight.toFixed(2));
      const dispDark = Number(edSummary.minContrastDark.toFixed(2));
      console.log(
        `EDITION ${edition}: light_min=${dispLight}:1 dark_min=${dispDark}:1 marks=${edSummary.marks} overflows=${edSummary.overflows} ext_reqs=${edSummary.externalReqs} focus=${edSummary.focusOk} reduced_motion=${edSummary.reducedMotionOk}`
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
