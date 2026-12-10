"use strict";

const byId = (id) => document.getElementById(id);
const query = byId("query");
const results = byId("results");
const detail = byId("detail");
const preview = byId("preview");
const types = { agent: "特工", weapon: "枪械", skin: "皮肤" };
const pageSize = 40;
const skinPageSize = 16;
const imageTimeout = 7000;
const deferredImages = new WeakMap();
const imageObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver((items) => {
  for (const item of items) {
    if (!item.isIntersecting) continue;
    imageObserver.unobserve(item.target);
    deferredImages.get(item.target)?.();
    deferredImages.delete(item.target);
  }
}, { rootMargin: "140px" }) : null;
let catalogue = [];
let entries = new Map();
let active = null;
let filter = "all";
let limit = pageSize;
let selectionMedia = new AbortController();
let previewMedia;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function normalize(text) {
  return (text || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function plain(text) {
  return (text || "").replace(/<\/?(?:p|div|br)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "").trim();
}

function entryKey(kind, id) {
  return `${kind}:${id}`;
}

function buildEntries({ agents, weapons }) {
  const rows = [
    ...agents.map((agent) => ({ ...agent, kind: "agent", context: agent.role })),
    ...weapons.map((weapon) => ({ ...weapon, kind: "weapon", context: weapon.english })),
    ...weapons.flatMap((weapon) => weapon.skins.map((skin) => ({
      ...skin, kind: "skin", context: weapon.name, parentId: weapon.id,
    }))),
  ];
  return rows.map((row) => ({
    ...row,
    key: entryKey(row.kind, row.id),
    names: [normalize(row.name), normalize(row.english)].filter(Boolean),
    terms: [row.name, row.english, row.context].map(normalize).filter(Boolean).join(" "),
  }));
}

function matches() {
  const value = query.value.trim();
  const tokens = value.split(/\s+/u).map(normalize).filter(Boolean);
  const term = normalize(value);
  const rank = (row) => row.names.includes(term) ? 0
    : row.names.some((name) => name.startsWith(term)) ? 1 : 2;
  const rows = catalogue.filter((row) =>
    (filter === "all" || filter === row.kind) && tokens.every((token) => row.terms.includes(token))
  );
  return tokens.length ? rows.sort((a, b) => rank(a) - rank(b)) : rows;
}

function renderDirectory() {
  const found = matches();
  const buttons = found.slice(0, limit).map((entry) => {
    const button = element("button", "result");
    button.type = "button";
    button.dataset.key = entry.key;
    if (entry === active) button.setAttribute("aria-current", "true");
    button.append(element("span", "result-name", entry.name));
    const context = entry.kind === "agent" ? [entry.english, entry.role].filter(Boolean).join(" · ") : entry.context;
    if (context) button.append(element("small", "result-context", context));
    button.append(element("small", "result-type", types[entry.kind]));
    button.addEventListener("click", () => selectEntry(entry));
    return button;
  });
  if (found.length > limit) {
    const more = element("button", "more", "显示更多");
    more.type = "button";
    more.addEventListener("click", () => {
      const firstNew = limit;
      limit += pageSize;
      const scroll = results.scrollTop;
      renderDirectory();
      results.scrollTop = scroll;
      results.children[firstNew]?.focus();
    });
    buttons.push(more);
  }
  results.replaceChildren(...buttons);
  byId("status").textContent = found.length ? `共 ${found.length.toLocaleString("zh-CN")} 条结果` : "没有匹配结果，试试其他关键词。";
}

function loadImage(urls, { alt, className, priority = "auto", signal }, ready, failed) {
  const sources = urls.values();
  let image, timeout;
  function cleanup(cancel) {
    clearTimeout(timeout);
    image.onload = image.onerror = null;
    if (cancel) image.removeAttribute("src");
  }
  function abort() {
    cleanup(true);
  }
  function next() {
    const source = sources.next();
    if (source.done) {
      signal.removeEventListener("abort", abort);
      failed?.();
      return;
    }
    image = element("img", className);
    const current = image;
    image.alt = alt;
    image.decoding = "async";
    image.fetchPriority = priority;
    image.onload = () => {
      if (current !== image || signal.aborted) return;
      cleanup(false);
      signal.removeEventListener("abort", abort);
      ready(image);
    };
    image.onerror = () => {
      if (current !== image || signal.aborted) return;
      cleanup(true);
      next();
    };
    timeout = setTimeout(image.onerror, imageTimeout);
    image.src = source.value;
  }
  if (signal.aborted) return;
  signal.addEventListener("abort", abort, { once: true });
  next();
}

function skinArtwork(skin, width) {
  if (!skin.cdn) return skin.art;
  const [id, chroma] = skin.cdn;
  const address = `https://val-cdn.buguoguo.cn/skins/${id}/chromas/${chroma}/fullrender.png`;
  const transform = width ? `@base@tag=imgScale&q=85&F=WebP&w=${width}` : "";
  return [address + transform, ...skin.art];
}

function picture(urls, name, { lazy = false, empty = "暂无可用图片", signal = selectionMedia.signal } = {}) {
  const frame = element("span", "picture");
  if (!urls.length) {
    frame.append(element("span", "missing-art", empty));
    return frame;
  }
  const status = element("span", "missing-art", "图片加载中…");
  frame.append(status);
  function start() {
    frame.replaceChildren(status);
    status.textContent = "图片加载中…";
    loadImage(urls, { alt: name, priority: lazy ? "low" : "high", signal },
      (image) => frame.replaceChildren(image), () => {
        status.textContent = "图片暂时加载失败";
        if (lazy) return;
        const retry = element("button", "image-retry", "重试图片");
        retry.type = "button";
        retry.addEventListener("click", start);
        frame.append(retry);
      });
  }
  if (lazy && imageObserver) {
    const cancel = () => {
      imageObserver.unobserve(frame);
      deferredImages.delete(frame);
    };
    signal.addEventListener("abort", cancel, { once: true });
    deferredImages.set(frame, () => {
      signal.removeEventListener("abort", cancel);
      start();
    });
    imageObserver.observe(frame);
  } else start();
  return frame;
}

function openPreview(entry) {
  previewMedia?.abort();
  previewMedia = new AbortController();
  byId("preview-title").textContent = entry.name;
  byId("preview-image").replaceChildren(picture(skinArtwork(entry), entry.name, { signal: previewMedia.signal }));
  preview.showModal();
}

function dossier(entry) {
  const section = element("article", `dossier ${entry.kind}`);
  const copy = element("div", "dossier-copy");
  const context = entry.kind === "agent" ? entry.role : entry.kind === "skin" ? entry.context : types.weapon;
  const heading = element("h2", null, entry.name);
  heading.id = "entry-heading";
  heading.tabIndex = -1;
  copy.append(element("p", "dossier-kicker", context), heading);
  if (entry.english) copy.append(element("p", "english", entry.english));
  const description = entry.kind === "skin"
    ? [entry.tier, entry.limited ? "限定" : ""].filter(Boolean).join(" · ")
    : plain(entry.description);
  if (description) copy.append(element("p", "description", description));
  if (entry.kind === "skin") {
    const link = element("a", "dossier-control", "查看所属枪械");
    link.href = `?type=weapon&id=${encodeURIComponent(entry.parentId)}`;
    link.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      selectEntry(entries.get(entryKey("weapon", entry.parentId)));
    });
    copy.append(link);
    if (entry.cdn || entry.art.length) {
      const button = element("button", "dossier-control", "预览大图");
      button.type = "button";
      button.addEventListener("click", () => openPreview(entry));
      copy.append(button);
    }
  }
  const art = element("div", "dossier-art");
  const urls = entry.kind === "skin" ? skinArtwork(entry, 640) : entry.art;
  art.append(picture(urls, entry.name, { empty: entry.kind === "skin" ? "素材库暂无可用皮肤图" : "暂无可用图片" }));
  section.append(copy, art);
  return section;
}

