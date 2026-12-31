"""Read a full-page, five-row Multicampus 10F menu locally. No network or image storage."""
from pathlib import Path
from io import BytesIO
import json
import sys
import re
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
import yaml

model = Path(__file__).resolve().parents[1] / ".local" / "model"
opts = ort.SessionOptions()
opts.log_severity_level = 3
opts.intra_op_num_threads = 2
session = ort.InferenceSession(str(model / "inference.onnx"), opts, providers=["CPUExecutionProvider"])
keys = [""] + yaml.safe_load((model / "inference.yml").read_text("utf8"))["PostProcess"]["character_dict"] + [" "]


def recognize(line, pad=2):
    line = np.pad(line, ((pad, pad), (2, 2)), constant_values=255)
    width = int(np.ceil(line.shape[1] * 48 / line.shape[0]))
    arr = np.asarray(Image.fromarray(line).resize((width, 48), Image.Resampling.LANCZOS), dtype=np.float32)
    tensor = np.zeros((1, 3, 48, max(width, 320)), dtype=np.float32)
    tensor[0, :, :, :width] = arr / 127.5 - 1
    out = session.run(None, {session.get_inputs()[0].name: tensor})[0][0]
    idx = out.argmax(axis=1)
    keep = (idx != 0) & (idx != np.roll(idx, 1))
    keep[0] = idx[0] != 0
    text = "".join(keys[i] for i in idx[keep]).strip()
    score = float(out.max(axis=1)[keep].mean()) if keep.any() else 0
    return text.replace(" ", ""), round(score, 3)


def lines(cell):
    dark = cell < 165
    active = np.where(dark.sum(axis=1) >= 2)[0]
    for rows in np.split(active, np.where(np.diff(active) > 2)[0] + 1):
        if len(rows) < 4 or len(rows) > 16:
            continue
        cols = np.where(dark[rows].any(axis=0))[0]
        if len(cols) < 5:
            continue
        line = cell[rows[0]:rows[-1]+1, cols[0]:cols[-1]+1]
        text, score = recognize(line)
        if score < .94:
            text, score = max([(text, score), recognize(line, 1), recognize(line, 3)], key=lambda x: x[1])
        text = text.lstrip("&＆")
        if re.search(r"[가-힣A-Za-z0-9]", text):
            yield text, score


def extract(image):
    if image.width * image.height > 20000000 or not .60 < image.width / image.height < .80:
        raise ValueError("layout")
    page = np.asarray(ImageOps.exif_transpose(image).convert("L").resize((564, 806), Image.Resampling.LANCZOS))
    result = []
    for d in range(5):
        y = 110 + 111 * d
        date = list(lines(page[y+28:y+75, 25:71]))
        cells = []
        for x in (94, 251, 407):
            cell = page[y:y+104, x:x+128]
            # A holiday may replace the whole menu row with artwork.
            items = list(lines(cell)) if (cell > 245).mean() > .6 else []
            cells.append(items)
        result.append({"labels": date, "cells": cells})
    return result


if __name__ == "__main__":
    source = sys.argv[1] if len(sys.argv) > 1 else BytesIO(sys.stdin.buffer.read(8_388_609))
    with Image.open(source, formats=["PNG", "JPEG"]) as img:
        print(json.dumps(extract(img), ensure_ascii=False))
