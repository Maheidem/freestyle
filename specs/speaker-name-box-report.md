# Speaker name box empty open — report

Changes, files and evidence for the fix described in
`specs/speaker-name-box.md`. Branch `fix/speaker-name-box` (draft PR #459).

## What changed

| File | Change |
|---|---|
| `apps/electron/src/renderer/src/pages/meetings/speakers.tsx` | The chip popover opens **empty** always (it no longer pre-fills `displayName ?? suggestedName`). The existing name (confirmed, else the suggestion) now lives in the input **placeholder**. New pure helpers: `existingSpeakerName(row)`, `mergeNameOptions(...groups)` (invitee + confirmed-name union, case-insensitive dedupe, invitee order, first spelling), `speakerEditDecision(name, dirty, row)` — Save/Enter is a **no-op** when the field is untouched or unchanged from the confirmed name; a field the user edited and then emptied on purpose PATCHes `displayName: null` (clears the confirmation). The datalist merges invitee and confirmed names (`filledNames` prop). The title stays the `themNumbered` label; the button stays "Save". |
| `apps/electron/src/renderer/src/pages/meetings/detail.tsx` | Passes `filledNames={confirmedNames}` (the existing shared-query list) to `SpeakerChip`. |
| `apps/electron/src/renderer/src/pages/meetings/speaker-chip.test.ts` | Rewritten around the new helpers (11 tests): existing-name placeholder, option merge/dedupe, save decision (untouched → no-op, unchanged → no-op, typed → patch, edited-then-emptied → clear). |
| `apps/electron/tests/speaker-name-box.test.ts` | New E2E: 4 Them 1 lines + a calendar invite with 3 fictional attendees + one unconfirmed AI suggestion. Asserts: box opens with an empty input and the existing name as placeholder; untouched Save is a no-op (no PATCH — counted via a route spy — and nothing changes); typing a name and Save renames every chip of that speaker; a field edited then emptied clears the confirmation. |

Not changed (owner decision, Q3): the Speakers dialog (`SpeakerRowEditor`) keeps its suggestion badge and confirm-on-blur. Not changed: `speakerPatchBody` removed — the save decision now lives in `speakerEditDecision`. The `SpeakersDialog` itself and its own call to `initialSpeakerName`-style prefill behavior are untouched.

## RED / GREEN

RED (before the fix, against the pre-fix build), `tests/speaker-name-box.test.ts`, first test:

```
1 failed
    tests/speaker-name-box.test.ts:113:5 › the box opens empty with the existing name as placeholder; an untouched Save is a no-op
Error: expect(locator).toHaveValue(expected) failed
    Locator:  getByTestId('meetings-speaker-chip-input')
    Expected: ""
    Received: "Priya Raman"
```

GREEN (after the fix, rebuilt), same command:

```
✓  1 tests/speaker-name-box.test.ts:113:5 › the box opens empty with the existing name as placeholder; an untouched Save is a no-op (416ms)
✓  2 tests/speaker-name-box.test.ts:130:5 › typing a name and saving renames every chip of the speaker (428ms)
✓  3 tests/speaker-name-box.test.ts:147:5 › a field edited then emptied on purpose clears the confirmation (419ms)

  3 passed (2.8s)
```

Existing E2E `tests/meeting-speaker-chip.test.ts` (the same chip flow, pre-existing) still passes 2/2.

Unit tests (`speaker-chip.test.ts` + `speakers.test.ts`): 16 passed. Electron typecheck: clean. `biome check .`: 0 errors (pre-existing warnings only). `pnpm run knip`: clean (pre-existing config hints only).

## Real-life QA (isolated app, fictional data)

Evidence folder:
`~/Library/Application Support/Openstyle-eval/qa/speaker-name-box-20261202-1834/`

Screenshots `01-empty-box.png` … `05-after-escape.png`, `run.log`, `manifest.json`.

| Step | Expected | Seen | Verdict |
|---|---|---|---|
| box opens empty | input `""`, placeholder `"Priya Raman"` | `input ""`, placeholder `"Priya Raman"` | pass |
| untouched Save no-op | box closes, nothing changes | 0 inputs after Save, chip `"THEM 1"` | pass |
| rename | chip → `"ANA FERREIRA"` | chip `"ANA FERREIRA"` | pass |
| placeholder after confirm | placeholder `"Ana Ferreira"`, input empty | `input ""`, placeholder `"Ana Ferreira"` | pass |
| clear | chip back to `"THEM 1"` | chip `"THEM 1"` | pass |
| Escape closes | input gone | 0 inputs | pass |

## Open points / known gaps

- The QA run is model-verified, not eye-verified: the screenshots are kept in the evidence folder but no human looked at them, and the local Qwen vision pass read the frames incorrectly (reported a search bar, no popover). The page-derived values in `run.log`/`manifest.json` are the authoritative verdicts. The element-level screenshot of the placeholder (`popover-input.png` in the QA scratch dir, not the evidence folder) does show "Priya Raman" in the input field.
- `pnpm proto run speaker-name-box` was not re-run after the fix (the prototype was built before implementation; it shows the intended layout, not the new code). A fresh pass is worth doing if the visual identity needs to be re-checked.
- The dialog (`SpeakerRowEditor`) was intentionally left alone (Q3, owner-approved).
- No changes to any other component. The `.proto/` prototype files remain untracked (gitignored).
