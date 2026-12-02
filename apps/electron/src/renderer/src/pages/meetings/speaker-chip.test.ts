import { describe, expect, it } from "vitest";
import {
  existingSpeakerName,
  mergeNameOptions,
  speakerEditDecision,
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
  it("merges invitee and filled names in order", () => {
    expect(mergeNameOptions(["Ana", "Bob"], ["Cid", "ana"])).toEqual([
      "Ana",
      "Bob",
      "Cid",
    ]);
  });

  it("deduplicates case-insensitively and keeps the first spelling", () => {
    expect(mergeNameOptions(["  Alice ", "ALICE"], ["alice", "Bob"])).toEqual([
      "Alice",
      "Bob",
    ]);
  });

  it("trims and drops empty names", () => {
    expect(mergeNameOptions(["", "  "], ["Bob "])).toEqual(["Bob"]);
  });

  it("returns an empty list when both groups are empty", () => {
    expect(mergeNameOptions([], [])).toEqual([]);
  });
});

describe("speakerEditDecision", () => {
  it("is a no-op when the field was not edited", () => {
    expect(speakerEditDecision("", false, row({}))).toEqual({
      kind: "noop",
    });
    expect(speakerEditDecision("Ana", false, row({}))).toEqual({
      kind: "noop",
    });
  });

  it("is a no-op when the field is unchanged from the confirmed name", () => {
    const confirmed = row({ displayName: "Ana" });
    expect(speakerEditDecision("Ana", true, confirmed)).toEqual({
      kind: "noop",
    });
    expect(speakerEditDecision("  Ana  ", true, confirmed)).toEqual({
      kind: "noop",
    });
  });

  it("patches the trimmed name when the user typed one", () => {
    const decision = speakerEditDecision("  Ana  ", true, row({}));
    expect(decision).toEqual({
      kind: "patch",
      body: { displayName: "Ana" },
    });
  });

  it("patches null when the user edited the field and then emptied it", () => {
    const confirmed = row({ displayName: "Ana" });
    expect(speakerEditDecision("", true, confirmed)).toEqual({
      kind: "patch",
      body: { displayName: null },
    });
    expect(speakerEditDecision("   ", true, confirmed)).toEqual({
      kind: "patch",
      body: { displayName: null },
    });
  });
});
