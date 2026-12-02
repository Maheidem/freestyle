// The app half of `pnpm proto` (run, inspect). Stub until implemented.
import { ProtoError } from "./errors.mts";

const todo = (cmd: string): never => {
  throw new ProtoError(
    1,
    "pipeline",
    `${cmd} is not implemented yet`,
    "use check until the pipeline lands",
  );
};

export async function runCommand(_args: string[]): Promise<number> {
  return todo("run");
}

export async function inspectCommand(_args: string[]): Promise<number> {
  return todo("inspect");
}
