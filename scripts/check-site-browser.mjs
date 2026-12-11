// SPEC section 3 rule 15 through Chrome's DevTools protocol: at every width in
// docs/site/checks.json and in both color schemes the page must not overflow,
// must load without console errors or CSP violations, must show its copy
// buttons (the script ran) and must have loaded the font that carries the
// kahako. It also holds every page to the site's statement about other hosts:
// nothing is requested from one until the visitor presses play on the home page,
// and that press creates one frame, on the player's host, with its referrer
// attribute. Requests for another host are answered here and never leave the
// machine, so the check needs no network. Node built-ins only: Node's global
// WebSocket, no Playwright.
//
//   node scripts/check-site-browser.mjs [--shots]
//   node scripts/check-site-browser.mjs --self-test
//
// --shots writes full-page PNGs to .site-shots/<width>-<scheme>.png and nothing else.
// The macron letter is written as an escape so that check-names stays quiet.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, sitePages, VIDEO_ALLOW, VIDEO_REFERRER, VIDEO_SRC } from "./check-site.mjs";
import { start } from "./serve-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMES = ["dark", "light"];
const COMMAND_TIMEOUT_MS = 30000;
const LAUNCH_TIMEOUT_MS = 30000;
const SETTLE_MS = 150;
const CLOSE_TIMEOUT_MS = 5000;
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function findChrome() {
  if (process.env.CHROME_PATH) {
    if (!isExecutable(process.env.CHROME_PATH)) {
      throw new Error(`check-site-browser: CHROME_PATH ${process.env.CHROME_PATH} is not an executable file; set CHROME_PATH to Chrome or Chromium`);
    }
    return process.env.CHROME_PATH;
  }
  for (const name of ["google-chrome", "chromium", "chromium-browser"]) {
    for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
      const candidate = path.join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  if (isExecutable(MAC_CHROME)) return MAC_CHROME;
  throw new Error("check-site-browser: no Chrome or Chromium found; set CHROME_PATH to its executable");
}

const withTimeout = (promise, ms, what) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`check-site-browser: timed out after ${ms} ms waiting for ${what}`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });

function launch(chrome, profile) {
  const child = spawn(chrome, [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const url = new Promise((resolve, reject) => {
    let seen = "";
    child.stderr.on("data", (d) => {
      seen += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
      if (m) resolve(m[1]);
    });
    child.on("exit", (code) => reject(new Error(`check-site-browser: Chrome exited with ${code} before it was ready; stderr so far:\n${seen}`)));
  });
  url.catch(() => {});
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const ready = withTimeout(url, LAUNCH_TIMEOUT_MS, "Chrome to print its DevTools URL");
  return { child, ready, exited };
}

function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`check-site-browser: ${p.method} failed: ${msg.error.message}`));
      else p.resolve(msg.result);
    } else {
      for (const l of listeners) l(msg);
    }
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", () => reject(new Error("check-site-browser: could not open the DevTools WebSocket")));
  });
  const send = (method, params = {}, sessionId) =>
    withTimeout(
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject, method });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
      COMMAND_TIMEOUT_MS,
      method,
    );
  return { ws, opened, send, on: (fn) => listeners.push(fn) };
}

const PAGE_PROBE = `(async () => {
  const readyState = document.readyState;
  await document.fonts.ready;
  const root = document.documentElement;
  return {
    readyState,
    scrollWidth: root.scrollWidth,
    clientWidth: root.clientWidth,
    buttons: [...document.querySelectorAll("[data-copy-for]")].map((b) => {
      const r = b.getBoundingClientRect();
      return { id: b.dataset.copyFor, hidden: b.hidden, w: r.width, h: r.height };
    }),
    font: document.fonts.check('16px "Hanken Grotesk"', "\\u016b"),
    frames: document.querySelectorAll("iframe, frame, embed, object").length,
    plays: [...document.querySelectorAll("[data-video-src]")].map((b) => {
      const r = b.getBoundingClientRect();
      const img = b.parentNode.querySelector("img");
      return { hidden: b.hidden, w: r.width, h: r.height, poster: img ? img.naturalWidth : 0 };
    }),
    light: matchMedia("(prefers-color-scheme: light)").matches,
  };
})()`;

