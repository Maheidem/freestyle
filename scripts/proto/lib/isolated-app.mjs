// The isolated Openstyle app for snapshots: scratch profile, fictional data,
// a standalone server on its own port (never 4649), and the built Electron
// app launched by Playwright in quiet mode with sRGB and scale factor 1.
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const REPO = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const ELECTRON_DIR = join(REPO, "apps/electron");
export const MAIN_JS = join(ELECTRON_DIR, "out/main/index.js");
export const SERVER_JS = join(REPO, "apps/server/dist/startup.js");
export const BACKDROPS = { dark: "#0c0d0f", light: "#e8e9ec" };
export const DEFAULT_TOKEN =
  "prototype-snapshot-token-0123456789abcdef0123456789ab";

const HF_STUBS = [
  "mlx-community/Qwen3-ASR-0.6B-8bit",
  "mlx-community/gemma-4-E2B-it-qat-4bit",
];
const DEFAULT_MODELS = [
  ["local-mlx", "local-mlx/qwen3-0.6b-8bit", "Qwen3 Fast", "voice"],
  ["local-mlx-llm", "local-mlx-llm/gemma-4-e2b-qat-4bit", "Gemma 4 E2B", "llm"],
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Build outputs that are missing (empty when the app is built). */
export const missingBuild = () =>
  [MAIN_JS, SERVER_JS].filter((f) => !existsSync(f));

/** A free loopback TCP port. */
export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

async function waitHttp(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`timeout waiting for ${url}`);
}

/** Upsert rows [[key, value], ...] into the settings table. */
export function writeSettings(dbPath, rows) {
  if (!rows.length) return;
  const db = new DatabaseSync(dbPath);
  try {
    for (const [key, value] of rows) {
      db.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ).run(key, value);
    }
  } finally {
    db.close();
  }
}

/**
 * Scratch dirs + HF model stubs + MLX worker stand-in, the server on `port`
 * (health-checked), default models configured, then `seed(dbPath)` (schema
 * exists by then), `settingsRows` upserted, and the app's settings files.
 * `stop()` is synchronous and idempotent (kills the server, removes the
 * scratch dir); it also runs on process exit.
 */
export async function startIsolated({
  port,
  token = DEFAULT_TOKEN,
  seed,
  settingsRows = [],
}) {
  const url = `http://127.0.0.1:${port}`;
  const scratch = mkdtempSync(join(tmpdir(), "openstyle-proto-snap-"));
  const userData = join(scratch, "user-data");
  const dbPath = join(userData, "openstyle.db");
  let serverProc = null;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    process.off("exit", stop);
    try {
      serverProc?.kill("SIGKILL");
    } catch {}
    rmSync(scratch, { recursive: true, force: true });
  };
  process.on("exit", stop);
  try {
    mkdirSync(userData, { recursive: true });
    mkdirSync(join(scratch, "home"), { recursive: true });
    const workerStandIn = join(scratch, "mlx-worker-stand-in");
    writeFileSync(workerStandIn, "#!/bin/sh\nexec sleep 20\n", { mode: 0o755 });
    for (const hfId of HF_STUBS) {
      const snap = join(
        scratch,
        "hf",
        "hub",
        `models--${hfId.replaceAll("/", "--")}`,
        "snapshots",
        "stub",
      );
      mkdirSync(snap, { recursive: true });
      writeFileSync(join(snap, "model.safetensors"), "");
    }
    serverProc = spawn("node", [SERVER_JS], {
      cwd: ELECTRON_DIR,
      stdio: "ignore",
      env: {
        ...process.env,
        OPENSTYLE_DB_PATH: dbPath,
        PORT: String(port),
        HOST: "127.0.0.1",
        OPENSTYLE_AUTH_TOKEN: token,
        HOME: join(scratch, "home"),
        HF_HOME: join(scratch, "hf"),
        HUGGINGFACE_HUB_CACHE: join(scratch, "hf", "hub"),
        OPENSTYLE_MLX_ASR_WORKER: workerStandIn,
        OPENSTYLE_E2E_OMLX_URL: "http://127.0.0.1:1",
      },
    });
    await waitHttp(`${url}/api/health`);
    for (const [provider, model_id, model_name, type] of DEFAULT_MODELS) {
      const res = await fetch(`${url}/api/models/configured`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          provider,
          model_id,
          model_name,
          type,
          is_default: true,
        }),
      });
      if (!res.ok)
        throw new Error(`POST /api/models/configured -> ${res.status}`);
      await res.json();
    }
    await seed?.(dbPath);
    writeSettings(dbPath, settingsRows);
    writeFileSync(
      join(userData, "settings.json"),
      JSON.stringify({
        onboardingComplete: true,
        serverUrl: url,
        serverToken: token,
      }),
    );
    writeFileSync(
      join(userData, "config.freestyle.json"),
      JSON.stringify({ version: 1, flags: { meetings: true } }),
    );
  } catch (e) {
    stop();
    throw e;
  }
  return { url, token, port, dbPath, userData, scratch, stop };
}

