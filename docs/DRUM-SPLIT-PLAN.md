# Drum split plan (issue #209): Drums stem → Kick / HiHats / Perc / Claps + Snare

**Status: PLAN ONLY.** No code, no model download, no training, no API spend. Every repo path below was checked to exist on branch
`claude/issue-209-20261218-0621` (base `60daf04`). Things that could **not** be verified are collected in section 7 and marked
**[UNVERIFIED]** where they appear. Nothing in this file is a licence opinion: licences must be read from the original sources by
Charly (or a lawyer) before any model ships.

The issue text says "Demucs drums stem". Note: the app's free browser path does not use Demucs (see 1.2); it uses SCNet. Only the
server path uses Demucs (or ElevenLabs).

## 1. Current flow (exact files)

### 1.1 Entry and UI
- `src/ui/LibraryPanel.tsx`: the "Stems" place, button "Tune hochladen und trennen"; `StemsPlace` also lists "Tune aus der Library".
- `src/lib/stems.ts`: `startStemSeparation`, `separateLibraryTune`, `runSeparation` (confirm, then browser or server), `separateTune`
  (server), `separateTuneLocally` (browser), `cancelStemSeparation`. Stems end up in the library folder `Stems Export/<tune>`
  and in Drive `LOOPVX/Stems Export/<tune>`.
- `src/lib/stemTexts.ts`: German texts, `BROWSER_STEMS` (drums, bass, other = "Synth + FX", vocals), `stemModeFor`, `canSeparateLocally`,
  `MAX_LOCAL_MINUTES` = 8, `CHUNK_SEC` 60, `CHUNK_OVERLAP_SEC` 4.
- `src/lib/stemNames.ts`, `src/lib/stemTunes.ts`: stem file names and library ids, tunes that can be split.

### 1.2 Separation engines
| Path | Files | Model | Stems |
|---|---|---|---|
| Browser (free, desktop) | `src/lib/stemsBrowser.web.ts` (`separateChannels`, `runWorker`), `src/lib/stemChunks.ts`, `src/audio/stems/worker-entry.js`, `scripts/build-stems.js` (run from `scripts/copy-web-assets.js`), native stub `src/lib/stemsBrowser.ts` | SCNet int8 (13 MB) via `@audio/neural-separate` 0.7.1 / `@audio/neural-runtime` 0.2.1 / `onnxruntime-web` (package.json) | Drums, Bass, Synth + FX, Vocal |
| Server | `api/stems.ts` (`DEMUCS_DEFAULT` = `ryan5453/demucs:b26a…`, `htdemucs_6s`), `api/_lib/replicate.ts`, `api/_lib/auth.ts` (`identify`, `elevenAccess`), `api/_lib/drive.ts` | Demucs on Replicate, else ElevenLabs stem separation | six stems incl. Drums |

The stem files are named `<tune> - Drums.<ext>` etc.; `stemKindOf` and `drumPartLabel` in `src/lib/referenceArrange.ts` read them.

### 1.3 Existing drum split (not AI)
`src/lib/drumSplit.ts` (tests `src/lib/drumSplit.test.ts`) and `src/lib/referenceRun.ts` (`kickSplitter`, `storeKickPart`, `splitDrumsAudio`,
`buildKick`, `rebuildWithOriginalStems`) already produce **Kick / Clap + Snare / HiHats / Perc** (`FINE_PARTS`, `makeFineSplitter`) or
Kick / Top Loop, from the drums stem with zero-phase band filters and a beat-grid transcription (`transcribeDrums`). The four parts sum to
the original. Output ids `split3:<uid>`, names `<tune> - Kick.wav` etc. in the tune's folder. UI: `src/ui/ReferenceRebuild.tsx`
(chips "Drums → Kick / Clap / HiHats / Perc", "Drums → Kick / Top Loop", "Kick bearbeiten"). Known limits (from CLAUDE.md): a clap on a
hat shares the highs, a low tom next to a kick goes with the kick, a mid perc hit in a tune without claps counts as its snare, tempo is
required, never run on a real tune.

### 1.4 Where the second stage hooks in
The seam is `splitDrumsAudio(folder, mode)` in `src/lib/referenceRun.ts`. It already (a) loads the drums stem (`kickSplitter` →
`engine.loadBuffer`), (b) writes parts through `storeKickPart`, (c) replaces an earlier split by id prefix. The plan adds a third mode
`'model'` next to `'fine'` and `'kick-top'`:
- same inputs (drums stem channels + sample rate), same outputs (WAV samples, folder, naming via `drumPartLabel`, `split3:`-style prefix so
  `rebuildWithOriginalStems` and the re-split logic keep working; a new prefix only if the old ones must stay distinguishable),
- model inference replaces `makeFineSplitter`; no tempo or grid needed (an advantage over the DSP mode),
- the model's run goes through a new worker next to `src/audio/stems/worker-entry.js` (same chunk/overlap logic as `src/lib/stemChunks.ts`)
  for on-device, or a new `kind` in `api/stems.ts` for the server. No change to the first-stage separation.
