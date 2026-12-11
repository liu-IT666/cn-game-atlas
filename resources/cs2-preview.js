"use strict";

const atlasGsiPreview = (() => {
  const labels = { weapons: "武器", maps: "地图", teams: "阵营" };
  const roleLabels = {
    icon: "图标", defaultImage: "默认外观", radar: "雷达图", radarLower: "下层雷达",
    coordinates: "坐标参数", emblem: "地图徽标", cover: "地图封面", screenshots: "场景截图",
    gloves: "手套", avatar: "阵营头像",
  };

  const example = {
    provider: { appid: 730 },
    map: { name: "de_nuke" },
    player: { team: "CT", weapons: { weapon_0: { name: "weapon_ak47" } } },
    allplayers: { "76561198000000000": { team: "T", weapons: { weapon_0: { name: "weapon_awp" } } } },
  };

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function values(value) {
    return isRecord(value) ? Object.values(value) : [];
  }

  function payloadKeys(payload) {
    const groups = { weapons: new Map(), maps: new Map(), teams: new Map() };

    function add(group, raw, field) {
      if (typeof raw !== "string" || !raw.trim()) return;
      const key = group === "teams" ? raw.trim().toUpperCase() : raw.trim().toLowerCase();
      const sources = groups[group].get(key) || new Set();
      sources.add(field);
      groups[group].set(key, sources);
    }

    function readPlayer(player, field) {
      add("teams", player?.team, `${field}.team`);
      for (const weapon of values(player?.weapons)) {
        add("weapons", weapon?.name, `${field}.weapons.*.name`);
      }
    }

    readPlayer(payload.player, "player");
    for (const player of values(payload.allplayers)) readPlayer(player, "allplayers.*");
    add("maps", payload.map?.name, "map.name");
    if (isRecord(payload.map?.team_ct)) add("teams", "CT", "map.team_ct");
    if (isRecord(payload.map?.team_t)) add("teams", "T", "map.team_t");
    return groups;
  }

  function matchesFor(mapping, group, key) {
    const index = mapping[group];
    if (!Object.hasOwn(index, key)) return [];
    return Object.entries(index[key]).flatMap(([role, paths]) =>
      paths.filter((path) => Object.hasOwn(mapping.assets, path)).map((path) => ({ role, path }))
    );
  }

  return function init({ node, imageFrame, stopImages, loadMapping, exportFiles, thumbnailFor }) {
    const panel = document.getElementById("gsi-preview");
    const form = document.getElementById("gsi-form");
    const input = document.getElementById("gsi-input");
    const status = document.getElementById("gsi-status");
    const toolbar = document.getElementById("gsi-export");
    const results = document.getElementById("gsi-results");
    let revision = 0;

    function openAnchor() {
      if (location.hash === "#gsi-preview") panel.open = true;
    }

    function reset() {
      revision++;
      input.removeAttribute("aria-invalid");
      stopImages(results);
      results.replaceChildren();
      toolbar.replaceChildren();
      status.textContent = "";
    }

    function card({ role, path }, asset) {
      const name = asset.sourceNames[0].split("/").at(-1);
      const link = node("a", "gsi-file");
      link.href = asset.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      if (/\.(?:png|svg)$/i.test(path)) {
        const thumb = thumbnailFor(path);
        link.append(imageFrame(thumb ? [thumb, asset.url] : [asset.url]));
      } else {
        link.append(node("span", "resource-art", path.split(".").at(-1).toUpperCase()));
      }
      link.append(node("strong", null, roleLabels[role] || role), node("small", null, name));
      const item = node("li");
      item.append(link);
      return item;
    }

    function showMatches(mapping, groups) {
      const selected = { weapons: new Set(), maps: new Set(), teams: new Set() };
      const paths = new Set();
      let matched = 0;
      let missed = 0;
      const fragment = document.createDocumentFragment();
      for (const [group, label] of Object.entries(labels)) {
        const section = node("section", "gsi-group");
        section.append(node("h3", null, label));
        if (!groups[group].size) section.append(node("p", "resource-meta", "推送中未提供"));
        for (const [key, fields] of groups[group]) {
          const files = matchesFor(mapping, group, key);
          const row = node("div", "gsi-match");
          row.append(node("h4", null, key), node("p", "gsi-field", [...fields].join(" · ")));
          if (files.length) {
            matched++;
            selected[group].add(key);
            const list = node("ul", "gsi-files");
            for (const file of files) {
              paths.add(file.path);
              list.append(card(file, mapping.assets[file.path]));
            }
            row.append(list);
          } else {
            missed++;
            row.append(node("p", "gsi-missing", "素材库未收录"));
          }
          section.append(row);
        }
        fragment.append(section);
      }
      results.append(fragment);
      status.textContent = `已匹配 ${matched} 项，共 ${paths.size} 个文件${missed ? `，${missed} 项未收录` : ""}。`;
      if (paths.size) toolbar.append(atlasExport.control(
        "CS2 GSI 匹配素材", () => exportFiles(mapping, paths, selected), "导出匹配 ZIP"
      ));
    }

    panel.hidden = false;
    openAnchor();
    window.addEventListener("hashchange", openAnchor);
    input.addEventListener("input", reset);
    document.getElementById("gsi-example").addEventListener("click", () => {
      input.value = JSON.stringify(example, null, 2);
      form.requestSubmit();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      reset();
      const current = revision;
      let payload;
      try {
        payload = JSON.parse(input.value.trim());
        if (!isRecord(payload)) throw new Error("Expected an object");
      } catch {
        input.setAttribute("aria-invalid", "true");
        status.textContent = "请输入完整的 JSON 对象。";
        return;
      }
      const groups = payloadKeys(payload);
      if (!Object.values(groups).some((keys) => keys.size)) {
        status.textContent = "这段推送没有武器、地图或阵营字段。";
        return;
      }
      status.textContent = "正在读取素材映射…";
      try {
        const mapping = await loadMapping();
        if (current === revision) showMatches(mapping, groups);
      } catch {
        if (current === revision) status.textContent = "暂时无法读取素材映射，请重新匹配。";
      }
    });
  };
})();
