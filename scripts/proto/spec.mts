// The YAML spec of one prototype (specs/proto-tool.md "Spec format"):
// zod shape checks, cross-reference checks, and one-line errors that name
// the `spec.yaml` line of each problem.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { LineCounter, parseDocument } from "yaml";
import { z } from "zod";
import { formatError } from "./errors.mts";
import { SCENARIOS } from "./scenarios/index.mts";

// A custom message carries its own fix hint after FIX.
const FIX = ". Fix: ";
const msg = (what: string, fix: string): string => `${what}${FIX}${fix}`;
const GENERIC_FIX = "compare with the commented skeleton of `pnpm proto new`";

const TARGET_KINDS = ["testid", "role", "text", "label", "css"] as const;

const nth = z
  .number({ error: msg("nth must be an integer ≥ 0", "nth is 0-based") })
  .int(msg("nth must be an integer ≥ 0", "nth is 0-based"))
  .min(0, msg("nth must be an integer ≥ 0", "nth is 0-based: 0 is the first"));

function targetSchema(allowAll: boolean) {
  return z
    .strictObject(
      {
        testid: z.string().min(1).optional(),
        role: z.string().min(1).optional(),
        name: z.string().optional(),
        text: z.string().min(1).optional(),
        label: z.string().min(1).optional(),
        css: z.string().min(1).optional(),
        nth: nth.optional(),
        all: z.literal(true).optional(),
      },
      {
        error: (iss) =>
          iss.code === "unrecognized_keys"
            ? msg(
                `unknown target key ${iss.keys.join(", ")}`,
                `a target takes one of ${TARGET_KINDS.join(", ")} (+ name with role, nth${allowAll ? ", all" : ""})`,
              )
            : undefined,
      },
    )
    .superRefine((t, ctx) => {
      const kinds = TARGET_KINDS.filter((k) => t[k] !== undefined);
      if (kinds.length !== 1)
        ctx.addIssue({
          code: "custom",
          message: msg(
            kinds.length
              ? `target has ${kinds.length} kinds (${kinds.join(", ")})`
              : "target has no kind",
            `use exactly one of ${TARGET_KINDS.join(", ")}`,
          ),
        });
      if (t.name !== undefined && t.role === undefined)
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: msg("name works only with role", "add role or use text"),
        });
      if (t.all !== undefined && !allowAll)
        ctx.addIssue({
          code: "custom",
          path: ["all"],
          message: msg(
            "`all` is not allowed in a step target",
            "a step acts on one element: use nth",
          ),
        });
      else if (t.all !== undefined && t.nth !== undefined)
        ctx.addIssue({
          code: "custom",
          path: ["all"],
          message: msg("nth and all together", "keep only one of nth and all"),
        });
    });
}

const StepTarget = targetSchema(false);
const AnyTarget = targetSchema(true);
export type Target = z.output<typeof AnyTarget>;

/** An object with exactly one key out of `shapes` (plus `fixed` keys). */
function oneOf(
  kind: string,
  owner: string,
  shapes: Record<string, z.ZodType>,
  fixed: Record<string, z.ZodType> = {},
) {
  const opt = Object.fromEntries(
    Object.entries(shapes).map(([k, s]) => [k, s.optional()]),
  );
  const names = Object.keys(shapes);
  return z.looseObject({ ...fixed, ...opt }).superRefine((v, ctx) => {
    const keys = Object.keys(v).filter((k) => !(k in fixed));
    const unknown = keys.filter((k) => !names.includes(k));
    for (const k of unknown)
      ctx.addIssue({
        code: "custom",
        path: [k],
        message: msg(`unknown ${kind} '${k}'`, `valid: ${names.join(", ")}`),
      });
    const known = keys.filter((k) => names.includes(k));
    if (known.length > 1)
      ctx.addIssue({
        code: "custom",
        message: msg(
          `${known.length} ${kind}s in one ${owner} (${known.join(", ")})`,
          `use exactly one ${kind} per ${owner}; split it into several`,
        ),
      });
    else if (known.length === 0 && unknown.length === 0)
      ctx.addIssue({
        code: "custom",
        message: msg(
          `${owner} has no ${kind}`,
          `add one of: ${names.join(", ")}`,
        ),
      });
  });
}

const Step = oneOf("step", "list item", {
  click: StepTarget,
  hover: StepTarget,
  fill: z.strictObject({ target: StepTarget, value: z.string() }),
  press: z.string().min(1),
  wait: z
    .number()
    .int()
    .min(0)
    .max(5000, msg("wait is at most 5000 ms", "use waitFor: <target>")),
  waitFor: StepTarget,
});

