# Speaker name box — empty open (fix)

Branch: `fix/speaker-name-box` (draft PR #459). Owner report, in his words:

> When I click Them 1 ... N, for some reason I see my name already written
> there, and if I click the little drop down it shows nothing until I
> manually erase my name from the field. It should open with no names there,
> just the drop down with names on the invite OR names already filled.

Phase A only: root cause + fix proposal + prototype. No app code changes yet.

## 1. Root cause

The click-to-edit popover on a "Them N" chip pre-fills its input with the
stored name instead of opening it empty.

- `apps/electron/src/renderer/src/pages/meetings/speakers.tsx:404` —
  `initialSpeakerName(row)` returns `row?.displayName ?? row?.suggestedName ?? ""`.
  It is used both for the initial state (`:514`, `useState(() => initialSpeakerName(row))`)
  and for the re-seed effect (`:524-526`, re-seeds whenever `row` changes).
- `apps/electron/src/renderer/src/pages/meetings/speakers.tsx:560-588` — the
  popover's `<Input>` gets that pre-filled value; the datalist (`:570-573`)
  offers only the calendar attendee names (`attendeeNames`,
  `:292` in `detail.tsx`, `attendeeNameOptions` at `speakers.tsx:70`).

What the user sees: the box opens with the confirmed/suggested name already in
the field ("my name"). Because the field is not empty, the datalist autocomplete
filters to the single matching entry (or to nothing the browser is willing to
show), so the "drop down" appears empty until the name is erased by hand.

Confirmed by re-running the real app in isolation (below): the popover opened
with `input.value === "Priya Raman"` (a fictional suggested name in the seed).

The same prefill idiom also exists in the Speakers dialog
(`SpeakerRowEditor`, `speakers.tsx:69/89`), which is out of scope for this
fix (the owner reported the chip box) but is listed as an owner question.

### Reproduction (isolated app, fictional data)

1. Seed a scratch userData dir with the `meeting-speakers` scenario data
   (one meeting, 13 lines, Them 1 ×6 + Them 2 ×4 + one unidentified, calendar
   linked with 3 fictional attendees) **plus** one
   `meeting_speakers` row for label `1` (`suggested_name='Priya Raman'`,
   `suggested_evidence='addressed as Priya'`, `suggested_kind='name'`).
2. Launch the built app against that profile (quiet mode, free port).
3. Navigate to `/meetings`, open the meeting, click the first
   `meetings-speaker-chip`.
4. Observed: `meetings-speaker-chip-input.value === "Priya Raman"`, title
   "Them 1 — 6 segments". The input is not empty — the bug.

Screenshot: `/tmp/speaker-box-repro/popover.png` (repro script kept at
`/tmp/speaker-box-repro/repro.mjs`; the scratch dir is deleted by the run —
not kept, only the PNG and the JSON logs). Vision check: the Popover was open
and the input contained "Priya Raman" (Local Qwen 3.8 check, see below).

## 2. Fix proposal

The chip popover opens **empty**, always. The dropdown offers the names
available — calendar attendees **and** names already confirmed for other
speakers (the "already filled" names). The dialog (`SpeakerRowEditor`) is left
unchanged unless the owner says otherwise.

Files to change:

- `apps/electron/src/renderer/src/pages/meetings/speakers.tsx`
  - `initialSpeakerName(row)` (`:404`): always return `""`. Keep the exported
    name/signature (tests may reference it) or delete+replace in the two
    call sites — either is fine, decide with the tests.
  - `InlineSpeakerEditor` (`:504-…`):
    - `useState`/`useEffect` re-seed: set `""` (or keep a local "empty unless
      the row is confirmed and the edit is a confirm-in-place — see owner
      question Q2).
    - The datalist (`:570`): merge `attendeeNames` with confirmed names of
      other rows, deduped case-insensitively. Export a pure helper
      (e.g. `availableNameOptions(row, speakers, attendeeNames)`) with a unit
      test.
    - Title (`:554-557`): show the **label** ("Them 1 — N segments"), not the
      stored display/suggestion name — otherwise the stored name leaks back
      in through the title. Use `t("meetings.speakerEditTitle", { name:
      label-name, count })` with the `themNumbered` label, or a new
      `speakerEditTitleEmpty` string if the owner wants a different wording.
  - `speakerPatchBody` (`:410-415`): unchanged — a blank name still PATCHes
    `displayName: null` (clears the confirmation) per the existing contract.
- `apps/electron/src/renderer/src/pages/meetings/detail.tsx`: no change
  needed; `attendeeNames` (`:292`) already comes from the calendar. The
  confirmed-names union can be computed inside the editor from `speakers` +
  a new `getClient()`-free lookup — but `InlineSpeakerEditor` does not receive
  the speakers list today; either pass the confirmed-names string[] from
  `detail.tsx` (`confirmedNames` already exists at `:279-286`) or fetch it in
  the editor. Recommended: pass it as a prop (no extra query).
- New unit tests in `speakers.test.ts` for the pure helpers (empty open,
  option union/dedup, blank-name PATCH body). New E2E (or an updated
  red-to-green) asserting: click chip → input is empty; type a name → Save →
  chip renames; Escape → box closes.
- Card spec `specs/speaker-name-box.md` is this document.

What does NOT change: the blur/Save flow, `speakerPatchBody`, the
Speakers dialog, the chip label text, and the `speakerNamePickHint`
placeholder.

## 3. Acceptance

- [ ] Click "Them 1" (or any Them chip) on a meeting with an unconfirmed
      suggestion → the box opens with an **empty** input and the dropdown
      lists the attendee names (and names already confirmed for other
      speakers).
- [ ] Click a chip on a meeting with a confirmed name → the box opens with an
      empty input (owner question Q2 — current behavior pre-fills the
      confirmed name).
- [ ] Type a name → Save → the chip and all chips for that label rename;
      Escape/Cancel → the box closes.
- [ ] A blank Save (empty input) still PATCHes `displayName: null` (or the
      box stays open and Save is disabled — owner question Q1).
- [ ] Unit tests for the pure helpers pass; red-to-green E2E of the click+type+Save flow.
- [ ] Prototype gate: `.proto/speaker-name-box/out/summary.txt` head `OK`
      (see §5).

## 4. Owner questions (with recommended answers)

- **Q1 — what does saving an empty box do?** (Recommended: keep the existing
  contract — blank Save PATCHes `displayName: null`, i.e. clears the
  confirmation. It is the same idiom as `SpeakerRowEditor` and as
  `speakerPatchBody`. Alternative: disable Save when the input is empty —
  avoids accidental clears, but hides the "clear" affordance.)
- **Q2 — should a confirmed name pre-fill the input?** (Recommended: no —
  empty box always; the confirmed name is visible in the chip itself. This
  matches "It should open with no names there".)
- **Q3 — should the Speakers dialog (`SpeakerRowEditor`, `:89`) get the same
  treatment?** (Recommended: no — leave it; it commits on blur, carries merge
  controls, and pre-filling is load-bearing there. Confirm.)
- **Q4 — where do the "names already filled" options come from?**
  (Recommended: `confirmedNames` from the shared speakers query, which
  `detail.tsx:279-286` already computes — the display names of other
  speakers, not the row's own suggested name.)

## 5. Prototype

`.proto/speaker-name-box/spec.yaml` — mocks the editing state as a box
inserted after the first Them 1 chip (scenario has no `meeting_speakers` rows,
so the real popover would open empty; the mock shows the **proposed** empty
input + datalist with the 3 fictional attendees). Click-through:
click a chip → proposed state; type a name → click Rename → the Them 1 chips
rename; Cancel/Escape → transcript.

Outputs (run 2026-12-02, 4 frames, all four pass the fidelity gate):

- `.proto/speaker-name-box/out/summary.txt` — `OK (4 frames)`, all
  `over16 ≤ 0.006 %`
- `.proto/speaker-name-box/out/compare.png` — one row per state×theme
- `.proto/speaker-name-box/out/review.html` — click-through review page

Note: the datalist is invisible in the frames (native autocomplete); the
proposed box shows an empty input + placeholder, matching the proposed DOM.
Vision check of the frames (Local Qwen 3.8, `qwen3.8-flash` on mac-m3):
proposed box present, input empty (reads as placeholder text, not a value),
no cut-off or overlap. `compare.png` as a whole read confused (the model
described the wrong row content) — treat the frame-specific notes as the
source of truth.
