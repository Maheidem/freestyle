import { describe, expect, it } from "vitest";
import {
  existingSpeakerName,
  mergeNameOptions,
  speakerPatchBody,
} from "./speakers";
import type { SpeakerRow } from "./types";

function row(partial: Partial<SpeakerRow>): SpeakerRow {
  return {
    label: "2",
    segmentCount: 3,
    quote: null,
    displayName: null,
    suggestedName: null,
    suggestedEvidence: null,
    suggestedKind: "name",
    mergedInto: null,
    ...partial,
  };
}

describe("existingSpeakerName", () => {
  it("prefers the confirmed display name over the suggestion", () => {
    expect(
      existingSpeakerName(row({ displayName: "Ana", suggestedName: "Bob" })),
    ).toBe("Ana");
  });

  it("falls back to the unconfirmed suggestion, then to empty", () => {
    expect(existingSpeakerName(row({ suggestedName: "Bob" }))).toBe("Bob");
    expect(existingSpeakerName(row({}))).toBe("");
  });

  it("returns empty for a missing row (query not resolved)", () => {
    expect(existingSpeakerName(undefined)).toBe("");
  });
});

describe("mergeNameOptions", () => {
  it("puts the existing name first, then invitees, then confirmed names", () => {
    expect(
      mergeNameOptions(["Zoe Chen"], ["Alice", "Bob"], ["Cid Diaz", "Alice"]),
    ).toEqual(["Zoe Chen", "Alice", "Bob", "Cid Diaz"]);
  });

  it("deduplicates case-insensitively and keeps the first spelling", () => {
    expect(
      mergeNameOptions([" Alice "], ["ALICE", "alice", "Bob"], ["alice"]),
    ).toEqual(["Alice", "Bob"]);
  });

  it("trims and drops empty names", () => {
    expect(mergeNameOptions(["  "], [""], ["Bob "])).toEqual(["Bob"]);
  });

  it("returns an empty list when every group is empty", () => {
    expect(mergeNameOptions([], [], [])).toEqual([]);
  });
});

describe("speakerPatchBody", () => {
  it("sends the trimmed name when one is given", () => {
    expect(speakerPatchBody("  Ana  ")).toEqual({ displayName: "Ana" });
  });

  it("sends null for a blank name — saving an empty box clears the name", () => {
    expect(speakerPatchBody("")).toEqual({ displayName: null });
    expect(speakerPatchBody("   ")).toEqual({ displayName: null });
  });
});