function heading(title, count) {
  const line = element("div", "block-heading");
  line.append(element("h3", null, title));
  if (count) line.append(element("small", null, count));
  return line;
}

function renderSkills(entry) {
  const block = element("section", "detail-block");
  const skills = element("div", "skills");
  for (const skill of entry.skills) {
    const card = element("article", "skill");
    const head = element("div", "skill-head");
    const icon = element("span", "skill-icon-placeholder");
    head.append(icon);
    loadImage(skill.icons, { alt: "", className: "skill-icon", signal: selectionMedia.signal },
      (image) => icon.replaceWith(image), () => icon.remove());
    if (skill.key) head.append(element("kbd", "key", skill.key));
    head.append(element("h4", null, skill.name));
    card.append(head, element("p", null, plain(skill.description)));
    skills.append(card);
  }
  block.append(heading("技能"), skills);
  return block;
}

function renderSkinGallery(entry) {
  const block = element("section", "detail-block");
  const grid = element("div", "skin-grid");
  const more = element("button", "more", "显示更多皮肤");
  more.type = "button";
  function appendBatch(moveFocus) {
    const start = grid.childElementCount;
    for (const skin of entry.skins.slice(start, start + skinPageSize)) {
      const card = element("button", "skin-card");
      card.type = "button";
      card.append(picture(skinArtwork(skin, 320), "", { lazy: true }), element("span", null, skin.name));
      card.addEventListener("click", () => selectEntry(entries.get(entryKey("skin", skin.id))));
      grid.append(card);
    }
    more.hidden = grid.childElementCount >= entry.skins.length;
    if (moveFocus) grid.children[start]?.focus();
  }
  more.addEventListener("click", () => appendBatch(true));
  block.append(heading("皮肤", `${entry.skins.length} 款`), grid, more);
  appendBatch(false);
  return block;
}

