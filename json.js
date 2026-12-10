"use strict";

const byId = (id) => document.getElementById(id);
const tree = byId("json-tree");
const plain = byId("json-text");
const treeMode = byId("tree-mode");
const textMode = byId("text-mode");
const fieldNames = {
  hero: "英雄资料", skins: "皮肤与炫彩", spells: "技能",
  version: "详情版本", fileName: "文件名", fileTime: "文件时间",
};

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function branchCount(value) {
  return Array.isArray(value) ? `${value.length} 项` : `${Object.keys(value).length} 个字段`;
}

function renderField(key, value, isIndex = false) {
  const label = isIndex ? `[${key}]` : key;
  const isArray = Array.isArray(value);
  if (value === null || typeof value !== "object") {
    const row = node("div", "json-tree-line");
    row.append(node("code", "json-key", label), node("span", `json-${value === null ? "null" : typeof value}`, JSON.stringify(value)));
    return row;
  }

  const detail = node("details", "json-branch");
  const heading = node("summary", "json-tree-line");
  heading.append(node("code", "json-key", label), node("span", "json-hint", `${isArray ? "[ ]" : "{ }"} ${branchCount(value)}`));
  if (isIndex && value.name) heading.append(node("span", "json-hint", value.name));
  detail.append(heading);
  detail.addEventListener("toggle", () => {
    if (!detail.open || detail.children.length > 1) return;
    const children = node("div", "json-children");
    children.append(...Object.entries(value).map(([childKey, child]) => renderField(childKey, child, isArray)));
    detail.append(children);
  });
  return detail;
}

function setMode(showTree) {
  tree.hidden = !showTree;
  plain.hidden = showTree;
  treeMode.setAttribute("aria-pressed", String(showTree));
  textMode.setAttribute("aria-pressed", String(!showTree));
}

function showDocument(data, heroId) {
  const outline = byId("outline-items");
  byId("viewer-title").textContent = data.hero.title;
  byId("file-name").textContent = data.fileName;
  byId("file-meta").textContent = `国服 ${data.version} 版 · 文件时间 ${data.fileTime}`;
  byId("raw-source").href = `https://game.gtimg.cn/images/lol/act/img/js/hero/${heroId}.js`;
  byId("hero-page").href = `./lol.html?q=${heroId}`;
  document.title = `${data.hero.title} JSON 结构 · 英雄图鉴`;

  for (const [key, value] of Object.entries(data)) {
    const field = renderField(key, value);
    const button = node("button", "outline-entry");
    button.type = "button";
    const label = node("span", "outline-label");
    label.append(node("code", null, key), node("small", null, fieldNames[key] || ""));
    button.append(label);
    if (value && typeof value === "object") button.append(node("span", "outline-count", branchCount(value)));
    button.addEventListener("click", () => {
      setMode(true);
      if (field instanceof HTMLDetailsElement) {
        field.open = true;
        field.firstElementChild.focus();
      } else {
        field.tabIndex = -1;
        field.focus();
      }
      field.scrollIntoView({ block: "nearest" });
    });
    outline.append(button);
    tree.append(field);
  }

  plain.textContent = JSON.stringify(data, null, 2);
  treeMode.addEventListener("click", () => setMode(true));
  textMode.addEventListener("click", () => setMode(false));
  const copy = byId("copy-json");
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(plain.textContent);
      byId("copy-status").textContent = "已复制格式化 JSON";
      copy.textContent = "已复制";
    } catch {
      setMode(false);
      plain.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(plain);
      selection.removeAllRanges();
      selection.addRange(range);
      byId("copy-status").textContent = "已选中 JSON，可手动复制";
      copy.textContent = "已选中";
    }
  });
}

async function loadDocument() {
  const status = byId("load-status");
  const heroId = new URLSearchParams(location.search).get("id") || "18";
  try {
    if (!/^[0-9]+$/.test(heroId)) {
      status.textContent = "没找到该英雄的 JSON 数据。";
      return;
    }
    const response = await fetch(`./data/raw/${heroId}.json`);
    if (response.status === 404) {
      status.textContent = "没找到该英雄的 JSON 数据。";
      return;
    }
    if (!response.ok) throw new Error("JSON request failed");
    showDocument(await response.json(), heroId);
    byId("viewer").hidden = false;
    status.textContent = "";
  } catch {
    status.textContent = "暂时无法读取数据，请刷新重试。";
  }
}

loadDocument();
