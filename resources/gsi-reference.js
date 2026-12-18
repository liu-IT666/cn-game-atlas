"use strict";

// Paths describe JSON on the wire. Concrete values from the public sample take
// precedence over fallback examples. * denotes one dynamic property, not an array.
function gsiSchema() {
  const rows = [];
  const add = (path,title,description,sample,component,asset="",type="") => {
    rows.push({path,title,description,sample,component,asset,
      type:type || (typeof sample==="number" ? "number · 整数" : typeof sample)});
  };
  function section(prefix,component,fields) {
    for (const [key,title,note,value,asset,type] of fields)
      add(prefix+"."+key,title,note,value,component,asset,type);
  }
  add("provider","推送来源","发送数据的客户端信息。",{appid:730},"provider");
  section("provider","provider",[
    ["name","游戏名称","部分 CS2 版本仍返回旧游戏名。判断游戏时可同时检查 appid。","Counter-Strike: Global Offensive"],
    ["appid","Steam 应用 ID","CS2 的应用编号为 730。",730],
    ["version","客户端版本","游戏内部版本编号，可用于排查不同版本间的推送差异。",14036],
    ["steamid","发送方 Steam ID","发送客户端的账号，可能与观战目标不同。按字符串保留。","90000000000000001"],
    ["timestamp","推送时间戳","Unix 时间，单位为秒。浏览器构造 Date 时需乘 1000。",1728670087]
  ]);
  add("map","比赛与地图","比赛阶段、双方比分和地图信息。",{name:"de_nuke"},"map");
  section("map","map",[
    ["mode","游戏模式","例如 competitive 竞技、casual 休闲。","competitive"],
    ["name","地图名称","地图内部标识，可用于定位雷达底图和坐标变换。","de_nuke","maps"],
    ["phase","比赛阶段","warmup 热身、live 正赛、intermission 中场、gameover 结束。","live"],
    ["round","回合计数","通常从 0 起算。显示当前局数时结合回合阶段，避免结算时多加一局。",5],
    ["num_matches_to_win_series","系列赛获胜所需场次","如三局两胜为 2。未提供系列赛设置时可为 0。",2],
    ["current_spectators","当前观众数","赛事或转播环境可能提供，缺省不等于零。",120],
    ["souvenirs_total","纪念品总数","赛事相关计数，普通对局可能省略。",0]
  ]);
  for (const side of ["ct","t"]) {
    const key="map.team_"+side, team=side.toUpperCase();
    add(key,team+" 阵营","按当前阵营读取。换边后应重新核对队伍归属。",{score:3},"map");
    section(key,"map",[
      ["name",team+" 队名","赛事设置的队伍名称，常规对局可能缺省。","Team "+team],
      ["flag",team+" 国旗代码","两字母地区代码，按大写值查找旗帜。","CN","flags"],
      ["logo",team+" 队标键","赛事队标标识，需要按业务规则绑定队徽。","team_a"],
      ["score",team+" 比分","该阵营当前的回合得分。",3],
      ["timeouts_remaining",team+" 剩余暂停","剩余可申请的暂停次数。",2],
      ["consecutive_round_losses",team+" 连败回合","连续失利次数，可辅助解读经济走势。",1],
      ["matches_won_this_series",team+" 系列赛胜场","系列赛中已经赢下的地图数。",1]
    ]);
  }
  add("map.round_wins","回合胜负历史","以回合编号字符串为键的对象，绘制时间线时按数字排序。",{"1":"ct_win_defuse"},"map_round_wins");
  add("map.round_wins.*","单回合胜因","例如 ct_win_defuse 拆弹、ct_win_time 超时、t_win_bomb 爆炸、ct_win_elimination 或 t_win_elimination 歼灭。","ct_win_defuse","map_round_wins");
  add("round","当前回合","当前回合的阶段和结算结果。",{phase:"live"},"round");
  section("round","round",[
    ["phase","回合阶段","freezetime 冻结、live 交战、over 结算。","live"],
    ["win_team","获胜阵营","通常在回合结束时出现，值为 CT 或 T。","CT"],
    ["bomb","炸弹事件","planted 已安放、defused 已拆除、exploded 已爆炸。当前仅 planted 关联素材。","planted","state"]
  ]);
  const pos="世界坐标，逗号分隔的 X、Y、Z。拆分并转为数值后再做雷达变换。";
  const sid="90000000000000003";
  add("allplayers","全员数据","观战数据。以玩家标识为键的对象，保留完整字符串。",{[sid]:{team:"CT"}},"allplayers_id");
  for (const many of [false,true]) {
    const base=many?"allplayers.*":"player", cfg=many?"allplayers_":"player_";
    add(base,many?"单名选手":"当前玩家",many?"动态键通常为 Steam ID，不能用数组下标访问。":"本机玩家或当前观战对象，内容随视角改变。",{team:"CT"},cfg+"id");
    section(base,cfg+"id",[
      ["name","玩家昵称","计分板显示名称，不建议作为唯一标识。","Player A"],
      ["clan","战队标签","玩家资料中的战队前缀，可为空。","ALPHA"],
      ["team","所属阵营","CT 反恐精英、T 恐怖分子。","CT","teams"],
      ["observer_slot","观战槽位","用于关联观战切换槽位，0 也是有效值。",0],
      ["xpoverload","经验超载等级","玩家经验超载标识，非竞技段位。",3]
    ]);
    if (!many) section(base,"player_id",[
      ["steamid","玩家 Steam ID","64 位账号标识，保留字符串以免精度丢失。",sid],
      ["activity","客户端活动","例如 playing 游戏中、menu 菜单、textinput 文本输入。","playing"],
      ["spectarget","观战目标","当前被观察玩家的 Steam ID。",sid]
    ]);
    section(base,cfg+"position",[
      ["position","玩家位置",pos,"122.0, 48.0, 0.0"],
      ["forward","面朝方向","逗号分隔的方向向量，不是欧拉角。可用水平分量计算雷达朝向。","0.00, 1.00, 0.00"]
    ]);
    add(base+".state","玩家状态","即时生命、装备和经济信息。",{health:100},cfg+"state");
    section(base+".state",cfg+"state",[
      ["health","生命值","剩余血量 HP，0 可表示死亡。",100,"state"],
      ["armor","护甲值","剩余防弹衣耐久。",57,"state"],
      ["helmet","是否有头盔","false 为未装备，缺少字段表示没有这项数据。",true,"state"],
      ["defusekit","是否有拆弹器","常见于 CT，缺少时不能据此判断所有玩家。",true],
      ["defuse_kit","拆弹器兼容拼写","部分解析库采用此拼写。优先核实原始推送中的 defusekit。",true],
      ["flashed","致盲程度","闪光弹影响强度，通常为 0 到 255。",120],
      ["smoked","烟雾影响","烟雾遮挡强度，0 为无影响。",0],
      ["burning","燃烧影响","火焰影响强度，0 为无影响。",0],
      ["money","当前金钱","当前可用资金，0 也是有效金额。",3500,"state"],
      ["round_kills","本回合击杀","本回合的击杀次数。",2],
      ["round_killhs","本回合爆头击杀","仅统计本回合以爆头完成的击杀。",1],
      ["round_totaldmg","本回合总伤害","当前回合累计造成的伤害。",135],
      ["equip_value","装备价值","当前装备总价值，与可用金钱分开显示。",4750]
    ]);
    add(base+".match_stats","全场战绩","整场比赛累计统计。",{kills:12},cfg+"match_stats");
    section(base+".match_stats",cfg+"match_stats",[
      ["kills","总击杀","本场累计击杀数。",12],["assists","总助攻","本场累计助攻数。",4],
      ["deaths","总死亡","本场累计死亡数，计算 K/D 时注意除零。",6],["mvps","MVP 次数","获得回合最佳的次数。",2],
      ["score","个人得分","计分板个人分数，与队伍比分分开。",28]
    ]);
    add(base+".weapons","武器清单","按槽位组织的对象，槽位顺序可能改变。",{weapon_0:{name:"weapon_ak47"}},cfg+"weapons");
    add(base+".weapons.*","单件武器","遍历 weapon_0 等动态键，按 state 找出正在使用的武器。",{name:"weapon_ak47",state:"active"},cfg+"weapons");
    section(base+".weapons.*",cfg+"weapons",[
      ["name","武器标识","按 weapon_ 开头的完整名称查找图标和默认外观。","weapon_ak47","weapons"],
      ["paintkit","涂装标识","皮肤内部名称。default 表示默认涂装。","default"],
      ["type","武器类型","例如 Rifle 步枪、Pistol 手枪、Knife 刀、Grenade 投掷物。","Rifle"],
      ["state","武器状态","active 正在使用、holstered 收起、reloading 换弹。","active"],
      ["ammo_clip","弹匣余弹","当前弹匣内剩余子弹，近战武器通常省略。",24],
      ["ammo_clip_max","弹匣容量","弹匣最大容量。",30],
      ["ammo_reserve","备用弹药","剩余备弹或可用投掷物数量。",90]
    ]);
  }
  add("phase_countdowns","阶段计时","观战时的阶段倒计时。",{phase:"live",phase_ends_in:"95.7"},"phase_countdowns");
  section("phase_countdowns","phase_countdowns",[
    ["phase","计时阶段","包括 live、freezetime、bomb、defuse、timeout_ct、timeout_t、paused 等。","live"],
    ["phase_ends_in","阶段剩余秒数","数字字符串，可能带小数。显示前转数值，按新快照校准。","95.7"]
  ]);
  add("bomb","炸弹实体","观战信息。与 round.bomb 的回合事件区分。",{state:"dropped"},"bomb");
  section("bomb","bomb",[
    ["state","C4 状态","carried 携带、dropped 掉落、planting 安放中、planted 已安放、defusing 拆除中、defused 已拆除、exploded 已爆炸。","planted"],
    ["position","C4 位置",pos,"456.00, 328.91, 3.91"],
    ["countdown","C4 倒计时","单位秒。根据状态表示安放、爆炸或拆除倒计时。","35.5","","string | false"],
    ["player","炸弹关联玩家","携带、安放或拆除 C4 的玩家标识。",sid,"","string | false"]
  ]);
  add("grenades","投掷物集合","按实体 ID 索引，配置项为 allgrenades。",{"87":{type:"smoke"}},"allgrenades");
  add("grenades.*","单个投掷物","动态实体编号，遍历时先判断值是否为对象。",{type:"smoke"},"allgrenades","","object | false");
  section("grenades.*","allgrenades",[
    ["owner","投掷者","玩家标识，可关联 allplayers。",sid],
    ["type","投掷物类型","例如 smoke 烟雾、frag 手雷、flashbang 闪光、inferno 地面火焰。","smoke"],
    ["position","投掷物位置",pos,"684.19, 418.25, 1.25"],
    ["velocity","速度向量","逗号分隔的 X、Y、Z 速度分量。","69.48, -339.77, 1.19"],
    ["lifetime","实体存活时间","实体生成后经过的秒数，以字符串传输。","1.3"],
    ["effecttime","效果计时","如烟雾生效后经过的秒数，不等同于剩余时间。","6.2"],
    ["flames","火焰点集合","燃烧区域的火焰点，按动态编号索引。",{"0":"100, 200, 0"}],
    ["flames.*","火焰点位置",pos,"100, 200, 0"]
  ]);
  add("auth","自定义认证","由配置中的 auth 块决定，不要把真实认证信息发布到网页。",{token:"REDACTED"},"auth 配置");
  add("auth.token","认证令牌","常用的自定义认证键。仅演示占位值。","REDACTED","auth 配置");
  add("auth.*","自定义认证项","键与值取决于本机配置，调试前请脱敏。","REDACTED","auth 配置","","自定义");
  add("previously","变化前的值","上一次成功推送基准中的旧值。只有差异部分，不能替代完整快照。",{player:{state:{health:100}}},"自动差量");
  add("previously.*","旧值分支","后续路径与原字段一致，例如 previously.player.state.health。",{state:{health:100}},"自动差量","","与原字段对应");
  add("added","新增项标记","标出相对于基准新增的项。具体值从本次快照的同路径读取。",{grenades:{"431":true}},"自动差量");
  add("added.*","新增分支","按动态路径展开，叶节点可为 true。",{431:true},"自动差量","","object | boolean");
  add("tournament_draft","赛事选图","仅赛事场景的社区解析器参考。当前样本未包含，键名需按赛事端核验。",{state:"live"},"tournament_draft");
  section("tournament_draft","tournament_draft",[
    ["state","选图阶段","赛事选图流程状态。","live"],["eventid","赛事 ID","赛事内部编号。",101],
    ["stageid","阶段 ID","赛段编号。",2],["event","赛事名称","当前比赛所属赛事。","Demo Cup"],
    ["stage","赛段名称","如决赛或小组赛。","Final"],
    ["teamid1","第一队 ID","第一支队伍的赛事编号。",10],["teamid2","第二队 ID","第二支队伍的赛事编号。",20],
    ["team1","第一队名称","选图顺序中的第一队。","Team A"],["team2","第二队名称","选图顺序中的第二队。","Team B"]
  ]);
  return rows;
}