function selectEntry(entry, { writeHistory = true, focus = true } = {}) {
  if (!entry) return;
  selectionMedia.abort();
  selectionMedia = new AbortController();
  const previousResult = results.querySelector("[aria-current]");
  previousResult?.removeAttribute("aria-current");
  const visibleResult = Array.from(results.children).find((row) => row.dataset.key === entry.key);
  visibleResult?.setAttribute("aria-current", "true");
  active = entry;
  detail.replaceChildren(dossier(entry));
  if (entry.kind === "agent") detail.append(renderSkills(entry));
  if (entry.kind === "weapon") detail.append(renderSkinGallery(entry));
  if (writeHistory) {
    const url = new URL(location.href);
    url.searchParams.set("type", entry.kind);
    url.searchParams.set("id", entry.id);
    if (query.value.trim()) url.searchParams.set("q", query.value.trim());
    else url.searchParams.delete("q");
    if (url.href !== location.href) history.pushState(null, "", url);
  }
  if (focus) byId("entry-heading").focus();
}

function fromLocation({ preserveSearch = false } = {}) {
  const params = new URLSearchParams(location.search);
  if (!preserveSearch || !query.value) query.value = params.get("q") || "";
  renderDirectory();
  const kind = params.get("type");
  const id = params.get("id");
  const selected = entries.get(entryKey(kind, id)) || (query.value && matches()[0])
    || catalogue.find((row) => row.kind === "agent" && row.english === "Jett") || catalogue[0];
  selectEntry(selected, { writeHistory: false, focus: false });
}

async function load() {
  const retry = byId("retry-data");
  retry.hidden = true;
  byId("status").textContent = "正在读取资料…";
  detail.setAttribute("aria-busy", "true");
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 15000);
  try {
    const response = await fetch("./data.json?v=20261211b", { signal: request.signal });
    if (!response.ok) throw new Error("Catalogue could not load");
    const data = await response.json();
    catalogue = buildEntries(data);
    entries = new Map(catalogue.map((entry) => [entry.key, entry]));
    const snapshot = byId("snapshot");
    snapshot.textContent = `国服资料快照 ${data.date}`;
    snapshot.hidden = false;
    fromLocation({ preserveSearch: true });
  } catch {
    byId("status").textContent = "暂时无法读取国服资料。";
    detail.replaceChildren(element("p", "detail-empty", "资料加载失败，可以重试读取资料。"));
    retry.hidden = false;
  } finally {
    clearTimeout(timeout);
    detail.setAttribute("aria-busy", "false");
  }
}

query.addEventListener("input", () => {
  if (!catalogue.length) return;
  limit = pageSize;
  results.scrollTop = 0;
  renderDirectory();
});
byId("search").addEventListener("submit", (event) => {
  event.preventDefault();
  selectEntry(matches()[0]);
});
byId("filters").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) return;
  filter = button.dataset.filter;
  limit = pageSize;
  for (const item of byId("filters").children) item.setAttribute("aria-pressed", String(item === button));
  results.scrollTop = 0;
  if (catalogue.length) renderDirectory();
});
window.addEventListener("popstate", () => {
  if (catalogue.length) fromLocation();
});
preview.addEventListener("click", (event) => {
  if (event.target === preview) preview.close();
});
preview.addEventListener("close", () => {
  previewMedia?.abort();
  byId("preview-image").replaceChildren();
});
byId("retry-data").addEventListener("click", load);
load();
