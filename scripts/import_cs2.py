"""Build the local CS2 HUD catalogue from a supplied asset directory."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
from urllib.parse import quote
from xml.etree import ElementTree

from cs2_gsi import build_gsi


ROOT = Path(__file__).resolve().parents[1]
IMAGE_TYPES = {".png", ".svg"}
FILE_TYPES = IMAGE_TYPES | {".ttf", ".txt", ".conf", ".uifont"}
MAP_NAMES = {
    "ar_baggage": "行李仓库 Baggage", "ar_pool_day": "泳池派对 Pool Day", "ar_shoots": "山林小寨 Shoots",
    "cs_italy": "意大利小镇 Italy", "cs_office": "办公室 Office", "de_ancient": "远古遗迹 Ancient",
    "de_anubis": "阿努比斯 Anubis", "de_cache": "死城之谜 Cache", "de_dust2": "炙热沙城2 Dust II Dust2",
    "de_inferno": "炼狱小镇 Inferno", "de_mirage": "荒漠迷城 Mirage", "de_nuke": "核子危机 Nuke",
    "de_overpass": "死亡游乐园 Overpass", "de_train": "列车停放站 Train", "de_vertigo": "殒命大厦 Vertigo",
}
SVG = "{http://www.w3.org/2000/svg}"
ACTIVE_SVG = {"script", "foreignobject", "iframe", "object", "embed", "set", "animate", "animatemotion",
              "animatecolor", "animatetransform"}
THUMBNAIL_THRESHOLD = 500_000
THUMBNAIL_WIDTH = 420


def svg_metadata(data):
    if re.search(rb"<\?xml-stylesheet", data, flags=re.I):
        raise ValueError("活动 SVG 样式声明")
    declarations = re.findall(rb"<!ENTITY\b[^>]*>", data, flags=re.I)
    for declaration in declarations:
        if not re.fullmatch(rb'<!ENTITY\s+ns_[a-z_]+\s+"http://ns\.adobe\.com/[A-Za-z0-9./]+"\s*>',
                            declaration):
            raise ValueError("SVG 含未识别的实体声明")
    root = ElementTree.fromstring(data)
    if root.tag not in {SVG + "svg", "svg"}:
        raise ValueError("SVG 根元素不正确")
    for element in root.iter():
        if element.tag.rsplit("}", 1)[-1].lower() in ACTIVE_SVG:
            raise ValueError("活动 SVG 内容")
        for key, value in element.attrib.items():
            attribute = key.rsplit("}", 1)[-1].lower()
            if attribute.startswith("on"):
                raise ValueError("SVG 含事件处理器")
            if attribute in {"href", "src"} and not (
                value.startswith("#") or re.match(r"data:image/(?:png|jpeg|webp);base64,", value, re.I)
            ):
                raise ValueError("SVG 引用外部资源")
            if any(not target.strip(" '\"").startswith("#")
                   for target in re.findall(r"url\(([^)]+)\)", value, re.I)):
                raise ValueError("SVG 引用外部样式")
        if element.tag == SVG + "style":
            style = element.text or ""
            if "@import" in style.lower() or any(not target.strip(" '\"").startswith("#")
                    for target in re.findall(r"url\(([^)]+)\)", style, re.I)):
                raise ValueError("SVG 样式引用外部资源")
    parts = (root.get("viewBox") or "").split()
    if len(parts) == 4:
        try:
            return [round(float(parts[2])), round(float(parts[3]))]
        except ValueError:
            pass
    return None


def verify_source(data, suffix):
    if suffix == ".png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or data[12:16] != b"IHDR" or len(data) < 24:
            raise ValueError("PNG 文件头不完整")
        return list(struct.unpack(">II", data[16:24]))
    if suffix == ".svg":
        return svg_metadata(data)
    if suffix == ".ttf" and data[:4] not in {b"\x00\x01\x00\x00", b"true", b"OTTO"}:
        raise ValueError("字体文件头不正确")
    return None


def stable_asset(output, relative, data):
    path = output / relative
    if path.exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def preview_url(relative):
    return "../cs2-local/" + quote(relative.as_posix())


def make_thumbnail(task):
    original, preview = task
    if preview.exists():
        return
    preview.parent.mkdir(parents=True, exist_ok=True)
    new_file = preview.with_suffix(".tmp.jpg")
    subprocess.run([
        "/usr/bin/sips", "-Z", str(THUMBNAIL_WIDTH), "-s", "format", "jpeg",
        "-s", "formatOptions", "82", str(original), "--out", str(new_file),
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=20)
    new_file.replace(preview)


def aliases_for(name):
    clean = name.casefold()
    return [part for key, label in MAP_NAMES.items()
            if clean == key or clean.startswith(key + "_") or clean.startswith("map_icon_" + key)
            for part in (label, key)]


def write_json(path, value):
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    pending.replace(path)


def refresh(source, output):
    catalogue_path = output / "catalog.json"
    previous = json.loads(catalogue_path.read_bytes()) if catalogue_path.exists() else {}
    prior_files = {path: entry["id"] for entry in previous.get("entries", []) for path in entry["paths"]}
    data = {}
    categories = {}
    excluded = []
    thumbnails = []
    for folder in sorted(source.iterdir()):
        group = re.fullmatch(r"(\d{2})_(.+)", folder.name)
        if not group or not folder.is_dir() or folder.is_symlink():
            continue
        category_id, label = group.groups()
        category = f"cs2-{category_id}"
        categories[category] = label.replace("_", " · ")
        for filename in sorted(folder.rglob("*")):
            suffix = filename.suffix.lower()
            if not filename.is_file() or filename.is_symlink() or suffix not in FILE_TYPES:
                continue
            relative = filename.relative_to(source).as_posix()
            content = filename.read_bytes()
            try:
                dimensions = verify_source(content, suffix)
            except (ValueError, OverflowError, ElementTree.ParseError) as error:
                excluded.append({"path": relative, "reason": str(error)})
                continue
            digest = sha256(content).hexdigest()
            identifier = f"cs2-{digest}"
            if identifier in data:
                entry = data[identifier]
                entry["paths"].append(relative)
                entry["aliases"] = list(dict.fromkeys([*entry["aliases"], filename.stem, *aliases_for(filename.stem)]))
                if category not in entry["types"]:
                    entry["types"].append(category)
                continue

            target = Path("assets") / digest[:2] / (digest + suffix)
            stable_asset(output, target, content)
            url = preview_url(target)
            entry = {
                "id": identifier, "name": filename.stem, "aliases": aliases_for(filename.stem),
                "type": category, "types": [category], "category": categories[category],
                "context": suffix[1:].upper(), "paths": [relative], "bytes": len(content),
                "sourceFile": {"name": filename.name, "url": url, "extension": suffix[1:]}, "images": [],
            }
            if suffix in IMAGE_TYPES:
                entry["images"] = [{"label": "原图", "urls": [url]}]
            if dimensions:
                entry["dimensions"] = dimensions
            if (suffix == ".png" and dimensions and max(dimensions) > 600
                    and len(content) > THUMBNAIL_THRESHOLD and shutil.which("sips")):
                preview = Path("thumbs") / digest[:2] / (digest + ".jpg")
                entry["thumbnail"] = preview_url(preview)
                thumbnails.append((output / target, output / preview))
            data[identifier] = entry

    if not data:
        raise ValueError("没有找到可导入的分类素材")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(make_thumbnail, thumbnails))
    entries = list(data.values())
    current = {path: entry["id"] for entry in entries for path in entry["paths"]}
    changes = {
        "added": len(current.keys() - prior_files.keys()),
        "updated": sum(current[k] != prior_files[k] for k in current.keys() & prior_files.keys()),
        "removed": len(prior_files.keys() - current.keys()),
    }
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    if not any(changes.values()):
        stamp = previous.get("updatedAt", stamp)
    counts = Counter(entry["context"] for entry in entries)
    result = {
        "entries": entries, "categories": categories, "updatedAt": stamp,
        "summary": {"files": len(current), "uniqueFiles": len(entries), "duplicates": len(current) - len(entries),
                    "formats": dict(counts), "thumbnails": len(thumbnails)},
        "changes": changes, "excluded": excluded,
    }
    gsi = build_gsi(entries, source, stamp)
    write_json(output / "gsi.json", gsi)
    write_json(catalogue_path, result)
    return result["summary"], changes, len(excluded)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "cs2-local")
    args = parser.parse_args()
    source, output = args.source.resolve(strict=True), args.output.resolve()
    if not source.is_dir() or output.is_relative_to(source) or source.is_relative_to(output):
        parser.error("输出目录须与原始素材目录分开")
    summary, changes, excluded = refresh(source, output)
    print(json.dumps({"summary": summary, "changes": changes, "excluded": excluded}, ensure_ascii=False))


if __name__ == "__main__":
    main()
