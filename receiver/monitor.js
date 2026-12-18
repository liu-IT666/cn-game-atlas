"use strict";
const el = id => document.getElementById(id);
const entries = obj => Object.entries(obj || {});
let atlas, cursor=0, last=0, paused=false, previous, latest, historyRows=[], signature="";
el("host").textContent=location.origin;

function matches(data) {
  const found = new Map();
  function add(group,key,field) {
    if (typeof key !== "string") return;
    key=key.trim();
    key=["teams","flags"].includes(group)?key.toUpperCase():key.toLowerCase();
    const record=atlas[group][key];
    if (!Object.hasOwn(atlas[group],key)) return;
    for (const files of Object.values(record)) for (const file of files) {
      if (!found.has(file)) found.set(file,[]);
      found.get(file).push(field);
    }
  }
  function player(p,path) {
    add("teams",p?.team,path+".team");
    for(const [slot,w] of entries(p?.weapons)) add("weapons",w?.name,path+".weapons."+slot+".name");
    for(const [key,v] of entries(p?.state)) if(v!=null) add("state","state."+key,path+".state."+key);
  }
  player(data.player,"player");
  for(const [key,p] of entries(data.allplayers)) player(p,"allplayers."+key);
  add("maps",data.map?.name,"map.name");
  for(const side of ["ct","t"]) {
    const team=data.map?.["team_"+side];
    if(team) add("teams",side,"map.team_"+side);
    add("flags",team?.flag,"map.team_"+side+".flag");
  }
  add("state","round.bomb="+data.round?.bomb,"round.bomb");
  return found;
}

function renderAssets() {
  if(!atlas || !latest) return;
  const files=matches(latest), key=JSON.stringify([...files]);
  if(signature===key) return;
  signature=key;
  el("total").textContent=files.size;
  el("assets").textContent=files.size?"":"本帧没有匹配的素材";
  for(const [file,paths] of files) {
    const card=document.createElement("figure");
    card.title=paths.join("\n");
    if(atlas.images[file]) {
      const image=new Image();
      image.src=atlas.images[file];
      image.alt=file;
      card.append(image);
    }
    const caption=document.createElement("code");
    caption.textContent=paths[0]+(paths.length>1?" +"+(paths.length-1):"");
    card.append(caption,document.createElement("br"),file);
    el("assets").append(card);
  }
}

function flatten(obj) {
  const out=new Map();
  function visit(value,path) {
    if(value && typeof value==="object" && Object.keys(value).length) {
      for(const [key,v] of entries(value)) {
        if(!path && ["previously","added"].includes(key)) continue;
        visit(v,path?path+"."+key:key);
      }
    } else out.set(path,JSON.stringify(value));
  }
  visit(obj,"");
  return out;
}
function accept([n,time,data]) {
  if(n!==cursor+1) {previous=null;historyRows=[]}
  const current=flatten(data);
  if(previous) {
    const rows=[];
    for(const path of new Set([...current.keys(),...previous.keys()])) {
      const from=previous.get(path), to=current.get(path);
      if(from!==to) rows.push([n,path,from??"新增",to??"移除"]);
    }
    historyRows=rows.concat(historyRows).slice(0,500);
  }
  previous=current; latest=data; cursor=n; last=time;
}
function changes() {
  const q=el("query").value.trim().toLowerCase();
  const rows=historyRows.filter(row=>row.join(" ").toLowerCase().includes(q)).slice(0,100);
  const box=el("changes");
  box.textContent=rows.length?"":q?"未找到匹配的变化":"等待下一次字段变化…";
  for(const [n,path,a,b] of rows) {
    const row=document.createElement("div");
    const text=(tag,value)=>{const t=document.createElement(tag);t.textContent=value;row.append(t)};
    text("code","#"+n+"  "+path);
    text("del",a); row.append(" → "); text("ins",b);
    box.append(row);
  }
}
el("query").oninput=changes;
function draw(){
  if(!latest) return;
  el("count").textContent="#"+cursor+" · "+new Date(last).toLocaleTimeString();
  el("save").disabled=false;
  el("raw").textContent=JSON.stringify(latest,null,2);
  changes();
  renderAssets();
}
el("pause").onclick=()=>{
  paused=!paused;
  el("pause").textContent=paused?"继续查看":"暂停查看";
  el("pause").setAttribute("aria-pressed",String(paused));
};
el("save").onclick=()=>{
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([el("raw").textContent],{type:"application/json"}));
  a.download="gsi-"+cursor+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
async function poll(){
  const status=el("status");
  try{
    if(!paused) {
      const response=await fetch("/frames?"+cursor);
      if(!response.ok) throw Error();
      const frames=await response.json();
      if(!paused && frames.length){frames.forEach(accept);draw()}
    }
    const age=Math.floor((Date.now()-last)/1000);
    status.dataset.live=String(!paused && last>0 && age<=35);
    status.textContent=paused?"已暂停查看 · 接收继续":!last?"本机已就绪 · 等待 CS2":age>35?age+" 秒未收到推送":"正在接收";
  }catch{
    status.dataset.live="false";
    status.textContent="接收端已断开 · 正在重连";
  }
  setTimeout(poll,250);
}
fetch("/atlas.json").then(r=>r.json()).then(data=>{atlas=data;renderAssets()})
  .catch(()=>el("assets").textContent="未能读取 atlas.json，请完整解压工具包。");
poll();
