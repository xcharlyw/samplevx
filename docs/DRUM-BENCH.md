# Drum split benchmark (#209, phases 0 and 1)

Karl chose "test open models" from `docs/DRUM-SPLIT-PLAN.md`. This page holds the benchmark and its first numbers. Nothing in it ships
with the app.

## The benchmark

`src/lib/drumBench.ts` (tested in `drumBench.test.ts`) synthesizes techno drum loops whose four parts are known exactly:
- **Kick**: a pitch sweep down to 44–56 Hz plus a click. 60 % of the loops also have a rumble tail.
- **Clap + Snare**: claps (three bursts around 1.2–1.8 kHz) or snares (a 190 Hz tone and noise), on 2 and 4.
- **HiHats**: closed 16ths and/or open off-beats.
- **Perc**: toms, rims or congas on syncopated 16ths.

Tempos are 145–160 BPM and every seed gives the same loop.

The score is the SDR per part in dB: the reference's energy over the error's. **0 dB means no better than an empty part.** SI-SDR is
the same but ignores the level.

```bash
node scripts/drum-bench.mjs                        # the app's DSP split
node scripts/drum-bench.mjs --wav <dir>            # writes mix.wav + references for a model
node scripts/drum-bench.mjs --eval <out> --name X  # scores <out>/<case>/{kick,clap,hat,perc}.wav
```

The loops are a simplified stand-in for real drums: no room, no bus compression, no layered samples. A good score on them is
necessary, not sufficient. Real tunes need a second set, which is one of Charly's decisions (see the plan, section 6.3).

## Results (12 loops × 8 bars, 2026-12-18)

| Split | Kick | Clap + Snare | HiHats | Perc | Speed |
|---|---|---|---|---|---|
| DSP split, app today (`makeFineSplitter`) | **17.9** | 9.6 | 10.6 | 4.7 | 3.6 s for 3 min of audio (sandbox CPU) |
| DrumSep (Hybrid Demucs) | not run yet | | | | |

Values are SDR in dB, averaged over the loops. By loop the DSP split ranges:
- Kick: 15–22 dB
- Clap: 6–12 dB. It is weakest on snares and on claps that sit with an open hat.
- Hats: 5.5–16 dB. It is weakest when closed 16ths and open off-beats play together.
- Perc: 2–7 dB, the weakest part. Its share is "whatever is left", so tom bodies under the kick and cymbal tails all end up there.

A model is worth shipping only if it beats these numbers clearly on kick and Clap + Snare (the plan's phase 3 gate), and holds up on
real tunes.

## Open models: what exists and what may be used

These are taken from each project's own README or LICENSE, read on 2026-12-18. A licence named only on a model page, not in the
files, is marked as unverified.

| Model | Parts | Code licence | Weights licence | Status here |
|---|---|---|---|---|
| **DrumSep** (inagoy, Hybrid Demucs, thesis 2022) | kick / snare / cymbals / toms | MIT (repo LICENSE) | **not stated**. The repo is MIT, but there is no separate weights licence and the training data is unknown | Weights downloaded (167 MB, Music-Source-Separation-Training release v1.0.5); the run is still pending |
| **LarsNet** (Politecnico di Milano, 2024) | kick / snare / toms / hi-hat / cymbals | no LICENSE file in the repo | **CC BY-NC 4.0** (README): **no commercial use** | Not run: unusable for a sold app. Weights are on Google Drive (562 MB) |
| **StemGMD** (LarsNet's training data) | 9 isolated drum stems, 1224 h | n/a | **CC BY 4.0** (README): commercial use allowed with attribution | A candidate dataset for an own model (plan option D). Acoustic kits only, no techno |
| **DrumSep MDX23C** (jarredou, aufr33) | 5–6 parts incl. hh / ride / crash | MIT (Music-Source-Separation-Training) | not stated | **Gone**: the `jarredou/models` release links answer 404 |

The CC BY 4.0 licence of StemGMD and the MIT licence of DrumSep's code are as each project states them; they have not been checked
by a lawyer. Before shipping DrumSep, the author would have to confirm that the weights may be used commercially (plan decision 2).

## Next

1. Run DrumSep on the benchmark and fill in its row. Easiest on a free Colab GPU:
   [Open in Colab](https://colab.research.google.com/github/xcharlyw/samplevx/blob/claude/drum-bench-209/scripts/drum-bench/drumsep_colab.ipynb)
   → Laufzeit → Laufzeittyp ändern → T4 GPU → Laufzeit → Alle ausführen (about 5 minutes); the last cell prints DrumSep and the DSP
   split side by side. By hand (uses CUDA when torch sees it, else the CPU):
   ```bash
   node scripts/drum-bench.mjs --wav <dir>
   python scripts/drum-bench/run_drumsep.py model_drumsep.th <dir> <out>
   node scripts/drum-bench.mjs --eval <out> --name DrumSep
   ```
   The script needs `torch`, `soundfile` and `demucs`. Its class mapping is snare → Clap + Snare, cymbals → HiHats, toms → Perc.
2. A real-tune set (Charly's own stems) to check that the synthetic result carries over.

## Splitting real tunes in Colab

`scripts/colab/samplevx_stems.ipynb` is the production route Charly chose (#209): Demucs `htdemucs` for the stems, then `audio-separator` with
`MDX23C-DrumSep-aufr33-jarredou.ckpt` for Kick / Snare / Toms / HiHats / Ride / Crash, saved into the runner's own `MyDrive/LOOPVX/Stems Export/<tune>/` under the app's
names. The app's `drive.file` scope cannot see files Colab wrote, so they are picked once in Library → Stems → „Colab-Stems importieren“. The weights' licence is not stated.
