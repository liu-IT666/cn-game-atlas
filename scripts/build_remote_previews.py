"""Build same-origin WebP previews for small resource collections."""

from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
import json
from shutil import which
from subprocess import CalledProcessError, TimeoutExpired, run

from sync_data import ROOT


DIRECTORY = ROOT / "resources"
OUTPUT = DIRECTORY / "previews"
CONVERTER = which("magick") or which("convert")


def collection(entries, kinds, labels=()):
    return dict.fromkeys(
        picture["urls"][0]
        for entry in entries if entry["type"] in kinds
        for picture in entry["images"] if not labels or picture["label"] in labels
    )


def thumbnail(url):
    try:
        source = run(
            ["curl", "--fail", "--silent", "--location", "--proto", "=https", "--proto-redir", "=https",
             "--max-time", "75", "--max-filesize", "16000000", url],
            check=True, capture_output=True, timeout=80,
        ).stdout
        image = run(
            [CONVERTER, "-limit", "thread", "1", "-", "-thumbnail", "320x240>", "-strip",
             "-quality", "76", "webp:-"],
            input=source, check=True, capture_output=True, timeout=15,
        ).stdout
    except (CalledProcessError, TimeoutExpired):
        print(f"Preview unavailable: {url}", flush=True)
        return None
    if image[:4] == b"RIFF" and image[8:12] == b"WEBP":
        return b64encode(image).decode("ascii")
    return None


def write_pack(name, urls, pool):
    path = OUTPUT / f"{name}.json"
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    previews = {url: previous[url] for url in urls if url in previous}
    missing = [url for url in urls if url not in previews]
    previews.update((url, result) for url, result in zip(missing, pool.map(thumbnail, missing), strict=True) if result)
    if not previews:
        raise RuntimeError(f"No previews are available for {name}")
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(previews, separators=(",", ":")) + "\n", encoding="utf-8")
    pending.replace(path)
    print(f"{name}: {len(previews)}/{len(urls)} previews", flush=True)


def main():
    if not CONVERTER:
        raise RuntimeError("ImageMagick is required to build WebP previews")
    league = json.loads((DIRECTORY / "lol.json").read_text(encoding="utf-8"))["entries"]
    valorant = json.loads((DIRECTORY / "valorant.json").read_text(encoding="utf-8"))["entries"]
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        write_pack("lol-summoner", collection(league, {"summoner"}), pool)
        write_pack("valorant-radar", collection(valorant, {"map"}, {"雷达地图"}), pool)
        write_pack("valorant-map", collection(valorant, {"map"}, {"地图原画", "地图横幅"}), pool)


if __name__ == "__main__":
    main()
