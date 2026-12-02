# pi skills (`.agents/skills/`)

pi loads skills from this folder; Claude Code loads only `.claude/skills/`.

- **Real folders named `pi-*`** are pi-only, tuned for pi (no hooks, `ask_user`,
  `delegate`, `bash` timeouts). Claude Code never sees them. Edit them here.
- **Symlinks** (`name -> ../../.claude/skills/name`) share a Claude Code skill
  with pi. Edit the source in `.claude/skills/`. A new shared skill needs a new
  symlink: `ln -s ../../.claude/skills/<name> .agents/skills/<name>`.
- Other real folders (`hono`, `shadcn`, ...) are vendored third-party skills.

Start with `pi-ship-flow`: the map from session start to a verified release.
Prototype of a visible UI change (mock, board, hi-fi): `pi-proto` (`pnpm proto`).
