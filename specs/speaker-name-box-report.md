# Speaker name box empty open — report

Changes, files and evidence for the fix described in
`specs/speaker-name-box.md`. Branch `fix/speaker-name-box` (draft PR #459).
Commit `03d0052`.

## Rules (owner decisions, 2026-12-02, corrected)

- **Q1:** saving an **empty** box clears the speaker's name (`displayName: null`).
- **Q2:** the box always opens empty. The speaker's current name, or else the AI-suggested name, is the input placeholder AND the **first** option of the dropdown.
- **Q3:** the Speakers dialog (`SpeakerRowEditor`) stays unchanged (suggestion badge, confirm-on-blur).
- **Q4:** the dropdown lists the calendar invite (attendee) names and the names already confirmed for speakers in this meeting, deduped case-insensitively, first spellings kept.
- Button label stays **"Save"**.

## What changed

| File | Change |
|---|---|
| `apps/electron/src/renderer/src/pages/meetings/speakers.tsx` | The chip popover always opens **empty** (never pre-filled). The existing name (confirmed, else the AI suggestion) is the input **placeholder AND the first option** of the dropdown. New/updated pure helpers: `existingSpeakerName(row)`, `mergeNameOptions(...groups)` (existing name first, then invitees, then confirmed names, case-insensitive dedupe, first spellings kept, invitee order preserved), `speakerPatchBody(name)` — trimmed name → `displayName`, blank → `null`. The datalist merges the invitee names with the confirmed names of this meeting's speakers (`filledNames` prop). The title stays the `themNumbered` label; the button stays "Save". The `speakerEditDecision`/`initialSpeakerName` helpers from the previous iteration are removed. |
| `apps/electron/src/renderer/src/pages/meetings/detail.tsx` | Passes `filledNames={confirmedNames}` (the existing shared-query list) to `SpeakerChip`. |
| `apps/electron/src/renderer/src/pages/meetings/speaker-chip.test.ts` | Rewritten around the three helpers (9 tests): existing-name placeholder, option union/first-option/dedupe, blank-name PATCH body. |
| `apps/electron/tests/speaker-name-box.test.ts` | New E2E (serial): 4 Them 1 lines + 2 Them 2 lines, a calendar invite with 3 fictional attendees, one unconfirmed AI suggestion for Them 1 and one confirmed name (Jordan Blake, also an invitee) for Them 2. Asserts: box opens empty with the existing name as placeholder AND the first dropdown option (`["Priya Raman", "Jordan Blake", "Tomás Herrera"]`); saving an empty box clears the confirmed name (Them 2 chip returns to "Them 2"); typing a name and Save renames every chip, the confirmed name is then placeholder + first option (`["Ana Ferreira", "Jordan Blake", "Priya Raman", "Tomás Herrera"]`), and saving an empty box afterwards clears it. |

Not changed (owner decision, Q3): the Speakers dialog (`SpeakerRowEditor`) keeps its suggestion badge and confirm-on-blur. The `SpeakersDialog` itself and its own prefill behavior are untouched.

## RED / GREEN

RED (before the fix — the new E2E was copied into a `/tmp/speaker-name-main` worktree at `origin/main`, built and run there):

```
  ✘  1 tests/speaker-name-box.test.ts:157:5 › the box opens empty; the existing name is the placeholder and the first dropdown option (5.3s)

    Error: expect(locator).toHaveValue(expected) failed
    Locator:  getByTestId('meetings-speaker-chip-input')
    Expected: ""
    Received: "Priya Raman"
    (placeholder="Type a name or pick an attendee")

  1 failed
    tests/speaker-name-box.test.ts:157:5 › ...
  2 did not run
```

GREEN (after the fix, rebuilt), same command:

```
Running 3 tests using 1 worker

  ✓  1 tests/speaker-name-box.test.ts:160:5 › the box opens empty; the existing name is the placeholder and the first dropdown option (238ms)
  ✓  2 tests/speaker-name-box.test.ts:176:5 › saving an empty box clears the confirmed name (417ms)
  ✓  3 tests/speaker-name-box.test.ts:188:5 › typing a name and saving renames every chip; saving an empty box then clears it (822ms)

  3 passed (2.8s)
```

Existing E2E `tests/meeting-speaker-chip.test.ts` (the same chip flow, pre-existing) still passes 2/2.

Unit tests (`speaker-chip.test.ts` + `speakers.test.ts`): 14 passed. Electron typecheck: clean. `biome check .`: 0 errors (pre-existing warnings only). `pnpm run knip`: clean (pre-existing config hints only).

## Real-life QA (isolated app, fictional data)

Evidence folder:
`~/Library/Application Support/Openstyle-eval/qa/speaker-name-box-v2-20261202-2101/`
(commit `03d0052`, branch `fix/speaker-name-box`)

Screenshots `01-empty-box-placeholder.png`, `02-dropdown-typed.png`, `03-empty-box-them2.png`, `04-them2-cleared.png`, `run.log`, `manifest.json`.

| Step | Expected | Seen | Verdict |
|---|---|---|---|
| box opens empty, placeholder shows the suggestion | input `""`, placeholder `"Priya Raman"` | `input ""`, placeholder `"Priya Raman"` | pass |
| dropdown option order | `["Priya Raman", "Jordan Blake", "Tomás Herrera"]` | `["Priya Raman","Jordan Blake","Tomás Herrera"]` | pass |
| empty Save clears the confirmed name | chip returns to `"THEM 2"` | chip `"THEM 2"` (was `"JORDAN BLAKE"`) | pass |

## Open points / known gaps

- The QA run is model-verified, not eye-verified: the screenshots are kept in the evidence folder but no human looked at them, and the local Qwen vision pass read the frames incorrectly (mislabeled the popover and the chips). The page-derived values in `run.log`/`manifest.json` are the authoritative verdicts. The native datalist list does not paint a visible dropdown in the offscreen Electron window — the dropdown options are recorded from the DOM.
- `pnpm proto run speaker-name-box` was not re-run after the fix (the prototype was built before implementation; it shows the intended layout, not the new code). A fresh pass is worth doing if the visual identity needs to be re-checked.
- The commits on the branch: `6e4653b`/`645267a` (previous iteration, empty-open + no-op save) are **superseded**; `03d0052` is the owner-decision fix. Nothing is pushed; PR #459 untouched.