// Clicks the play button, waits out the settle time and reports every frame then in the page.
const PRESS_PROBE = `(async () => {
  const play = document.querySelector("button[data-video-src]");
  if (!play) return null;
  play.click();
  await new Promise((r) => setTimeout(r, ${SETTLE_MS * 2}));
  return [...document.querySelectorAll("iframe, frame, embed, object")].map((f) => {
    const r = f.getBoundingClientRect();
    return { src: f.getAttribute("src"), referrerpolicy: f.getAttribute("referrerpolicy"), allow: f.getAttribute("allow"), title: f.getAttribute("title"), w: r.width, h: r.height };
  });
})()`;

// Starts Chrome with a throwaway profile, hands fn a session, and always ends with the
// browser gone and the profile removed. Call it after the page server is up.
async function withBrowser(fn) {
  const chrome = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "check-site-browser-"));
  let child = null;
  let exited = null;
  let conn = null;
  try {
    const l = launch(chrome, profile);
    child = l.child;
    exited = l.exited;
    conn = connect(await l.ready);
    await withTimeout(conn.opened, COMMAND_TIMEOUT_MS, "the DevTools WebSocket to open");
    const { targetId } = await conn.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await conn.send("Target.attachToTarget", { targetId, flatten: true });
    const page = (method, params) => conn.send(method, params, sessionId);
    let events = [];
    let loadWaiters = [];
    // Every request is paused. One for the page's own origin goes on; one for any other host is
    // recorded and answered with an empty page, so it never leaves the machine.
    let origin = "";
    let foreign = [];
    conn.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === "Fetch.requestPaused") {
        const { requestId, request } = msg.params;
        if (!/^https?:/.test(request.url) || new URL(request.url).origin === origin) {
          page("Fetch.continueRequest", { requestId }).catch(() => {});
        } else {
          foreign.push({ url: request.url, referer: Object.entries(request.headers).find(([k]) => k.toLowerCase() === "referer")?.[1] ?? null });
          page("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: "" }).catch(() => {});
        }
      } else if (msg.method === "Page.loadEventFired") {
        loadWaiters.forEach((w) => w());
        loadWaiters = [];
      } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
        events.push(`console log error: ${msg.params.entry.text} ${msg.params.entry.url || ""}`.trim());
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
        events.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
      } else if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params.exceptionDetails;
        events.push(`uncaught exception: ${d.exception?.description || d.text}`);
      }
    });
    for (const domain of ["Runtime", "Log", "Page"]) await page(`${domain}.enable`);
    await page("Fetch.enable", { patterns: [{ urlPattern: "*" }] });

    // Presses play on the loaded page and holds what follows to rule 19: one frame, on the
    // player's host, with its referrer attribute, and one request, which carries the page's origin.
    const press = async (label) => {
      const failures = [];
      foreign = [];
      events = [];
      const pressed = await page("Runtime.evaluate", { expression: PRESS_PROBE, awaitPromise: true, returnByValue: true });
      if (pressed.exceptionDetails) return [`${label}: pressing play threw: ${pressed.exceptionDetails.exception?.description || pressed.exceptionDetails.text}`];
      const frames = pressed.result.value;
      if (frames === null) return failures; // No button: reported from the page probe.
      if (frames.length !== 1) failures.push(`${label}: pressing play left ${frames.length} frames, not one`);
      for (const f of frames) {
        if (f.src !== VIDEO_SRC) failures.push(`${label}: the frame's src is ${JSON.stringify(f.src)}, not ${VIDEO_SRC}`);
        if (f.referrerpolicy !== VIDEO_REFERRER) failures.push(`${label}: the frame's referrerpolicy attribute is ${JSON.stringify(f.referrerpolicy)}, not "${VIDEO_REFERRER}"`);
        if (f.allow !== VIDEO_ALLOW) failures.push(`${label}: the frame's allow attribute is ${JSON.stringify(f.allow)}, not "${VIDEO_ALLOW}"`);
        if (!f.title) failures.push(`${label}: the frame has no title`);
        if (f.w === 0 || f.h === 0) failures.push(`${label}: the frame is not shown (${f.w}x${f.h})`);
      }
      if (foreign.length !== 1 || foreign[0].url !== VIDEO_SRC) failures.push(`${label}: pressing play requested [${foreign.map((f) => f.url).join(", ")}], not only ${VIDEO_SRC}; check the frame's src and the CSP's frame-src`);
      else if (foreign[0].referer !== `${origin}/`) failures.push(`${label}: the frame's request carried the referrer ${JSON.stringify(foreign[0].referer)}, not the page's origin; the player may refuse to play without one`);
      for (const e of events) failures.push(`${label}: after pressing play: ${e}`);
      return failures;
    };

    // One page load at one width and scheme; returns the failures it found.
    const visit = async (url, width, scheme, { shots = false, copy = true, video = copy, name = "" } = {}) => {
      const label = `${name ? `${name} ` : ""}${width} ${scheme}`;
      const failures = [];
      events = [];
      foreign = [];
      origin = new URL(url).origin;
      await page("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      const loaded = new Promise((resolve) => loadWaiters.push(resolve));
      await page("Page.navigate", { url });
      await withTimeout(loaded, COMMAND_TIMEOUT_MS, `the load event at ${label}`);
      const evaluated = await page("Runtime.evaluate", { expression: PAGE_PROBE, awaitPromise: true, returnByValue: true });
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      if (evaluated.exceptionDetails) {
        failures.push(`${label}: the page probe threw: ${evaluated.exceptionDetails.exception?.description || evaluated.exceptionDetails.text}`);
      } else {
        const r = evaluated.result.value;
        if (r.readyState !== "complete") failures.push(`${label}: the page probe ran before the load event (readyState ${r.readyState}); wait for Page.loadEventFired before probing`);
        if (r.scrollWidth > r.clientWidth) failures.push(`${label}: the page scrolls sideways (scrollWidth ${r.scrollWidth} > clientWidth ${r.clientWidth}); find the element wider than the viewport and constrain it`);
        if (copy && r.buttons.length === 0) failures.push(`${label}: no [data-copy-for] buttons were found`);
        if (!copy && r.buttons.length > 0) failures.push(`${label}: has [data-copy-for] buttons but no script to run them; remove them, only the home page loads copy.js`);
        for (const b of r.buttons) {
          if (b.hidden || b.w === 0 || b.h === 0) failures.push(`${label}: copy button for ${b.id} is not shown (hidden ${b.hidden}, ${b.w}x${b.h}); copy.js did not run or navigator.clipboard is missing`);
        }
        if (!r.font) failures.push(`${label}: the Hanken Grotesk latin-ext subset did not load, so the kahako has no font; check the @font-face url and the CSP`);
        if (r.light !== (scheme === "light")) failures.push(`${label}: prefers-color-scheme emulation did not take effect`);
        if (r.frames > 0) failures.push(`${label}: the page holds ${r.frames} frame(s) before any click; remove them, the only frame is the one the play button creates`);
        if (video && r.plays.length !== 1) failures.push(`${label}: found ${r.plays.length} play buttons, not one`);
        if (!video && r.plays.length > 0) failures.push(`${label}: has a play button; remove it, only the home page holds the player`);
        for (const b of video ? r.plays : []) {
          if (b.hidden || b.w === 0 || b.h === 0) failures.push(`${label}: the play button is not shown (hidden ${b.hidden}, ${b.w}x${b.h}); copy.js did not run`);
          if (b.poster === 0) failures.push(`${label}: the poster did not load; check its src and the CSP's img-src`);
        }
      }
      for (const f of foreign) failures.push(`${label}: requested ${f.url} before any click; nothing may be requested from another host until the visitor presses play`);
      for (const e of events) failures.push(`${label}: ${e}`);
      if (shots) {
        const m = await page("Page.getLayoutMetrics");
        const size = m.cssContentSize || m.contentSize;
        const shot = await page("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 },
        });
        const dir = path.join(ROOT, ".site-shots");
        fs.mkdirSync(dir, { recursive: true });
        const slug = name === "/" || name === "" ? "" : `${name.replace(/^\/|\/$/g, "").replace(/\//g, "-")}-`;
        fs.writeFileSync(path.join(dir, `${slug}${width}-${scheme}.png`), Buffer.from(shot.data, "base64"));
      }
      if (video) failures.push(...(await press(label)));
      return failures;
    };
    return await fn({ visit, profile, pid: child.pid });
  } finally {
    // Ask Chrome to quit, then insist: a profile removed under a live browser is recreated.
    if (conn) {
      conn.send("Browser.close").catch(() => {});
    }
    if (child && exited) {
      const timer = setTimeout(() => child.kill("SIGKILL"), CLOSE_TIMEOUT_MS);
      if (child.exitCode === null && child.signalCode === null) await exited;
      clearTimeout(timer);
    }
    try {
      conn?.ws.close();
    } catch {
      // The browser has already exited.
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

async function run({ shots }) {
  const config = loadConfig(path.join(ROOT, "docs/site/checks.json"));
  const server = await start({});
  const failures = [];
  let runs = 0;
  try {
    await withBrowser(async ({ visit }) => {
      for (const page of sitePages(path.join(ROOT, "site"))) {
        for (const width of config.viewports) {
          for (const scheme of SCHEMES) {
            const found = await visit(new URL(page, server.url).href, width, scheme, { shots, copy: page === "/", name: page });
            runs++;
            failures.push(...found);
            if (found.length === 0) process.stdout.write(`check-site-browser: ${page} ${width} ${scheme} ok\n`);
          }
        }
      }
    });
  } finally {
    await server.close();
  }
  return { failures, runs };
}

// ---------------------------------------------------------------- self-test

function replaceIn(dir, file, from, to) {
  const p = path.join(dir, file);
  const text = fs.readFileSync(p, "utf8");
  if (!text.includes(from)) throw new Error(`check-site-browser: self-test case cannot find ${JSON.stringify(from)} in ${file}`);
  fs.writeFileSync(p, text.replace(from, () => to));
}

function replaceAllIn(dir, file, from, to) {
  const p = path.join(dir, file);
  const text = fs.readFileSync(p, "utf8");
  if (!text.includes(from)) throw new Error(`check-site-browser: self-test case cannot find ${JSON.stringify(from)} in ${file}`);
  fs.writeFileSync(p, text.split(from).join(to));
}

// How long after Chrome's exit the profile must stay gone; a late-writing browser would recreate it.
const PROFILE_SETTLE_MS = 1000;

const CASES = [
  {
    name: "overflow is caught",
    expect: "the page scrolls sideways",
    // The page's CSP blocks inline styles, so the wide element gets its width from the stylesheet.
    inject: (dir) => {
      replaceIn(dir, "index.html", "</main>", '<div class="self-test-wide">x</div></main>');
      fs.appendFileSync(path.join(dir, "styles.css"), "\n.self-test-wide{width:5000px;height:4px}\n");
    },
  },
  {
    name: "a CSP violation is caught",
    expect: "console log error",
    inject: (dir) => replaceIn(dir, "index.html", "</main>", '<img src="https://example.com/x.png" alt=""></main>'),
  },
  {
    name: "hidden copy buttons are caught",
    expect: "is not shown",
    inject: (dir) => replaceIn(dir, "index.html", '<script src="/copy.js" defer></script>', ""),
  },
  {
    name: "zero-size copy buttons are caught",
    expect: "is not shown",
    inject: (dir) => fs.appendFileSync(path.join(dir, "styles.css"), "\n[data-copy-for]{display:none !important}\n"),
  },
  {
    name: "a missing latin-ext font is caught",
    expect: "latin-ext subset did not load",
    inject: (dir) => replaceIn(dir, "styles.css", "/fonts/hanken-grotesk-latin-ext-wght-normal.woff2", "/fonts/missing.woff2"),
  },
  {
    name: "a console.error is caught",
    expect: "console.error:",
    inject: (dir) => fs.appendFileSync(path.join(dir, "copy.js"), '\nconsole.error("self-test");\n'),
  },
  {
    name: "a console error after load is caught",
    expect: "console.error: late",
    // Fires inside the settle window, so only a wait of SETTLE_MS after the probe sees it.
    inject: (dir) =>
      fs.appendFileSync(path.join(dir, "copy.js"), `\naddEventListener("load", () => setTimeout(() => console.error("late"), ${Math.floor(SETTLE_MS / 3)}));\n`),
  },
  {
    name: "an uncaught exception is caught",
    expect: "uncaught exception:",
    inject: (dir) => fs.appendFileSync(path.join(dir, "copy.js"), '\nthrow new Error("self-test");\n'),
  },
  {
    name: "a page with no copy buttons is caught",
    expect: "no [data-copy-for] buttons",
    inject: (dir) => replaceAllIn(dir, "index.html", "data-copy-for", "data-self-test-for"),
  },
  {
    name: "a request for another host before a click is caught",
    expect: "before any click",
    // The script presses play by itself, so the frame's request leaves at load.
    inject: (dir) => fs.appendFileSync(path.join(dir, "copy.js"), '\ndocument.querySelector("button[data-video-src]").click();\n'),
  },
  {
    name: "a frame in the page before a click is caught",
    expect: "frame(s) before any click",
    inject: (dir) => replaceIn(dir, "index.html", "</main>", `<iframe src="${VIDEO_SRC}" referrerpolicy="${VIDEO_REFERRER}"></iframe></main>`),
  },
  {
    name: "a frame on another host is caught",
    expect: "the frame's src is",
    inject: (dir) => replaceIn(dir, "index.html", "https://www.youtube-nocookie.com/embed/", "https://www.youtube.com/embed/"),
  },
  {
    name: "a frame the header does not allow is caught",
    expect: "after pressing play: console log error",
    inject: (dir) => replaceIn(dir, "_headers", " frame-src https://www.youtube-nocookie.com/embed/tOuO5yImKys;", ""),
  },
  {
    name: "a frame with no referrer attribute is caught",
    expect: "the frame's referrerpolicy attribute is null",
    inject: (dir) => replaceIn(dir, "copy.js", '      frame.referrerPolicy = "strict-origin-when-cross-origin";\n', ""),
  },
  {
    name: "a frame request with no referrer is caught",
    expect: "carried the referrer null",
    inject: (dir) => replaceIn(dir, "copy.js", '      frame.referrerPolicy = "strict-origin-when-cross-origin";\n', ""),
  },
  {
    name: "a wider allow attribute is caught",
    expect: "the frame's allow attribute is",
    inject: (dir) => replaceIn(dir, "copy.js", '"autoplay; fullscreen"', '"autoplay; fullscreen; camera"'),
  },
  {
    name: "a play button that is never shown is caught",
    expect: "the play button is not shown",
    inject: (dir) => fs.appendFileSync(path.join(dir, "styles.css"), "\n[data-video-src]{display:none !important}\n"),
  },
  {
    name: "a missing poster is caught",
    expect: "the poster did not load",
    inject: (dir) => fs.rmSync(path.join(dir, "video-poster.jpg")),
  },
  {
    name: "a play button on a devlog page is caught",
    expect: "only the home page holds the player",
    page: "/devlog/",
    inject: (dir) => replaceIn(dir, "devlog/index.html", "</main>", `<button type="button" data-video-src="${VIDEO_SRC}">Play</button></main>`),
  },
  {
    name: "overflow on the devlog index is caught",
    expect: "the page scrolls sideways",
    page: "/devlog/",
    inject: (dir) => {
      replaceIn(dir, "devlog/index.html", "</main>", '<div class="self-test-wide">x</div></main>');
      fs.appendFileSync(path.join(dir, "styles.css"), "\n.self-test-wide{width:5000px;height:4px}\n");
    },
  },
  {
    name: "a copy button on a devlog page is caught",
    expect: "has [data-copy-for] buttons",
    page: "/devlog/",
    inject: (dir) => replaceIn(dir, "devlog/index.html", "</main>", '<button type="button" data-copy-for="x">Copy</button></main>'),
  },
];

async function selfTest() {
  const config = loadConfig(path.join(ROOT, "docs/site/checks.json"));
  const width = config.viewports[0];
  const problems = [];
  let count = 0;
  const temps = [];
  const report = (name, ok, detail) => {
    count++;
    process.stdout.write(`check-site-browser self-test: ${name}${ok ? "" : " FAILED"}\n`);
    if (!ok) problems.push(`${name}: ${detail}`);
  };
  const copyOfSite = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-site-browser-case-"));
    temps.push(dir);
    fs.cpSync(path.join(ROOT, "site"), dir, { recursive: true });
    return dir;
  };
  let profile = null;
  let pid = null;
  try {
    // One browser serves every case, each against its own server and site copy.
    await withBrowser(async (session) => {
      profile = session.profile;
      pid = session.pid;
      const probe = async (dir, page = "/") => {
        const server = await start({ port: 0, siteDir: dir });
        try {
          return await session.visit(new URL(page, server.url).href, width, "dark", { copy: page === "/", name: page });
        } finally {
          await server.close();
        }
      };
      const clean = await probe(copyOfSite());
      report("baseline passes", clean.length === 0, clean.join("; "));
      const cleanDevlog = await probe(copyOfSite(), "/devlog/");
      report("the devlog index passes", cleanDevlog.length === 0, cleanDevlog.join("; "));
      for (const c of CASES) {
        const dir = copyOfSite();
        c.inject(dir);
        const found = await probe(dir, c.page);
        report(c.name, found.some((f) => f.includes(c.expect)), `expected a failure containing ${JSON.stringify(c.expect)}, got ${found.length ? found.join("; ") : "none"}`);
      }
      // Events from the failing cases above must not leak into the next visit.
      const after = await probe(copyOfSite());
      report("a clean page after failing cases passes", after.length === 0, after.join("; "));
    });
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch (e) {
      alive = e.code !== "ESRCH";
    }
    await new Promise((r) => setTimeout(r, PROFILE_SETTLE_MS));
    report("the Chrome profile is removed", profile !== null && !alive && !fs.existsSync(profile), alive ? `Chrome process ${pid} is still running` : `${profile} still exists`);
  } finally {
    for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
  }
  for (const p of problems) process.stderr.write(`check-site-browser self-test: FAILED ${p}\n`);
  if (problems.length === 0) process.stdout.write(`check-site-browser self-test: ok (${count} cases)\n`);
  return problems.length === 0 ? 0 : 1;
}

const flags = process.argv.slice(2);
try {
  if (flags.length === 1 && flags[0] === "--self-test") process.exit(await selfTest());
  if (flags.some((f) => f !== "--shots")) {
    process.stderr.write("usage: node scripts/check-site-browser.mjs [--shots | --self-test]\n");
    process.exit(2);
  }
  const { failures, runs } = await run({ shots: flags.includes("--shots") });
  for (const f of failures) process.stderr.write(`check-site-browser: ${f}\n`);
  if (failures.length === 0) process.stdout.write(`check-site-browser: ok (${runs} runs)\n`);
  process.exit(failures.length === 0 ? 0 : 1);
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
}