- Fallback: model unavailable/too slow → existing `'fine'` DSP split (already the rebuild's fallback chain).

## 2. Options compared

All "licence" cells are what is **known from the repo or from memory, not verified now** (no network/package check was possible, see 7).
Charly-only: final licence sign-off.

| # | Option | Quality expectation | Cost / latency | Where | Licence / risk |
|---|---|---|---|---|---|
| A | Keep DSP split only (today) | Good kick, weak claps/hats overlap, no tom/perc separation by timbre | free, ~seconds | device | own code, no risk |
| B | Open drum-instrument separation model (e.g. a DrumSep-style 5-class model: kick/snare/toms/hihat/cymbals) as ONNX | Usually decent kick/snare, hats vs cymbals mixed, perc/clap not a class; trained on MUSDB-like/synthetic data, so hard techno (clipped, distorted kicks, rumble) is out of domain | model size unknown, inference ≈ a drums-only SCNet run; **[UNVERIFIED]** | device (ONNX/WASM, like SCNet) or server | **[UNVERIFIED]**: weights licence and training-data licence must be read per model; many such weights are non-commercial or unclear |
| C | Demucs / HTDemucs retrained or fine-tuned with drum classes | best control, heavy | training GPU hours, large model | server | Demucs **code** is MIT **[UNVERIFIED]**; Meta's pretrained weights are marked research-only in CLAUDE.md, so only own-trained weights are usable |
| D | Own small model on top of SCNet-drums (e.g. 4-class mask network, SCNet-sized) | best fit for hard techno if the data is right | one-off training + eval, then ~13 MB-class int8 like SCNet | device (WASM/WebGPU) and server | own weights = own licence, but **training data rights** decide (section 3) |
| E | Hosted API (ElevenLabs stems, Replicate community drum models, Moises) | ElevenLabs/Demucs give only "Drums" as one stem; Moises offers drum parts but **[UNVERIFIED]** whether a public API/commercial terms exist | per-call cost **[UNVERIFIED, no prices guessed]** | server | provider terms; user data leaves the device |

Recommendation (to be confirmed by Charly): **D as the target, B as a quick benchmark candidate** if a permissively licensed model is found,
**A stays the fallback**. Reasons: the app's identity is hard techno, which off-the-shelf drum-sep models do not cover; D reuses the
existing SCNet/ONNX worker pipeline and is free per use on the user's computer (matches the "free in the browser" decision).

Quality limits to state in the UI whatever the option: clap+hat at the same instant, kick rumble tails vs bass stem bleed, snare vs
clap in layered hits, and anything the first stage already smeared (the drums stem is itself a model output: errors compound).

On-device vs server: on-device is the default (free, private); phone/iPad and tunes > `MAX_LOCAL_MINUTES` follow `stemModeFor`
(server). A server model needs its own function or a new `kind` in `api/stems.ts`; Vercel's 4.5 MB request limit and 300 s
`maxDuration` (`vercel.json`) mean the same Drive round trip as `api/stems.ts`. Cost per run **[UNVERIFIED]**.

## 3. Training-data plan (option D)

Not started; nothing is trained or downloaded.
- **Target**: 4 classes matching today's parts: Kick, Clap + Snare, HiHats (closed+open), Perc (everything else). Optional later: Toms, Cymbals.
- **Amount (starting assumption, to be tuned)**: 150–300 hard techno/schranz tunes' drum stems ≈ 10–20 h; plus synthetic mixes built from
  Charly's own one-shots (library types `kick`, `closedhat`, `openhat`, `claps`, `snares`, `perc`, see `src/audio/category.ts`) layered on
  the beat grid, which gives exact ground truth for free and can cover most of the volume.
- **Bootstrap**: stems from a third-party splitter (e.g. Moises, which the code already anticipates in `drumPartLabel`) as *weak labels*, then
  corrected: the DSP split (`makeFineSplitter`) is a second weak label; only bars where both agree become training targets. Hand-checked
  validation set of ~30 tunes.
- **Rights / consent (open, Charly-only)**: unreleased or purchased tunes are copyrighted; whether Moises output may be used to train a
  commercial model depends on Moises' terms **[UNVERIFIED]**; users' tunes must never be used for training without explicit opt-in
  (default: no). Preferred data order: (1) synthetic from own/own-licensed one-shots, (2) Charly's own productions, (3) licensed packs
  (check pack licences, see `docs/PACKS.md`/`docs/STARTER-KIT.md` for the sample-rights stance), (4) third-party tunes only with written permission.
- **Eval metrics per class**: SDR/SI-SDR per class on the validation set; sum-consistency error (parts vs drums stem, today's DSP is exact,
  the model must stay within a set dB); onset F1 per class (±30 ms) using `transcribeDrums`-style hit lists as reference; cross-class bleed
  (energy of class X in the reference of class Y); kick-specific: low-end phase/level vs the original over the first 150 ms; listening
  test on 10 tunes (Charly). Baseline to beat: the current DSP `'fine'` split with the same metrics.

## 4. UI flow (mock description, no code)

Existing style: dark panels, lime accent, German copy, chips + confirm dialogs (`confirmDestructive`), a status line in the Library
(`state.stemStatus`), result folder opened through `state.libraryJump`.
1. Library → Stems (or the stem folder card in `ReferenceRebuild`): under a tune that has a Drums stem, a new chip **"Drums → Kick / Hats / Perc / Claps (KI)"** next to the two existing chips. The existing DSP chips stay.
2. Tap → confirm: "Die KI teilt die Drums von „<tune>“ in Kick, HiHats, Perc und Clap + Snare. Läuft auf deinem Computer, kostenlos." (server variant names its cost source; no price shown here).
3. Progress in the same status line style as stems ("Teile Drums … Stück 2 von 5"), "Abbrechen".
4. Result: four samples in `Stems Export/<tune>` (`<tune> - Kick`, `- Clap + Snare`, `- HiHats`, `- Perc`), the folder opens; a note line "Teile ergeben zusammen die Drums (±x dB)". A small "Vergleich: DSP / KI" toggle can re-run the other mode.
5. Honest limits line (see section 2) under the chip, same as the DSP chip's text.
- **Pro gating point (no pricing decision)**: the repo has **no Pro/plan concept today** (grep for pro/plan flags found none; `src/lib/features.ts`
  `FEATURES` is a hide-switch, not entitlements). The natural single check is at step 2, right before the model starts (in the new
  `'model'` branch of `splitDrumsAudio`'s caller), so the DSP split and the stems themselves stay free. Server runs would additionally be
  checked in `api/stems.ts` (`identify`). Whether the feature is Pro at all, and what it costs, is Charly-only.
- No nav/menu changes: the chip lives in existing places only.

## 5. Phased implementation (each phase its own PR)

| Phase | Work | Tests |
|---|---|---|
| 0 | Licence and data decisions (section 6), benchmark set of 10–30 drum stems, metrics script (offline, not shipped) | metric functions unit-tested on synthetic stems |
| 1 | Evaluate candidate open models (B) offline against the DSP baseline; **no shipping** | report in `docs/`, numbers per class |
| 2 | Data pipeline: synthetic mix generator from one-shots + weak-label alignment; dataset manifest with rights field per item | generator determinism, sum-to-mix property, manifest validation |
| 3 | Train + export ONNX (outside the app repo or in `scripts/`, never at install time) | eval gate: beats DSP on kick and clap+snare SDR, sum error under threshold |
| 4 | `'model'` mode: worker (`src/audio/stems/`), chunking via `stemChunks.ts`, `splitDrumsAudio(folder, 'model')`, DSP fallback; weights pinned with SHA-256 like SCNet (`worker-entry.js` pattern) | fake-Worker tests like `stemsBrowser.test.ts`; part naming via `drumPartLabel`; sum-consistency test; replace-old-split behaviour |
| 5 | UI chip + confirm + progress + result in `ReferenceRebuild.tsx`/Library; German copy | component-free logic tests for texts/state; Chromium check desktop + iPhone viewport (touch) |
| 6 | Optional server path (`api/stems.ts` kind or new function), Pro check if Charly decides | `tests/stems.test.ts`-style mocks, auth cases from `tests/elevenKey.test.ts` pattern |

Verify gate per CLAUDE.md before each push: `npx tsc --noEmit`, `npx jest`, `npx expo export --platform web`.

## 6. Charly-only decisions
1. Which option: D (own model), B (adopt an open model if its licence allows commercial use), or stay on DSP.
2. Licence sign-off for any model/weights/data (section 7 lists what is unchecked).
3. Training data: which tunes, whether Moises output may be used, written permissions, whether users may opt in to donate stems (default no).
4. Whether the AI drum split is a Pro feature, and where the gate sits (this plan only names the point). Pricing is out of scope here.
5. On-device only, or also a paid server path (cost source, quota).
6. Which classes: 4 (as today) or add Toms/Cymbals.
7. Acceptance bar: which metric/listening result counts as "better than DSP".
8. Hosting of weights (Hugging Face pinned revision like SCNet vs own storage) and who pays for training compute.

## 7. Could not verify (no guessing)
- **Licences** of: SCNet weights and `@audio/neural-*` (CLAUDE.md records "MIT code and weights" from an earlier session, not re-read), Demucs code and weights, `ryan5453/demucs` on Replicate, any open drum-separation model, ElevenLabs/Moises terms for training or commercial reuse. `node_modules` was not installed in this run and no network lookup was done, so even package `license` fields were not re-read.
- **Prices**: Replicate per-run cost, ElevenLabs credits, Moises plans/API existence. None quoted.
- **Quality numbers**: no model was run; all quality statements are expectations, not measurements. The DSP split itself has "never run on a real tune" status (CLAUDE.md).
- **Latency/size** of any candidate model; the 13 MB figure is SCNet's (`MODEL_MB` in `src/lib/stemTexts.ts`).
- Repo facts that are inferred: "no Pro concept" comes from a grep, not a full audit.
