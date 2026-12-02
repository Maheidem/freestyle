import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import {
  closeApp,
  launchOpenstyle,
  waitForDashboardWindow,
} from "./helpers/e2e-app";

// server-refresh: the Refresh button on a configured own server row.
// The fake loopback oMLX starts with 2 models; the test swaps the models
// out, clicks Refresh on the row and asserts the count updates.
//
// Run:
//   pnpm --filter @openstyle/electron test:e2e tests/server-refresh.test.ts

const MODELS_BEFORE = [
  ["Qwen3-ASR", "Qwen3-ASR-1.7B-8bit", "audio_stt"],
  ["Qwen3.8-27B", "Qwen3.8-27B-AWQ-5.0bpw", "vlm"],
] as const;
const MODELS_AFTER = [
  ...MODELS_BEFORE,
  ["Qwen3-TTS", "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", "audio_tts"],
] as const;

let fakeModels: readonly (readonly [string, string, string])[] = MODELS_BEFORE;

let app: ElectronApplication | undefined;
let page: Page;
let userDataDir = "";
let serverUrl = "";
let serverToken = "";
let serverProcess: ChildProcess | undefined;
let fakeModelServer: Server | undefined;

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });
}

async function api(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  return fetch(`${serverUrl}/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${serverToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function dialog(): Locator {
  return page.getByRole("dialog");
}

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), "openstyle-server-refresh-e2e-"));
  const port = await freePort();
  serverToken = `e2e-${randomUUID()}`;
  serverUrl = `http://127.0.0.1:${port}`;
  const dbPath = join(userDataDir, "freestyle.db");
  await new Promise<void>((res, rej) => {
    const child = spawn(
      process.execPath,
      [resolve(__dirname, "../../server/dist/startup.js")],
      {
        cwd: resolve(__dirname, ".."),
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PORT: String(port),
          OPENSTYLE_DB_PATH: dbPath,
          FREESTYLE_DB_PATH: dbPath,
          OPENSTYLE_AUTH_TOKEN: serverToken,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    serverProcess = child;
    const onData = (buf: Buffer) => {
      if (/server running on/.test(buf.toString())) res();
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) =>
      rej(new Error(`isolated server exited early (code ${code})`)),
    );
    setTimeout(
      () => rej(new Error("isolated server did not start within 30s")),
      30_000,
    );
  });

  // Fake oMLX, 2 models: /v1/models ids are the aliases, /v1/models/status
  // has the type. The handler reads `fakeModels` on every request, so the
  // test can swap the model list mid-run.
  fakeModelServer = createHttpServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url?.startsWith("/v1/models/status")) {
      res.end(
        JSON.stringify({
          models: fakeModels.map(([alias, id, type]) => ({
            id,
            model_alias: alias,
            model_type: type,
            is_hidden: false,
          })),
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({ data: fakeModels.map(([alias]) => ({ id: alias })) }),
    );
  });
  const fakePort = await new Promise<number>((res) => {
    fakeModelServer?.listen(0, "127.0.0.1", () => {
      const address = fakeModelServer?.address();
      res(typeof address === "object" && address ? address.port : 0);
    });
  });

  const added = await api("POST", "/servers", {
    url: `http://127.0.0.1:${fakePort}`,
  });
  expect(added.status).toBe(201);

  writeFileSync(
    join(userDataDir, "settings.json"),
    JSON.stringify({ onboardingComplete: true, serverUrl, serverToken }),
  );

  app = await launchOpenstyle({ userDataDir, timeout: 60_000 });
  page = await waitForDashboardWindow(app, 25_000);
  await page
    .waitForLoadState("networkidle", { timeout: 20_000 })
    .catch(() => page.waitForLoadState("load", { timeout: 10_000 }));
});

test.afterAll(async () => {
  if (app) await closeApp(app);
  serverProcess?.kill();
  fakeModelServer?.close();
  rmSync(userDataDir, { recursive: true, force: true });
});

test("refresh updates a configured server row without delete and re-add", async () => {
  // Models page → voice picker → own server group.
  await page.getByRole("link", { name: "Models" }).first().click();
  await page.waitForURL(/\/settings\/models/, { timeout: 20_000 });
  await expect(page.getByText("Transcription · required")).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("button", { name: "Change voice transcription model" })
    .click();
  await expect(dialog()).toBeVisible();
  await dialog()
    .getByRole("button", { name: "Browse the models of your own server" })
    .click();
  // One server row and its model count.
  const row = dialog().getByTestId("server-row");
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText("2 models");

  // The server gains a model. The row still shows the stale count.
  fakeModels = MODELS_AFTER;
  await expect(row).toContainText("2 models");

  // Refresh the row.
  await row.getByRole("button", { name: "Refresh" }).click();

  await expect(row).toContainText("3 models", { timeout: 10_000 });

  // The server is not deleted or re-added in the process.
  const list = await api("GET", "/servers");
  expect(list.status).toBe(200);
  const servers = (await list.json()) as Array<{ models: unknown[] }>;
  expect(servers).toHaveLength(1);
  expect(servers[0].models).toHaveLength(3);
});
