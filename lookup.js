"use strict";

const byId = (id) => document.getElementById(id);
const result = byId("result");
const status = byId("status");
const query = byId("query");
const candidates = byId("candidates");
const preview = byId("skin-preview");
const labels = {
  assassin: "刺客", fighter: "战士", mage: "法师",
  marksman: "射手", support: "辅助", tank: "坦克",
};
const leagueSkinThumbnails = "https://static-1258877543.cos.ap-shanghai.myqcloud.com/champions/skin/308x560";
let activeSearch;

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text) item.textContent = text;
  return item;
}

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function useImage(image, sources, onFailure) {
  const remaining = [...new Set(sources.filter(Boolean))].values();
  function loadNext() {
    const next = remaining.next();
    if (next.done) {
      image.hidden = true;
      onFailure?.();
    } else {
      image.hidden = false;
      image.src = next.value;
    }
  }
  image.onerror = loadNext;
  loadNext();
}

function renderSkills(spells, patch) {
  const choices = byId("skill-choices");
  function select(index) {
    const spell = spells[index];
    for (const [offset, button] of Array.from(choices.children).entries()) {
      button.setAttribute("aria-pressed", String(offset === index));
    }
    byId("spell-name").textContent = spell?.name || "暂无技能资料";
    byId("spell-text").textContent = (spell?.description || "")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<\/?[a-z][^>]*>/gi, "");
  }
  const buttons = spells.map((spell, index) => {
    const key = spell.spellKey === "passive" ? "被动" : spell.spellKey.toUpperCase();
    const button = node("button", "skill-button");
    button.type = "button";
    button.setAttribute("aria-label", `${key} ${spell.name}`);
    button.title = spell.name;
    const icon = node("img");
    icon.alt = "";
    const name = spell.abilityIconPath?.split("/").at(-1) || "";
    const folder = spell.spellKey === "passive" ? "passive" : "spell";
    const backup = /^\d+\.\d+$/.test(patch) && /^[A-Za-z0-9_-]+\.png$/i.test(name)
      ? `https://ddragon.leagueoflegends.com/cdn/${patch}.1/img/${folder}/${name}`
      : undefined;
    useImage(icon, [spell.abilityIconPath, backup]);
    button.append(icon, node("span", "key", key));
    button.addEventListener("click", () => select(index));
    return button;
  });
  choices.replaceChildren(...buttons);
  choices.hidden = !buttons.length;
  select(0);
}

function openSkin(skin, name) {
  const image = node("img");
  image.alt = name;
  const body = byId("preview-body");
  byId("preview-title").textContent = name;
  body.replaceChildren(image);
  useImage(image, [skin.images.splash, skin.images.centered, skin.images.loading, skin.images.icon], () => {
    body.replaceChildren(node("p", null, "暂时无法加载这张皮肤图"));
  });
  preview.showModal();
}

function renderSkins(skins) {
  const grid = byId("skin-grid");
  const count = skins.filter((skin) => !skin.isDefault).length;
  byId("skin-count").textContent = skins.some((skin) => skin.isDefault)
    ? `${count} 款皮肤 + 默认外观`
    : `${count} 款皮肤`;
  const cards = skins.map((skin, index) => {
    const name = skin.isDefault ? "默认外观" : skin.name;
    const button = node("button", "skin-card");
    button.type = "button";
    button.id = `skin-${skin.skinId}`;
    button.setAttribute("aria-label", `查看${name}大图`);
    const picture = node("span", "skin-image");
    const image = node("img");
    image.alt = "";
    image.loading = index < 5 ? "eager" : "lazy";
    image.decoding = "async";
    picture.append(image);
    const thumbnail = /^\d+$/.test(skin.skinId)
      ? `${leagueSkinThumbnails}/${skin.skinId}.webp?imageMogr2/thumbnail/160x/format/webp`
      : undefined;
    useImage(image, [thumbnail, skin.images.loading, skin.images.splash, skin.images.centered, skin.images.icon], () => {
      picture.replaceChildren(node("span", null, "图片暂不可用"));
    });
    button.append(picture, node("span", "skin-label", name));
    button.addEventListener("click", () => openSkin(skin, name));
    return button;
  });
  grid.replaceChildren(...cards);
}

