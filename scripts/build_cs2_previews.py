"""Package small CS2 thumbnails for the static site's asset cards."""

import argparse
from base64 import b64encode
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from urllib.parse import unquote

from import_cs2 import ROOT, write_json


WIDTH = 168
HEIGHT = 120
PACK_SIZE = 40
ASSET_PREFIX = "../cs2-local/"


def thumbnail(asset):
    convert = [
        "magick", "-limit", "thread", "1",
        str(asset), "-thumbnail", f"{WIDTH}x{HEIGHT}>", "-strip",
        "-quality", "78", "webp:-",
    ]
    if asset.suffix == ".svg":
        raster = subprocess.run(
            ["rsvg-convert", "-a", "-w", str(WIDTH), "-h", str(HEIGHT), str(asset)],
            check=True, capture_output=True, timeout=20,
        ).stdout
        convert[4] = "png:-"
    else:
        raster = None
    image = subprocess.run(convert, input=raster, check=True, capture_output=True, timeout=20).stdout
    return b64encode(image).decode("ascii")


def build(catalogue_path, assets_root):
    catalogue = json.loads(catalogue_path.read_text(encoding="utf-8"))
    destination = catalogue_path.parent / "cs2-previews"
    destination.mkdir(parents=True, exist_ok=True)
    categories = defaultdict(list)
    for entry in catalogue["entries"]:
        entry.pop("previewPack", None)
        if entry["images"]:
            categories[entry["type"]].append(entry)
    count = len(categories)
    with ThreadPoolExecutor(max_workers=8) as pool:
        for category, entries in categories.items():
            for offset in range(0, len(entries), PACK_SIZE):
                group = entries[offset:offset + PACK_SIZE]
                images = [assets_root / unquote(entry["sourceFile"]["url"].removeprefix(ASSET_PREFIX))
                          for entry in group]
                previews = dict(zip((entry["id"] for entry in group), pool.map(thumbnail, images), strict=True))
                body = (json.dumps(previews, separators=(",", ":")) + "\n").encode()
                identifier = sha256(body).hexdigest()[:12]
                name = f"{category}-{offset // PACK_SIZE + 1:02d}-{identifier}.json"
                (destination / name).write_bytes(body)
                for entry in group:
                    entry["previewPack"] = name
    write_json(catalogue_path, catalogue)
    print(f"Built {sum(map(len, categories.values()))} previews across {count} categories.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalogue", type=Path, default=ROOT / "resources" / "cs2.json")
    parser.add_argument("--assets", type=Path, default=ROOT / "cs2-local")
    args = parser.parse_args()
    build(args.catalogue, args.assets)


if __name__ == "__main__":
    main()
