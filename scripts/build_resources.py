"""Build the searchable image collections from public game-data snapshots."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from urllib.parse import quote
import os
import re

from sync_data import ROOT, encode, fetch_json, read_json, validate_link


DDRAGON = "https://ddragon.leagueoflegends.com"
COMMUNITY_DRAGON = "https://raw.communitydragon.org"
CDRAGON = f"{COMMUNITY_DRAGON}/latest/game/assets"
MAPS = "https://valorant-api.com/v1/maps"
COMMUNITY_PERKS = f"{COMMUNITY_DRAGON}/latest/plugins/rcp-be-lol-game-data/global"
DIRECTORY = ROOT / "resources"
ITEM_MODES = {
    "11": ("rift", "召唤师峡谷"),
    "12": ("aram", "极地大乱斗"),
    "30": ("arena", "斗魂竞技场"),
}
ITEM_CLASSES = {
    "attack": {"Damage", "AttackSpeed", "CriticalStrike", "ArmorPenetration", "LifeSteal", "OnHit"},
    "magic": {"SpellDamage", "MagicPenetration", "SpellVamp"},
    "defense": {"Health", "HealthRegen", "Armor", "SpellBlock", "MagicResist", "Tenacity"},
}
ITEM_TIERS = {4: "epic", 5: "legendary"}
# Data Dragon lists maps, which can be shared by distinct modes. These item ID series
# represent separately balanced versions even when their map flags overlap.
ITEM_SERIES = {
    "22": ("arena", "斗魂竞技场版本"),
    "32": (None, "快速模式版本"),
    "44": ("arena", "斗魂竞技场版本"),
    "77": (None, "经典模式版本"),
}
OTHER_MODE_ITEMS = {"994403": "海克斯大乱斗版本"}

MONSTERS = [
    ("blue", "苍蓝雕纹魔像", "蓝buff 蓝BUFF 蓝区 Blue Sentinel", "blue.png"),
    ("red", "绯红印记树怪", "红buff 红BUFF 红区 Red Brambleback", "red.png"),
    ("gromp", "魔沼蛙", "蛤蟆 青蛙 Gromp", None),
    ("wolves", "暗影狼", "三狼 暗影狼营地 Greater Murk Wolf", None),
    ("raptors", "锋喙鸟", "F6 四鸟 锋喙鸟营地 Crimson Raptor", None),
    ("krugs", "远古石甲虫", "石头人 石甲虫 Ancient Krug", None),
    ("scuttler", "峡谷迅捷蟹", "河蟹 迅捷蟹 Rift Scuttler", None),
    ("baron", "纳什男爵", "大龙 男爵 Baron Nashor", "baron.png"),
    ("herald", "峡谷先锋", "先锋 Rift Herald", "riftherald.png"),
    ("grubs", "虚空巢虫", "巢虫 虚空虫 Voidgrubs", "grub.png"),
    ("dragon", "元素亚龙", "小龙 Elemental Drake", "dragon.png"),
    ("dragon-chemtech", "炼金科技亚龙", "炼金龙 Chemtech Drake", "dragon_chemtech.png"),
    ("dragon-cloud", "云端亚龙", "风龙 Cloud Drake", "dragon_cloud.png"),
    ("dragon-elder", "远古巨龙", "远古龙 Elder Dragon", "dragon_elder.png"),
    ("dragon-hextech", "海克斯科技亚龙", "海克斯龙 Hextech Drake", "dragon_hextech.png"),
    ("dragon-infernal", "炼狱亚龙", "火龙 Infernal Drake", "dragon_infernal.png"),
    ("dragon-mountain", "山脉亚龙", "土龙 Mountain Drake", "dragon_mountain.png"),
    ("dragon-ocean", "海洋亚龙", "水龙 Ocean Drake", "dragon_ocean.png"),
]

MONSTER_HUD = {
    "blue": ("sru_blue", "bluesentinel_square.png"),
    "red": ("sru_red", "brambleback_square.png"),
    "gromp": ("sru_gromp", "gromp_square.png"),
    "wolves": ("sru_murkwolf", "greatermurkwolf_square.png"),
    "raptors": ("sru_razorbeak", "razorbeak_square.png"),
    "krugs": ("sru_krug", "ancientkrug_square.png"),
    "scuttler": ("sru_crab", "crab_square_0.png"),
    "baron": ("sru_baron", "baron_square.png"),
    "herald": ("sru_riftherald", "sruriftherald_square.png"),
    "grubs": ("sru_horde", "sru_voidgrub_square.png"),
    "dragon-cloud": ("sru_dragon_air", "dragon_air_square.png"),
}

BUILDINGS = [
    ("turret", "防御塔", "外塔 内塔 高地塔 门牙塔 炮塔 Turret Tower",
     [("小地图图标", "tower.png"), ("蓝方赏金标记", "tower_blue_bounty.png"), ("红方赏金标记", "tower_red_bounty.png")]),
    ("inhibitor", "召唤水晶", "高地水晶 兵营 Inhibitor",
     [("小地图图标", "icon_ui_inhibitor_minimap_v2.png")]),
    ("nexus", "基地水晶", "主水晶 基地 Nexus",
     [("小地图图标", "icon_ui_nexus_minimap_v2.png")]),
    ("shop", "商店", "购买装备 Shop",
     [("小地图图标", "shop.png")]),
]
VISION = [
    ("ward", "侦查守卫", "眼 黄色饰品 Stealth Ward", "minimap_ward_green_full.png"),
    ("control-ward", "控制守卫", "真眼 Control Ward", "minimap_ward_pink_friendly.png"),
    ("farsight", "远见改造", "蓝眼 蓝色饰品 Farsight", "minimap_ward_blue_full.png"),
    ("hexgate", "海克斯飞门", "传送门 Hexgate", "minimapicon_hexgate.png"),
]


def plain(text):
    text = re.sub(r"<br\s*/?>", "\n", text or "", flags=re.I)
    return unescape(re.sub(r"</?[a-z][^>]*>", "", text, flags=re.I)).strip()


def image(label, *urls):
    return {"label": label, "urls": [url for url in urls if url]}


def entry(identifier, kind, category, name, images, **extra):
    images = [picture for picture in images if picture["urls"]]
    for picture in images:
        for url in picture["urls"]:
            validate_link(url)
    if not images or not name:
        raise ValueError(f"Missing image or title for {identifier}")
    return {"id": identifier, "type": kind, "category": category, "name": name,
            "images": images, **{key: value for key, value in extra.items() if value}}


def map_icon(label, filename):
    return image(label, f"{CDRAGON}/ux/minimap/icons/{filename}")


def rift_entries():
    for key, name, aliases, file in MONSTERS:
        images = []
        if key in MONSTER_HUD:
            directory, portrait = MONSTER_HUD[key]
            images.append(image("头像", f"{CDRAGON}/characters/{directory}/hud/{portrait}"))
        if file:
            images.append(map_icon("小地图图标", file))
        yield entry(f"monster-{key}", "monster", "野怪", name, images,
                    aliases=aliases.split(), context="召唤师峡谷")
    for key, name, aliases, pictures in BUILDINGS:
        images = [map_icon(label, file) for label, file in pictures]
        if key == "nexus":
            images += [image(f"{team}水晶图标", f"{CDRAGON}/characters/nexus/hud/nexus_{color}_square.png")
                       for team, color in [("蓝方", "blue"), ("红方", "red")]]
        yield entry(f"building-{key}", "building", "建筑物", name, images,
                    aliases=aliases.split(), context="召唤师峡谷")
    for key, name, aliases, file in VISION:
        yield entry(f"rift-{key}", "rift", "峡谷图标", name, [map_icon("小地图图标", file)],
                    aliases=aliases.split(), context="召唤师峡谷")


    yield entry("rift-minimap", "rift", "峡谷图标", "召唤师峡谷",
                [image("小地图底图", f"{CDRAGON}/maps/info/map11/2dlevelminimap_base_baron1.png")],
                aliases=["峡谷地图", "小地图", "Summoner's Rift"], context="基础地形")


def league_skills():
    for path in sorted((ROOT / "data/heroes").glob("*.json")):
        data = read_json(path)
        hero = data["hero"]
        slots = Counter()
        for spell in data["spells"]:
            key = spell["spellKey"]
            slots[key] += 1
            identifier = f"skill-{hero['heroId']}-{key}"
            if slots[key] > 1:
                identifier += f"-{slots[key]}"
            slot = "被动" if key == "passive" else key.upper()
            yield entry(identifier, "skill", "英雄技能", spell["name"],
                        [image("技能图标", spell["abilityIconPath"])],
                        aliases=[hero["name"], hero["alias"], hero["title"], slot],
                        context=f"{hero['name']} · {slot}", description=plain(spell["description"]),
                        heroId=hero["heroId"])


def item_classes(tags):
    tags = set(tags)
    if "Boots" in tags:
        return ["boots"]
    if "Consumable" in tags or "Trinket" in tags:
        return []
    return [kind for kind, stats in ITEM_CLASSES.items() if stats & tags]


def load_item_metadata(version):
    patch = version.rsplit(".", 1)[0]
    url = f"{COMMUNITY_DRAGON}/{patch}/game/items.cdtb.bin.json"
    # The property dump also contains spells and effects alongside the item records.
    dump = fetch_json(url, max_bytes=32_000_000)
    metadata = {}
    for record in dump.values():
        if not isinstance(record, dict) or record.get("__type") != "ItemData" or "itemID" not in record:
            continue
        client = record.get("mItemDataClient", {})
        texture = client.get("inventoryIcon", "").lower()
        icon = ""
        if texture.startswith("assets/items/icons2d/") and texture.endswith((".dds", ".tex")):
            filename = quote(texture.rsplit(".", 1)[0] + ".png")
            icon = f"{COMMUNITY_DRAGON}/{patch}/game/{filename}"
        metadata[str(record["itemID"])] = (record.get("epicness", 0), icon)
    return metadata


def item_tier(item, rank):
    if rank == 0:
        # The client omits this field on basic components and on several utility items.
        tags = set(item["tags"])
        if (tags and not {"Consumable", "Trinket"} & tags
                and item["gold"]["purchasable"] and item.get("inStore", True) and not item.get("from")):
            return "basic"
    return ITEM_TIERS.get(rank)


def league_items(base, items, maps, metadata):
    rift_first = sorted(items.items(), key=lambda row: not row[1]["maps"].get("11"))
    for identifier, item in rift_first:
        name = item["name"].strip()
        icon = item["image"]["full"]
        active_maps = [key for key, active in item["maps"].items() if active]
        if (not name or not re.fullmatch(r"[A-Za-z0-9_-]+\.png", icon, flags=re.I)
                or item.get("hideFromAll") or not (active_maps or item["gold"]["purchasable"])):
            continue
        series = ITEM_SERIES.get(identifier[:2]) if len(identifier) == 6 else None
        special = OTHER_MODE_ITEMS.get(identifier)
        modes = [
            (mode, label) for key, (mode, label) in ITEM_MODES.items()
            if key in active_maps and not special and (series is None or mode == series[0])
        ]
        if modes:
            map_names = [label for _, label in modes]
        elif series or special:
            map_names = [special or series[1]]
        else:
            map_names = [maps.get(key, {}).get("MapName") or f"地图 {key}" for key in active_maps]
        rank, backup = metadata.get(identifier, (None, ""))
        tier = item_tier(item, rank)
        yield entry(
            f"item-{identifier}", "item", "装备", name,
            [image("装备图标", f"{base}/img/item/{icon}", backup)],
            context=" · ".join([f"#{identifier}", *map_names]),
            aliases=[identifier], description=plain(item.get("plaintext")),
            modes=[mode for mode, _ in modes],
            classes=item_classes(item["tags"]),
            tiers=[tier] if tier else [],
        )


def league():
    version = fetch_json(f"{DDRAGON}/api/versions.json")[0]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Unexpected Data Dragon version")
    base = f"{DDRAGON}/cdn/{version}"
    with ThreadPoolExecutor(max_workers=6) as pool:
        runes = pool.submit(fetch_json, f"{base}/data/zh_CN/runesReforged.json")
        spells = pool.submit(fetch_json, f"{base}/data/zh_CN/summoner.json")
        shards = pool.submit(fetch_json, f"{COMMUNITY_PERKS}/zh_cn/v1/perks.json")
        items = pool.submit(fetch_json, f"{base}/data/zh_CN/item.json")
        maps = pool.submit(fetch_json, f"{base}/data/zh_CN/map.json")
        item_metadata = pool.submit(load_item_metadata, version)
        rune_styles = runes.result()
        summoner_spells = spells.result()["data"]
        perks = shards.result()
        item_data = items.result()["data"]
        map_data = maps.result()["data"]
        metadata = item_metadata.result()
    if len(item_data.keys() & metadata.keys()) < len(item_data) * 0.9:
        raise ValueError("The item tiers do not match the Data Dragon patch")
    result = list(rift_entries())
    if len(rune_styles) != 5:
        raise ValueError("Expected all five rune styles")
    for style in rune_styles:
        result.append(entry(f"rune-{style['id']}", "rune", "符文", style["name"],
                            [image("符文系图标", f"{DDRAGON}/cdn/img/{style['icon']}")],
                            context="符文系", aliases=[style["key"]]))
        for slot in style["slots"]:
            for rune in slot["runes"]:
                result.append(entry(f"rune-{rune['id']}", "rune", "符文", rune["name"],
                                    [image("符文图标", f"{DDRAGON}/cdn/img/{rune['icon']}")],
                                    context=style["name"], aliases=[rune["key"], style["name"]],
                                    description=plain(rune["longDesc"])))
    stat_shards = {5001, 5005, 5007, 5008, 5010, 5011, 5013}
    if {perk["id"] for perk in perks} & stat_shards != stat_shards:
        raise ValueError("Missing stat shard data")
    for perk in perks:
        if perk["id"] not in stat_shards:
            continue
        filename = perk["iconPath"].rsplit("/", 1)[-1].lower()
        result.append(entry(
            f"rune-{perk['id']}", "rune", "符文", perk["name"],
            [image("属性碎片图标", f"{COMMUNITY_PERKS}/default/v1/perk-images/statmods/{filename}")],
            context="属性碎片", aliases=["小符文", "属性碎片"], description=plain(perk.get("shortDesc")),
        ))
    spell_modes = {"CLASSIC", "ARAM"}
    for spell in summoner_spells.values():
        if not spell_modes.intersection(spell["modes"]):
            continue
        result.append(entry(f"summoner-{spell['id']}", "summoner", "召唤师技能", spell["name"],
                            [image("技能图标", f"{base}/img/spell/{spell['image']['full']}")],
                            context="召唤师峡谷" if "CLASSIC" in spell["modes"] else "极地大乱斗",
                            aliases=[spell["id"].removeprefix("Summoner")], description=plain(spell["description"])))
    result.extend(league_skills())
    result.extend(league_items(base, item_data, map_data, metadata))
    return {"version": version, "entries": result}


def valorant():
    with ThreadPoolExecutor(max_workers=2) as pool:
        chinese = pool.submit(fetch_json, f"{MAPS}?language=zh-CN")
        english = pool.submit(fetch_json, f"{MAPS}?language=en-US")
        maps = chinese.result()["data"]
        names = {row["uuid"]: row["displayName"] for row in english.result()["data"]}
    result = []
    for row in maps:
        code = row["mapUrl"].rsplit("/", 1)[-1]
        name = row["displayName"]
        context = {"Range": "靶场", "RangeV2": "靶场新版", "NPEV2": "基础训练"}.get(code)
        aliases = [names.get(row["uuid"], ""), code]
        if row["displayIcon"]:
            aliases.extend(["雷达地图", "雷达图", "小地图", "minimap"])
        result.append(entry(
            row["uuid"], "map", "地图", name,
            [image("地图原画", row["splash"], row.get("listViewIcon")),
             image("雷达地图", row["displayIcon"]), image("地图横幅", row.get("listViewIcon"))],
            context=context, aliases=[value for value in aliases if value],
            description=plain(row["narrativeDescription"] or row["tacticalDescription"]),
            callouts=list(dict.fromkeys(
                f"{callout['superRegionName']} · {callout['regionName']}" for callout in row.get("callouts") or []
                if callout.get("regionName") and callout.get("superRegionName")
            )),
        ))
    return {"entries": result}


def write_snapshot(target, data):
    payload = encode(data)
    if not target.exists() or target.read_bytes() != payload:
        pending = target.with_suffix(".tmp")
        pending.write_bytes(payload)
        pending.replace(target)


def add_to_history(game, previous, entries):
    run_id = os.getenv("GITHUB_RUN_ID")
    if not run_id or not previous:
        return
    path = ROOT / ("data" if game == "lol" else "valorant") / "sync.json"
    history = read_json(path)
    already_known = {item["id"] for item in previous["entries"]}
    additions = [
        {key: item[key] for key in ("id", "name", "category")}
        for item in entries if item["id"] not in already_known
    ]
    for record in history["entries"]:
        if record["runId"] == run_id and record["attempt"] == os.getenv("GITHUB_RUN_ATTEMPT"):
            if additions:
                record["resources"] = additions
                write_snapshot(path, history)
            return


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("game", choices=["lol", "valorant"])
    args = parser.parse_args()
    build = league if args.game == "lol" else valorant
    result = build()
    entries = result["entries"]
    if len({entry["id"] for entry in entries}) != len(entries):
        raise ValueError("Repeated resource identifier")
    target = DIRECTORY / f"{args.game}.json"
    counts = Counter(entry["type"] for entry in entries)
    if (args.game == "lol" and (counts["rune"] < 40 or counts["skill"] < 750 or counts["item"] < 500)
            or args.game == "valorant" and (counts["map"] < 15
                or sum(any(img["label"] == "雷达地图" for img in entry["images"]) for entry in entries) < 10)):
        raise ValueError(f"Incomplete resource catalogue: {dict(counts)}")
    previous = read_json(target) if target.exists() else None
    if previous and len(entries) * 10 < len(previous["entries"]) * 9:
        raise ValueError("Resource count dropped by more than 10%")
    add_to_history(args.game, previous, entries)
    write_snapshot(target, result)
    print(args.game, dict(counts))


if __name__ == "__main__":
    main()
