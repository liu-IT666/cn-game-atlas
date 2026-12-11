"use strict";

const atlasExport = (() => {
  const root = new URL("./", document.currentScript.src);
  const libraryUrl = new URL("vendor/fflate-0.8.3.mjs", root).href;
  const extensions = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg",
  };
  let exporting = false;
  let lastDownload;

  function safeName(value) {
    return String(value || "未命名").replace(/[\\/:*?"<>|\u0000-\u001f]/gu, "_")
      .trim().replace(/^\.+|[. ]+$/gu, "").slice(0, 120) || "未命名";
  }

  function asset(parts, urls = []) {
    return { path: parts.map(safeName).join("/"), urls: [...new Set(urls.filter(Boolean))] };
  }

  function leagueFolder(hero) {
    return `英雄 ${hero.heroId} ${hero.name}`;
  }

  function leagueSkin(hero, skin) {
    const {splash, loading, centered, icon} = skin.images;
    const folder = [leagueFolder(hero), "皮肤", `${skin.skinId} ${skin.isDefault ? "默认外观" : skin.name}`];
    return [
      asset([...folder, "原画"], splash || centered ? [splash, centered] : [loading, icon]),
      ...(loading ? [asset([...folder, "载入图"], [loading])] : []),
      ...(skin.chromas || []).map((chroma) => asset(
        [...folder, "炫彩", `${chroma.skinId} ${chroma.name}`], [chroma.imageUrl, chroma.originalImageUrl]
      )),
    ];
  }

  function leagueHero({hero, spells, skins}, allSkins = true) {
    const folder = leagueFolder(hero);
    const classic = skins.find((skin) => skin.isDefault);
    return [
      asset([folder, "英雄头像"], [hero.palmHeroHeadImg, classic?.images.icon]),
      ...spells.map((spell) => asset([folder, "技能", `${spell.spellKey} ${spell.name}`], [spell.abilityIconPath])),
      ...skins.filter((skin) => allSkins || skin.isDefault).flatMap((skin) => leagueSkin(hero, skin)),
    ];
  }

  function valorantSkinArtwork(skin) {
    const renders = skin.art.filter((url) => /\/fullrender\.png$/i.test(url));
    if (skin.cdn) {
      const [id, chroma] = skin.cdn;
      renders.unshift(`https://val-cdn.buguoguo.cn/skins/${id}/chromas/${chroma}/fullrender.png`);
    }
    return renders.length ? renders : skin.art;
  }

  function valorantFolder(entry, kind) {
    return `${kind === "agent" ? "特工" : "枪械"} ${entry.id} ${entry.name}`;
  }

  function valorantSkin(weapon, skin) {
    return asset([valorantFolder(weapon, "weapon"), "皮肤", `${skin.name} ${skin.id}`], valorantSkinArtwork(skin));
  }

  function valorantEntry(entry, kind, allSkins = true) {
    const folder = valorantFolder(entry, kind);
    if (kind === "agent") {
      const portraits = entry.art.filter((url) => !url.includes("/portrait/"));
      return [
        asset([folder, "特工立绘"], portraits.length ? portraits : entry.art),
        ...entry.skills.map((skill, index) => asset(
          [folder, "技能", `${index + 1} ${skill.key || ""} ${skill.name}`], skill.icons
        )),
      ];
    }
    return [
      asset([folder, "枪械图"], entry.art),
      ...(allSkins ? entry.skins.map((skin) => valorantSkin(entry, skin)) : []),
    ];
  }

  async function readWithTimeout(url, read, options, timeoutMs = 12_000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await read(response);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function inParallel(items, action) {
    const results = [];
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const index = next++;
        results[index] = await action(items[index]);
      }
    }
    await Promise.all(Array.from({length: Math.min(6, items.length)}, worker));
    return results;
  }

  async function readCatalogue(path) {
    return readWithTimeout(new URL(path, root), (response) => response.json(), { cache: "no-cache" });
  }

  async function leagueBatch(entry) {
    const heroes = new Map((entry.heroes || []).map((hero) => [hero.heroId, hero]));
    const skins = entry.skins || [];
    const ids = [...new Set([...heroes.keys(), ...skins.map((skin) => skin.heroId)])];
    const groups = await inParallel(ids, async (id) => {
      const addedHero = heroes.get(id);
      const addedSkins = skins.filter((skin) => skin.heroId === id);
      const payload = await readCatalogue(`data/heroes/${encodeURIComponent(id)}.json`).catch(() => null);
      if (!payload) {
        return [...(addedHero ? [addedHero] : []), ...addedSkins].map((item) => asset(["资料不可用", item.name]));
      }
      return [
        ...(addedHero ? leagueHero(payload, false) : []),
        ...addedSkins.flatMap((meta) => {
          const skin = payload.skins.find((item) => item.skinId === meta.skinId);
          return skin ? leagueSkin(payload.hero, skin) : [asset(["资料不可用", meta.name])];
        }),
      ];
    });
    return groups.flat();
  }

  async function valorantBatch(entry) {
    const {agents, weapons} = await readCatalogue("valorant/data.json");
    const itemsByKind = { agents, weapons };
    const skins = new Map(weapons.flatMap((weapon) => weapon.skins.map((skin) => [skin.id, {weapon, skin}])));
    const missing = (meta) => asset(["资料不可用", meta.name]);
    return [
      ...[["agents", "agent"], ["weapons", "weapon"]].flatMap(([key, kind]) =>
        (entry[key] || []).flatMap((meta) => {
          const item = itemsByKind[key].find((item) => item.id === meta.id);
          return item ? valorantEntry(item, kind, false) : [missing(meta)];
        })),
      ...(entry.skins || []).map((meta) => {
        const item = skins.get(meta.id);
        return item ? valorantSkin(item.weapon, item.skin) : missing(meta);
      }),
    ];
  }

  function resourceFiles(game, entries, radarOnly = false) {
    return entries.flatMap((entry) => entry.images
      .filter((image) => !radarOnly || image.label === "雷达地图")
      .map((image) => asset([game, entry.category, `${entry.name} ${entry.id}`, image.label],
        image.label === "地图原画" ? image.urls.slice(0, 1) : image.urls)));
  }

  async function resourceBatch(gameKey, items) {
    if (!items.length) return [];
    const name = gameKey === "lol" ? "英雄联盟" : "无畏契约";
    const catalogue = await readCatalogue(`resources/${gameKey}.json`).catch(() => null);
    const available = new Map((catalogue?.entries || []).map((entry) => [entry.id, entry]));
    return items.flatMap((item) => {
      const entry = available.get(item.id);
      return entry ? resourceFiles(name, [entry]) : [asset(["资料不可用", item.name])];
    });
  }

  async function syncBatch(gameKey, entry) {
    const classic = [entry.heroes, entry.agents, entry.weapons, entry.skins].some((items) => items?.length);
    const buildClassic = gameKey === "lol" ? leagueBatch : valorantBatch;
    const [items, resources] = await Promise.all([
      classic ? buildClassic(entry) : [],
      resourceBatch(gameKey, entry.resources || []),
    ]);
    return [...items, ...resources];
  }

  async function downloadAsset(file) {
    const {original} = file;
    // CS2 originals have content-addressed URLs and include multi-megabyte map images.
    const options = { credentials: "omit", cache: original ? "force-cache" : "reload" };
    const timeoutMs = original ? 180_000 : 60_000;
    for (const url of file.urls) {
      try {
        return await readWithTimeout(url, async (response) => {
          const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
          if (original ? type === "text/html" : !Object.hasOwn(extensions, type)) {
            throw new Error("Unexpected asset format");
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (!bytes.length) throw new Error("Empty asset");
          return { bytes, name: original ? file.path : `${file.path}.${extensions[type]}` };
        // Some image CDNs only send CORS headers when an Origin is present.
        }, options, timeoutMs);
      } catch {
        // The next source may contain a usable copy of the image.
      }
    }
    return null;
  }

  async function createArchive(plan, showStatus, { metadata, noun }) {
    const { Zip, ZipPassThrough } = await import(libraryUrl);
    const chunks = [];
    const failed = [];
    const included = new Set();
    let completed = 0;
    const archive = new Zip((error, chunk) => {
      if (error) throw error;
      chunks.push(chunk);
    });

    function add(name, bytes) {
      const entry = new ZipPassThrough(name);
      archive.add(entry);
      entry.push(bytes, true);
    }

    showStatus(`正在下载${noun} 0/${plan.length}…`);
    await inParallel(plan, async (file) => {
      const loaded = await downloadAsset(file);
      if (loaded) {
        add(loaded.name, loaded.bytes);
        included.add(loaded.name);
      } else failed.push(file.path);
      completed++;
      if (completed % 5 === 0 || completed === plan.length) {
        showStatus(`正在下载${noun} ${completed}/${plan.length}…`);
      }
    });

    const count = plan.length - failed.length;
    if (!count) return { count };
    if (failed.length) {
      const report = `以下素材未能从现有图源下载，可稍后重新导出。\r\n\r\n${failed.sort().join("\r\n")}\r\n`;
      add("未能下载.txt", new TextEncoder().encode(report));
    }
    if (metadata) {
      const manifest = JSON.stringify(metadata(included), null, 2) + "\n";
      add("gsi-map.json", new TextEncoder().encode(manifest));
    }
    archive.end();
    return { blob: new Blob(chunks, { type: "application/zip" }), count, failed: failed.length };
  }

  function saveArchive(blob, name, link) {
    if (lastDownload) {
      URL.revokeObjectURL(lastDownload.href);
      lastDownload.hidden = true;
    }
    link.href = URL.createObjectURL(blob);
    link.download = `${safeName(name)}.zip`;
    link.hidden = false;
    lastDownload = link;
    link.click();
  }

  function control(name, getPlan, label = "导出 ZIP") {
    const box = document.createElement("div");
    box.className = "asset-export";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", `${label} · ${name}`);
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    const download = document.createElement("a");
    download.textContent = "重新下载 ZIP";
    download.hidden = true;
    const showStatus = (message) => { status.textContent = message; };
    box.append(button, status, download);

    button.addEventListener("click", async () => {
      if (exporting) {
        showStatus("已有导出在进行，请稍后再试。");
        return;
      }
      exporting = button.disabled = true;
      showStatus("正在整理素材…");
      try {
        const selection = await getPlan();
        const {files, metadata, noun = "图片", unit = "张"} = Array.isArray(selection)
          ? {files: selection} : selection;
        const plan = [...new Map(files.map((file) => [file.path, file])).values()];
        if (!plan.length) {
          showStatus(`本次没有可导出的${noun}。`);
          return;
        }
        const { blob, count, failed } = await createArchive(plan, showStatus, { metadata, noun });
        if (!count) {
          showStatus(`没有${noun}下载成功，请稍后重试。`);
          return;
        }
        saveArchive(blob, name, download);
        showStatus(failed
          ? `ZIP 已生成，含 ${count} ${unit}${noun}。${failed} ${unit}未能下载，详见包内清单。`
          : `ZIP 已生成，含 ${count} ${unit}${noun}。`);
      } catch {
        showStatus("暂时无法生成 ZIP，请稍后重试。");
      } finally {
        exporting = button.disabled = false;
      }
    });
    return box;
  }

  return { control, leagueHero, valorantEntry, valorantSkinArtwork, resourceFiles, syncBatch };
})();