const html = z.string();
export const EDIT_OPS = [
  "text",
  "style",
  "addClass",
  "removeClass",
  "attr",
  "remove",
  "before",
  "after",
  "prepend",
  "append",
  "replace",
  "hide",
] as const;
const Edit = oneOf(
  "op",
  "edit",
  {
    text: z.string(),
    style: z.record(z.string(), z.union([z.string(), z.number()])),
    addClass: z.string().min(1),
    removeClass: z.string().min(1),
    attr: z.record(z.string(), z.string().nullable()),
    remove: z.literal(true),
    before: html,
    after: html,
    prepend: html,
    append: html,
    replace: html,
    hide: z.literal(true),
  },
  { target: AnyTarget, states: z.array(z.string()).min(1).optional() },
);

const classAction = z.strictObject({ target: AnyTarget, class: z.string() });
const Action = oneOf("action", "list item", {
  goto: z.string(),
  show: AnyTarget,
  hide: AnyTarget,
  toggle: AnyTarget,
  addClass: classAction,
  removeClass: classAction,
  toggleClass: classAction,
  setText: z
    .strictObject({
      target: AnyTarget,
      value: z.string().optional(),
      from: AnyTarget.optional(),
    })
    .refine((v) => (v.value === undefined) !== (v.from === undefined), {
      message: msg(
        "setText needs exactly one of value and from",
        "keep value or from",
      ),
    }),
  setValue: z.strictObject({ target: AnyTarget, value: z.string() }),
  focus: AnyTarget,
});

const Trigger = oneOf("trigger", "on", {
  click: AnyTarget,
  input: AnyTarget,
  change: AnyTarget,
  key: z.string().min(1),
});

const SIZE_FIX = "use WxH with 480 ≤ W,H ≤ 3000, e.g. 1440x900";
const sizeOk = (s: string): boolean => {
  const m = /^(\d+)x(\d+)$/.exec(s);
  return !!m && [m[1], m[2]].every((n) => +n >= 480 && +n <= 3000);
};
const TOP_KEYS =
  "topic, title, scenario, route, size, themes, settings, acceptance, states, edits, interactions, script";

const SpecSchema = z.strictObject(
  {
    topic: z.string().min(1),
    title: z.string().min(1),
    scenario: z.string().min(1),
    route: z
      .string()
      .startsWith("/", msg("route must start with /", "e.g. /meetings"))
      .optional(),
    size: z
      .string()
      .refine(sizeOk, {
        error: (iss) => msg(`bad size '${String(iss.input)}'`, SIZE_FIX),
      })
      .default("1440x900"),
    themes: z
      .array(z.enum(["dark", "light"]))
      .min(1)
      .default(["dark"]),
    settings: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .default({}),
    acceptance: z.array(z.string()).default([]),
    states: z
      .array(
        z.strictObject({
          id: z
            .string()
            .regex(
              /^[a-z][a-z0-9-]*$/,
              msg("bad state id", "use lowercase letters, digits and -"),
            ),
          steps: z.array(Step).default([]),
        }),
      )
      .min(1, msg("no states", "add at least one state, e.g. - id: current"))
      .max(4, msg("more than 4 states", "split the prototype or drop a state")),
    edits: z.array(Edit).default([]),
    interactions: z
      .array(z.strictObject({ on: Trigger, do: z.array(Action).min(1) }))
      .default([]),
    script: z.string().min(1).optional(),
  },
  {
    error: (iss) =>
      iss.code === "unrecognized_keys"
        ? msg(
            `unknown key ${iss.keys.join(", ")}`,
            `top-level keys: ${TOP_KEYS}`,
          )
        : undefined,
  },
);

type Raw = z.output<typeof SpecSchema>;
export type Edit = { target: Target; states?: string[] } & Record<
  string,
  unknown
>;
type ClassAction = { target: Target; class: string };
export type Action = {
  goto?: string;
  show?: Target;
  hide?: Target;
  toggle?: Target;
  addClass?: ClassAction;
  removeClass?: ClassAction;
  toggleClass?: ClassAction;
  setText?: { target: Target; value?: string; from?: Target };
  setValue?: { target: Target; value: string };
  focus?: Target;
};
export type Trigger = {
  click?: Target;
  input?: Target;
  change?: Target;
  key?: string;
};
export type Interaction = { on: Trigger; do: Action[] };
export type Step = {
  click?: Target;
  hover?: Target;
  fill?: { target: Target; value: string };
  press?: string;
  wait?: number;
  waitFor?: Target;
};
export type Spec = Omit<
  Raw,
  "size" | "route" | "settings" | "edits" | "interactions" | "states"
> & {
  route: string;
  size: { width: number; height: number };
  settings: Record<string, string>;
  states: { id: string; steps: Step[] }[];
  edits: Edit[];
  interactions: Interaction[];
};

type Path = (string | number)[];
type Issue = { path: Path; message: string };

