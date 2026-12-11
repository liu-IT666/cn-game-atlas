"""Match supplied CS2 assets to field values in a Game State Integration payload."""

from collections import defaultdict
import math
from pathlib import Path
import re

FIELDS = {
    "weapons": ["player.weapons.*.name", "allplayers.*.weapons.*.name"],
    "maps": ["map.name"],
    "teams": ["player.team", "allplayers.*.team"],
    "flags": ["map.team_ct.flag", "map.team_t.flag"],
    "state": ["player.state.*", "allplayers.*.state.*", "round.bomb"],
}
MAP_ID = re.compile(r"(?:ar|cs|de)_[a-z0-9_]+|rush_001")
MAP_VARIANT = re.compile(r"_(?:v\d+|s\d+|\d+v\d+)$")
HUD = {
    "health_cross.svg": ("health", "icon"),
    "armor.svg": ("armor", "icon"),
    "armor_helmet.svg": ("helmet", "icon"),
    "chevron_money.svg": ("money", "icon"),
}
TEAMS = {
    ("10", "avatar-ct.png"): ("CT", "avatar"),
    ("10", "avatar-terrorist.png"): ("T", "avatar"),
    ("02", "ct_gloves.png"): ("CT", "gloves"),
    ("02", "t_gloves.png"): ("T", "gloves"),
}


def map_id(key):
    return bool(MAP_ID.fullmatch(key) and not MAP_VARIANT.search(key))


def screenshot_map(stem):
    return stem if stem == "rush_001" else re.sub(r"_\d+$", "", stem)


def bindings(entry, weapons, maps):
    matches = set()
    for source in entry["paths"]:
        folder, relative = source.split("/", 1)
        category, name = folder[:2], Path(relative)
        stem = name.stem.lower()
        weapon = "weapon_" + stem
        if category == "01" and stem == "p2000":
            matches.add(("weapons", "weapon_hkp2000", "icon"))
        if category == "01" and weapon in weapons:
            matches.add(("weapons", weapon, "icon"))
        if category == "01" and stem == "knife_bowie":
            matches.add(("weapons", "weapon_knife_survival_bowie", "icon"))
        if category == "02" and stem in weapons:
            matches.add(("weapons", stem, "defaultImage"))
        if category == "01" and stem == "planted_c4":
            matches.add(("state", "round.bomb=planted", "icon"))
        if category == "03" and relative in HUD:
            field, role = HUD[relative]
            matches.add(("state", f"state.{field}", role))
        if category == "04":
            radar = re.fullmatch(r"(.+?)(?:_(lower))?_radar", stem)
            if radar and radar[1] in maps:
                matches.add(("maps", radar[1], "radarLower" if radar[2] else "radar"))
            if name.suffix == ".txt" and stem in maps:
                matches.add(("maps", stem, "coordinates"))
        if category == "05" and stem.startswith("map_icon_") and stem[9:] in maps:
            matches.add(("maps", stem[9:], "emblem"))
        if category == "06":
            key = screenshot_map(stem)
            if key in maps:
                matches.add(("maps", key, "cover" if key == stem else "screenshots"))
        if (category, name.name) in TEAMS:
            side, role = TEAMS[category, name.name]
            matches.add(("teams", side, role))
        if category == "07" and re.fullmatch(r"[a-z]{2}", stem):
            matches.add(("flags", stem.upper(), "icon"))
    return sorted(matches)


def radar_transform(source):
    text = source.read_text(encoding="utf-8-sig", errors="replace")

    def numeric(block, key):
        match = re.search(rf'"{key}"\s*"([^"]+)"', block)
        if match:
            try:
                number = float(match[1])
                if math.isfinite(number):
                    return number
            except ValueError:
                pass
        return None

    values = {target: numeric(text, key) for key, target in
              [("pos_x", "posX"), ("pos_y", "posY"), ("scale", "scale")]}
    if any(value is None for value in values.values()) or values["scale"] <= 0:
        return None
    sections = re.search(r'"verticalsections"\s*\{((?:[^{}]|\{[^{}]*\})*)\}', text, re.I)
    if sections:
        levels = {}
        for level, body in re.findall(r'"([^"]+)"[^\n{}]*\s*\{([^{}]*)\}', sections[1]):
            minimum = numeric(body, "AltitudeMin")
            maximum = numeric(body, "AltitudeMax")
            if minimum is not None and maximum is not None and minimum < maximum:
                levels[level] = {"minZ": minimum, "maxZ": maximum}
        if levels:
            values["levels"] = levels
    return values


def build_gsi(entries, source, stamp):
    files = [Path(path) for entry in entries for path in entry["paths"]]
    weapons = {
        file.stem for file in files
        if file.parts[0].startswith("02_") and file.stem.startswith("weapon_")
    }
    maps = {
        screenshot_map(re.sub(r"(?:_lower)?_radar$", "", file.stem.removeprefix("map_icon_")))
        for file in files if file.parts[0][:2] in {"04", "05", "06"}
    }
    maps = {key for key in maps if map_id(key)}
    index = {group: {} for group in FIELDS}
    assets = {}
    transforms = {}
    reserved = set()
    for entry in entries:
        links = bindings(entry, weapons, maps)
        filename = entry["sourceFile"]["name"]
        extension = Path(filename).suffix.lower()
        if links:
            group, key, role = links[0]
            suffix = Path(filename).stem if role == "screenshots" else role
            stem = f"{group}/{key}/{suffix}"
        else:
            stem = "original/" + entry["paths"][0].rsplit(".", 1)[0]
        path = stem + extension
        if path.casefold() in reserved:
            path = f'{stem}-{entry["id"][4:14]}{extension}'
        reserved.add(path.casefold())
        entry["archivePath"] = path
        if links:
            entry["gsi"] = list(dict.fromkeys(key for _, key, _ in links))
            entry["aliases"] = list(dict.fromkeys([*entry["aliases"], *entry["gsi"]]))
        assets[path] = {"sourceNames": entry["paths"], "url": entry["sourceFile"]["url"]}
        for group, key, role in links:
            index[group].setdefault(key, defaultdict(list))[role].append(path)
            if group == "maps" and role == "coordinates":
                for original in entry["paths"]:
                    if Path(original).stem == key and original.startswith("04_"):
                        transform = radar_transform(source / original)
                        if transform:
                            transforms[key] = transform
                        break

    return {
        "schemaVersion": 1,
        "updatedAt": stamp,
        "fields": FIELDS,
        "notes": {
            "weapons": "按 weapons.*.name 原值匹配；槽位名 weapon_0 等会变化。defaultImage 是默认外观。",
            "maps": "按 map.name 原值匹配；有同名校准参数与雷达图时可使用 radarTransforms。",
            "teams": "CT 和 T 表示阵营。真实战队 Logo 需用自定义战队标识绑定。",
            "flags": "赛事推送提供 flag 时，按两字母大写值匹配。",
            "state": "state.* 用对应字段驱动 HUD 展示；round.bomb=planted 表示字段值为 planted。",
            "manual": "自定义战队 Logo、段位图标、击杀方式装饰和通用 UI 保留原始文件名，需要按业务规则绑定。",
            "radar": "原图像素坐标 x=(worldX-posX)/scale，y=(posY-worldY)/scale；分层区间可用 worldZ 选择。",
        },
        **index,
        "radarTransforms": {key: value for key, value in transforms.items()
                            if index["maps"][key].get("radar")},
        "assets": assets,
    }
