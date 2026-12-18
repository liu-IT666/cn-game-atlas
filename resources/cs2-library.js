"use strict";

function cs2Library({data, node, imageFrame, stopImages, thumbnailFor, localFilePreview, exportFiles, releaseFont}) {
  const id = key => document.getElementById(key);
  const page = document.querySelector(".resource-page");
  const intro = page.querySelector(".intro");
  const query = id("resource-query");
  const list = id("resource-list");
  const more = id("resource-more");
  const bulk = id("resource-bulk");
  const status = id("resource-status");
  const reset = id("resource-reset");
  const picker = id("cs2-category");
  const side = id("resource-filters");
  const params = new URLSearchParams(location.search);
  const chosen = new Set();
  const rows = data.entries.map(e => atlasSearch.index(e,
    [e.name, ...e.aliases], [...cs2Terms(e), e.category, e.context, ...(e.gsi || []), e.archivePath]));
  const maps = new Map();
  for (const e of rows) {
    if (!e.archivePath.startsWith("maps/")) continue;
    for (const key of e.gsi || []) {
      const title = e.aliases.find(a => /[\u4e00-\u9fff]/.test(a))?.split(" ")[0] || key;
      maps.set(key, title + (key.endsWith("_night") ? " · 夜间" : ""));
    }
  }
  const categories = {all:"全部素材", maps:"地图专题", ...data.categories};
  const formats = Object.keys(data.summary.formats);
  let category = Object.hasOwn(categories, params.get("type")) ? params.get("type") : "all";
  let results = [], limit = 40, inspecting, onlyChosen = false;
  const size = items => {
    const bytes = items.reduce((total,e) => total + e.bytes, 0);
    return bytes >= 1048576 ? (bytes/1048576).toFixed(1)+" MiB" : Math.ceil(bytes/1024)+" KiB";
  };
  function button(text, click, cls = "") {
    const b = node("button",cls,text);
    b.type = "button";
    b.addEventListener("click",click);
    return b;
  }
  function select(label, options, value) {
    const field = node("select");
    field.setAttribute("aria-label", label);
    for (const [key,name] of options) field.add(new Option(name,key));
    if ([...field.options].some(o=>o.value === value)) field.value = value;
    return field;
  }
  function copy(text, label) {
    const b = button(label, async () => {
      try {
        await navigator.clipboard.writeText(text);
        b.textContent = "已复制";
        setTimeout(()=>b.textContent = label,1200);
      } catch { window.prompt("复制内容",text); }
    });
    b.title = text;
    return b;
  }
  function role(e) {
    const file = e.archivePath.split("/").at(-1).split(".")[0];
    return ({radar:"雷达图",radarLower:"下层雷达",coordinates:"坐标参数",emblem:"地图徽标",cover:"地图封面"})[file]
      || "场景截图 " + (file.match(/_(\d+)$/)?.[1] || "");
  }
  function writeUrl() {
    const args = new URLSearchParams({game:"cs2"});
    if (category !== "all") args.set("type", category);
    if (category === "maps") args.set("map",map.value);
    if (format.value) args.set("format",format.value);
    if (query.value.trim()) args.set("q",query.value.trim());
    if (inspecting) args.set("id",inspecting.id);
    history.replaceState(null,"","?"+args+(panel.open ? location.hash : ""));
  }
  function clearFilters() {
    query.value = format.value = "";
    onlyChosen = false;
  }
  function switchTo(key) {
    category = key;
    onlyChosen = false;
    if (key === "maps") clearFilters();
    render();
    query.form.scrollIntoView({block:"nearest"});
  }
  function inCategory(e,key) {
    if (key === "maps") return e.archivePath.startsWith("maps/");
    return key === "all" || e.types.includes(key);
  }

  document.body.classList.add("cs-library");
  document.title = "CS2 HUD 素材库 · 国服游戏图鉴";
  id("resource-title").textContent = "CS2 HUD 素材库";
  query.placeholder = "搜索中文名、文件名或 GSI 键";
  const workspace = node("div","cs-workspace");
  const main = node("div","cs-results");
  intro.after(workspace);
  workspace.append(side, main);
  const tools = node("div","cs-tools");
  const format = select("文件格式",[["","全部格式"],...formats.map(f=>[f,f])],params.get("format"));
  const map = select("专题地图",[...maps].sort((a,b)=>a[1].localeCompare(b[1],"zh-CN")),
    params.get("map") || "de_nuke");
  const topic = node("div","cs-topic");
  const backgrounds = [["dark","深色"],["light","白色"],["grid","透明棋盘"],["color","自定义"]];
  const background = select("预览背景",backgrounds,"dark");
  const color = node("input");
  color.type = "color";
  color.value = "#254c63";
  color.setAttribute("aria-label","自定义背景颜色");
  function paint() {
    document.body.dataset.backdrop = background.value;
    color.hidden = background.value !== "color";
    document.body.style.setProperty("--cs-color",color.value);
  }
  background.onchange = color.oninput = paint;
  paint();
  const view = node("div","cs-view");
  view.append(node("span",null,"背景"),background,color);
  tools.append(query.form,format,view);
  const mark = button("",()=>{
    const visible = results.slice(0,limit);
    const add = visible.some(e=>!chosen.has(e));
    for (const e of visible) add ? chosen.add(e) : chosen.delete(e);
    sync();
  });
  bulk.before(mark);
  const tray = node("div","cs-tray");
  const panel = id("gsi-preview");
  main.append(tools,id("cs2-category-picker"),topic,panel,page.querySelector(".resource-toolbar"),list,more,tray);
  id("cs2-category-picker").hidden = false;
  const groupNames = {all:"浏览", "cs2-01":"对局与界面","cs2-04":"地图","cs2-07":"赛事与其他"};
  const labels = {"cs2-01":"武器与道具图标","cs2-02":"武器默认外观","cs2-03":"HUD 元素","cs2-06":"地图截图","cs2-08":"战队标志"};
  for (const [key,name] of Object.entries(categories)) {
    if (groupNames[key]) side.append(node("h2",null,groupNames[key]));
    const b = button(labels[key] || name,()=>switchTo(key));
    b.dataset.type = key;
    b.title = name;
    b.append(node("small",null,key === "maps" ? maps.size : rows.filter(e=>inCategory(e,key)).length));
    side.append(b);
    picker.add(new Option(name,key));
  }
  picker.onchange = ()=>switchTo(picker.value);
  format.onchange = ()=>{ onlyChosen = false; render(); };
  map.onchange = ()=>{ clearFilters(); render(); };
  function mapLink(key) {
    return button("地图专题 ↗",()=>{
      modal.close();
      map.value = key;
      switchTo("maps");
    });
  }
  function showTopic() {
    topic.hidden = category !== "maps" || onlyChosen;
    topic.replaceChildren();
    if (topic.hidden) return;
    const key = map.value;
    const group = rows.filter(e=>inCategory(e,"maps") && e.gsi?.includes(key));
    const info = node("div");
    info.append(node("small",null,"地图专题"), map,copy(key,key));
    const pack = atlasExport.control("CS2 - "+key,()=>exportFiles(group,{maps:new Set([key])}),
      "整套 ZIP · "+group.length+" 项 · "+size(group));
    topic.append(info,pack);
  }
  function checkbox(e) {
    const label = node("label","item-checkbox");
    const box = node("input");
    box.type = "checkbox";
    box.checked = chosen.has(e);
    box.setAttribute("aria-label","勾选 "+e.sourceFile.name);
    box.onchange = ()=>{
      box.checked ? chosen.add(e) : chosen.delete(e);
      sync();
    };
    label.append(box);
    return label;
  }
  function append(start) {
    for (const e of results.slice(start,limit)) {
      const row = node("li","selectable-item");
      const card = button("",()=>open(e),"resource-card");
      card.title = e.sourceFile.name;
      const art = e.images.length ? imageFrame(thumbnailFor(e)) : node("span","resource-art",e.context);
      if (e.types.includes("cs2-06")) card.classList.add("cs-photo");
      const caption = e.archivePath.startsWith("maps/") ? role(e) : e.type === "cs2-07" ? cs2Terms(e)[0] : "";
      card.append(art,node("strong",null,e.name),node("small",null,[caption,e.context].filter(Boolean).join(" · ")));
      row.append(card,checkbox(e));
      list.append(row);
    }
    more.hidden = limit >= results.length;
  }
  function sync() {
    if (onlyChosen && !modal.open && results.length !== chosen.size) {
      onlyChosen = chosen.size > 0;
      render();
      return;
    }
    list.querySelectorAll("input").forEach((box,i)=>box.checked = chosen.has(results[i]));
    mark.hidden = !results.length || onlyChosen;
    mark.textContent = results.slice(0,limit).every(e=>chosen.has(e)) ? "取消本页勾选" : "全选已显示";
    tray.hidden = !chosen.size;
    tray.replaceChildren();
    bulk.hidden = !!chosen.size;
    if (!chosen.size) return;
    const items = [...chosen];
    const count = button((onlyChosen ? "返回列表" : "查看已选")+" · "+items.length,()=>{
      onlyChosen = !onlyChosen;
      render();
      tools.scrollIntoView({block:"nearest"});
    });
    const clear = button("清空",()=>{chosen.clear();sync();});
    tray.append(count,node("small",null,size(items)),clear,
      atlasExport.control("CS2 HUD 已选素材",()=>exportFiles(items),"导出已选 ZIP"));
  }
  function render() {
    limit = 40;
    bulk.inert = false;
    picker.value = category;
    for (const b of side.querySelectorAll("button")) b.setAttribute("aria-pressed",String(!onlyChosen && b.dataset.type === category));
    showTopic();
    const pool = rows.filter(e=>inCategory(e,category) && (category !== "maps" || e.gsi?.includes(map.value))
      && (!format.value || e.context === format.value));
    results = onlyChosen ? [...chosen] : atlasSearch.search(pool,query.value);
    stopImages(list);
    list.replaceChildren();
    append(0);
    reset.hidden = !onlyChosen && !query.value && !format.value && results.length > 0;
    status.textContent = results.length ? (onlyChosen ? "已选" : "共")+" "+results.length+" 项 · "+size(results) : "无匹配素材";
    const snapshots = results;
    const fullMap = category === "maps" && !query.value && !format.value;
    const enabled = !onlyChosen && !fullMap && results.length && (category !== "all" || query.value || format.value);
    bulk.replaceChildren(...(enabled ? [atlasExport.control("CS2 - "+categories[category],
      ()=>exportFiles(snapshots),"导出结果 ZIP · "+results.length)] : []));
    sync();
    writeUrl();
  }
  reset.onclick = ()=>{clearFilters();render();query.focus();};
  more.onclick = ()=>{
    const first = limit;
    limit += 40;
    append(first);
    sync();
    list.children[first]?.firstElementChild.focus();
  };
  liveSearch(query,()=>{onlyChosen = false;render();},()=>{bulk.inert = true;});

  const modal = node("dialog","cs-dialog");
  modal.setAttribute("aria-labelledby","cs-file");
  document.body.append(modal);
  function cleanup() {
    stopImages(modal);
    releaseFont();
    modal.replaceChildren();
  }
  modal.addEventListener("close",()=>{
    inspecting = null;
    cleanup();
    if (onlyChosen) sync();
    writeUrl();
  });
  modal.onclick = event=>{if(event.target === modal) modal.close();};
  function open(e) {
    cleanup();
    inspecting = e;
    writeUrl();
    const box = node("article");
    const head = node("header");
    const title = node("h2",null,e.sourceFile.name);
    title.id = "cs-file";
    const close = button("×",()=>modal.close());
    close.setAttribute("aria-label","关闭预览");
    head.append(title,close);
    box.append(head);
    if (e.images.length) {
      const pane = node("div","cs-pane");
      const art = imageFrame([e.sourceFile.url],{eager:true});
      pane.append(art);
      const controls = node("div","cs-row");
      const bg = select("预览底色",backgrounds,background.value);
      const custom = color.cloneNode();
      custom.value = color.value;
      function updateBg() {
        background.value = bg.value;
        color.value = custom.value;
        custom.hidden = bg.value !== "color";
        paint();
      }
      bg.onchange = custom.oninput = updateBg;
      let zoom = 1;
      const scale = button("100%",()=>resize(1));
      function resize(value) {
        zoom = Math.min(5,Math.max(0.5,value));
        art.style.width = art.style.height = zoom*100+"%";
        pane.scrollLeft = (pane.scrollWidth-pane.clientWidth)/2;
        pane.scrollTop = (pane.scrollHeight-pane.clientHeight)/2;
        scale.textContent = zoom*100+"%";
      }
      const minus = button("−",()=>resize(zoom-.5));
      const plus = button("+",()=>resize(zoom+.5));
      plus.setAttribute("aria-label","放大");
      minus.setAttribute("aria-label","缩小");
      controls.append(bg,custom,minus,scale,plus);
      if (e.context === "SVG") {
        const tint = node("input");
        tint.type = "color";
        tint.value = "#ffb55a";
        tint.setAttribute("aria-label","SVG 预览颜色");
        const toggle = button("单色预览",()=>{
          tint.hidden = !tint.hidden;
          toggle.setAttribute("aria-pressed",String(!tint.hidden));
          art.classList.toggle("tinted",!tint.hidden);
        });
        tint.hidden = true;
        tint.oninput = ()=>art.style.setProperty("--tint",tint.value);
        art.style.setProperty("--mask",'url("'+new URL(e.sourceFile.url,document.baseURI).href+'")');
        controls.append(toggle,tint);
      }
      box.append(pane,controls);
    } else box.append(localFilePreview(e));
    const dimensions = e.dimensions?.join(" × ");
    box.append(node("p",null,[e.category,dimensions,size([e])].filter(Boolean).join(" · ")));
    const actions = node("div","cs-row");
    const check = checkbox(e);
    check.append(node("span",null,"勾选"));
    actions.append(check,copy(e.sourceFile.name,"复制文件名"));
    for (const key of e.gsi || []) {
      actions.append(copy(key,key));
      if (maps.has(key)) {
        const jump = mapLink(key);
        jump.textContent = (maps.get(key) || key) + "专题 ↗";
        actions.append(jump);
      }
    }
    const link = node("a",null,"下载原文件");
    link.href = e.sourceFile.url;
    link.download = e.sourceFile.name;
    actions.append(link,atlasExport.control("CS2 - "+e.name,()=>exportFiles([e]),"导出 ZIP"));
    const paths = node("details");
    paths.append(node("summary",null,"文件路径"),node("p",null,e.archivePath),node("p",null,e.paths.join(" · ")));
    box.append(actions,paths);
    modal.append(box);
    modal.showModal();
  }
  render();
  const initial = rows.find(e=>e.id === params.get("id"));
  if (initial) open(initial);
  if (panel.open) panel.scrollIntoView();
}
