import { describe, expect, it } from "vitest";
import { initialSpeakerName, speakerPatchBody } from "./speakers";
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

describe("initialSpeakerName", () => {
  it("prefers the confirmed display name over the suggestion", () => {
    expect(
      initialSpeakerName(row({ displayName: "Ana", suggestedName: "Bob" })),
    ).toBe("Ana");
  });

  it("falls back to the unconfirmed suggestion, then to empty", () => {
    expect(initialSpeakerName(row({ suggestedName: "Bob" }))).toBe("Bob");
    expect(initialSpeakerName(row({}))).toBe("");
  });

  it("returns empty for a missing row (query not resolved)", () => {
    expect(initialSpeakerName(undefined)).toBe("");
  });
});

describe("speakerPatchBody", () => {
  it("sends the trimmed name when one is given", () => {
    expect(speakerPatchBody("  Ana  ")).toEqual({ displayName: "Ana" });
  });

  it("sends null for a blank name, clearing the confirmation", () => {
    expect(speakerPatchBody("")).toEqual({ displayName: null });
    expect(speakerPatchBody("   ")).toEqual({ displayName: null });
  });
});
