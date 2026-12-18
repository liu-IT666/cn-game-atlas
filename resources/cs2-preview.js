"use strict";

function atlasGsiPreview({node, imageFrame, stopImages, catalogue, loadMapping, exportFiles, archiveMapping, thumbnailFor}) {
  const labels = {weapons:"武器", maps:"地图", teams:"阵营", flags:"国旗", state:"状态"};
  const roles = {icon:"图标", defaultImage:"默认外观", radar:"雷达图", radarLower:"下层雷达",
    coordinates:"坐标参数", emblem:"地图徽标", cover:"地图封面", screenshots:"场景截图", gloves:"手套", avatar:"阵营头像"};
  const example = {
    provider:{appid:730}, map:{name:"de_nuke"},
    player:{team:"CT", weapons:{weapon_0:{name:"weapon_ak47"}}},
    allplayers:{"76561198000000000":{team:"T", weapons:{weapon_0:{name:"weapon_awp"}}}},
  };
  const id = key => document.getElementById(key);
  const panel = id("gsi-preview"), form = id("gsi-form"), input = id("gsi-input");
  const browser = id("dev-browser"), search = id("dev-query"), group = id("dev-group");
  const list = id("dev-list"), detail = id("dev-detail"), tree = id("dev-tree");
  const status = id("gsi-status"), results = id("gsi-results"), toolbar = id("gsi-export");
  let mapping, index, revision = 0;
  const isObject = value => value && typeof value === "object" && !Array.isArray(value);
  const pairs = value => isObject(value) ? Object.entries(value) : [];
  function button(text,run,cls="dev-button") {
    const b = node("button",cls,text);
    b.type = "button";
    b.onclick = run;
    return b;
  }
  function copy(value,label=value) {
    const b = button(label,async()=>{
      try {
        await navigator.clipboard.writeText(value);
        b.textContent = "已复制";
        setTimeout(()=>b.textContent=label,1100);
      } catch { window.prompt("复制内容",value); }
    },"dev-copy");
    b.title = "复制 "+value;
    b.setAttribute("aria-label",b.title);
    return b;
  }
  function download(paths,keys) {
    const data = archiveMapping(mapping,new Set(paths),keys);
    const link = node("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    link.download = "gsi-map.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function lookup(kind,key) {
    const record = mapping[kind];
    if (!Object.hasOwn(record,key)) return [];
    return pairs(record[key]).flatMap(([role,paths])=>paths.map(path=>{
      const asset = mapping.assets[path];
      const entry = catalogue.get(path);
      return {role,path,asset,entry,valid:!!(entry && asset?.url && asset.url === entry.sourceFile.url)};
    }));
  }
  function fields(kind,key) {
    if (kind !== "state") return mapping.fields[kind];
    if (key.startsWith("round.")) return ["round.bomb"];
    return ["player."+key,"allplayers.*."+key];
  }
  function purpose(kind,role) {
    if (role !== "icon") return roles[role] || role;
    return {weapons:"武器图标",flags:"国旗",state:"状态图标"}[kind] || "图标";
  }
  function buildIndex() {
    const records = [];
    group.add(new Option("全部分类",""));
    for (const [kind,label] of Object.entries(labels)) {
      const keys = Object.keys(mapping[kind]);
      group.add(new Option(label+" · "+keys.length,kind));
      for (const key of keys) {
        const files = lookup(kind,key);
        const words = files.flatMap(({entry,role,path})=>[purpose(kind,role),path,
          ...(entry ? [entry.name,...entry.aliases,...cs2Terms(entry)] : [])]);
        records.push(atlasSearch.index({kind,key,files},[key],[label,...fields(kind,key),...words]));
      }
    }
    return records;
  }
  function read(payload) {
    const records = new Map();
    const issues = [];
    function add(kind,value,path) {
      if (value === undefined) return;
      if (typeof value !== "string" || !value.trim()) {
        issues.push(path+" · 需要非空字符串");
        return;
      }
      const key = ["flags","teams"].includes(kind) ? value.trim().toUpperCase() : value.trim().toLowerCase();
      const uid = kind+"/"+key;
      if (!records.has(uid)) records.set(uid,{kind,key,paths:new Set(),files:lookup(kind,key)});
      records.get(uid).paths.add(path);
    }
    function player(p,base) {
      if (!isObject(p)) return;
      add("teams",p.team,base+".team");
      for (const [slot,weapon] of pairs(p.weapons)) {
        const path = base+".weapons."+slot+".name";
        if (weapon?.name === undefined) issues.push(path+" · 缺少名称");
        else add("weapons",weapon.name,path);
      }
      for (const [key,value] of pairs(p.state)) {
        const path = base+".state."+key;
        if (value == null) issues.push(path+" · 空值");
        else add("state","state."+key,path);
      }
    }
    player(payload.player,"player");
    for (const [who,p] of pairs(payload.allplayers)) player(p,"allplayers."+who);
    add("maps",payload.map?.name,"map.name");
    for (const side of ["ct","t"]) {
      const team = payload.map?.["team_"+side], path = "map.team_"+side;
      if (isObject(team)) {
        add("teams",side,path);
        add("flags",team.flag,path+".flag");
      }
    }
    if (payload.round?.bomb !== undefined) {
      const bomb = payload.round.bomb;
      if (typeof bomb === "string" && bomb.trim()) add("state","round.bomb="+bomb.trim(),"round.bomb");
      else issues.push("round.bomb · 需要非空字符串");
    }
    return {records:[...records.values()],issues};
  }

  // Only query known, same-origin asset paths. A network failure isn't evidence of a missing file.
  function checker(paths,output) {
    const check = button("检测原文件",async()=>{
      check.disabled = true;
      output.replaceChildren();
      const pending = [...paths], errors = [];
      let done = 0;
      async function worker() {
        while (pending.length && check.isConnected) {
          const path = pending.pop();
          try {
            const response = await fetch(mapping.assets[path].url,{method:"HEAD",signal:AbortSignal.timeout(12000)});
            if (!response.ok) errors.push(path+([404,410].includes(response.status) ? " · 文件缺失" : " · HTTP "+response.status));
          } catch { errors.push(path+" · 无法确认，请重试"); }
          check.textContent = ++done+" / "+paths.length;
        }
      }
      await Promise.all(Array.from({length:4},worker));
      check.disabled = false;
      check.textContent = "重新检测";
      output.append(node("p",null,"可访问 "+(done-errors.length)+" / "+done));
      for (const error of errors) output.append(node("div","gsi-missing",error));
    });
    return check;
  }

  function show(records,body,actions,summary,issues=[]) {
    const checked = new Set(), boxes = new Map(), batches = new Map();
    const keys = Object.fromEntries(Object.keys(labels).map(kind=>[kind,new Set()]));
    const count = node("span","gsi-selection-count");
    const chosen = node("div","gsi-selected-export");
    const clear = button("清空选择",()=>{checked.clear();sync();},"gsi-selection-clear");
    const controls = node("div","dev-batches");
    const buttons = new Map();
    const json = button("",()=>download(checked.size ? checked : boxes.keys(),keys));
    function sync() {
      for (const [path,inputs] of boxes) for (const box of inputs) box.checked = checked.has(path);
      for (const [label,paths] of batches) {
        const n = [...paths].filter(path=>checked.has(path)).length;
        buttons.get(label).setAttribute("aria-pressed",n===paths.size ? "true" : n ? "mixed" : "false");
      }
      count.textContent = "已选 "+checked.size+" 个文件";
      clear.hidden = !checked.size;
      chosen.replaceChildren();
      json.textContent = checked.size ? "导出已选 JSON" : "导出映射 JSON";
      if (checked.size) {
        const paths = [...checked];
        chosen.append(atlasExport.control("CS2 GSI 已选素材",()=>exportFiles(mapping,paths,keys),"导出已选 ZIP"));
      }
    }
    function card(kind,{entry,path,role,asset}) {
      const item = node("li","gsi-file-item");
      const link = node("a","gsi-file");
      link.href = asset.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const name = entry.sourceFile.name;
      if (entry.images.length) {
        const tiny = thumbnailFor(path);
        link.append(imageFrame(tiny ? [tiny,asset.url] : [asset.url]));
      } else link.append(node("span","resource-art",entry.context));
      link.append(node("strong",null,roles[role] || role),node("small",null,name));
      const label = node("label","item-checkbox");
      const box = node("input");
      box.type = "checkbox";
      box.setAttribute("aria-label","勾选 "+(roles[role] || role)+" "+name);
      box.onchange = ()=>{
        if (box.checked) checked.add(path);
        else checked.delete(path);
        sync();
      };
      const batch = purpose(kind,role);
      if (!batches.has(batch)) batches.set(batch,new Set());
      batches.get(batch).add(path);
      if (!boxes.has(path)) boxes.set(path,[]);
      boxes.get(path).push(box);
      label.append(box);
      item.append(link,label,copy(path,"复制路径"));
      return item;
    }
    let hits = 0;
    const checks = node("div","dev-checks");
    checks.setAttribute("role","status");
    body.append(checks);
    for (const [kind,label] of Object.entries(labels)) {
      const section = node("section","gsi-group gsi-group-"+kind);
      for (const record of records.filter(r=>r.kind===kind)) {
        const {files,key} = record;
        const paths = record.paths || fields(kind,key);
        if (!files.length) {
          const known=kind==="state" && reference.findPath([...paths][0]);
          issues.push([...paths].join("、")+" → "+key+(known?" · 已收录字段，无对应素材":" · 未收录"));
        }
        for (const file of files) if (!file.valid) issues.push(key+" · 素材索引缺失或不一致 · "+file.path);
        const valid = files.filter(f=>f.valid);
        if (!valid.length) continue;
        hits++;
        keys[kind].add(key);
        const row = node("div","gsi-match");
        const title = node("h4");
        title.append(copy(key));
        const sources = node("div","dev-paths");
        for (const path of paths) sources.append(copy(path));
        row.append(title,sources);
        const grid = node("ul","gsi-files");
        for (const file of valid) grid.append(card(kind,file));
        row.append(grid);
        const radar = mapping.radarTransforms[key];
        if (kind==="maps" && radar) {
          const info = node("details","dev-radar");
          info.append(node("summary",null,"雷达坐标参数"),copy(JSON.stringify(radar,null,2),"复制参数"),
            node("pre",null,JSON.stringify(radar,null,2)));
          row.append(info);
        }
        section.append(row);
      }
      if (section.childElementCount) {
        if (body===results) section.prepend(node("h3",null,label));
        body.append(section);
      }
    }
    if (issues.length) {
      const missing = node("details","dev-issues");
      missing.open = true;
      missing.append(node("summary",null,"未匹配或缺失 · "+issues.length));
      for (const issue of issues) missing.append(node("div",null,issue));
      body.prepend(missing);
    }
    summary.textContent = "匹配 "+hits+" 项 · "+boxes.size+" 个文件";
    if (!boxes.size) return;
    for (const [label,paths] of batches) {
      const b = button(label+" "+paths.size,()=>{
        const remove = [...paths].every(path=>checked.has(path));
        for (const path of paths) remove ? checked.delete(path) : checked.add(path);
        sync();
      });
      buttons.set(label,b);
      controls.append(b);
    }
    const all = [...boxes.keys()];
    actions.append(count,clear,chosen,atlasExport.control("CS2 GSI 匹配素材",
      ()=>exportFiles(mapping,all,keys),"导出全部匹配 ZIP"),json,checker(all,checks));
    body.prepend(controls);
    sync();
  }

  function select(record) {
    for (const b of list.children) b.setAttribute("aria-pressed",String(b.dataset.key===record.key && b.dataset.kind===record.kind));
    stopImages(detail);
    detail.replaceChildren();
    const summary = node("p","dev-summary");
    const actions = node("div","gsi-export-controls"), body = node("div");
    const title = node("div","dev-title");
    title.append(node("b",null,labels[record.kind]),summary);
    detail.append(title,body,actions);
    show([record],body,actions,summary);
    const row = body.querySelector(".gsi-match");
    if (row) {
      const head = row.querySelector("h4"), paths = row.querySelector(".dev-paths");
      const note = record.kind==="state" && record.key.startsWith("state.") ?
        "按字段是否存在匹配，0 和 false 也会识别。" : mapping.notes[record.kind];
      title.after(head,paths,node("p","dev-note",note.replaceAll("；","。")));
      const path=fields(record.kind,record.key)[0];
      paths.append(button("字段说明",()=>{location.hash="gsi-api/"+path;}));
    }
  }
  function filterIndex() {
    if (!index) return;
    const records = atlasSearch.search(index.filter(r=>!group.value || r.kind===group.value),search.value);
    list.replaceChildren();
    id("dev-count").textContent = records.length+" / "+index.length+" 项映射";
    for (const record of records) {
      const b = button("",()=>select(record),"dev-record");
      b.dataset.key = record.key;
      b.dataset.kind = record.kind;
      b.append(node("span",null,record.key),node("small",null,labels[record.kind]));
      list.append(b);
    }
    list.scrollTop = 0;
    if (records.length) select(records[0]);
    else {
      stopImages(detail);
      detail.replaceChildren(node("p",null,"未找到对应字段或素材。"));
    }
  }
  const reference=gsiReference({
    node,button,copy,
    trySample(data) {
      if (input.value.trim() && !window.confirm("用样本替换当前调试内容？")) return;
      navigate("preview");
      edit();
      input.value=JSON.stringify(data,null,2);
      form.requestSubmit();
      panel.scrollIntoView();
    },
    async viewAssets(kind,key) {
      await navigate("fields");
      if (!index) return;
      search.value=key;
      group.value=kind;
      filterIndex();
      panel.scrollIntoView();
    }
  });
  setupGsiConfig();
  async function switchMode(mode) {
    id("gsi-receiver").hidden=mode!=="receiver";
    id("dev-receiver").setAttribute("aria-pressed",String(mode==="receiver"));
    id("gsi-config").hidden=mode!=="config";
    id("dev-config").setAttribute("aria-pressed",String(mode==="config"));
    const debug=mode==="preview", api=mode==="api";
    id("api-browser").hidden=!api;
    browser.hidden=mode!=="fields";
    form.parentElement.hidden=!debug;
    id("dev-api").setAttribute("aria-pressed",String(api));
    id("dev-index").setAttribute("aria-pressed",String(mode==="fields"));
    id("dev-payload").setAttribute("aria-pressed",String(debug));
    if (api) reference.show(location.hash.slice("#gsi-api/".length));
    if (mode!=="fields" || index) return;
    id("dev-count").textContent="读取映射中…";
    try {
      mapping=await loadMapping();
      if (!index) index=buildIndex();
      filterIndex();
    } catch {
      id("dev-count").textContent="映射读取失败，点击素材映射重试。";
    }
  }
  function navigate(mode) {
    history.replaceState(null,"","#gsi-"+mode);
    return switchMode(mode);
  }
  function anchor() {
    return location.hash.match(/^#gsi-(api|preview|fields|config|receiver)(?:\/.*)?$/)?.[1];
  }
  function openAnchor() {
    if (!anchor()) return;
    panel.open=true;
    switchMode(anchor());
    panel.scrollIntoView();
  }
  id("dev-receiver").onclick=()=>navigate("receiver");
  id("dev-config").onclick=()=>navigate("config");
  id("dev-api").onclick=()=>navigate("api");
  id("dev-index").onclick=()=>navigate("fields");
  id("dev-payload").onclick=()=>navigate("preview");
  search.oninput=group.onchange=filterIndex;
  panel.hidden=false;
  panel.addEventListener("toggle",()=>{
    if (!panel.open && anchor()) history.replaceState(null,"",location.pathname+location.search);
    if (panel.open && !anchor()) navigate(!id("gsi-receiver").hidden?"receiver":!id("gsi-config").hidden?"config":!form.parentElement.hidden?"preview":!browser.hidden?"fields":"api");
  });
  window.addEventListener("hashchange",openAnchor);
  openAnchor();

  function inspectFields(payload) {
    const box=node("details","dev-radar");
    const title=node("summary");
    box.append(title);
    const pending=Object.entries(payload).reverse();
    const fields=[];
    while (pending.length) {
      const [path,value]=pending.pop();
      const record=reference.findPath(path);
      const nested=isObject(value) && !["auth","previously","added"].includes(path);
      if (nested && path.split(".").length<10 && Object.keys(value).length) {
        for (const [key,v] of Object.entries(value).reverse()) pending.push([path+"."+key,v]);
        continue;
      }
      fields.push({path,value,record});
    }
    function append({path,value,record}) {
      const line=node("div","api-meta");
      line.append(node("code",null,path),node("small",null,value===null?"null":Array.isArray(value)?"array":typeof value));
      if (record) line.append(button(record.title,()=>{location.hash="gsi-api/"+record.path;}));
      else line.append(node("small",null,"未收录"));
      box.append(line);
    }
    let offset=0;
    const more=button("显示更多字段",batch);
    function batch() {
      more.remove();
      for (const field of fields.slice(offset,offset+100)) append(field);
      offset+=100;
      if (offset<fields.length) box.append(more);
    }
    title.textContent="推送字段 · "+fields.length;
    box.addEventListener("toggle",()=>{if (box.open && !offset) batch();});
    if (fields.length) results.append(box);
  }

  function reset() {
    revision++;
    input.removeAttribute("aria-invalid");
    stopImages(results);
    results.replaceChildren();
    toolbar.replaceChildren();
    status.textContent = "";
  }
  function parse() {
    try {
      const data = JSON.parse(input.value, (key,value,context) =>
        typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)
          ? context?.source ?? String(value) : value);
      if (!isObject(data)) throw new Error();
      input.removeAttribute("aria-invalid");
      return data;
    } catch {
      input.setAttribute("aria-invalid","true");
      status.textContent = "请输入完整的 JSON 对象，请检查引号、逗号和括号。";
      return null;
    }
  }
  // Preserve the original number tokens, including 64-bit IDs beyond JS precision.
  function format(text) {
    let depth = 0, out = "", previous = "";
    const line = ()=>"\n"+"  ".repeat(Math.min(depth,60));
    for (const token of text.match(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g)) {
      const close = token==="}" || token==="]";
      const open = previous==="{" || previous==="[";
      if (close) depth--;
      if (close ? !open : open || previous===",") out += line();
      if (token==="{" || token==="[") depth++;
      out += token===":" ? ": " : token;
      previous = token;
    }
    return out;
  }
  function branch(key,value) {
    if (value===null || typeof value!=="object") return node("div",null,key+" · "+JSON.stringify(value));
    const d = node("details");
    const children = Object.entries(value);
    d.append(node("summary",null,key+" · "+children.length));
    d.addEventListener("toggle",()=>{
      if (d.open && d.childElementCount===1) {
        for (const [field,item] of children) d.append(branch(field,item));
      }
    });
    return d;
  }
  function edit() {
    tree.replaceChildren();
    tree.hidden = true;
    input.hidden = false;
    input.required = true;
    id("dev-fold").textContent = "折叠查看";
  }
  id("dev-fold").onclick = ()=>{
    if (!tree.hidden) { edit(); return; }
    const data = parse();
    if (!data) return;
    for (const [key,value] of Object.entries(data)) tree.append(branch(key,value));
    if (!tree.childElementCount) tree.append(node("span",null,"{}"));
    input.required = false;
    input.hidden = true;
    tree.hidden = false;
    id("dev-fold").textContent = "返回编辑";
  };
  id("dev-format").onclick = ()=>{
    if (!parse()) return;
    edit();
    input.value = format(input.value);
  };
  id("dev-clear").onclick = ()=>{
    edit();
    input.value = "";
    reset();
    input.focus();
  };
  id("gsi-example").onclick = ()=>{
    edit();
    input.value = JSON.stringify(example,null,2);
    form.requestSubmit();
  };
  input.oninput = reset;
  form.onsubmit = async event=>{
    event.preventDefault();
    reset();
    const current = revision;
    const data = parse();
    if (!data) return;
    status.textContent = "读取映射中…";
    try {
      inspectFields(data);
      mapping = await loadMapping();
      if (current!==revision) return;
      const {records,issues} = read(data);
      if (!records.length && !issues.length) {
        status.textContent = "当前推送没有直接关联的素材，可展开下方字段查看释义。";
        return;
      }
      show(records,results,toolbar,status,issues);
    } catch {
      if (current===revision) status.textContent = "映射读取失败，仍可展开推送字段。";
    }
  };
}