function gsiReference({node,button,copy,trySample,viewAssets}) {
  const id = key=>document.getElementById(key);
  const search=id("api-query"), category=id("api-section"), asset=id("api-asset");
  const list=id("api-list"), detail=id("api-detail"), count=id("api-count");
  const groups = {provider:"推送来源",map:"地图与比分",round:"回合",player:"当前玩家",allplayers:"全体玩家",
    phase_countdowns:"阶段计时",bomb:"炸弹",grenades:"投掷物",previously:"旧值",added:"新增项",auth:"认证",tournament_draft:"赛事选图"};
  const rows = gsiSchema();
  const byPath = new Map(rows.map(r=>[r.path,r]));
  const fallback = {allplayers:"90000000000000003",weapons:"weapon_2",grenades:"87",flames:"0",
    round_wins:"1",auth:"custom",previously:"player",added:"grenades"};
  for (const [key,title] of Object.entries(groups)) category.add(new Option(title+" · "+key,key));
  let sample, loading, selected;
  function findPath(path) {
    if (byPath.has(path)) return byPath.get(path);
    const parts = path.split(".");
    if (["previously","added"].includes(parts[0]) && parts.length>1) return byPath.get(parts[0]+".*");
    return byPath.get(parts.map((part,i)=>i && Object.hasOwn(fallback,parts[i-1]) ? "*" : part).join("."));
  }
  function example(row) {
    const keys = row.path.split(".");
    function resolve(data,i) {
      if (i===keys.length) return {value:data,keys:[]};
      if (!data || typeof data!=="object") return;
      for (const key of keys[i]==="*" ? Object.keys(data) : [keys[i]]) {
        if (!Object.hasOwn(data,key)) continue;
        const result=resolve(data[key],i+1);
        if (result) return {value:result.value,keys:[key,...result.keys]};
      }
    }
    const actual = resolve(sample,0);
    const path = actual?.keys || keys.map((key,i)=>key==="*" ? fallback[keys[i-1]] : key);
    const value = actual ? actual.value : row.sample;
    return {actual:!!actual,value,fragment:path.reduceRight((obj,key)=>({[key]:obj}),value)};
  }
  function choose(row,update=true) {
    selected=row;
    for (const b of list.children) b.setAttribute("aria-pressed",String(b.dataset.path===row.path));
    if (update) history.replaceState(null,"","#gsi-api/"+row.path);
    const {actual,value,fragment}=example(row);
    const head=node("div","api-meta");
    head.append(node("span",null,groups[row.path.split(".")[0]]),node("code",null,row.type));
    const title=node("h3",null,row.title);
    const path=copy(row.path);
    path.classList.add("api-path");
    const meta=node("div","api-meta");
    meta.append(node("span",null,"配置"),copy(row.component));
    if (row.asset) {
      const key = row.asset==="state" ? row.path.replace(/^.*state\./,"state.").replace(/^round\.bomb$/,"round.bomb=planted") : String(value);
      meta.append(button("查看关联素材 ↗",()=>viewAssets(row.asset,key)));
    } else meta.append(node("span",null,"无直接素材映射"));
    detail.replaceChildren(head,title,path,node("p",null,row.description),meta);
    if (row.path.includes("*")) detail.append(node("p","dev-note","* 表示动态键，如玩家 ID、武器槽位或实体编号。"));
    const text=JSON.stringify(fragment,null,2);
    const tools=node("div","api-meta api-actions");
    tools.append(node("b",null,actual?"公开推送节选 · 已脱敏":"演示值 · 非实录"),copy(text,"复制 JSON"),
      button("载入调试",()=>trySample(fragment)));
    detail.append(tools,node("pre",null,text));
    if (row.path.startsWith("tournament_draft")) detail.append(node("p","dev-note","赛事专用，来自社区解析器，请按实际推送核验。"));
  }
  function filter(requested) {
    const words=search.value.trim().toLowerCase().split(/\s+/);
    const exact=findPath(search.value.trim().toLowerCase());
    const hits=rows.filter(row=>{
      if (exact && words[0].includes(".") && row!==exact && !row.path.startsWith(exact.path+".")) return false;
      if (category.value && row.path.split(".")[0]!==category.value) return false;
      if (asset.value && (asset.value==="yes")!==!!row.asset) return false;
      const haystack=[row.path,row.title,row.component,row.description,row.type,groups[row.path.split(".")[0]]].join(" ").toLowerCase();
      return row===exact || words.every(w=>haystack.includes(w));
    });
    if (hits.includes(exact)) hits.unshift(...hits.splice(hits.indexOf(exact),1));
    count.textContent=hits.length+" / "+rows.length+" 条路径";
    list.replaceChildren();
    for(const row of hits) {
      const b=button("",()=>choose(row),"dev-record");
      b.dataset.path=row.path;
      b.append(node("span",null,row.title),node("code",null,row.path));
      list.append(b);
    }
    list.scrollTop=0;
    if (!hits.length) {
      detail.replaceChildren(node("p",null,"没有符合条件的字段。"));
      return;
    }
    const target=hits.includes(requested)?requested:hits[0];
    choose(target,false);
    const current=list.querySelector('[aria-pressed="true"]');
    list.scrollTop=current.offsetTop;
  }
  function clear() {search.value=category.value=asset.value="";}
  function refine() {
    filter();
    history.replaceState(null,"",list.childElementCount ? "#gsi-api/"+selected.path : "#gsi-api");
  }
  search.oninput=category.onchange=asset.onchange=refine;
  id("api-reset").onclick=()=>{clear();refine();search.focus();};
  id("api-sample").onclick=()=>trySample(sample);
  function show(path) {
    const record=findPath(path);
    if (record) clear();
    filter(record || selected);
    if (loading) return;
    id("api-sample").textContent="载入脱敏对局样本";
    loading=fetch("./gsi-snapshot.json").then(r=>{
      if (!r.ok) throw new Error();
      return r.json();
    }).then(data=>{
      sample=data;
      id("api-sample").disabled=false;
      if (selected && list.childElementCount) choose(selected,false);
    }).catch(()=>{
      loading=null;
      id("api-sample").textContent="样本加载失败，切换标签重试";
    });
  }
  return {show,findPath};
}
