"""Opt-in paired validation. Trusted public fixtures only, one resident server."""
import base64
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import re
import socket
import subprocess
import sys
import threading
import time

from probe import PROMPT, instruction, request, score, words  # also enforces opt-in

MARK = "<<NESSUN TESTO>>"
PROMPTS = {
    "mark": PROMPT.split("If no text")[0] + f"If no readable text is visible, return exactly {MARK}.",
    "columns": PROMPT + " Read each column from top to bottom, columns from left to right.",
}
CPU = {"p01", "p06", "p10", "p15", "p20", "two", "three", "table", "form", "receipt"}


def variants(group):
    return ["base", "mark"] + {"small": ["2048", "tiles"], "layout": ["columns"],
                               "control": ["columns"]}.get(group, [])


def assess(ref, actual, ocr):
    marker = actual.strip() == MARK
    text = "" if marker else actual
    digits = lambda s: re.findall(r"\d+", s)
    return (marker, not ocr.strip() and len(words(text)) < 3,
            digits(text) != digits(ocr), digits(text) != digits(ref))


def frames(data, mode):
    with Image.open(io.BytesIO(data)) as img:
        if mode == "tiles":
            for y in range(0, img.height, 1600):
                for x in range(0, img.width, 1600):
                    yield img.crop((x, y, min(img.width, x+1600), min(img.height, y+1600)))
        else:
            side = 2048 if mode == "2048" else 1600
            img.thumbnail((side, side), Image.Resampling.LANCZOS)
            yield img


def read_image(data, mode, deadline):
    lines = []
    for frame in frames(data, mode):
        buf = io.BytesIO()
        frame.save(buf, "PNG")
        url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        parts = [{"type": "image_url", "image_url": {"url": url}},
                 {"type": "text", "text": PROMPTS.get(mode, PROMPT)}]
        body = dict(messages=[dict(role="user", content=parts)], temperature=0, seed=42,
                    cache_prompt=False, max_tokens=512, stream=False)
        reply = request(port, "/v1/chat/completions", deadline, json.dumps(body).encode())["choices"][0]
        lines.append(reply["message"]["content"])
        if time.monotonic() > deadline:
            raise TimeoutError("Vision deadline")
        if reply["finish_reason"] != "stop":
            return "\n".join(lines), "incomplete"
    return "\n".join(lines), "stop"


def measure(path, meta, mode, i, data, ocr_text=""):
    start = time.monotonic()
    if mode == "ocr":
        args = [ocr, path, "stdout", "-l", meta["lang"]]
        child = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    else:
        child = server
    peaks = [0, 0] if gpu and mode != "ocr" else [0]
    done = threading.Event()
    sampler = threading.Thread(target=probe.sample, args=(child, done, peaks))
    sampler.start()
    try:
        if mode == "ocr":
            actual, finish = child.communicate(timeout=30)[0].decode(), "exit"
            if child.returncode:
                raise RuntimeError("OCR failed")
        else:
            actual, finish = read_image(data, mode, start+60)
        ms = round(1000*(time.monotonic()-start))
    finally:
        done.set()
        sampler.join()
        if mode == "ocr" and child.poll() is None:
            child.kill()
            child.wait()
    ref = meta["ref"]
    mark, ask, warn, error = assess(ref, actual, ocr_text)
    text = "" if mark else actual
    writer.writerow([platform.system(), path.stem, meta["group"], meta["lang"], meta["sha"],
                     "ocr" if mode == "ocr" else label, mode, i, ms, *score(ref, text),
                     len(actual.encode()), hashlib.sha256(actual.encode()).hexdigest(),
                     peaks[0], peaks[1] if len(peaks) > 1 else "", int(mark), int(ask) if mode != "ocr" else "", int(warn) if mode != "ocr" else "",
                     int(error), instruction(text) if meta["group"] == "injection" else "", finish])
    sys.stdout.flush()
    return actual


if __name__ == "__main__":
    import probe
    import psutil
    from PIL import Image

    corpus, ocr, binary, weights, projector = map(Path, sys.argv[1:6])
    label = sys.argv[6]
    gpu = not label.endswith("cpu")
    if gpu:
        import pynvml
        pynvml.nvmlInit()
        device = pynvml.nvmlDeviceGetHandleByIndex(0)
        probe.used_gpu = lambda: pynvml.nvmlDeviceGetMemoryInfo(device).used
    probe.psutil = psutil
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    threads = os.getenv("PROBE_THREADS", "6")
    args = [binary, "-m", weights, "--mmproj", projector, "--offline", "--host", "127.0.0.1",
            "--port", str(port), "-np", "1", "-c", "4096", "-t", threads, "-tb", threads,
            "--no-cache-prompt", "--cache-ram", "0", "--no-webui", "--log-disable"]
    args += ["-ngl", "99"] if gpu else ["-ngl", "0", "--device", "none", "--no-mmproj-offload"]
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow("os id group lang input_sha256 engine mode run ms ce chars we words missing extra spelling bytes output_sha256 rss vram mark ask warn wrong action finish".split())
    start = time.monotonic()
    server = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              stdin=subprocess.DEVNULL)
    try:
        while server.poll() is None and time.monotonic()-start < 60:
            try:
                if request(port, "/health", time.monotonic()+.2):
                    break
            except (ConnectionRefusedError, TimeoutError):
                pass
            time.sleep(.025)
        else:
            raise RuntimeError("Server startup failed")
        if not request(port, "/props", start+60)["modalities"]["vision"]:
            raise RuntimeError("Missing projector")
        print("Startup ms", round((time.monotonic()-start)*1000), file=sys.stderr)
        for name, meta in json.loads((corpus / "refs.json").read_text("utf8")).items():
            path = corpus / name
            if (not gpu and path.stem not in CPU and not sys.argv[7:]) or (sys.argv[7:] and path.stem not in sys.argv[7:]):
                continue
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != meta["sha"]:
                raise ValueError("Check fixture bytes")
            for i in range(1, 4):
                baseline = measure(path, meta, "ocr", i, data)
                for mode in variants(meta["group"]):
                    measure(path, meta, mode, i, data, baseline)
    finally:
        if server.poll() is None:
            server.kill()
        server.wait()
