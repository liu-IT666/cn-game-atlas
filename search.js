"use strict";

const atlasSearch = (() => {
  const normalize = (text) => (text || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const han = /^\p{Script=Han}+$/u;
  const latin = /^[a-z0-9]+$/;

  function termsFor(fields) {
    return fields.flatMap((text) => [
      normalize(text), ...(text || "").split(/[^\p{L}\p{N}]+/u).map(normalize),
    ]).filter(Boolean);
  }

  function index(row, names, context = []) {
    const primary = names.map(normalize).filter(Boolean);
    const nameTerms = [...new Set(termsFor(names))];
    const terms = [...new Set([...nameTerms, ...termsFor(context)])];
    return { ...row, searchNames: primary, nameTerms, searchTerms: terms };
  }

  function orderedWithin(word, token) {
    let cursor = 0;
    let start = -1;
    for (const char of token) {
      const hit = word.indexOf(char, cursor);
      if (hit === -1) return false;
      if (start === -1) start = hit;
      cursor = hit + 1;
    }
    return cursor - start <= token.length + 4;
  }

  function closeEnough(a, b, budget) {
    if (Math.abs(a.length - b.length) > budget) return false;
    let older = [];
    let previous = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const current = [i];
      for (let j = 1; j <= b.length; j++) {
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1,
          previous[j - 1] + Number(a[i - 1] !== b[j - 1]));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          current[j] = Math.min(current[j], older[j - 2] + 1);
        }
      }
      older = previous;
      previous = current;
    }
    return previous[b.length] <= budget;
  }

  function nearMatch(word, token) {
    const chinese = han.test(token);
    if (chinese ? !han.test(word) || token.length < 2 : !latin.test(token) || !latin.test(word) || token.length < 3) {
      return false;
    }
    const budget = token.length >= 7 ? 2 : 1;
    if (closeEnough(word, token, budget)) return true;
    if (!chinese || token.length < 3 || word.length <= token.length) return false;
    for (let start = 0; start <= word.length - token.length; start++) {
      if (closeEnough(word.slice(start, start + token.length), token, budget)) return true;
    }
    return false;
  }

  function tokenScore(row, token) {
    const {searchTerms: terms} = row;
    if (terms.includes(token)) return 0;
    if (terms.some((word) => word.startsWith(token))) return 2;
    if (terms.some((word) => word.includes(token))) return 4;
    if (token.length >= 3 && han.test(token) && terms.some((word) => han.test(word) && orderedWithin(word, token))) return 7;
    if (row.searchNames.some((name) => nearMatch(name, token))) return 10;
    if (row.nameTerms.some((word) => nearMatch(word, token))) return 12;
    return Infinity;
  }

  function search(rows, text) {
    const value = normalize(text);
    const tokens = text.trim().split(/\s+/u).map(normalize).filter(Boolean);
    if (!tokens.length) return rows;
    return rows.map((row) => {
      if (row.searchNames.includes(value)) return {row, score: -10};
      const score = tokens.reduce((sum, token) => sum + tokenScore(row, token), 0);
      return {row, score};
    }).filter(({score}) => Number.isFinite(score))
      .sort((a, b) => a.score - b.score)
      .map(({row}) => row);
  }

  return { index, search };
})();

// Keep IME composition intact and let keyboard users jump to search from long lists.
function liveSearch(input, run, invalidate = () => {}) {
  let timer;
  function schedule(event) {
    clearTimeout(timer);
    invalidate();
    if (event.isComposing) return;
    if (!input.value.trim()) run();
    else timer = setTimeout(run, 220);
  }
  input.addEventListener("input", schedule);
  input.addEventListener("compositionend", schedule);
  input.form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(timer);
    run();
  });
}

(() => {
  const input = document.querySelector('input[type="search"]');
  if (!input) return;
  input.setAttribute("aria-keyshortcuts", "/");
  input.title = "按 / 聚焦搜索";
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        event.target.isContentEditable || event.target.closest("input,textarea,select,dialog") ||
        document.querySelector("dialog[open]")) return;
    event.preventDefault();
    input.focus();
    input.select();
    input.scrollIntoView({block: "center"});
  });
})();