/** Cross-reference checks that need the whole spec or the context. */
function crossCheck(
  s: Raw,
  opt: ParseOptions,
  scenarios: { id: string }[],
): Issue[] {
  const out: Issue[] = [];
  const add = (path: Path, what: string, fix: string) =>
    out.push({ path, message: msg(what, fix) });
  if (opt.folderName !== undefined && s.topic !== opt.folderName)
    add(
      ["topic"],
      `topic '${s.topic}' is not the folder name '${opt.folderName}'`,
      `set topic: ${opt.folderName}`,
    );
  if (!scenarios.some((x) => x.id === s.scenario))
    add(
      ["scenario"],
      `unknown scenario '${s.scenario}'`,
      `use one of: ${scenarios.map((x) => x.id).join(", ")}`,
    );
  const ids = s.states.map((x) => x.id);
  ids.forEach((id, i) => {
    if (ids.indexOf(id) !== i)
      add(["states", i, "id"], `duplicate state id '${id}'`, "rename it");
  });
  const known = `known states: ${[...new Set(ids)].join(", ")}`;
  s.edits.forEach((e, i) => {
    (e.states as string[] | undefined)?.forEach((id, j) => {
      if (!ids.includes(id))
        add(["edits", i, "states", j], `unknown state '${id}'`, known);
    });
  });
  s.interactions.forEach((it, i) => {
    it.do.forEach((a, j) => {
      const g = (a as Action).goto;
      if (g !== undefined && !ids.includes(g))
        add(
          ["interactions", i, "do", j, "goto"],
          `goto to unknown state '${g}'`,
          known,
        );
    });
  });
  if (new Set(s.themes).size !== s.themes.length)
    add(["themes"], "duplicate theme", "use [dark], [light] or [dark, light]");
  if (s.script && opt.scriptExists && !opt.scriptExists(s.script))
    add(
      ["script"],
      `script file '${s.script}' not found`,
      "create it next to spec.yaml or remove the script key",
    );
  return out;
}

export type ParseOptions = {
  /** The topic folder name; topic must equal it. */
  folderName?: string;
  /** Known scenarios (default: scenarios/index.mts). */
  scenarios?: { id: string; route: string }[];
  /** Checks that the `script` file exists. */
  scriptExists?: (name: string) => boolean;
};

export type ParseResult =
  | { ok: true; spec: Spec }
  | { ok: false; errors: string[] };

export function parseSpec(text: string, opt: ParseOptions = {}): ParseResult {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc, prettyErrors: false });
  if (doc.errors.length)
    return {
      ok: false,
      errors: doc.errors.map((e) =>
        formatError({
          where: `spec.yaml:${e.linePos?.[0].line ?? 1}`,
          what: `YAML syntax: ${e.message.split("\n")[0]}`,
          fix: "check indentation and quote strings that hold : or #",
        }),
      ),
    };
  const lineOf = (path: Path): number => {
    for (let p = path; ; p = p.slice(0, -1)) {
      const node = p.length ? doc.getIn(p, true) : doc.contents;
      const pos = (node as { range?: number[] } | null)?.range?.[0];
      if (pos !== undefined) return lc.linePos(pos).line;
      if (!p.length) return 1;
    }
  };
  const toLine = (iss: Issue): [number, string] => {
    const [what, fix] = iss.message.includes(FIX)
      ? iss.message.split(FIX)
      : [iss.message, GENERIC_FIX];
    const dotted = iss.path.join(".");
    const line = lineOf(iss.path);
    const where = `spec.yaml:${line}${dotted ? ` ${dotted}` : ""}`;
    return [line, formatError({ where, what, fix })];
  };
  // Errors in file order (a stable sort keeps zod's order within a line).
  const byLine = (issues: Issue[]): string[] =>
    issues
      .map(toLine)
      .sort((a, b) => a[0] - b[0])
      .map(([, text]) => text);
  const scenarios = opt.scenarios ?? SCENARIOS;
  const res = SpecSchema.safeParse(doc.toJS() ?? {});
  if (!res.success)
    return {
      ok: false,
      errors: byLine(
        res.error.issues.map((i) => ({
          path: [
            ...(i.path as Path),
            ...(i.code === "unrecognized_keys" && i.keys.length === 1
              ? i.keys
              : []),
          ],
          message: i.message,
        })),
      ),
    };
  const issues = crossCheck(res.data, opt, scenarios);
  if (issues.length) return { ok: false, errors: byLine(issues) };
  const s = res.data;
  const [width, height] = s.size.split("x").map(Number);
  return {
    ok: true,
    spec: {
      ...s,
      route:
        s.route ?? scenarios.find((x) => x.id === s.scenario)?.route ?? "/",
      size: { width, height },
      settings: Object.fromEntries(
        Object.entries(s.settings).map(([k, v]) => [k, String(v)]),
      ),
    } as Spec,
  };
}

/** Reads and checks `<dir>/spec.yaml`; topic must equal the folder name. */
export function loadSpec(dir: string): ParseResult {
  const file = join(dir, "spec.yaml");
  if (!existsSync(file))
    return {
      ok: false,
      errors: [
        formatError({
          where: "spec.yaml",
          what: `${file} not found`,
          fix: `run pnpm proto new ${basename(dir)}`,
        }),
      ],
    };
  return parseSpec(readFileSync(file, "utf8"), {
    folderName: basename(dir),
    scriptExists: (name) => existsSync(join(dir, name)),
  });
}
