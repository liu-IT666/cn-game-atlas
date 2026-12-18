"use strict";

// Search labels only. Never rewrite GSI keys, filenames or exported paths.
const cs2Terms = (() => {
  const countries = new Intl.DisplayNames(["zh-CN"], {type: "region", fallback: "none"});
  const names = {
    armor:"护甲 防弹衣 甲", kevlar:"护甲 防弹衣", assaultsuit:"全甲 防弹衣 护甲", helmet:"头盔 头甲",
    health:"生命值 血量 血条 HP", healthshot:"医疗针 恢复针", ammo:"弹药 备弹", bullet:"子弹 弹药",
    burst:"连发 点射", fullauto:"全自动", single:"单发", magazine:"弹匣 弹夹", reserve:"备弹",
    headshot:"爆头", blind:"致盲", kill:"击杀", killtype:"击杀", noscope:"盲狙", penetrate:"穿透 穿墙",
    suicide:"自杀", domination:"支配", inairkill:"空中击杀", death:"死亡", skull:"骷髅", damage:"伤害",
    grenade:"手雷 投掷物", hegrenade:"高爆手雷 投掷物", flashbang:"闪光弹 投掷物", flash:"闪光弹",
    smokegrenade:"烟雾弹 封烟 投掷物", smoke:"烟雾弹 烟", molotov:"燃烧瓶 燃烧弹 火 投掷物",
    incgrenade:"燃烧弹 火 投掷物", decoy:"诱饵弹 投掷物", c4:"炸弹 雷包", bomb:"炸弹 雷包 C4",
    planted:"已安放 下包", defuse:"拆弹 拆包", defuser:"拆弹器 拆弹钳 钳子", hostage:"人质",
    knife:"刀 近战 匕首", bayonet:"刺刀", butterfly:"蝴蝶刀", karambit:"爪子刀", skeleton:"骷髅匕首",
    gloves:"手套", awp:"大狙 狙击枪", ssg08:"鸟狙 侦察步枪", ak47:"AK 步枪", m4a1:"M4 步枪",
    silencer:"消音器 消音", deagle:"沙鹰 沙漠之鹰 手枪", glock:"格洛克 手枪", usp:"消音手枪",
    elite:"双枪 双持贝瑞塔", revolver:"左轮", taser:"电击枪 宙斯", galilar:"加利尔", famas:"法玛斯",
    aug:"奥格", bizon:"野牛", p90:"冲锋枪", mp9:"冲锋枪", mp7:"冲锋枪", mac10:"冲锋枪",
    nova:"霰弹枪 喷子", xm1014:"霰弹枪 喷子", mag7:"霰弹枪 喷子", negev:"内格夫 机枪",
    ct:"警察 警方 反恐精英", t:"匪徒 匪方 恐怖分子", terrorist:"匪徒 匪方", avatar:"头像",
    team:"队伍 阵营", teamcounter:"队伍 计分板", radar:"雷达 小地图", lower:"下层 地下",
    dust2:"沙二 沙2 炙热沙城", mirage:"米垃圾 迷城", inferno:"小镇", nuke:"核子 核电站",
    overpass:"游乐园", train:"火车 火车站", cbble:"古堡 激战城堡", vertigo:"大厦", night:"夜间 夜版",
    skillgroup:"竞技 段位", wingman:"搭档 双人", dangerzone:"头号特训", expired:"过期",
    player:"玩家", enemy:"敌人", shield:"盾牌", arrow:"箭头", mouse:"鼠标", key:"按键",
    alert:"警告", scope:"瞄准镜", crosshair:"准星", camera:"摄像机 镜头", sound:"声音", voice:"语音",
    chat:"聊天", chatwheel:"聊天轮盘", star:"星星", trophy:"奖杯", lock:"锁", settings:"设置",
    search:"搜索", play:"播放", pause:"暂停", friends:"好友", inventory:"库存", round:"回合",
    astr:"Astralis A队", liq:"Liquid 液体", fntc:"Fnatic", c9:"Cloud9", navi:"Natus Vincere",
    nip:"Ninjas in Pyjamas", vp:"Virtus Pro", world:"世界", asia:"亚洲", euro:"欧洲", afrc:"非洲",
  };
  return (entry) => {
    const words = new Set();
    if (entry.type === "cs2-07" && /^[a-z]{2}$/.test(entry.name)) {
      const country = countries.of(entry.name.toUpperCase());
      if (country) {
        words.add(country);
        words.add(country+"国旗");
      }
    }
    for (const name of [entry.name, ...entry.aliases, ...(entry.gsi || [])]) {
      for (const token of name.toLowerCase().split(/[^a-z0-9]+/)) {
        if (Object.hasOwn(names, token)) words.add(names[token]);
        if (token.startsWith("mouse")) words.add("鼠标");
        for (const rank of ["skillgroup","wingman","dangerzone"]) {
          if (token.startsWith(rank)) words.add(names[rank]);
        }
      }
    }
    if (entry.name.includes("ak47")) words.add("AK步枪");
    if (entry.name.includes("armor_helmet")) words.add("护甲头盔");
    if (entry.name.includes("m4a1_silencer")) words.add("M4A1-S");
    else if (entry.name.endsWith("m4a1")) words.add("M4A4");
    return [...words].filter(Boolean).flatMap(text => text.split(" "));
  };
})();
