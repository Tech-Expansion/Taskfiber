#!/usr/bin/env python3
"""
Builds the image-classification demo dataset (cat / dog / other) from a tar of picked source images:
  cat/pets-*.jpg, dog/pets-*.jpg    Oxford-IIIT Pet Dataset (CC BY-SA 4.0), https://www.robots.ox.ac.uk/~vgg/data/pets/
  other/caltech-*.jpg               Caltech-101 (CC BY 4.0), https://data.caltech.edu/records/mzrjq-6wc02

Writes public/samples/pets/<random>.jpg (resized to at most 384 px, names say nothing about the label) and
data/samples/pets.json (labels stay on the server), plus data/samples/pets-SOURCES.md mapping each file to its source
(server-side too: source names such as "Abyssinian_12" would reveal the label).

  python scripts/build-pets-sample.py <picked.tar>
"""
import io
import json
import os
import random
import secrets
import sys
import tarfile

from PIL import Image

PER_LABEL = 50
GOLD_PER_LABEL = 20
MAX_SIDE = 384

random.seed(20261130)
src = sys.argv[1]
by_label: dict[str, list[tuple[str, bytes]]] = {"cat": [], "dog": [], "other": []}
with tarfile.open(src) as tf:
    for m in tf.getmembers():
        if not m.isfile():
            continue
        label, name = m.name.split("/", 1)
        by_label[label].append((name, tf.extractfile(m).read()))

out_dir = os.path.join("public", "samples", "pets")
os.makedirs(out_dir, exist_ok=True)
for f in os.listdir(out_dir):
    os.remove(os.path.join(out_dir, f))

items = []
sources = []
for label, files in by_label.items():
    files.sort()
    chosen = random.sample(files, min(PER_LABEL, len(files)))
    for i, (name, data) in enumerate(chosen):
        img = Image.open(io.BytesIO(data)).convert("RGB")
        img.thumbnail((MAX_SIDE, MAX_SIDE))
        file_name = f"{secrets.token_hex(8)}.jpg"
        img.save(os.path.join(out_dir, file_name), "JPEG", quality=82, optimize=True)
        gold = i < GOLD_PER_LABEL
        items.append({"payload": {"image": f"/samples/pets/{file_name}"}, "goldAnswer": label if gold else None, "simTruth": label})
        sources.append((file_name, name))

random.shuffle(items)
os.makedirs(os.path.join("data", "samples"), exist_ok=True)
with open(os.path.join("data", "samples", "pets.json"), "w", encoding="utf-8", newline="\n") as f:
    json.dump(
        {
            "title": "Cat, dog or other?",
            "source": "Oxford-IIIT Pet Dataset (CC BY-SA 4.0) and Caltech-101 (CC BY 4.0), resized; see data/samples/pets-SOURCES.md",
            "labelSet": ["cat", "dog", "other"],
            "instructions": "Look at the photo and choose its main subject: a cat, a dog, or other (anything that is neither). Keys 1, 2, 3.",
            "items": items,
        },
        f,
        indent=1,
    )
    f.write("\n")
with open(os.path.join("data", "samples", "pets-SOURCES.md"), "w", encoding="utf-8", newline="\n") as f:
    f.write("# Sources of the demo images\n\n")
    f.write("Resized copies (at most 384 px) of images from two public datasets. File names are random, so they do not reveal\n")
    f.write("the label.\n\n")
    f.write("- `pets-*`: Oxford-IIIT Pet Dataset, O. M. Parkhi, A. Vedaldi, A. Zisserman, C. V. Jawahar, CC BY-SA 4.0,\n")
    f.write("  https://www.robots.ox.ac.uk/~vgg/data/pets/ (image copyright remains with the original owners).\n")
    f.write("- `caltech-*`: Caltech-101, L. Fei-Fei, R. Fergus, P. Perona, CC BY 4.0, https://data.caltech.edu/records/mzrjq-6wc02\n\n")
    f.write("| File | Source file |\n| --- | --- |\n")
    for file_name, name in sorted(sources):
        f.write(f"| {file_name} | {name} |\n")
print(f"pets: {len(items)} images, {sum(1 for i in items if i['goldAnswer'])} gold")
