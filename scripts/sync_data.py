"""Refresh the static catalogue from Tencent's public champion data."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import time
from unicodedata import normalize as unicode_normalize
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://game.gtimg.cn/images/lol/act/img/js"
CHINA_TIME = timezone(timedelta(hours=8))
SPELL_ORDER = {"passive": 0, "q": 1, "w": 2, "e": 3, "r": 4}
IGNORED = str.maketrans("", "", " -'’·\t\n")
SKIN_IGNORED = str.maketrans("", "", ":/《》【】")
PICTURE_FIELDS = {
    "splash": "mainImg", "loading": "loadingImg", "icon": "iconImg",
    "centered": "centerImg", "guide": "sourceImg", "videoCover": "videoImg",
}


def normalize(name):
    return unicode_normalize("NFKC", name).casefold().translate(IGNORED)


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def read_json(path):
    return json.loads(path.read_bytes())


def numeric_id(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9]+", value) is not None


def version_key(value):
    return tuple(int(part) for part in value.split("."))


def fetch_json(url, *, max_bytes=5_000_000):
    for attempt in range(4):
        try:
            request = Request(url, headers={
                "Accept": "application/json, */*",
                "User-Agent": "LoL-Hero-Atlas/1.0",
            })
            with urlopen(request, timeout=12) as response:
                data = response.read(max_bytes + 1)
            if len(data) > max_bytes:
                raise ValueError(f"response exceeds {max_bytes:,} bytes")
            return json.loads(data)
        except (URLError, TimeoutError, HTTPException, ValueError) as error:
            if attempt == 3:
                raise RuntimeError(f"Could not load {url}: {error}") from error
            time.sleep(2**attempt)


def validate_link(value):
    if value:
        address = urlsplit(value)
        if address.scheme != "https" or not address.hostname:
            raise ValueError(f"Unexpected image URL: {value}")


def organize_skins(rows, hero_id, skin_ids):
    skins = []
    variants = defaultdict(list)
    for row in rows:
        skin_id = row["skinId"]
        if row["heroId"] != hero_id or not numeric_id(skin_id) or skin_id in skin_ids:
            raise ValueError(f"Invalid or repeated skin {skin_id} for hero {hero_id}")
        skin_ids.add(skin_id)
        kind = row["chromas"]
        if kind == "1":
            original = row["chromaImg"]
            if not original:
                raise ValueError(f"Missing chroma image for skin {skin_id}")
            validate_link(original)
            variants[row["chromasBelongId"]].append({
                "skinId": skin_id,
                "name": row["name"],
                "imageUrl": original.replace(f"/skinloading/{hero_id}/", "/skinloading/"),
                "originalImageUrl": original,
            })
        elif kind == "0":
            images = {field: row.get(source_field, "") for field, source_field in PICTURE_FIELDS.items()}
            if not (images["splash"] or images["loading"]):
                raise ValueError(f"Missing splash and loading art for skin {skin_id}")
            for url in images.values():
                validate_link(url)
            skins.append({
                "skinId": skin_id, "name": row["name"], "isDefault": row["isBase"] == "1",
                "description": row["description"], "images": images,
            })
        else:
            raise ValueError(f"Unknown chroma type {kind} for skin {skin_id}")
    if sum(skin["isDefault"] for skin in skins) != 1:
        raise ValueError(f"Expected one default appearance for hero {hero_id}")
    if variants.keys() - {skin["skinId"] for skin in skins}:
        raise ValueError(f"Unmatched chromas for hero {hero_id}")
    for skin in skins:
        skin["chromas"] = variants[skin["skinId"]]
    return skins


def read_source(hero_id):
    return fetch_json(f"{SOURCE}/hero/{hero_id}.js")


def keep_unchanged_raw(new, previous, hero_id):
    if previous is None:
        return new
    new_stamp = (version_key(new["version"]), new["fileTime"])
    old_stamp = (version_key(previous["version"]), previous["fileTime"])
    if new_stamp < old_stamp:
        raise ValueError(f"Upstream returned an older document for hero {hero_id}")
    if {key: value for key, value in new.items() if key != "fileTime"} == {
        key: value for key, value in previous.items() if key != "fileTime"
    }:
        return previous
    return new


def build_snapshot(data, index, details, date):
    previous_index = read_json(data / "index.json")
    listed = {entry["heroId"]: entry for entry in index["hero"]}
    if len(listed) != len(index["hero"]) or not all(map(numeric_id, listed)):
        raise ValueError("Invalid or repeated hero IDs in the upstream index")
    if previous_index["heroes"].keys() - listed.keys() or details.keys() != listed.keys():
        raise ValueError("The upstream index or details omit one or more heroes")

    index_version = index["version"]
    primary, keywords = defaultdict(set), defaultdict(set)
    heroes, files = {}, {}
    skin_index, skin_ids = [], set()

    for hero_id, entry in listed.items():
        raw_path = data / "raw" / f"{hero_id}.json"
        hero_path = data / "heroes" / f"{hero_id}.json"
        previous_raw = read_json(raw_path) if raw_path.exists() else None
        previous_hero = read_json(hero_path) if hero_path.exists() else None
        if previous_hero and version_key(index_version) < version_key(previous_hero["source"]["heroIndexVersion"]):
            raise ValueError("Upstream returned an older hero index")
        raw = keep_unchanged_raw(details[hero_id], previous_raw, hero_id)
        profile = raw["hero"]
        if profile["heroId"] != hero_id or not raw["spells"]:
            raise ValueError(f"Invalid or incomplete detail for hero {hero_id}")
        name, title = entry["title"], profile["name"]
        skins = organize_skins(raw["skins"], hero_id, skin_ids)
        for spell in raw["spells"]:
            if not all(key in spell for key in ("abilityIconPath", "spellKey", "name", "description")):
                raise ValueError(f"Incomplete spell for hero {hero_id}")
            validate_link(spell["abilityIconPath"])

        indexed_terms = {normalize(value) for value in (name, profile["title"], title, profile["alias"]) if value}
        aliases = {normalize(value) for value in profile["keywords"].split(",") if value.strip()}
        for value in indexed_terms:
            primary[value].add(hero_id)
        for value in aliases:
            keywords[value].add(hero_id)
        heroes[hero_id] = {
            "summary": {"name": name, "heroId": hero_id, "title": title},
            "terms": sorted(indexed_terms | aliases),
        }
        for skin in skins:
            if not skin["isDefault"]:
                skin_index.append((normalize(skin["name"]).translate(SKIN_IGNORED), {
                    "skinId": skin["skinId"], "name": skin["name"], "heroId": hero_id, "heroName": name,
                }))

        unchanged = previous_hero and raw == previous_raw and name == previous_hero["hero"]["name"]
        files[raw_path] = raw
        files[hero_path] = {
            "hero": {**profile, "name": name, "title": title},
            "spells": sorted(raw["spells"], key=lambda spell: SPELL_ORDER.get(spell["spellKey"], 5)),
            "skins": skins,
            "source": {
                "url": f"{SOURCE}/hero/{hero_id}.js",
                "snapshotDate": previous_hero["source"]["snapshotDate"] if unchanged else date,
                "heroIndexVersion": index_version,
                "heroDetailVersion": raw["version"],
            },
        }

    files[data / "index.json"] = {
        "primary": {key: sorted(primary[key], key=int) for key in sorted(primary)},
        "keywords": {key: sorted(keywords[key], key=int) for key in sorted(keywords)},
        "heroes": heroes,
        "skins": skin_index,
    }
    old_skins = {item["skinId"] for _, item in previous_index["skins"]}
    additions = {
        "heroes": [hero["summary"] for hero_id, hero in heroes.items()
                   if hero_id not in previous_index["heroes"]],
        "skins": [item for _, item in skin_index if item["skinId"] not in old_skins],
    }
    return files, additions


def record_sync(history, additions, checked_at, run_id, attempt):
    # A retry of the same attempt should retain the original detected additions.
    if run_id and any(entry.get("runId") == run_id and entry.get("attempt") == attempt
                      for entry in history["entries"]):
        return history
    entry = {
        "checkedAt": checked_at.isoformat(timespec="seconds"),
        "runId": run_id,
        "attempt": attempt,
        **additions,
    }
    return {"entries": [entry, *history["entries"]]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="validate the upstream data without writing")
    args = parser.parse_args()

    index = fetch_json(f"{SOURCE}/heroList/hero_list.js")
    hero_ids = [entry["heroId"] for entry in index["hero"]]
    if len(hero_ids) != len(set(hero_ids)) or not all(map(numeric_id, hero_ids)):
        raise ValueError("Invalid or repeated upstream hero IDs")
    with ThreadPoolExecutor(max_workers=6) as pool:
        details = dict(zip(hero_ids, pool.map(read_source, hero_ids)))
    checked_at = datetime.now(CHINA_TIME)
    data = ROOT / "data"
    files, additions = build_snapshot(data, index, details, checked_at.date().isoformat())
    changes = []
    for path, document in files.items():
        content = encode(document)
        if not path.exists() or read_json(path) != json.loads(content):
            changes.append((path, content))
    if not args.check:
        sync_path = data / "sync.json"
        history = read_json(sync_path)
        updated_history = record_sync(history, additions, checked_at, os.getenv("GITHUB_RUN_ID"),
                                      os.getenv("GITHUB_RUN_ATTEMPT"))
        for path, content in changes:
            path.write_bytes(content)
        if updated_history != history:
            sync_path.write_bytes(encode(updated_history))
    search_index = files[data / "index.json"]
    report = (f"{len(search_index['heroes'])} heroes and {len(search_index['skins'])} named skins validated. "
              f"New heroes: {len(additions['heroes'])}. New skins: {len(additions['skins'])}. "
              f"Changed catalogue files: {len(changes)}.")
    print(report)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as stream:
            stream.write(f"### Tencent catalogue\n\n{report}\n")


if __name__ == "__main__":
    main()
