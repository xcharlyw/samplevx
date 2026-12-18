"""Runs the DrumSep model (Hybrid Demucs, kick / snare / cymbals / toms; github.com/inagoy/drumsep, MIT code) on the benchmark
WAVs of `node scripts/drum-bench.mjs --wav <dir>` and writes <out>/<case>/{kick,clap,hat,perc}.wav for `--eval <out>`.
Offline research tool for #209; nothing here ships with the app.

  python scripts/drum-bench/run_drumsep.py <model_drumsep.th> <wav dir> <out dir>

Uses the NVIDIA GPU when torch sees one (Colab: scripts/drum-bench/drumsep_colab.ipynb), else the CPU.

Class mapping onto the app's four parts: kick -> kick, snare -> clap (Clap + Snare), cymbals -> hat (hats + cymbals), toms -> perc.
"""
import os
import sys
import time

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.hdemucs import HDemucs
from demucs.states import load_model

MAP = {"kick": "kick", "snare": "clap", "cymbals": "hat", "toms": "perc"}


def load(path):
    pkg = torch.load(path, map_location="cpu", weights_only=False)
    if isinstance(pkg, dict) and "klass" in pkg:
        return load_model(pkg)
    # A bare state dict (the mirror in Music-Source-Separation-Training): build the model from its config_drumsep.yaml values.
    model = HDemucs(sources=["kick", "snare", "cymbals", "toms"], audio_channels=2, samplerate=44100, segment=40,
                    channels=48, growth=2, nfft=4096, wiener_iters=0, end_iters=0, wiener_residual=False, cac=True, depth=6,
                    rewrite=True, hybrid=True, hybrid_old=False, multi_freqs=[], multi_freqs_depth=3, freq_emb=0.2,
                    emb_scale=10, emb_smooth=True, kernel_size=8, stride=4, time_stride=2, context=1, context_enc=0,
                    norm_starts=4, norm_groups=4, dconv_mode=1, dconv_depth=2, dconv_comp=4, dconv_attn=4, dconv_lstm=4,
                    dconv_init=0.001, rescale=0.1)
    state = pkg.get("state", pkg) if isinstance(pkg, dict) else pkg
    model.load_state_dict(state)
    return model


def main(model_path, wav_dir, out_dir):
    torch.set_num_threads(os.cpu_count() or 1)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = load(model_path).eval().to(device)
    print("sources:", model.sources, "| device:", torch.cuda.get_device_name(0) if device == "cuda" else "cpu")
    total_audio = total_time = 0.0
    for case in sorted(os.listdir(wav_dir)):
        mix, sr = sf.read(os.path.join(wav_dir, case, "mix.wav"), dtype="float32", always_2d=True)
        x = torch.from_numpy(mix.T.copy())[None]
        t0 = time.time()
        with torch.no_grad():
            y = apply_model(model, x, shifts=0, overlap=0.25, progress=False, device=device)[0].cpu()
        total_time += time.time() - t0
        total_audio += mix.shape[0] / sr
        os.makedirs(os.path.join(out_dir, case), exist_ok=True)
        for i, name in enumerate(model.sources):
            sf.write(os.path.join(out_dir, case, MAP[name] + ".wav"), y[i].numpy().T, sr, subtype="FLOAT")
        print(case, "done")
    print(f"real-time factor on {device}: {total_time / total_audio:.2f} ({total_time:.0f} s for {total_audio:.0f} s of audio)")


if __name__ == "__main__":
    main(*sys.argv[1:4])
