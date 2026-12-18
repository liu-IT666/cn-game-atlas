"use strict";

(() => {
  const games = {
    lol: {
      name: "英雄联盟", placeholder: "搜索装备、符文、技能等",
      filters: { monster: "野怪", building: "建筑物", rune: "符文", item: "装备", skill: "英雄技能", summoner: "召唤师技能", rift: "峡谷图标" },
      sources: [
        ["腾讯国服英雄数据", "https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js"],
        ["Riot Data Dragon", "https://support-developer.riotgames.com/hc/en-us/articles/22698698001939-League-of-Legends"],
        ["CommunityDragon", "https://communitydragon.org/docs/assets"],
      ],
    },
    valorant: {
      name: "无畏契约", placeholder: "搜索地图名或英文名",
      filters: { map: "地图", radar: "雷达地图" },
      sources: [["Valorant-API 简体中文数据", "https://valorant-api.com/"]],
    },
    cs2: {
      name: "CS2 HUD", placeholder: "搜索素材或 GSI 键",
      filters: {}, sources: [],
    },
  };
  const params = new URLSearchParams(location.search);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  const cs2Catalogue = local ? "../cs2-local/catalog.json" : "./cs2.json";
  const cs2Mapping = local ? "../cs2-local/gsi.json" : "./cs2-gsi.json";
  const requestedGame = params.get("game");
  const gameKey = Object.hasOwn(games, requestedGame) ? requestedGame : "lol";
  const game = games[gameKey];
  const byId = (id) => document.getElementById(id);
  const query = byId("resource-query");
  const types = byId("resource-filters");
  const itemFilters = [
    { group: byId("item-modes"), parameter: "mode", field: "modes" },
    { group: byId("item-classes"), parameter: "class", field: "classes" },
    { group: byId("item-tiers"), parameter: "tier", field: "tiers" },
  ].map((setting) => {
    const buttons = [...setting.group.querySelectorAll("button")];
    const value = params.get(setting.parameter);
    const selected = buttons.find((button) => button.dataset.value === value) || buttons[0];
    return { ...setting, buttons, selected };
  });
  const detail = byId("resource-detail");
  const status = byId("resource-status");
  const list = byId("resource-list");
  const bulk = byId("resource-bulk");
  const more = byId("resource-more");
  const selectionBar = byId("item-selection");
  const selectionCount = byId("item-selection-count");
  const selectionClear = byId("item-selection-clear");
  const pageSize = 40;
  const previewTimeout = 35_000;
  const originalImageTimeout = 60_000;
  const imageJobs = new WeakMap();
  const imageObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver((records) => {
    for (const {isIntersecting, target} of records) {
      if (!isIntersecting) continue;
      imageObserver.unobserve(target);
      imageJobs.get(target)?.start();
    }
  }, { rootMargin: "240px" }) : null;
  let limit = pageSize;
  let filter = Object.hasOwn(game.filters, params.get("type")) ? params.get("type") : "all";
  let selectedId = params.get("id");
  let entries = [];
  let matches = [];
  const checkedItemIds = new Set();
  let previewFont;
  let mappingRequest;
  const cs2Thumbnails = new Map();
  const cs2PackedImages = new Map();
  const previewPacks = new Map();
  const selectionExport = atlasExport.control(
    `${game.name} - 已选装备`, () => exportFiles(entries.filter(({id}) => checkedItemIds.has(id))), "导出已选 ZIP"
  );
  byId("item-selection-export").append(selectionExport);

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function hasRadar(entry) {
    return entry.images.some((image) => image.label === "雷达地图");
  }

  function isMapImage(entry) {
    return entry.type === "map" || entry.types?.some((type) => type === "cs2-04" || type === "cs2-06");
  }

  function picturesFor(entry) {
    return filter === "radar" ? entry.images.filter((image) => image.label === "雷达地图") : entry.images;
  }

  function archiveMapping(mapping, included, groups) {
    const {assets, radarTransforms, ...manifest} = mapping;
    manifest.assets = Object.fromEntries(Object.entries(assets)
      .filter(([path]) => included.has(path))
      .map(([path, {sourceNames}]) => [path, {sourceNames}]));
    for (const group of Object.keys(manifest.fields)) {
      manifest[group] = {};
      for (const [key, roles] of Object.entries(mapping[group])) {
        if (groups && !groups[group]?.has(key)) continue;
        const selected = Object.fromEntries(Object.entries(roles)
          .map(([role, paths]) => [role, paths.filter((path) => included.has(path))])
          .filter(([, paths]) => paths.length));
        if (Object.keys(selected).length) manifest[group][key] = selected;
      }
    }
    manifest.radarTransforms = Object.fromEntries(Object.entries(radarTransforms)
      .filter(([key]) => manifest.maps[key]?.radar || manifest.maps[key]?.radarLower));
    return manifest;
  }

  function loadCs2Mapping() {
    mappingRequest ||= fetch(cs2Mapping, { cache: "no-cache" }).then((response) => {
      if (!response.ok) throw new Error("Missing GSI mapping");
      return response.json();
    }).catch((error) => {
      mappingRequest = undefined;
      throw error;
    });
    return mappingRequest;
  }

  function cs2Export(mapping, paths, groups) {
    return {
      files: [...paths].map((path) => ({ path, original: true, urls: [mapping.assets[path].url] })),
      metadata: (included) => archiveMapping(mapping, included, groups),
      noun: "文件",
      unit: "个",
    };
  }

  async function exportFiles(rows, groups) {
    if (gameKey !== "cs2") return atlasExport.resourceFiles(game.name, rows, filter === "radar");
    const mapping = await loadCs2Mapping();
    return cs2Export(mapping, rows.map((entry) => entry.archivePath), groups);
  }

  function activeItemFilters() {
    return filter === "item" ? itemFilters.filter(({selected}) => selected.dataset.value !== "all") : [];
  }

  function updateLocation() {
    const args = new URLSearchParams({ game: gameKey });
    if (filter !== "all") args.set("type", filter);
    for (const {parameter, selected} of activeItemFilters()) {
      args.set(parameter, selected.dataset.value);
    }
    if (query.value.trim()) args.set("q", query.value.trim());
    if (selectedId) args.set("id", selectedId);
    history.replaceState(null, "", `?${args}`);
  }

  function thumbnailFor(entry) {
    const [picture] = picturesFor(entry);
    if (entry.thumbnail) return [entry.thumbnail, ...picture.urls];
    const banner = entry.type === "map" && filter !== "radar"
      ? entry.images.find(({label}) => label === "地图横幅")
      : null;
    return banner ? [...banner.urls, ...picture.urls] : picture.urls;
  }

  function loadPreviewPack(url) {
    if (!previewPacks.has(url)) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), previewTimeout);
      const request = fetch(url, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Missing previews");
          return response.json();
        })
        .catch(() => {
          previewPacks.delete(url);
          return null;
        })
        .finally(() => clearTimeout(timeout));
      previewPacks.set(url, request);
    }
    return previewPacks.get(url);
  }

  function previewPackFor(entry, picture) {
    if (gameKey === "lol" && entry.type === "summoner") return "./previews/lol-summoner.json";
    if (gameKey === "valorant" && entry.type === "map") {
      const radar = picture ? picture.label === "雷达地图" : filter === "radar";
      return radar ? "./previews/valorant-radar.json" : "./previews/valorant-map.json";
    }
    return undefined;
  }

  function stopImages(root) {
    for (const frame of root.querySelectorAll(".resource-art")) {
      imageObserver?.unobserve(frame);
      imageJobs.get(frame)?.cancel();
      imageJobs.delete(frame);
    }
  }

  function imageFrame(urls, { eager = false, previewPack, onLoad } = {}) {
    const frame = node("span", "resource-art");
    const message = node("small", null, "等待加载");
    frame.append(message);
    let sources;
    let activeImage;
    let timer;

    function cancel() {
      clearTimeout(timer);
      if (activeImage) {
        activeImage.onload = activeImage.onerror = null;
        activeImage.removeAttribute("src");
        activeImage = undefined;
      }
    }

    function next() {
      cancel();
      const {done, value: url} = sources.next();
      if (done) {
        message.textContent = "图片暂不可用";
        imageJobs.delete(frame);
        return;
      }
      message.textContent = "图片加载中…";
      const image = node("img");
      activeImage = image;
      image.alt = "";
      image.decoding = "async";
      image.fetchPriority = eager ? "auto" : "low";
      image.onload = () => {
        clearTimeout(timer);
        image.onerror = null;
        activeImage = undefined;
        imageJobs.delete(frame);
        frame.replaceChildren(image);
        onLoad?.(url);
      };
      image.onerror = next;
      const timeout = (eager || gameKey === "cs2") && !url.startsWith("data:") ? originalImageTimeout : previewTimeout;
      timer = setTimeout(next, timeout);
      image.src = url;
    }

    async function start() {
      const packed = !eager && cs2PackedImages.get(urls.at(-1));
      const preload = packed ? `./cs2-previews/${packed.name}` : previewPack;
      if (preload) {
        message.textContent = "图片加载中…";
        const previews = await loadPreviewPack(preload);
        if (!imageJobs.has(frame)) return;
        const base64 = packed ? previews?.[packed.id] : urls.map((url) => previews?.[url]).find(Boolean);
        if (typeof base64 === "string") urls = [`data:image/webp;base64,${base64}`, ...urls];
      }
      sources = new Set(urls).values();
      next();
    }

    imageJobs.set(frame, {start, cancel});
    if (eager || !imageObserver) start();
    else imageObserver.observe(frame);
    return frame;
  }

  function localFilePreview(entry) {
    const file = entry.sourceFile;
    const box = node("div", "local-file-preview");
    if (file.extension === "ttf") {
      const sample = node("p", "font-sample", "Counter-Strike 2 · 0123456789");
      const cjk = node("p", "font-sample", "反恐精英 · 素材预览");
      box.append(sample, cjk);
      const family = `CS2_${entry.id.slice(-20)}`;
      const font = new FontFace(family, `url("${file.url}")`);
      font.load().then((loaded) => {
        if (!box.isConnected) return;
        previewFont = loaded;
        document.fonts.add(loaded);
        sample.style.fontFamily = cjk.style.fontFamily = family;
      }).catch(() => { if (box.isConnected) box.append(node("p", "resource-meta", "字体预览暂不可用。")); });
    } else if (["txt", "conf"].includes(file.extension)) {
      const preview = node("pre", null, "正在读取…");
      box.append(preview);
      fetch(file.url).then((response) => {
        if (!response.ok) throw new Error("File preview failed");
        return response.text();
      }).then((text) => { preview.textContent = text; })
        .catch(() => { preview.textContent = "文本预览暂不可用。"; });
    } else {
      box.append(node("p", "resource-meta", "UIFONT 文件可下载留存。"));
    }
    return box;
  }

  function renderDetail(entry, focus = false) {
    stopImages(detail);
    if (previewFont) {
      document.fonts.delete(previewFont);
      previewFont = undefined;
    }
    if (!entry) {
      detail.hidden = true;
      detail.replaceChildren();
      return;
    }
    detail.hidden = false;
    const copy = node("div", "resource-detail-copy");
    const title = node("h2", null, entry.name);
    title.id = "resource-name";
    title.tabIndex = -1;
    copy.append(node("p", "resource-meta", [entry.category, entry.context].filter(Boolean).join(" · ")), title);
    if (entry.description) copy.append(node("p", "resource-description", entry.description));
    if (entry.heroId) {
      const link = node("a", "resource-link", "查看英雄详情 ↗");
      link.href = `../lol.html?q=${encodeURIComponent(entry.heroId)}`;
      copy.append(link);
    }
    if (entry.sourceFile) {
      const file = node("a", "resource-link", "下载原文件");
      file.href = entry.sourceFile.url;
      file.download = entry.sourceFile.name;
      const measurements = entry.dimensions ? ` · ${entry.dimensions.join(" × ")}` : "";
      const size = ` · ${(entry.bytes / 1024).toLocaleString("zh-CN", {maximumFractionDigits: 1})} KB`;
      copy.append(node("p", "resource-meta", `${entry.context}${measurements}${size}`), file);
      if (entry.gsi?.length) copy.append(node("p", "resource-meta", `GSI · ${entry.gsi.join(" / ")}`));
    }
    if (entry.sourceFile || picturesFor(entry).length) {
      copy.append(atlasExport.control(`${game.name} - ${entry.name} 素材`, () => exportFiles([entry])));
    }
    const gallery = node("div", "resource-gallery");
    if (isMapImage(entry)) gallery.classList.add("map-gallery");
    for (const picture of picturesFor(entry)) {
      const link = node("a", "resource-picture");
      link.href = picture.urls[0];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(imageFrame(picture.urls, {
        eager: true,
        previewPack: previewPackFor(entry, picture),
        onLoad: (url) => {
          if (!url.startsWith("data:") && picture.label !== "地图原画") link.href = url;
        },
      }), node("span", null, `${picture.label} ↗`));
      gallery.append(link);
    }
    detail.replaceChildren(copy, entry.images.length ? gallery : localFilePreview(entry));
    if (entry.paths?.length) {
      const origins = node("details", "resource-callouts");
      const paths = node("ul");
      paths.append(...entry.paths.map((path) => node("li", null, path)));
      origins.append(node("summary", null, `原始文件路径 · ${entry.paths.length}`), paths);
      detail.append(origins);
    }
    if (entry.type === "map" && !hasRadar(entry)) {
      detail.append(node("p", "resource-meta", "资料源暂未提供该地图的雷达图。"));
    }
    if (entry.callouts?.length) {
      const landmarks = node("details", "resource-callouts");
      const callouts = node("ul");
      callouts.append(...entry.callouts.map((name) => node("li", null, name)));
      landmarks.append(node("summary", null, `地图点位 · ${entry.callouts.length}`), callouts);
      detail.append(landmarks);
    }
    const close = node("button", "detail-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "关闭详情，返回列表");
    close.addEventListener("click", () => {
      const origin = list.querySelector("[aria-current]");
      origin?.removeAttribute("aria-current");
      selectedId = null;
      renderDetail();
      updateLocation();
      const target = origin || list.querySelector("button") || query;
      target.focus({preventScroll: true});
      target.scrollIntoView({block: "center"});
    });
    detail.append(close);
    if (focus) {
      title.focus({preventScroll: true});
      detail.scrollIntoView({block: "start"});
    }
  }

  function renderItemSelection() {
    selectionBar.hidden = filter !== "item";
    const count = checkedItemIds.size;
    const outside = count - matches.filter(({id}) => checkedItemIds.has(id)).length;
    const selectedNames = entries.filter(({id}) => checkedItemIds.has(id)).map(({name,id}) => name + " #" + id.slice(5));
    selectionCount.title = selectedNames.join("、");
    selectionCount.textContent = `已选 ${count} 件` + (outside ? `（含筛选外 ${outside} 件）` : "");
    const visible = matches.slice(0, limit);
    const select = byId("item-visible");
    select.hidden = !visible.length;
    select.textContent = visible.every(({id}) => checkedItemIds.has(id))
      ? "取消全选已显示" : `全选已显示 (${visible.length})`;
    bulk.hidden = count > 0 && filter === "item";
    selectionClear.hidden = !count;
    selectionExport.hidden = !count;
  }

  function itemCheckbox(entry, caption) {
    const label = node("label", "item-checkbox");
    label.title = "勾选导出";
    const box = node("input");
    box.type = "checkbox";
    box.checked = checkedItemIds.has(entry.id);
    box.setAttribute("aria-label", `勾选 ${entry.name} ${caption}`);
    box.addEventListener("change", () => {
      if (box.checked) checkedItemIds.add(entry.id);
      else checkedItemIds.delete(entry.id);
      renderItemSelection();
    });
    label.append(box);
    return label;
  }

  function appendResults(start = 0) {
    for (const entry of matches.slice(start, limit)) {
      const row = node("li");
      const button = node("button", "resource-card");
      button.type = "button";
      if (isMapImage(entry)) button.classList.add("map-card");
      if (entry.type === "item") button.classList.add("item-card");
      if (entry.id === selectedId) button.setAttribute("aria-current", "true");
      const caption = entry.type === "item"
        ? entry.id.replace(/^item-/, "#")
        : entry.context || (filter === "radar" ? "雷达地图" : entry.category);
      const art = entry.images.length
        ? imageFrame(thumbnailFor(entry), { previewPack: previewPackFor(entry) })
        : node("span", "resource-art", entry.context);
      button.append(art, node("strong", null, entry.name),
        node("small", null, caption));
      button.addEventListener("click", () => {
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        button.setAttribute("aria-current", "true");
        selectedId = entry.id;
        updateLocation();
        renderDetail(entry, true);
      });
      row.append(button);
      if (filter === "item") {
        row.className = "selectable-item";
        row.append(itemCheckbox(entry, caption));
      }
      list.append(row);
    }
    more.hidden = limit >= matches.length;
  }

  function render() {
    bulk.inert = false;
    limit = pageSize;
    const active = activeItemFilters();
    matches = atlasSearch.search(entries.filter((entry) => {
      if (filter === "item") {
        return entry.type === "item" && active.every(({field, selected}) => entry[field]?.includes(selected.dataset.value));
      }
      if (filter === "radar") return hasRadar(entry);
      return filter === "all" || entry.type === filter || entry.types?.includes(filter);
    }), query.value);
    byId("resource-reset").hidden = !query.value.trim() && !active.length;
    const selected = matches.find((entry) => entry.id === selectedId);
    selectedId = selected?.id;
    renderDetail(selected);
    stopImages(list);
    list.replaceChildren();
    appendResults();
    renderItemSelection();
    status.textContent = matches.length ? `共 ${matches.length.toLocaleString("zh-CN")} 条资源` : "没有匹配的资源。";
    const enabled = matches.some((entry) => entry.sourceFile || entry.images.length)
      && (filter !== "all" || query.value.trim());
    const title = [game.filters[filter], ...active.map(({selected}) => selected.textContent), query.value.trim()]
      .filter(Boolean).join(" - ");
    const rows = matches;
    bulk.replaceChildren(...(enabled ? [atlasExport.control(
      `${game.name} - ${title} 素材`, () => exportFiles(rows), `导出结果 ZIP · ${rows.length} 项`
    )] : []));
    for (const {group, buttons, selected} of itemFilters) {
      group.hidden = filter !== "item";
      for (const button of buttons) {
        button.setAttribute("aria-pressed", String(button === selected));
      }
    }
    for (const button of types.children) {
      button.setAttribute("aria-pressed", String(button.dataset.type === filter));
    }
  }

  function selectFilter(value) {
    filter = value;
    render();
    updateLocation();
  }

  async function load() {
    if (gameKey === "cs2") {
      const mappingLink = byId("cs2-gsi-download");
      mappingLink.href = cs2Mapping;
      query.form.addEventListener("submit", event => event.preventDefault());
    }
    document.querySelector(`[data-game="${gameKey}"]`).setAttribute("aria-current", "page");
    query.placeholder = game.placeholder;
    query.value = params.get("q") || "";
    const footer = byId("resource-sources");
    if (game.sources.length) footer.append("素材来源");
    for (const [label, url] of game.sources) {
      const link = node("a", null, `${label} ↗`);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      footer.append(link);
    }
    try {
      const catalogue = new Map();
      const ready = fetch(gameKey === "cs2" ? cs2Catalogue : `./${gameKey}.json`, {cache:"no-cache"})
        .then(response=>{
          if (!response.ok) throw new Error("No resource catalogue");
          return response.json();
        });
      if (gameKey === "cs2") {
        byId("gsi-shortcuts").hidden=false;
        atlasGsiPreview({
          node, imageFrame, stopImages, catalogue,
          loadMapping: () => ready.then(loadCs2Mapping), exportFiles: cs2Export, archiveMapping,
          thumbnailFor: path => cs2Thumbnails.get(path),
        });
      }
      const data = await ready;
      if (gameKey === "cs2") {
        game.filters = data.categories;
        for (const entry of data.entries) {
          catalogue.set(entry.archivePath,entry);
          if (entry.thumbnail) cs2Thumbnails.set(entry.archivePath, entry.thumbnail);
          if (entry.previewPack) {
            cs2PackedImages.set(entry.sourceFile.url, { name: entry.previewPack, id: entry.id });
          }
        }

        const home = node("span", null, `CS2 HUD 素材 · ${data.summary.files} 个原文件 · ${data.summary.uniqueFiles} 项去重资源`);
        const update = node("time", null, new Intl.DateTimeFormat("zh-CN", {
          timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short",
        }).format(new Date(data.updatedAt)));
        update.dateTime = data.updatedAt;
        footer.append(home, update);
        cs2Library({data, node, imageFrame, stopImages, thumbnailFor, localFilePreview, exportFiles,
          releaseFont() {
            if (previewFont) document.fonts.delete(previewFont);
            previewFont = undefined;
          },
        });
        return;
      }
      entries = data.entries.map((entry) => atlasSearch.index(entry,
        [entry.name, ...(entry.aliases || [])], [entry.category, entry.context]));
      for (const [value, label] of Object.entries({ all: "全部", ...game.filters })) {
        const button = node("button", null, label);
        button.type = "button";
        button.dataset.type = value;
        button.addEventListener("click", () => selectFilter(value));
        types.append(button);
      }
      if (data.version) footer.append(node("span", null, `Data Dragon ${data.version}`));
      render();
    } catch {
      status.textContent = "暂时无法读取资源，请刷新重试。";
    }
  }

  if (gameKey === "cs2") {
    load();
    return;
  }

  for (const setting of itemFilters) {
    for (const button of setting.buttons) {
      button.addEventListener("click", () => {
        setting.selected = button;
        render();
        updateLocation();
      });
    }
  }
  liveSearch(query, () => {
    if (!entries.length) return;
    render();
    updateLocation();
  }, () => { bulk.inert = true; });
  byId("resource-reset").addEventListener("click", () => {
    query.value = "";
    selectedId = null;
    for (const setting of itemFilters) setting.selected = setting.buttons[0];
    selectFilter(filter);
    query.focus();
  });
  byId("item-visible").addEventListener("click", () => {
    const visible = matches.slice(0, limit);
    const select = visible.some(({id}) => !checkedItemIds.has(id));
    for (const {id} of visible) {
      if (select) checkedItemIds.add(id);
      else checkedItemIds.delete(id);
    }
    for (const box of list.querySelectorAll(".item-checkbox input")) box.checked = select;
    renderItemSelection();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.target.closest("input,textarea,select") && !detail.hidden) {
      detail.querySelector(".detail-close").click();
    }
  });
  selectionClear.addEventListener("click", () => {
    checkedItemIds.clear();
    const boxes = list.querySelectorAll(".item-checkbox input");
    for (const box of boxes) box.checked = false;
    renderItemSelection();
    boxes[0]?.focus();
  });
  more.addEventListener("click", () => {
    const first = limit;
    limit += pageSize;
    appendResults(first);
    renderItemSelection();
    list.children[first]?.firstElementChild.focus();
  });
  load();
})();
