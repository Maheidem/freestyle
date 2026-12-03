import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  closeApp,
  embeddedServerUrl,
  launchOpenstyle,
  waitForDashboardWindow,
} from "./helpers/e2e-app";

// ---------------------------------------------------------------------------
// The live view with a model that is not local MLX (issue #463,
// specs/live-any-model.md). The spec starts a recording with the meeting
// model set to an own server (an in-process stub, 16 kHz fictional noise as
// the mic track) and proves:
//   1. The live route answers with lines from the picked server model —
//      never "unavailable" with reason provider_not_local.
//   2. The live view of the right pane opens while the recording runs.
//   3. The stub received at least one POST of audio.
// Silence is written by the fake capture; the audio seam makes it a real
// speech-like track, so the live loop's voiced gate passes.
// ---------------------------------------------------------------------------

test.describe.configure({ mode: "serial" });

const SAMPLE_RATE = 16_000;

/** Loud noise: counts as speech for the voiced gate. Deterministic. */
function noise(ms: number, seed = 7): Buffer {
  const samples = Math.round((ms / 1000) * SAMPLE_RATE);
  const data = Buffer.alloc(samples * 2);
  let state = seed >>> 0;
  for (let i = 0; i < samples; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    data.writeInt16LE(Math.round((state / 0xffffffff - 0.5) * 12000), i * 2);
  }
  return data;
}

/** A 16 kHz mono PCM16 WAV: 0.5 s of silence, 4.5 s of loud noise, silence else. */
function fakeSpeechWav(ms: number): Buffer {
  const lead = Buffer.alloc(Math.round(0.5 * SAMPLE_RATE) * 2);
  const burst = noise(4500, 11);
  const tail = Buffer.alloc(
    Math.max(0, Math.round(((ms - 5000) / 1000) * SAMPLE_RATE) * 2),
  );
  const pcm = Buffer.concat([lead, burst, tail]);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** A stub own server: the probe, and a fixed transcription answer. */
async function startStub(): Promise<{
  server: Server;
  url: string;
  getPosts: () => number;
}> {
  let posts = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "whisper-stub" }] }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/v1/models/status") {
      res.writeHead(404);
      res.end("{}");
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/audio/transcriptions") {
      posts++;
      let body = 0;
      req.on("data", (c) => (body += c.length));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({ text: "fictional words from the stub", body }),
        );
      });
      return;
    }
    res.writeHead(404);
    res.end("{}");
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => done());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return { server, url: `http://127.0.0.1:${port}`, getPosts: () => posts };
}

let app: ElectronApplication;
let dashboard: Page;
let userDataDir: string;
let scratchDir: string;
let stub: { server: Server; url: string; getPosts: () => number };
let base: string;

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), "openstyle-e2e-live-server-"));
  writeFileSync(
    join(userDataDir, "settings.json"),
    JSON.stringify({ onboardingComplete: true }),
  );
  writeFileSync(
    join(userDataDir, "config.freestyle.json"),
    JSON.stringify({ version: 1, flags: { meetings: true } }),
  );
  scratchDir = mkdtempSync(join(tmpdir(), "openstyle-e2e-live-wav-"));
  stub = await startStub();
  const wav = fakeSpeechWav(12_000);
  writeFileSync(join(scratchDir, "speech.wav"), wav);
  app = await launchOpenstyle({
    userDataDir,
    env: {
      OPENSTYLE_E2E_FAKE_MEETING_CAPTURE: "1",
      OPENSTYLE_E2E_FAKE_MEETING_AUDIO: join(scratchDir, "speech.wav"),
    },
  });
  dashboard = await waitForDashboardWindow(app, 15_000);
  base = embeddedServerUrl(app);
});

test.afterAll(async () => {
  if (app) await closeApp(app);
  await new Promise<void>((r) => stub.server.close(() => r()));
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
  if (scratchDir) rmSync(scratchDir, { recursive: true, force: true });
});

async function getLive(
  id: string,
): Promise<{ status: string; lines: unknown[] }> {
  const res = await fetch(`${base}/api/meetings/${id}/live`);
  return (await res.json()) as { status: string; lines: unknown[] };
}

test("live view works with an own-server model", async () => {
  test.setTimeout(120_000);

  // 0. Wait out the boot-time orphan sweep (3 s after boot, main/index.ts):
  // it marks any still-recording row interrupted, which would kill a
  // recording that started before it fires. This is a known app quirk, not a
  // live-view issue.
  await new Promise((r) => setTimeout(r, 4000));

  // 1. Turn the live setting on.
  const on = await fetch(`${base}/api/settings/live_chat_enabled`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value: "true" }),
  });
  expect(on.ok).toBe(true);

  // 2. Add the own server and pick its model for meetings.
  const add = await fetch(`${base}/api/servers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: stub.url }),
  });
  expect(add.ok).toBe(true);
  const server = (await add.json()) as { id: string };
  const put = await fetch(`${base}/api/settings/meeting_stt_model`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      value: JSON.stringify({
        provider: "server",
        model_id: `server/${server.id}/whisper-stub`,
      }),
    }),
  });
  expect(put.ok).toBe(true);

  // 3. Start the recording (fake capture, real-time audio seam).
  await dashboard.goto("app://renderer/meetings");
  await dashboard
    .getByRole("button", { name: "Start recording" })
    .first()
    .click();
  await expect
    .poll(
      async () =>
        dashboard.evaluate(
          async () => (await window.api.getMeetingStatus()).status,
        ),
      { timeout: 15_000 },
    )
    .toBe("recording");
  const id = await dashboard.evaluate(
    async () => (await window.api.getMeetingStatus()).meetingId as string,
  );

  // 4. The live route answers with lines from the picked model.
  const live = await (async () => {
    let last: { status: string; lines: unknown[] } | null = null;
    for (let i = 0; i < 60; i++) {
      last = await getLive(id);
      if (last.status === "ready" && last.lines.length > 0) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return last;
  })();
  expect(live).not.toBeNull();
  expect(live?.status).toBe("ready");
  expect(live?.lines.length ?? 0).toBeGreaterThan(0);

  // 5. The live view of the right pane is open.
  const detail = dashboard.getByTestId("meetings-detail-column");
  await expect(detail.getByTestId("live-view")).toBeVisible({
    timeout: 15_000,
  });

  // 6. The stub received at least one audio POST.
  expect(stub.getPosts()).toBeGreaterThanOrEqual(1);

  // 7. Stop the recording.
  await dashboard
    .getByRole("button", { name: "Stop", exact: true })
    .first()
    .click();
  await expect
    .poll(
      async () =>
        dashboard.evaluate(
          async () => (await window.api.getMeetingStatus()).status,
        ),
      { timeout: 20_000 },
    )
    .toBe("idle");
});
