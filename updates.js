"use strict";

(() => {
  const recent = document.getElementById("recent-sync");
  const history = document.getElementById("update-history");
  const status = document.getElementById("history-status");
  const valorant = document.body.dataset.catalogue === "valorant";
  const categories = valorant
    ? [["agents", "新增特工", "agent"], ["weapons", "新增枪械", "weapon"], ["skins", "新增皮肤", "skin"]]
    : [["heroes", "新增英雄", "hero"], ["skins", "新增皮肤", "skin"]];
  const emptyRecord = valorant ? "本次同步没有新增特工、枪械或皮肤。" : "本次同步没有新增英雄或皮肤。";
  const formatter = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function showTime(element, date) {
    element.dateTime = date;
    element.textContent = formatter.format(new Date(date));
    element.title = "北京时间";
  }

  function renderItems(label, type, items) {
    const section = node("section");
    const list = node("ul", "update-items");
    section.append(node("h3", null, `${label} · ${items.length}`), list);
    for (const item of items) {
      const row = node("li");
      const url = new URL(valorant ? "./" : "./lol.html", location.href);
      if (valorant) {
        url.searchParams.set("type", type);
        url.searchParams.set("id", item.id);
      } else {
        url.searchParams.set("q", item.heroId);
        if (item.skinId) url.searchParams.set("skin", item.skinId);
      }
      const link = node("a", null, item.name);
      link.href = url.href;
      const subtitle = item.heroName || item.weaponName || item.title;
      if (subtitle) link.append(node("small", null, subtitle));
      row.append(link);
      list.append(row);
    }
    return section;
  }

  function renderRecord(entry) {
    const row = node("li", "update-record");
    const date = node("div", "update-date");
    const heading = node("h2");
    const stamp = node("time");
    showTime(stamp, entry.checkedAt);
    heading.append(stamp);
    date.append(heading);
    if (/^\d+$/.test(entry.runId || "")) {
      const link = node("a", null, "运行记录");
      const attempt = /^\d+$/.test(entry.attempt || "") ? `/attempts/${entry.attempt}` : "";
      link.href = `https://github.com/liu-IT666/cn-game-atlas/actions/runs/${entry.runId}${attempt}`;
      date.append(link);
    }
    const groups = node("div", "update-groups");
    for (const [key, label, type] of categories) {
      if (entry[key].length) groups.append(renderItems(label, type, entry[key]));
    }
    if (!groups.childElementCount) groups.append(node("p", null, emptyRecord));
    row.append(date, groups);
    return row;
  }

  async function load() {
    try {
      const response = await fetch(valorant ? "./sync.json" : "./data/sync.json", { cache: "no-cache" });
      if (!response.ok) throw new Error("No synchronization history");
      const { entries } = await response.json();
      if (history) {
        history.replaceChildren(...entries.map(renderRecord));
        status.textContent = entries.length ? "" : "暂无同步记录。";
      }
      if (entries.length) showTime(recent, entries[0].checkedAt);
      else recent.textContent = "暂无记录";
    } catch {
      recent.textContent = "暂不可用";
      if (status) status.textContent = "暂时无法读取同步记录。";
    }
  }

  load();
})();
