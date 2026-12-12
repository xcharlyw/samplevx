# Starter-Kit (issue #187)

Charly, 2026-12-11: the synthesized drums are not good enough. Every user (also e-mail users, no Drive, no purchase) gets a free **Starter-Kit of 25 samples**
in the library. Today these are **PLATZHALTER** (synthetic test sounds made by `scripts/make-starter-placeholders.js`), not Carl Haze / Stanix samples.
The final WAVs are dropped in without a code change.

## Audit: what was synthesized, what was a sample

| Sound | Where | Kind |
|---|---|---|
| Kick, Noise (hat/snare), 909 kit (12 pads), Kick Builder | `Synth-…` chips in the track sheet (`INSTRUMENT_KINDS`) and the browser's **Synth-Drums** (`presets.ts`: Synth-Kick Hart / Rumble, Synth-Hat zu / offen, Synth-909, Synth-Clap / Snare) | **synthesized** (oscillators / noise in `engine.ts`, `drum909.ts`) |
| Piano-roll drum patterns (`kit-techno`, `kit-909` …) | `patterns.ts` | pattern data; plays whatever instrument the track has |
| Library samples (Drive, uploads, Splice, bought packs) | `Sample` | **samples** (user material) |
| Kick Builder layers | `KickLayer.sampleId` | the user's own samples, only the layering is synthetic |
| Shot loaded from the library | `loadSample` → sampler + 4/4 pattern | **sample** |
| Starter-Kit (new) | `starter:` ids | **samples** (placeholders for now) |

Changes: the synth drums are renamed **Synth-…** (and the browser category "Drums" is "Synth-Drums"), so nobody takes them for the real sound; they are
not the default first sound (a new MIDI track is an empty sampler). The empty Library points to the Starter-Kit, not to the synth drums.

## How it works

- `public/starter/manifest.json` + the WAVs next to it are static files (web: `/starter/…`, native: read from the live site, `STARTER_BASE` in `config.ts`).
- `src/lib/starterKit.ts` (pure, tested): manifest check, library metadata (folder `Starter-Kit/<Gruppe>`, type, loop/shot, BPM, key, warp), revisions, loudness.
- `src/lib/starter.ts`: downloads missing files into the library (IndexedDB / document directory = offline afterwards). `ensureStarterKit()` runs quietly at app start
  once per kit version; the button "Starter-Kit laden" (empty Library, Packs) runs it by hand. Needs no account.
- Loudness: every file is scaled to **-1 dBFS peak** while it is stored (`normalizeWav16`, 16-bit PCM only; other formats are stored as delivered).
- One-shot vs loop: `form` in the manifest. A shot is loaded as a sampler with the type's MIDI pattern (Piano Roll works); a loop becomes an audio clip.
  Loops carry `bpm` and `key`: they follow the project tempo (re-pitch by default, synth loops `warp: "stretch"` = time-stretch, pitch kept) and the arranger's key logic.
- Starter files are never uploaded to Drive and never shared to the community (`isShareable`, `syncSamples`).
- Upsell (#186): the card in the empty Library and at the top of Packs links to the pack `packId` of the manifest (`drknss-vol1`, see `docs/PACKS.md`).

## What Charly / Stanix must deliver

**25 WAV files, 5 groups x 5**, put into `public/starter/` with exactly these names (or edit the names in `manifest.json`, the app reads the manifest only):

| Group | Files | Type | One-shot / loop |
|---|---|---|---|
| Kick | `Kick_01_…` – `Kick_05_….wav` | finished kick | one-shot |
| Hats | `Hat_01_…` – `Hat_05_….wav` (closed and open) | closedhat / openhat | one-shot |
| Perc & Clap | `Perc_01_…` – `Perc_05_….wav` (clap, snare, tom, rim) | clap / snare / perc | one-shot |
| Bass | `Bass_01_<BPM>_<Key>.wav` … | bass (rumble / bass loop) | **loop, whole bars** |
| Synth & Loops | `Synth_01_<BPM>_<Key>.wav` … | lead / seq / screech / pad | **loop, whole bars** |

Format: **WAV, PCM 16-bit** (24-bit works but is not levelled by the app), 44.1 or 48 kHz, mono or stereo, no embedded loop/cue chunks needed.
One-shots: trimmed at the start (hit on the first sample), a natural tail, no more than ~2 s (kicks) / 1 s (the rest), no fade clicks.
Loops: exactly 1, 2, 4 or 8 bars at the stated BPM (150-160 BPM; the length must be a whole number of bars), start on the downbeat, no silence at the end, seamless at the loop point.
Peak level is free (the app sets -1 dBFS), but do not clip. Genres spread over the kit: Hard Techno, Hard Bounce, Hard Groove, Schranz.
File names carry BPM and key where they matter: `Bass_03_155_Gmin.wav` (key: `Fmin`, `G#min`, `Cmaj` …).

Then in `public/starter/manifest.json` per entry: `"placeholder": false` (removes the "[PLATZHALTER]" tag and the warning card), raise `"rev"` by 1 when a file is
replaced later (devices that already hold the old file download the new one), and set `bpm`, `key`, `type`, `form`, `genre`, `name` to the real values.
Entry fields: `file`, `name`, `group` (`kick|hats|perc|bass|synth`), `type` (a library sample type: `kick`, `closedhat`, `openhat`, `clap`, `snare`, `perc`, `bass`, `lead`, `seq`, `screech`, `pad` …),
`form` (`shot|loop`), `genre`, `bpm` (loops), `key` (loops, optional), `warp` (`repitch|stretch`), `placeholder`, `rev`. Do not run `make-starter-placeholders.js` again after delivery (it overwrites the files and the manifest).

### Acceptance

1. 25 files, 5 per group, all with `"placeholder": false`; no file is a Splice/other-pack sample (licence: yours to give away for free).
2. Fresh browser profile, no sign-in: the Library lists `Starter-Kit/<Gruppe>`, every file plays in the preview, loads onto a track (shot → sampler + pattern, loop → audio clip at the project tempo).
3. Offline after the first load; the Library button says "25 von 25 geladen".
4. The Packs panel shows the card and the link to the full DRKNSS pack.

## Not done / open

- The shipped sounds are placeholders; the sound quality was not judged by ear.
- Native (iPhone) downloads the kit from the live site (needs a deployed `public/starter`); not run on a device. Android/iOS bundling into the app binary would be a later step.
- The upsell targets the catalogue entry `drknss-vol1`; without that row in Supabase the card shows no link.