function renderHero({ hero, spells, skins, source }) {
  const baseSkin = skins.find((skin) => skin.isDefault);
  useImage(byId("hero-art"), [baseSkin?.images.splash, baseSkin?.images.centered]);
  byId("hero-name").textContent = hero.name;
  byId("hero-title").textContent = hero.title;
  byId("hero-alias").textContent = hero.alias;
  byId("hero-roles").replaceChildren(...hero.roles.map((role) => node("span", "role", labels[role] || role)));
  byId("snapshot").textContent = `国服 ${source.heroDetailVersion} 版 · 采集于 ${source.snapshotDate}`;
  byId("source-link").href = source.url;
  byId("json-link").href = `./json.html?id=${encodeURIComponent(hero.heroId)}`;
  byId("hero-export").replaceChildren(atlasExport.control(
    `英雄联盟 - ${hero.name} 素材`, () => atlasExport.leagueHero({hero, spells, skins})
  ));
  renderSkills(spells, source.heroIndexVersion);
  renderSkins(skins);
  result.hidden = false;
}

function renderCandidates(matches, skinMatches) {
  function renderGroup(title, entries, choose) {
    if (!entries.length) return null;
    const group = node("section", "candidate-group");
    const grid = node("div", "candidate-list");
    group.append(node("h2", null, title), grid);
    for (const item of entries) {
      const button = node("button", "candidate");
      button.type = "button";
      button.append(node("strong", null, item.name), node("small", null, item.heroName || item.title));
      button.addEventListener("click", () => choose(item));
      grid.append(button);
    }
    return group;
  }
  const skins = renderGroup("皮肤", skinMatches, (skin) => {
    searchHero(skin.heroId, { selected: true, skinId: skin.skinId });
  });
  const heroes = renderGroup("英雄", matches, (hero) => {
    query.value = hero.name;
    searchHero(hero.heroId, { selected: true });
  });
  const items = byId("candidate-list");
  items.replaceChildren(...[skins, heroes].filter(Boolean));
  candidates.hidden = false;
  if (document.activeElement !== query) items.querySelector("button")?.focus();
}

function focusResult(skinId) {
  const selectedSkin = skinId && byId(`skin-${skinId}`);
  if (selectedSkin) {
    selectedSkin.classList.add("is-selected");
    selectedSkin.focus({ preventScroll: true });
    selectedSkin.scrollIntoView({ block: "center" });
  } else {
    const heading = byId("hero-name");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

async function searchHero(value, { updateUrl = true, selected = false, skinId = "" } = {}) {
  activeSearch?.abort();
  const request = new AbortController();
  activeSearch = request;
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set("q", value);
    if (skinId) url.searchParams.set("skin", skinId);
    else url.searchParams.delete("skin");
    history.replaceState(null, "", url);
  }
  candidates.hidden = true;
  showStatus("正在加载英雄资料…");
  byId("main").setAttribute("aria-busy", "true");
  try {
    const response = await searchStatic(value, request.signal);
    const payload = await response.json();
    if (request.signal.aborted) return;
    if (response.ok) {
      renderHero(payload);
      showStatus("");
      if (selected || skinId) focusResult(skinId);
    } else if (response.status === 409) {
      result.hidden = true;
      showStatus("");
      renderCandidates(payload.matches, payload.skinMatches || []);
    } else {
      result.hidden = true;
      showStatus(response.status === 404 ? "没找到匹配结果。试试英雄名或皮肤名中的其他字。" : "暂时无法读取英雄资料。", true);
    }
  } catch {
    if (!request.signal.aborted) {
      result.hidden = true;
      showStatus("查询失败，请重试。", true);
    }
  } finally {
    if (activeSearch === request) byId("main").removeAttribute("aria-busy");
  }
}

liveSearch(query, () => {
  const search = query.value.trim();
  if (search) searchHero(search);
  else {
    history.replaceState(null, "", location.pathname);
    searchHero("18", {updateUrl: false});
  }
}, () => activeSearch?.abort());
preview.addEventListener("click", (event) => {
  if (event.target === preview) preview.close();
});
preview.addEventListener("close", () => {
  byId("preview-body").replaceChildren();
});

const initialParams = new URLSearchParams(location.search);
const initialQuery = initialParams.get("q");
if (initialQuery) query.value = initialQuery;
searchHero(initialQuery || "18", { updateUrl: false, skinId: initialParams.get("skin") || "" });
