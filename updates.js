"use strict";

(() => {
  const root = new URL("./", document.currentScript.src);
  const games = {
    lol: {
      name: "英雄联盟", source: "data/sync.json", page: "lol.html",
      categories: [["heroes", "英雄", "hero"], ["skins", "皮肤", "skin"], ["resources", "资源", "resource"]],
    },
    valorant: {
      name: "无畏契约", source: "valorant/sync.json", page: "valorant/",
      categories: [["agents", "特工", "agent"], ["weapons", "枪械", "weapon"], ["skins", "皮肤", "skin"], ["resources", "资源", "resource"]],
    },
  };
  const china = { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" };
  const dateOnly = new Intl.DateTimeFormat("zh-CN", china);
  const dateAndTime = new Intl.DateTimeFormat("zh-CN", {
    ...china, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const previewLimit = 4;

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function showTime(element, date, formatter = dateAndTime) {
    element.dateTime = date;
    element.textContent = formatter.format(new Date(date));
    element.title = "北京时间";
  }

  async function getEntries(game) {
    const response = await fetch(new URL(game.source, root), { cache: "no-cache" });
    if (!response.ok) throw new Error("No synchronization history");
    const { entries } = await response.json();
    return entries.sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt));
  }

  function showRecent(time, entries) {
    if (entries.length) showTime(time, entries[0].checkedAt);
    else time.textContent = "暂无记录";
  }

  function groupsFor(game, entry) {
    return game.categories.map(([key, label, type]) => ({
      label, type, items: entry[key] || [],
    })).filter(({items}) => items.length);
  }

  function itemLink(game, type, item) {
    const url = new URL(type === "resource" ? "resources/" : game.page, root);
    if (type === "resource") {
      url.searchParams.set("game", game === games.valorant ? "valorant" : "lol");
      url.searchParams.set("id", item.id);
    } else if (game === games.valorant) {
      url.searchParams.set("type", type);
      url.searchParams.set("id", item.id);
    } else {
      url.searchParams.set("q", item.heroId);
      if (item.skinId) url.searchParams.set("skin", item.skinId);
    }
    const link = node("a", null, item.name);
    link.href = url.href;
    return link;
  }

  function renderItems(game, {label, type, items}) {
    const section = node("section");
    const list = node("ul", "update-items");
    section.append(node("h3", null, `新增${label} · ${items.length}`), list);
    for (const item of items) {
      const row = node("li");
      const link = itemLink(game, type, item);
      const subtitle = item.heroName || item.weaponName || item.title || item.category;
      if (subtitle) link.append(node("small", null, subtitle));
      row.append(link);
      list.append(row);
    }
    return section;
  }

  function renderRecord(game, entry) {
    const row = node("li", "update-record");
    row.dataset.game = game === games.valorant ? "valorant" : "lol";
    const date = node("div", "update-date");
    const heading = node("h2", null, game.name);
    const stamp = node("time");
    showTime(stamp, entry.checkedAt);
    date.append(heading, stamp);
    if (/^\d+$/.test(entry.runId || "")) {
      const link = node("a", null, "运行记录");
      const attempt = /^\d+$/.test(entry.attempt || "") ? `/attempts/${entry.attempt}` : "";
      link.href = `https://github.com/liu-IT666/cn-game-atlas/actions/runs/${entry.runId}${attempt}`;
      date.append(link);
    }
    const groups = node("div", "update-groups");
    const additions = groupsFor(game, entry);
    groups.append(...additions.map((group) => renderItems(game, group)));
    if (additions.length) {
      const stampText = entry.checkedAt.slice(0, 19).replace("T", " ").replaceAll(":", "-");
      date.append(atlasExport.control(`${game.name} - ${stampText} 新增素材`,
        () => atlasExport.syncBatch(row.dataset.game, entry), "导出本批 ZIP"));
    } else {
      groups.append(node("p", null, "本次同步没有新增内容。"));
    }
    row.append(date, groups);
    return row;
  }

  async function loadPreview(card, game) {
    const time = card.querySelector("[data-recent]");
    const additions = card.querySelector("[data-additions]");
    const list = card.querySelector("[data-items]");
    try {
      const entries = await getEntries(game);
      showRecent(time, entries);
      for (const entry of entries) {
        const groups = groupsFor(game, entry);
        if (!groups.length) continue;
        const stamp = node("time");
        showTime(stamp, entry.checkedAt, dateOnly);
        const counts = groups.map(({label, items}) => `${label} ${items.length}`);
        additions.replaceChildren("最近新增（", stamp, `） · ${counts.join("、")}`);
        const items = groups.flatMap(({type, items}) => items.slice(0, previewLimit).map((item) => ({type, item})));
        for (const {type, item} of items.slice(0, previewLimit)) {
          const row = node("li");
          row.append(itemLink(game, type, item));
          list.append(row);
        }
        list.hidden = false;
        return;
      }
      additions.textContent = entries.length ? "暂无新增记录。" : "暂无同步记录。";
    } catch {
      time.textContent = "暂不可用";
      additions.textContent = "暂时无法读取新增记录。";
    }
  }

  async function loadHistory(history) {
    const status = document.getElementById("history-status");
    const requested = new URLSearchParams(location.search).get("game");
    const filter = Object.hasOwn(games, requested) ? requested : "all";
    document.querySelector(`[data-game="${filter}"]`).setAttribute("aria-current", "page");
    const selected = filter === "all" ? Object.values(games) : [games[filter]];
    const fetched = await Promise.allSettled(selected.map(getEntries));
    const failed = selected.filter((_, index) => fetched[index].status === "rejected");
    const records = fetched.flatMap((result, index) => result.status === "fulfilled"
      ? result.value.map((entry) => ({ game: selected[index], entry })) : []);
    records.sort((a, b) => Date.parse(b.entry.checkedAt) - Date.parse(a.entry.checkedAt));
    for (const {game, entry} of records) history.append(renderRecord(game, entry));
    if (failed.length) status.textContent = `暂时无法读取${failed.map(({name}) => name).join("、")}的同步记录。`;
    else status.textContent = records.length ? "" : "暂无同步记录。";
  }

  const history = document.getElementById("update-history");
  if (history) loadHistory(history);
  for (const card of document.querySelectorAll("[data-update-preview]")) {
    loadPreview(card, games[card.dataset.updatePreview]);
  }
  const recent = document.getElementById("recent-sync");
  if (recent) {
    const game = games[document.body.dataset.catalogue === "valorant" ? "valorant" : "lol"];
    getEntries(game).then((entries) => showRecent(recent, entries)).catch(() => {
      recent.textContent = "暂不可用";
    });
  }
})();
