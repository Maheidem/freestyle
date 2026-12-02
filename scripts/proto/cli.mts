// `pnpm proto <command>` (specs/proto-tool.md "CLI"). Exit codes: 0 ok,
// 2 spec invalid, 3 target, 4 fidelity, 5 stale build, 1 anything else.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatError, ProtoError } from "./errors.mts";
import { assertFreshBuild } from "./freshness.mts";
import { SCENARIOS } from "./scenarios/index.mts";
import { loadSpec } from "./spec.mts";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const PROTO_ROOT = join(REPO, ".proto");
const TOPIC_RE = /^[a-z][a-z0-9-]*$/;
const USAGE =
  "pnpm proto scenarios | new <topic> [--scenario s] [--route r] | check <topic> | inspect <topic> [--state id] | inspect --scenario s --route r | run <topic> [--theme dark|light] [--state id] [--build] | clean [<topic>]";

/** Splits args into positionals and `--flag value` / `--flag` options. */
export function parseArgs(args: string[]): {
  pos: string[];
  opts: Record<string, string | true>;
} {
  const pos: string[] = [];
  const opts: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) pos.push(a);
    else if (args[i + 1] !== undefined && !args[i + 1].startsWith("--"))
      opts[a.slice(2)] = args[++i];
    else opts[a.slice(2)] = true;
  }
  return { pos, opts };
}

function topicArg(pos: string[], cmd: string): string {
  const topic = pos[0];
  if (!topic || !TOPIC_RE.test(topic))
    throw new ProtoError(
      1,
      cmd,
      topic ? `bad topic '${topic}'` : "missing topic",
      "use lowercase letters, digits and -, e.g. speaker-chip-rename",
    );
  return topic;
}

function skeleton(
  topic: string,
  scenario: string,
  route: string | undefined,
): string {
  return `# Prototype spec (specs/proto-tool.md). Check: pnpm proto check ${topic}
topic: ${topic}                 # must equal the folder name
title: ${topic.replace(/-/g, " ")}
scenario: ${scenario}            # pnpm proto scenarios
${route ? `route: ${route}` : "# route: /meetings             # default: the scenario's route"}
# size: 1440x900                 # default
# themes: [dark, light]          # default [dark]
# settings: { chat_research: "false" }
acceptance:
  - Describe what the owner should see
states:                          # 1..4, each from a fresh route load
  - id: current
  # - id: editing
  #   steps:
  #     - click: { testid: meetings-speaker-chip, nth: 0 }
  #     - fill: { target: { testid: meetings-speaker-chip-input }, value: Ana }
edits: []
# edits:                         # one op per edit: text style addClass removeClass
#   - target: { role: button, name: Save }   # attr remove before after prepend
#     text: Rename                           # append replace hide
interactions: []
# interactions:
#   - on: { click: { testid: meetings-speaker-chip, all: true } }
#     do: [{ goto: editing }]
#   - on: { key: Escape }
#     do: [{ goto: current }]
`;
}

function cmdScenarios(): number {
  const w = Math.max(...SCENARIOS.map((s) => s.id.length));
  for (const s of SCENARIOS)
    console.log(`${s.id.padEnd(w)}  ${s.route.padEnd(9)}  ${s.description}`);
  return 0;
}

function cmdNew(pos: string[], opts: Record<string, string | true>): number {
  const topic = topicArg(pos, "new");
  const scenario = typeof opts.scenario === "string" ? opts.scenario : "demo";
  if (!SCENARIOS.some((s) => s.id === scenario))
    throw new ProtoError(
      2,
      "new",
      `unknown scenario '${scenario}'`,
      `use one of: ${SCENARIOS.map((s) => s.id).join(", ")}`,
    );
  const dir = join(PROTO_ROOT, topic);
  const file = join(dir, "spec.yaml");
  if (existsSync(file))
    throw new ProtoError(
      1,
      "new",
      `${file} exists`,
      `edit it, or pnpm proto clean ${topic} and delete the folder`,
    );
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    file,
    skeleton(
      topic,
      scenario,
      typeof opts.route === "string" ? opts.route : undefined,
    ),
  );
  console.log(`wrote ${file}`);
  return 0;
}

function cmdCheck(pos: string[]): number {
  const topic = topicArg(pos, "check");
  const res = loadSpec(join(PROTO_ROOT, topic));
  if (res.ok) {
    console.log("OK");
    return 0;
  }
  for (const [i, e] of res.errors.entries()) console.log(`${i + 1}. ${e}`);
  return 2;
}

function cmdClean(pos: string[]): number {
  const topics = pos[0]
    ? [topicArg(pos, "clean")]
    : existsSync(PROTO_ROOT)
      ? readdirSync(PROTO_ROOT)
      : [];
  for (const t of topics)
    rmSync(join(PROTO_ROOT, t, "out"), { recursive: true, force: true });
  console.log(`cleaned ${topics.length} out/ folder(s)`);
  return 0;
}

/**
 * `run`/`inspect` start the app, so they run under the Openstyle Test Runner
 * (stable TCC identity). Returns the child's exit code, or null when already
 * inside the runner.
 */
export function reexecUnderRunner(args: string[]): number | null {
  if (process.env.OPENSTYLE_TEST_RUNNER) return null;
  const r = spawnSync(
    join(REPO, "scripts/test-runner/run.sh"),
    [
      REPO,
      "--",
      process.execPath,
      "--import",
      "./scripts/meeting-v2/ts-register.mjs",
      "scripts/proto/cli.mts",
      ...args,
    ],
    {
      cwd: REPO,
      stdio: "inherit",
      env: {
        ...process.env,
        OPENSTYLE_TEST_RUNNER: "1",
        OPENSTYLE_PROTO_CHILD: "1",
      },
    },
  );
  return r.status ?? 1;
}

export async function main(args: string[]): Promise<number> {
  const [cmd, ...rest] = args;
  const { pos, opts } = parseArgs(rest);
  switch (cmd) {
    case "scenarios":
      return cmdScenarios();
    case "new":
      return cmdNew(pos, opts);
    case "check":
      return cmdCheck(pos);
    case "clean":
      return cmdClean(pos);
    case "run":
    case "inspect": {
      // Fail fast before the runner starts; with --build the pipeline builds first.
      if (!opts.build) assertFreshBuild(REPO);
      const code = reexecUnderRunner(args);
      if (code !== null) return code;
      const p = await import("./pipeline.mts");
      return cmd === "run" ? p.runCommand(rest) : p.inspectCommand(rest);
    }
    default:
      throw new ProtoError(
        1,
        "cli",
        cmd ? `unknown command '${cmd}'` : "missing command",
        USAGE,
      );
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  // run/inspect/check end with `exit=<n>` on stdout, so the code survives
  // a pipe. Only the outer process prints it (not the re-exec under the
  // runner); `writeSync` because the exit handler cannot wait for a pipe.
  if (
    ["run", "inspect", "check"].includes(process.argv[2] ?? "") &&
    !process.env.OPENSTYLE_PROTO_CHILD
  )
    process.on("exit", (code) => {
      writeSync(1, `exit=${code}\n`);
    });
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      if (err instanceof ProtoError) {
        console.error(formatError(err));
        process.exitCode = err.exitCode;
      } else {
        console.error(
          formatError({
            where: "proto",
            what: String(err?.stack ?? err).split("\n")[0],
            fix: "see the stack above or out/run.log",
          }),
        );
        process.exitCode = 1;
      }
    },
  );
}
