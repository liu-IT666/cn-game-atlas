"use strict";

function setupGsiConfig() {
  const form = document.getElementById("gsi-config");
  const field = key => form.querySelector("#cfg-" + key);
  const host = field("host"), port = field("port"), token = field("token");
  const filename = "gamestate_integration_atlas.cfg";
  const common = {
    provider:"客户端", map:"地图与比分", map_round_wins:"回合历史", round:"回合状态",
    player_id:"玩家身份", player_state:"生命与经济", player_weapons:"武器弹药", player_match_stats:"个人战绩"
  };
  const observer = {
    player_position:"当前视角位置", allplayers_id:"全员身份", allplayers_state:"全员状态",
    allplayers_weapons:"全员武器", allplayers_match_stats:"全员战绩", allplayers_position:"全员位置",
    phase_countdowns:"阶段倒计时", bomb:"炸弹实体", allgrenades:"投掷物"
  };
  const boxes = [];
  for (const [key,title] of Object.entries({...common,...observer})) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = key;
    const code = document.createElement("code");
    code.textContent = key;
    label.append(box,title,code);
    field("components").append(label);
    boxes.push(box);
  }
  const profiles = [...form.querySelectorAll("[data-profile]")];
  function applyProfile(profile) {
    for (const box of boxes) box.checked = profile === "hud" || Object.hasOwn(common,box.value);
    render();
  }

  function destination() {
    const raw = host.value.trim();
    if (!raw || /[\s"\\#\x00-\x1f\x7f]/.test(raw)) throw Error("请填写有效的推送地址，不要包含空格、引号或 #。");
    const full = /^https?:\/\//i.test(raw) ? raw : "http://"+raw;
    const authority = full.split("://")[1].split(/[/?]/)[0];
    if (!authority || authority.includes("@") || authority.endsWith(":") || /:\/\//.test(full.slice(full.indexOf("://")+3).split("?")[0]))
      throw Error("请使用 IP、域名或不含用户名和密码的 HTTP(S) 地址。");
    let url;
    try { url = new URL(full); } catch {
      throw Error("地址或内嵌端口无效。IPv6 地址请用方括号包裹。");
    }
    if (!url.hostname || url.hostname==="0.0.0.0" || url.hostname==="[::]")
      throw Error("请填写接收端的实际 IP 或域名。本机可用 127.0.0.1。");
    if (!/^\d{1,5}$/.test(port.value) || +port.value<1 || +port.value>65535)
      throw Error("端口必须是 1 到 65535 之间的整数。");
    const embedded = authority.match(/:(\d+)$/);
    if (embedded && +embedded[1]!==+port.value) throw Error("地址中的端口与端口栏不一致，请统一或移除地址中的端口。");
    return url.protocol+"//"+url.hostname+":"+Number(port.value)+url.pathname+url.search;
  }

  function config(uri,keys,secret) {
    const lines = ['"CS2 Atlas HUD"',"{",'    "uri" "'+uri+'"',
      '    "timeout" "5.0"','    "buffer" "0.1"','    "throttle" "0.1"','    "heartbeat" "30.0"'];
    if (secret) lines.push('    "auth"','    {','        "token" "'+secret+'"','    }');
    lines.push('    "data"','    {',...keys.map(key=>'        "'+key+'" "1"'),'    }','}',"");
    return lines.join("\r\n");
  }

  function render() {
    field("status").textContent = "";
    const keys = boxes.filter(box=>box.checked).map(box=>box.value);
    field("count").textContent = "推送内容 · 已选 "+keys.length+" / "+boxes.length;
    for (const b of profiles) {
      const matches = boxes.every(box=>box.checked===(b.dataset.profile==="hud" || Object.hasOwn(common,box.value)));
      b.setAttribute("aria-pressed",String(matches));
    }
    const submit = form.querySelector("[type=submit]");
    try {
      const uri = destination();
      if (!keys.length) throw Error("请至少勾选一项推送内容。");
      if (token.value && !/^[\x21\x23-\x5b\x5d-\x7e]+$/.test(token.value))
        throw Error("令牌仅支持可见 ASCII 字符，不能包含双引号或反斜杠。");
      field("text").textContent = config(uri,keys,token.value ? "********" : "");
      field("error").textContent = "";
      submit.disabled = false;
      return config(uri,keys,token.value);
    } catch (error) {
      field("text").textContent = "等待有效配置…";
      field("error").textContent = error.message;
      submit.disabled = true;
      return null;
    }
  }

  for (const b of profiles) b.onclick=()=>applyProfile(b.dataset.profile);
  host.addEventListener("input",()=>{
    const authority = host.value.trim().replace(/^https?:\/\//i,"").split(/[/?]/)[0];
    const match = authority.match(/:(\d+)$/);
    if (match) port.value=match[1];
  });
  port.addEventListener("input",()=>{
    host.value=host.value.replace(/^((?:https?:\/\/)?(?:\[[^\]]+\]|[^:/?#]+)):\d+(?=[/?]|$)/i,"$1");
  });
  form.oninput = render;
  form.onreset = event=>{
    event.preventDefault();
    host.value=host.defaultValue;
    port.value=port.defaultValue;
    token.value="";
    for (const details of form.querySelectorAll("details")) details.open=false;
    applyProfile("hud");
  };
  form.onsubmit = event=>{
    event.preventDefault();
    const text = render();
    if (!text) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text],{type:"application/octet-stream"}));
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    field("status").textContent = "已生成 "+filename+"，请保留 .cfg 后缀。";
  };
  applyProfile("hud");
}
