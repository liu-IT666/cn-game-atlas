"use strict";

(() => {
  const games = {
    lol: {
      name: "英雄联盟", placeholder: "搜索野怪、装备、符文或技能，如 大龙、无尽之刃",
      filters: { monster: "野怪", building: "建筑物", rune: "符文", item: "装备", skill: "英雄技能", summoner: "召唤师技能", rift: "峡谷图标" },
      sources: [
        ["腾讯国服英雄数据", "https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js"],
        ["Riot Data Dragon", "https://support-developer.riotgames.com/hc/en-us/articles/22698698001939-League-of-Legends"],
        ["CommunityDragon", "https://communitydragon.org/docs/assets"],
      ],
    },
    valorant: {
      name: "无畏契约", placeholder: "搜索地图，如 亚海悬城、Ascent",
      filters: { map: "地图", radar: "雷达地图" },
      sources: [["Valorant-API 简体中文数据", "https://valorant-api.com/"]],
    },
  };
  const params = new URLSearchParams(location.search);
  const gameKey = params.get("game") === "valorant" ? "valorant" : "lol";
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
  const imageTimeout = 10000;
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
  let checkedItemIds = new Set();
  const selectionExport = atlasExport.control(
    `${game.name} - 已选装备`, () => exportFiles(matches.filter(({id}) => checkedItemIds.has(id))), "导出已选 ZIP"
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

  function picturesFor(entry) {
    return filter === "radar" ? entry.images.filter((image) => image.label === "雷达地图") : entry.images;
  }

  function exportFiles(rows) {
    return atlasExport.resourceFiles(game.name, rows, filter === "radar");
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
    const banner = entry.type === "map" && filter !== "radar"
      ? entry.images.find(({label}) => label === "地图横幅")
      : null;
    return banner ? [...banner.urls, ...picture.urls] : picture.urls;
  }

  function stopImages(root) {
    for (const frame of root.querySelectorAll(".resource-art")) {
      imageObserver?.unobserve(frame);
      imageJobs.get(frame)?.cancel();
      imageJobs.delete(frame);
    }
  }

  function imageFrame(urls, { eager = false, onLoad } = {}) {
    const frame = node("span", "resource-art");
    const message = node("small", null, "等待加载");
    frame.append(message);
    const sources = new Set(urls).values();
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
      timer = setTimeout(next, imageTimeout);
      image.src = url;
    }

    imageJobs.set(frame, {start: next, cancel});
    if (eager || !imageObserver) next();
    else imageObserver.observe(frame);
    return frame;
  }

  function renderDetail(entry, focus = false) {
    stopImages(detail);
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
    const files = exportFiles([entry]);
    copy.append(atlasExport.control(`${game.name} - ${entry.name} 素材`, () => files));
    const gallery = node("div", "resource-gallery");
    if (entry.type === "map") gallery.classList.add("map-gallery");
    for (const picture of picturesFor(entry)) {
      const link = node("a", "resource-picture");
      link.href = picture.urls[0];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(imageFrame(picture.urls, {
        eager: true, onLoad: (url) => { link.href = url; },
      }), node("span", null, `${picture.label} ↗`));
      gallery.append(link);
    }
    detail.replaceChildren(copy, gallery);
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
    if (focus) title.focus();
  }

  function renderItemSelection() {
    selectionBar.hidden = filter !== "item";
    const count = checkedItemIds.size;
    selectionCount.textContent = `已选 ${count.toLocaleString("zh-CN")} 件`;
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
      if (entry.type === "map") button.classList.add("map-card");
      if (entry.type === "item") button.classList.add("item-card");
      if (entry.id === selectedId) button.setAttribute("aria-current", "true");
      const caption = entry.type === "item"
        ? entry.id.replace(/^item-/, "#")
        : entry.context || (filter === "radar" ? "雷达地图" : entry.category);
      button.append(imageFrame(thumbnailFor(entry)), node("strong", null, entry.name),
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
    limit = pageSize;
    const active = activeItemFilters();
    matches = atlasSearch.search(entries.filter((entry) => {
      if (filter === "item") {
        return entry.type === "item" && active.every(({field, selected}) => entry[field]?.includes(selected.dataset.value));
      }
      if (filter === "radar") return hasRadar(entry);
      return filter === "all" || entry.type === filter;
    }), query.value);
    checkedItemIds = new Set(filter === "item"
      ? matches.filter(({id}) => checkedItemIds.has(id)).map(({id}) => id)
      : []);
    const selected = matches.find((entry) => entry.id === selectedId);
    selectedId = selected?.id;
    renderDetail(selected);
    stopImages(list);
    list.replaceChildren();
    appendResults();
    renderItemSelection();
    status.textContent = matches.length ? `共 ${matches.length.toLocaleString("zh-CN")} 条资源` : "没有匹配的资源。";
    const enabled = matches.length && (filter !== "all" || query.value.trim());
    const title = [game.filters[filter], ...active.map(({selected}) => selected.textContent), query.value.trim()]
      .filter(Boolean).join(" - ");
    bulk.replaceChildren(...(enabled ? [atlasExport.control(
      `${game.name} - ${title} 素材`, () => exportFiles(matches), "导出筛选结果 ZIP"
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

  async function load() {
    document.querySelector(`[data-game="${gameKey}"]`).setAttribute("aria-current", "page");
    query.placeholder = game.placeholder;
    query.value = params.get("q") || "";
    const footer = byId("resource-sources");
    footer.append("素材来源");
    for (const [label, url] of game.sources) {
      const link = node("a", null, `${label} ↗`);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      footer.append(link);
    }
    try {
      const response = await fetch(`./${gameKey}.json`, { cache: "no-cache" });
      if (!response.ok) throw new Error("No resource catalogue");
      const data = await response.json();
      entries = data.entries.map((entry) => atlasSearch.index(entry,
        [entry.name, ...(entry.aliases || [])], [entry.category, entry.context]));
      for (const [value, label] of Object.entries({ all: "全部", ...game.filters })) {
        const button = node("button", null, label);
        button.type = "button";
        button.dataset.type = value;
        button.addEventListener("click", () => {
          filter = value;
          render();
          updateLocation();
        });
        types.append(button);
      }
      if (data.version) footer.append(node("span", null, `Data Dragon ${data.version}`));
      render();
    } catch {
      status.textContent = "暂时无法读取资源，请刷新重试。";
    }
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
  query.form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!entries.length) return;
    render();
    updateLocation();
  });
  query.addEventListener("input", () => {
    if (query.value || !entries.length) return;
    render();
    updateLocation();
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
    list.children[first]?.firstElementChild.focus();
  });
  load();
})();
