#!/usr/bin/env python3
"""Times Cohere Transcribe 2 Nano on this machine, alone and together with Gemma.

Needs Docker and the same folder as bench-translation.py. Downloads about 0.5 GB,
plus 3.3 GB for Gemma if it isn't there already. Takes about a minute after that.

    python3 scripts/bench-speech.py
"""
import array
import base64
import concurrent.futures
import importlib
import io
import json
import math
import os
import pathlib
import statistics
import tarfile
import time
import urllib.request
import wave

bench = importlib.import_module("bench-translation")

SPEECH_PORT = 18081
REPOSITORY = (
    "https://huggingface.co/ggml-org/cohere-transcribe-2.0-nano-GGUF/resolve/"
    "b136349f147af4160b079e667e00601eda37a4a8/"
)
SPEECH_MODEL = (REPOSITORY + "cohere-transcribe-2.0-nano-Q8_0.gguf", 89_564_544)
SPEECH_ENCODER = (REPOSITORY + "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf", 383_457_888)
GEMMA = bench.MODELS["Q4_0 QAT (google)"]

# Recordings of real people from Google's FLEURS test set (CC-BY-4.0).
FLEURS = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/{}/audio/test.tar.gz"
LANGUAGES = {
    "fr_fr": "French", "es_419": "Spanish", "pt_br": "Portuguese", "de_de": "German",
    "ja_jp": "Japanese", "ko_kr": "Korean", "cmn_hans_cn": "Chinese", "ar_eg": "Arabic",
}
NOT_SUPPORTED = {"ru_ru": "Russian", "tr_tr": "Turkish"}
RATE = 16000


def recording(language, folder):
    """The first recording of a language, read from the start of its archive."""
    path = folder / f"speech-{language}.wav"
    if not path.exists():
        with urllib.request.urlopen(FLEURS.format(language), timeout=60) as source, \
                tarfile.open(fileobj=source, mode="r|gz") as archive:
            data = next(archive.extractfile(entry).read() for entry in archive if entry.name.endswith(".wav"))
        path.write_bytes(data)
    data = path.read_bytes()
    samples = array.array("f", data[data.index(b"data") + 8:][:(len(data) - data.index(b"data") - 8) // 4 * 4])
    # Even out the volume and skip the silence at the start.
    peak = max(abs(sample) for sample in samples)
    start = next(index for index, sample in enumerate(samples) if abs(sample) > peak * 0.1)
    return [sample / peak * 0.8 for sample in samples[max(0, start - RATE // 10):]]


def as_wav(samples):
    target = io.BytesIO()
    with wave.open(target, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(array.array("h", (int(sample * 32767) for sample in samples)).tobytes())
    return target.getvalue()


def transcribe(samples):
    body = {
        "messages": [
            {"role": "system", "content": "<|verbatim|><|unklang|>"},
            {"role": "user", "content": [{
                "type": "input_audio",
                "input_audio": {"data": base64.b64encode(as_wav(samples)).decode(), "format": "wav"},
            }]},
        ],
        "temperature": 0,
        "max_tokens": 300,
        "logprobs": True,
    }
    request = urllib.request.Request(
        f"http://127.0.0.1:{SPEECH_PORT}/v1/chat/completions",
        json.dumps(body).encode(), {"Content-Type": "application/json"},
    )
    started = time.monotonic()
    with urllib.request.urlopen(request, timeout=120) as response:
        choice = json.load(response)["choices"][0]
    seconds = time.monotonic() - started
    words = (choice.get("logprobs") or {}).get("content") or []
    sureness = math.exp(statistics.mean(word["logprob"] for word in words)) if words else 0
    return seconds, choice["message"]["content"].strip(), sureness


def start(name, port, folder, threads, *arguments):
    container = f"arsis-bench-{os.getpid()}-{name}"
    bench.run("docker", "run", "--rm", "-d", "--name", container,
              "-p", f"127.0.0.1:{port}:8080", "-v", f"{folder}:/models:ro", bench.IMAGE,
              "--threads", str(threads), "--ctx-size", "4096", "--parallel", "1", "--no-ui", *arguments)
    return container


def stop(container):
    bench.run("docker", "stop", container, check=False)
    bench.wait_until_gone(container)


def memory(container):
    return bench.run("docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", container).stdout.split("/")[0].strip()


def main():
    folder = (pathlib.Path.home() / "arsis-bench").resolve()
    folder.mkdir(exist_ok=True)
    print("Fetching the server image, models and recordings...", flush=True)
    bench.run("docker", "pull", bench.IMAGE)
    speech, encoder, gemma = (bench.download(*file, folder) for file in (SPEECH_MODEL, SPEECH_ENCODER, GEMMA))
    everyone = {**LANGUAGES, **NOT_SUPPORTED}
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        clips = dict(zip(everyone, pool.map(lambda language: recording(language, folder), everyone)))
    speech_arguments = ("-m", f"/models/{speech.name}", "--mmproj", f"/models/{encoder.name}")

    for threads in (2, 4):
        container = start("speech", SPEECH_PORT, folder, threads, *speech_arguments)
        try:
            bench.wait_until_ready(container, SPEECH_PORT)
            transcribe(clips["fr_fr"])
            print(f"\n== Speech to text alone, {threads} threads")
            for length in (2, 5, 10):
                times = [transcribe(clips[language][:length * RATE])[0] for language in LANGUAGES]
                print(f"   {length:2}s of speech: median {statistics.median(times):.2f}s, slowest {max(times):.2f}s")
            if threads == 2:
                continue

            translator = start("gemma", bench.PORT, folder, 4, "-m", f"/models/{gemma.name}", "--jinja")
            try:
                bench.wait_until_ready(translator)
                bench.translate(*bench.MESSAGES[0])
                print("\n== Speech to English, both models on 4 threads, first 5s of each recording")
                print("   hear   translate  sure")
                totals = []
                for language, name in everyone.items():
                    heard, text, sure = transcribe(clips[language][:5 * RATE])
                    if language in NOT_SUPPORTED:
                        print(f"   {heard:4.2f}s      -      {sure:4.0%}  {name}, not supported: {text}")
                        continue
                    translated, message, _ = bench.translate(name, text)
                    totals.append(heard + translated)
                    print(f"   {heard:4.2f}s    {translated:4.2f}s    {sure:4.0%}  {name}: {(message.get('content') or '').strip()}")
                print(f"   together: median {statistics.median(totals):.2f}s, slowest {max(totals):.2f}s")

                with concurrent.futures.ThreadPoolExecutor(1) as pool:
                    busy = pool.submit(lambda: [bench.translate(*message) for message in bench.MESSAGES])
                    time.sleep(0.3)
                    times = []
                    while not busy.done():
                        times.append(transcribe(clips["es_419"][:5 * RATE])[0])
                    translations = [row[0] for row in busy.result()]
                print("\n== Both busy at the same moment")
                print(f"   5s of speech: median {statistics.median(times):.2f}s, slowest {max(times):.2f}s")
                print(f"   text messages: median {statistics.median(translations):.2f}s, slowest {max(translations):.2f}s")
                print(f"   memory: speech {memory(container)}, Gemma {memory(translator)}")
            finally:
                stop(translator)
        finally:
            stop(container)
    print(f"\nDone. Delete {folder} if you don't want to keep the models.")


if __name__ == "__main__":
    main()
