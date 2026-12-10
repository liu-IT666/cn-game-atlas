"use strict";

let indexRequest;

function getStaticIndex() {
  indexRequest ??= fetch("./data/index.json").then((response) => {
    if (!response.ok) throw new Error("Could not load the search index");
    return response.json();
  }).catch((error) => {
    indexRequest = undefined;
    throw error;
  });
  return indexRequest;
}

function staticJson(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function normalizeQuery(text) {
  return text.normalize("NFKC").toLowerCase().replace(/[- '’·\t\n]/gu, "");
}

function normalizeSkin(text) {
  return normalizeQuery(text).replace(/[:/《》【】]/gu, "");
}

async function searchStatic(text, signal) {
  const term = normalizeQuery(text);
  if (!term) return staticJson(400, { error: "missing_query" });
  if (/^[0-9]+$/.test(term)) return getStaticHero(term, signal);

  const { primary, keywords, heroes, skins } = await getStaticIndex();
  const exact = Object.hasOwn(primary, term) ? primary[term]
    : Object.hasOwn(keywords, term) ? keywords[term] : null;
  if (exact) {
    return exact.length === 1 ? getStaticHero(exact[0], signal)
      : staticJson(409, { matches: exact.map((id) => heroes[id].summary) });
  }

  const heroMatches = Object.values(heroes)
    .filter((hero) => hero.terms.some((candidate) => candidate.includes(term)))
    .map((hero) => hero.summary);
  const tokens = text.trim().split(/\s+/u).map(normalizeSkin).filter(Boolean);
  const skinTerm = normalizeSkin(text);
  const skinRank = (name) => name === skinTerm ? 0 : name.startsWith(skinTerm) ? 1 : 2;
  const skinMatches = tokens.length ? skins
    .filter(([name]) => tokens.every((token) => name.includes(token)))
    .sort(([a], [b]) => skinRank(a) - skinRank(b))
    .map(([, match]) => match) : [];
  if (skinMatches.length || heroMatches.length > 1) {
    return staticJson(409, { matches: heroMatches, skinMatches });
  }
  if (heroMatches.length) return getStaticHero(heroMatches[0].heroId, signal);
  return staticJson(404, { error: "hero_not_found" });
}

async function getStaticHero(heroId, signal) {
  const response = await fetch(`./data/heroes/${heroId}.json`, { signal });
  if (response.status === 404) return staticJson(404, { error: "hero_not_found" });
  return response;
}