const isDash = (u) => u && !u.includes("pill") && !u.includes("bar");

/**
 * Launch the built app on the isolated profile, find the dashboard window,
 * size it to W x H (content) and focus it. `close()` falls back to SIGKILL;
 * the Electron process is also killed on process exit.
 */
export async function launchDashboard(iso, { W, H }) {
  const { _electron: electron } = createRequire(
    join(ELECTRON_DIR, "package.json"),
  )("playwright");
  const app = await electron.launch({
    // sRGB: the offscreen copy renders in sRGB, so the real window must too,
    // or wide-gamut colors (oklch) differ on a P3 display.
    args: [
      MAIN_JS,
      "--force-device-scale-factor=1",
      "--force-color-profile=srgb",
    ],
    env: {
      ...process.env,
      NODE_ENV: "development",
      OPENSTYLE_DB_PATH: iso.dbPath,
      OPENSTYLE_USER_DATA: iso.userData,
      OPENSTYLE_E2E: "1",
      OPENSTYLE_E2E_OMLX_URL: "http://127.0.0.1:1",
      ELECTRON_DISABLE_SECURITY_WARNINGS: "true",
    },
    timeout: 60000,
  });
  const proc = app.process();
  const killOnExit = () => {
    try {
      proc.kill("SIGKILL");
    } catch {}
  };
  process.on("exit", killOnExit);
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    const t = setTimeout(() => proc.kill("SIGKILL"), 10000);
    try {
      await app.close();
    } catch {
      proc.kill("SIGKILL");
    }
    clearTimeout(t);
    process.off("exit", killOnExit);
  };
  const sizeAndFocus = () =>
    app.evaluate(
      ({ BrowserWindow }, { W, H }) => {
        const w = BrowserWindow.getAllWindows().find((x) => {
          const u = x.webContents.getURL();
          return !u.includes("pill") && !u.includes("bar");
        });
        w?.setMinimumSize(200, 200);
        w?.setContentSize(W, H);
        w?.focus();
      },
      { W, H },
    );
  try {
    const dash = await (async () => {
      const end = Date.now() + 30000;
      while (Date.now() < end) {
        for (const w of app.windows()) {
          try {
            if (isDash(w.url())) return w;
          } catch {}
        }
        await sleep(250);
      }
      throw new Error("dashboard window not found");
    })();
    await dash.waitForLoadState("domcontentloaded");
    await sizeAndFocus();
    return { app, dash, sizeAndFocus, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/** Set the theme (localStorage), reload, then client-side navigate to route. */
export async function gotoRoute(dash, { theme, route }) {
  await dash.evaluate((t) => localStorage.setItem("theme", t), theme);
  await dash.reload({ waitUntil: "domcontentloaded" });
  await sleep(2500);
  await dash.evaluate((r) => {
    history.pushState({}, "", r);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, route);
  await sleep(3000);
}

/**
 * No hover or focus state (both shots must show the same thing), the flat
 * backdrop and no animations via a data-snap-helper style (the serializer
 * skips it), then check the viewport is exactly W x H.
 */
export async function prepareShot(dash, { W, H, backdrop }) {
  await dash.mouse.move(W - 2, H - 2);
  await dash.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  await dash.evaluate((bg) => {
    const st = document.createElement("style");
    st.dataset.snapHelper = "1";
    st.textContent = `html{background:${bg}!important}*,*::before,*::after{animation-delay:0s!important;animation-duration:0s!important;transition:none!important}`;
    document.head.appendChild(st);
  }, backdrop);
  await sleep(1200);
  const view = await dash.evaluate(() => [innerWidth, innerHeight]);
  if (view[0] !== W || view[1] !== H)
    throw new Error(`viewport is ${view}, wanted ${W}x${H}`);
}

/**
 * Render a local HTML file in an offscreen window of the same Electron (same
 * Chromium, same fonts), so a diff shows the copy, not the engine. PNG Buffer.
 */
export async function renderOffscreen(app, file, W, H) {
  const b64 = await app.evaluate(
    async ({ BrowserWindow }, { file, W, H }) => {
      const win = new BrowserWindow({
        width: W,
        height: H,
        show: false,
        useContentSize: true,
        webPreferences: { offscreen: true, javascript: false },
      });
      await win.loadFile(file);
      await new Promise((r) => setTimeout(r, 2000));
      const img = await win.webContents.capturePage({
        x: 0,
        y: 0,
        width: W,
        height: H,
      });
      win.destroy();
      return img.toPNG().toString("base64");
    },
    { file, W, H },
  );
  return Buffer.from(b64, "base64");
}
