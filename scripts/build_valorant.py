"""Build the Valorant lookup snapshot from Tencent data and public artwork."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from uuid import UUID
import re
from urllib.parse import urlencode, urlsplit
from urllib.error import URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
TENCENT = "https://api.val.qq.com/go/agame/graphql/graphiQL"
ART = "https://valorant-api.com/v1"
SKIN_MIRROR = "https://val-cdn.buguoguo.cn/skins"
AGENTS_QUERY = "{ agents { id name e_name desc position_name icon skill { name e_name desc keypad type_name cost icon } } }"
WEAPONS_QUERY = "{ guns { id name e_name desc icon skin { name e_name guid icon level limited } } }"
SLOTS = {"C": "Grenade", "Q": "Ability1", "E": "Ability2", "X": "Ultimate", "SPACE": "Passive"}
LEVELS = {0: "标准", 1: "精选", 2: "豪华", 3: "终极", 4: "至尊"}
IMAGE_HOSTS = {"game.gtimg.cn", "media.valorant-api.com"}
PLACEHOLDER = "从个人最爱中随机选择"


def fetch(url):
    request = Request(url, headers={
        "Accept": "application/json", "Referer": "https://val.qq.com/game-data.html",
        "User-Agent": "Mozilla/5.0",
    })
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def normalize(text):
    return "".join(character for character in (text or "").casefold() if character.isalnum())


def identifier(text):
    return (text or "").strip().lower()


def mirror_ids(skin_id, chroma_id):
    try:
        return [str(UUID(skin_id)), str(UUID(chroma_id))]
    except ValueError:
        return []


def verify_mirror(skin):
    skin_id, chroma_id = skin["cdn"]
    request = Request(f"{SKIN_MIRROR}/{skin_id}/chromas/{chroma_id}/fullrender.png")
    try:
        with urlopen(request, timeout=6) as response:
            if response.headers.get("Content-Type", "").startswith("image/"):
                return
    except (URLError, TimeoutError):
        pass
    del skin["cdn"]

def image(url):
    if url:
        parsed = urlsplit(url)
        if parsed.scheme == "https" and parsed.hostname in IMAGE_HOSTS:
            return url
    return None


def images(*values):
    return list(dict.fromkeys(filter(None, map(image, values))))


def agent_entry(row, artwork):
    asset = artwork.get(normalize(row["e_name"]), {})
    slots = {ability["slot"]: ability.get("displayIcon") for ability in asset.get("abilities", [])}
    portrait = f"https://game.gtimg.cn/images/val/agamezlk/bigpic/{row['id']:02d}.png"
    return {
        "id": str(row["id"]), "name": row["name"], "english": row["e_name"],
        "role": row["position_name"], "description": row["desc"],
        "art": images(portrait, row.get("icon"), asset.get("fullPortrait")),
        "skills": [{
            "name": skill["name"], "key": skill["keypad"], "description": skill["desc"],
            "cost": skill["cost"], "icons": images(skill.get("icon"), slots.get(SLOTS.get(skill["keypad"]))),
        } for skill in row["skill"]],
    }


def weapon_entry(row, artwork):
    weapon = artwork.get(normalize(row["e_name"]), {})
    art_by_id, art_by_chroma, art_by_name = {}, {}, defaultdict(list)
    for asset in weapon.get("skins", []):
        art_by_id[identifier(asset["uuid"])] = asset
        art_by_name[normalize(asset["displayName"])].append(asset)
        for variant in asset.get("chromas", []):
            art_by_chroma[identifier(variant["uuid"])] = (asset, variant)

    skins = []
    for offset, skin in enumerate(row["skin"]):
        if not skin["name"] or PLACEHOLDER in skin["name"]:
            continue
        skin_id, chroma_id = identifier(skin["guid"]), identifier(skin["icon"])
        exact = art_by_id.get(skin_id)
        chroma_skin, chroma = art_by_chroma.get(chroma_id, (None, None))
        names = art_by_name[normalize(skin["e_name"])]
        asset = exact or chroma_skin or (names[0] if len(names) == 1 else {})
        variant = chroma if asset is chroma_skin else None
        base = next(iter(asset.get("chromas", [])), {})
        variant = variant or base
        art = images(variant.get("fullRender"), asset.get("displayIcon"), variant.get("displayIcon"))
        skins.append({
            "id": f"{row['id']}-{skin_id or chroma_id or offset}",
            "name": skin["name"], "english": skin["e_name"],
            "tier": LEVELS.get(skin["level"], ""), "limited": skin["limited"] == 1,
            "art": art,
        })
        if variant.get("fullRender") and asset.get("uuid") and variant.get("uuid"):
            skins[-1]["cdn"] = [identifier(asset["uuid"]), identifier(variant["uuid"])]
        elif not art and (cdn := mirror_ids(skin_id, chroma_id)):
            skins[-1]["cdn"] = cdn
    identifiers = Counter(skin["id"] for skin in skins)
    for offset, skin in enumerate(skins):
        if identifiers[skin["id"]] > 1:
            skin["id"] += f"-{offset}"
    return {
        "id": str(row["id"]), "name": row["name"], "english": row["e_name"], "description": row["desc"],
        "art": images(row.get("icon"), weapon.get("displayIcon")), "skins": skins,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, help="read captured API responses instead of fetching them")
    args = parser.parse_args()
    sources = {
        "agents-cn": f"{TENCENT}?{urlencode({'query': AGENTS_QUERY})}",
        "weapons-cn": f"{TENCENT}?{urlencode({'query': WEAPONS_QUERY})}",
        "agents-art": f"{ART}/agents?isPlayableCharacter=true",
        "weapons-art": f"{ART}/weapons",
    }
    if args.source_dir:
        responses = {name: json.loads((args.source_dir / f"{name}.json").read_bytes()) for name in sources}
    else:
        with ThreadPoolExecutor(max_workers=4) as pool:
            responses = dict(zip(sources, pool.map(fetch, sources.values())))

    agents_art = {normalize(agent["displayName"]): agent for agent in responses["agents-art"]["data"]}
    weapons_art = {normalize(weapon["displayName"]): weapon for weapon in responses["weapons-art"]["data"]}
    agents = [agent_entry(row, agents_art) for row in responses["agents-cn"]["data"]["agents"]]
    weapons = [weapon_entry(row, weapons_art) for row in responses["weapons-cn"]["data"]["guns"]]
    skins = [skin for weapon in weapons for skin in weapon["skins"]]
    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(verify_mirror, (skin for skin in skins if not skin["art"] and "cdn" in skin)))
    if not (agents and weapons and skins):
        raise ValueError("The Tencent catalogue is incomplete")
    for group in (agents, weapons, skins):
        if len({entry["id"] for entry in group}) != len(group):
            raise ValueError("Duplicate entry IDs in generated catalogue")
    catalogue = {
        "date": datetime.now(timezone(timedelta(hours=8))).date().isoformat(),
        "agents": agents, "weapons": weapons,
    }
    file = ROOT / "valorant" / "data.json"
    file.write_text(json.dumps(catalogue, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(agents)} agents, {len(weapons)} weapons, {len(skins)} named skins, "
          f"{sum(bool(skin['art'] or skin.get('cdn')) for skin in skins)} with image URLs.")


if __name__ == "__main__":
    main()
