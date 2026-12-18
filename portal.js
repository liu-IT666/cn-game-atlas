"use strict";

(() => {
  const originalParams = new URLSearchParams(location.search);
  if (originalParams.has("q") || originalParams.has("skin")) {
    location.replace(`./lol.html${location.search}${location.hash}`);
    return;
  }

  const query = document.getElementById("atlas-query");
  const status = document.getElementById("atlas-status");
  const results = document.getElementById("atlas-results");
  const more = document.getElementById("atlas-more");
  const pageSize = 24;
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  const catalogues = [
    { name: "英雄联盟", url: "./data/index.json", build: leagueEntries },
    { name: "无畏契约", url: "./valorant/data.json", build: valorantEntries },
    { name: "英雄联盟资源", url: "./resources/lol.json", build: (data) => resourceEntries(data, "lol", "英雄联盟") },
    { name: "无畏契约地图", url: "./resources/valorant.json", build: (data) => resourceEntries(data, "valorant", "无畏契约") },
    {
      name: "CS2 HUD", url: local ? "./cs2-local/catalog.json" : "./resources/cs2.json",
      build: (data) => resourceEntries(data, "cs2", "CS2 HUD"),
    },
  ];
  const catalogueRequests = new Map();
  let matches = [];
  let displayed = 0;
  let searchId = 0;

  function leagueEntries(data, game) {
    return [
      ...Object.values(data.heroes).map(({ summary: hero, terms }) => atlasSearch.index({
        game, type: "英雄", name: hero.name, context: hero.title,
        href: `./lol.html?${new URLSearchParams({ q: hero.heroId })}`,
      }, [hero.name, hero.title], [hero.heroId, ...terms])),
      ...data.skins.map(([, skin]) => atlasSearch.index({
        game, type: "皮肤", name: skin.name, context: skin.heroName,
        href: `./lol.html?${new URLSearchParams({ q: skin.heroId, skin: skin.skinId })}`,
      }, [skin.name])),
    ];
  }

  function valorantEntries(data, game) {
    const types = { agent: "特工", weapon: "枪械", skin: "皮肤" };
    function entry(item, type, context) {
      return atlasSearch.index({
        game, type: types[type], name: item.name, context,
        href: `./valorant/?${new URLSearchParams({ type, id: item.id })}`,
      }, [item.name, item.english], [context]);
    }
    return [
      ...data.agents.map((agent) => entry(agent, "agent", agent.role)),
      ...data.weapons.map((weapon) => entry(weapon, "weapon", weapon.english)),
      ...data.weapons.flatMap((weapon) => weapon.skins.map((skin) => entry(skin, "skin", weapon.name))),
    ];
  }

  function resourceEntries(data, gameKey, game) {
    return data.entries.map((entry) => {
      const args = new URLSearchParams({ game: gameKey, id: entry.id });
      if (entry.type === "item") args.set("type", "item");
      return atlasSearch.index({
        game, type: entry.category, name: entry.name,
        context: entry.context, href: `./resources/?${args}`,
      }, [entry.name], [entry.category, entry.context, ...(entry.aliases || []), ...(gameKey === "cs2" ? cs2Terms(entry) : [])]);
    });
  }

  function loadCatalogue({ name, url, build }) {
    if (!catalogueRequests.has(name)) {
      const request = fetch(url).then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      }).then((data) => build(data, name)).catch((error) => {
        catalogueRequests.delete(name);
        throw error;
      });
      catalogueRequests.set(name, request);
    }
    return catalogueRequests.get(name);
  }

  function appendResults() {
    const first = displayed;
    for (const item of matches.slice(first, first + pageSize)) {
      const row = document.createElement("li");
      const link = document.createElement("a");
      const name = document.createElement("span");
      const meta = document.createElement("small");
      link.href = item.href;
      name.textContent = item.name;
      meta.textContent = [item.game, item.type, item.context].filter(Boolean).join(" · ");
      link.append(name, meta);
      row.append(link);
      results.append(row);
      displayed += 1;
    }
    results.hidden = !displayed;
    more.hidden = displayed >= matches.length;
  }

  const scope = document.getElementById("atlas-scope");
  let game = "";
  async function search() {
    const value = query.value.trim();
    const id = ++searchId;
    results.replaceChildren();
    results.hidden = more.hidden = true;
    displayed = 0;
    const url = new URL(location.href);
    if (value) url.searchParams.set("search", value);
    else url.searchParams.delete("search");
    if (game) url.searchParams.set("game", game);
    else url.searchParams.delete("game");
    history.replaceState(null, "", url);
    if (!value) {
      status.textContent = "";
      return;
    }
    if (!/[\p{L}\p{N}]/u.test(value.normalize("NFKC"))) {
      status.textContent = "请输入名称或关键词。";
      return;
    }
    status.textContent = "正在搜索图鉴…";
    const sources = catalogues.filter(({name}) => name.startsWith(game));
    const fetched = await Promise.allSettled(sources.map(loadCatalogue));
    if (id !== searchId) return;
    const failed = sources.filter((_, index) => fetched[index].status === "rejected");
    if (failed.length === sources.length) {
      status.textContent = "暂时无法加载图鉴，请重试。";
      return;
    }
    const entries = fetched.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    matches = atlasSearch.search(entries, value);
    const summary = matches.length ? `找到 ${matches.length.toLocaleString("zh-CN")} 条结果。` : "没有找到匹配结果。";
    status.textContent = failed.length ? `${summary}${failed[0].name}暂时无法加载，可重新搜索。` : summary;
    appendResults();
  }

  liveSearch(query, search, () => { searchId++; });
  function choose(button) {
    for (const option of scope.children) option.setAttribute("aria-pressed", String(option === button));
    game = button === scope.firstElementChild ? "" : button.textContent;
    search();
  }
  scope.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (button) {
      choose(button);
      if (!query.value) query.focus();
    }
  });
  query.value = originalParams.get("search") || "";
  choose([...scope.children].find((item) => item.textContent === originalParams.get("game")) || scope.firstElementChild);

  more.addEventListener("click", () => {
    const first = displayed;
    appendResults();
    results.children[first]?.firstElementChild.focus();
  });
})();
