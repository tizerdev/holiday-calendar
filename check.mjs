#!/usr/bin/env node
// 节日万年历 · 数据校验脚本
// 用法：node check.mjs
//   LUNAR_JS=./lunar.js node check.mjs   指定本地农历库（离线可用）
//
// 思路：不复制业务逻辑，而是把 节日万年历.html 里的真实 JS 抽出来，用 DOM 桩件在
//       Node 里跑起来，再对「节假日 / 调休 / 复活节 / 按月节日」做断言。
// 依赖：lunar-javascript@1.6.12（优先本地缓存 → CDN 镜像 → curl 兜底）

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '节日万年历.html');
const VERSION = '1.6.12';
const MIRRORS = [
  `https://cdn.jsdelivr.net/npm/lunar-javascript@${VERSION}/lunar.js`,
  `https://unpkg.com/lunar-javascript@${VERSION}/lunar.js`,
  `https://registry.npmmirror.com/lunar-javascript/${VERSION}/files/lunar.js`
];
const CACHE = path.join(os.tmpdir(), `lunar-javascript-${VERSION}.js`);

// ---------- 断言工具 ----------
let pass = 0;
const fails = [];
const eq = (actual, expected, msg) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++; else fails.push(`${msg}\n      期望: ${e}\n      实际: ${a}`);
};
const ok = (cond, msg) => { if (cond) pass++; else fails.push(msg); };
const section = t => console.log(`\n\u25b8 ${t}`);

// ---------- 独立实现（交叉校验用，不复用应用代码） ----------
const D = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
const K = t => t.toISOString().slice(0, 10);
const addDays = (t, n) => new Date(+t + n * 864e5);
const dow = t => t.getUTCDay();                        // 0=周日
const nthWd = (y, m, w, n) => D(y, m, 1 + ((w - dow(D(y, m, 1)) + 7) % 7) + 7 * (n - 1));
const lastWd = (y, m, w) => { const last = D(y, m + 1, 0); return addDays(last, -((dow(last) - w + 7) % 7)); };
const easterRef = y => {                                // 独立实现的复活节算法
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
        f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
        i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
        n = h + l - 7 * m + 114;
  return D(y, Math.floor(n / 31), (n % 31) + 1);
};
const FED_REF = y => [                                  // 联邦假日（规则化定位）
  [D(y, 1, 1), '元旦'], [nthWd(y, 1, 1, 3), '马丁·路德·金日'], [nthWd(y, 2, 1, 3), '总统日'],
  [lastWd(y, 5, 1), '阵亡将士纪念日'], [D(y, 6, 19), '六月节'], [D(y, 7, 4), '独立日'],
  [nthWd(y, 9, 1, 1), '美国劳动节'], [nthWd(y, 10, 1, 2), '哥伦布日'], [D(y, 11, 11), '退伍军人节'],
  [nthWd(y, 11, 4, 4), '感恩节'], [D(y, 12, 25), '圣诞节']
];
const CIVIL_REF = y => [                                // 民间节日
  [D(y, 2, 14), '情人节'], [D(y, 3, 17), '圣帕特里克节'], [easterRef(y), '复活节'],
  [nthWd(y, 5, 0, 2), '母亲节'], [nthWd(y, 6, 0, 3), '父亲节'], [D(y, 10, 31), '万圣节'],
  [addDays(nthWd(y, 11, 4, 4), 1), '黑色星期五'], [D(y, 12, 24), '平安夜']
];
const JIEQI = ['小寒','大寒','立春','雨水','惊蛰','春分','清明','谷雨','立夏','小满','芒种','夏至',
  '小暑','大暑','立秋','处暑','白露','秋分','寒露','霜降','立冬','小雪','大雪','冬至'];
const CN_NEW_YEAR = { 2024: '2024-02-10', 2025: '2025-01-29', 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26' };

// ---------- 载入真实应用代码 ----------
const html = fs.readFileSync(APP, 'utf8');
const appSrc = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
if (!/function\s+render\s*\(/.test(appSrc)) throw new Error('未能从 节日万年历.html 中提取到内联脚本');

async function loadLunar() {
  if (process.env.LUNAR_JS) return fs.readFileSync(process.env.LUNAR_JS, 'utf8');
  if (fs.existsSync(CACHE)) return fs.readFileSync(CACHE, 'utf8');
  for (const url of MIRRORS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const txt = await res.text();
      fs.writeFileSync(CACHE, txt);
      console.log(`已从 ${url} 获取 lunar-javascript@${VERSION}（缓存: ${CACHE}）`);
      return txt;
    } catch (e) { /* 换下一个镜像 */ }
  }
  for (const url of MIRRORS) {                          // 兜底：curl 会自动读取系统代理
    try {
      const txt = execFileSync('curl', ['-fsSL', '--max-time', '25', url], { encoding: 'utf8' });
      fs.writeFileSync(CACHE, txt);
      console.log(`已通过 curl 获取 lunar-javascript@${VERSION}（缓存: ${CACHE}）`);
      return txt;
    } catch (e) { /* 换下一个镜像 */ }
  }
  throw new Error('无法获取 lunar-javascript，请联网重试，或用 LUNAR_JS=./lunar.js 指定本地文件');
}

function makeSandbox(seed = {}) {
  const els = new Map();
  const el = id => {
    if (!els.has(id)) {
      const o = {
        id, textContent: '', value: '', hidden: false, dataset: {}, children: [], style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        add() {}, appendChild() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
        querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; },
        focus() {}, click() {}, remove() {}
      };
      Object.defineProperty(o, 'innerHTML', { get: () => o._h || '', set: v => { o._h = v; } });
      els.set(id, o);
    }
    return els.get(id);
  };
  const store = new Map(Object.entries(seed));
  return {
    console,
    document: {
      getElementById: el, querySelector: () => el('__qs'), querySelectorAll: () => [],
      addEventListener() {}, documentElement: { dataset: {} }, fullscreenEnabled: false
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    addEventListener() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '#f1f5fd' }),
    devicePixelRatio: 1,
    __els: els,
    __ls: store,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}
  };
}

const lunarSrc = await loadLunar();
const EXPORT = '\n;globalThis.__api={info,day,yearEv,easter,off,work,offList,solarCN,lunarCN,fed,nth,key,D,add,rest,md,show,lun,render,go,syncDay,setView,onLun,bestPlan,renderP,yearStats,diffDays,shiftDate,lunarToSolar,renderY,renderC,customs,customOnYear,customStatus,buildICS};' +
  '\n;globalThis.__yec=0;globalThis.__ye=globalThis.yearEv;globalThis.yearEv=(...a)=>{globalThis.__yec++;return globalThis.__ye.apply(globalThis,a)};';
function loadApp(seed = {}, withLunar = true) {    // seed 模拟 localStorage，withLunar=false 模拟离线
  const c = vm.createContext(makeSandbox(seed));
  if (withLunar) {
    vm.runInContext(lunarSrc, c, { filename: 'lunar.js' });
    // 统计农历换算次数，用于缓存命中率断言
    vm.runInContext('globalThis.__lc=0;globalThis.__of=globalThis.Solar.fromYmd;globalThis.Solar.fromYmd=function(){globalThis.__lc++;return globalThis.__of.apply(globalThis.Solar,arguments)};', c);
  }
  vm.runInContext(appSrc + EXPORT, c, { filename: '节日万年历.html' });
  return c;
}
const ctx = loadApp();
const api = ctx.__api;

// ---------- 取数辅助 ----------
const evOn = (y, m, d) => api.day(D(y, m, d)).ev.map(e => e.n).sort();
const monthFest = (y, m) => {                          // 该月的节日（不含节气）
  const days = D(y, m + 1, 0).getUTCDate(), map = {};
  for (let d = 1; d <= days; d++) {
    const ev = api.day(D(y, m, d)).ev.filter(e => e.c !== 'jq');
    if (ev.length) map[d] = ev.map(e => e.n).sort();
  }
  return map;
};
const jieqiOf = (y, m) => {
  const days = D(y, m + 1, 0).getUTCDate(), out = [];
  for (let d = 1; d <= days; d++) {
    const l = api.lun(D(y, m, d));
    if (l && l.getJieQi()) out.push([d, l.getJieQi()]);
  }
  return out;
};
const usMap = y => {                                   // 应用算出的美国节日：日期 -> 名称
  const m = {}, src = api.yearEv(y);
  for (const k of Object.keys(src)) for (const e of src[k]) (m[k] ??= []).push(e.n);
  return m;
};
const usAll = {};                                     // 跨年汇总，补休可能落在上一年 12/31
for (let y = 2023; y <= 2037; y++) Object.assign(usAll, usMap(y));

// ================= 1. 调休：对照国办通知 =================
section('1. 调休数据 vs 国务院办公厅通知');
const OFFICIAL = {                                   // [起始日, 连续放假天数, 补班日]
  2026: [
    ['2026-01-01', 3, ['2026-01-04']],               // 元旦
    ['2026-02-15', 9, ['2026-02-14', '2026-02-28']], // 春节
    ['2026-04-04', 3, []],                            // 清明
    ['2026-05-01', 5, ['2026-05-09']],               // 劳动节
    ['2026-06-19', 3, []],                            // 端午
    ['2026-09-25', 3, []],                            // 中秋
    ['2026-10-01', 7, ['2026-09-20', '2026-10-10']]  // 国庆
  ],
  2027: [
    ['2027-01-01', 3, []],                            // 元旦
    ['2027-02-05', 9, ['2027-01-31', '2027-02-14']], // 春节
    ['2027-04-03', 3, []],                            // 清明
    ['2027-05-01', 5, ['2027-05-08']],               // 劳动节
    ['2027-06-09', 1, []],                            // 端午
    ['2027-09-15', 1, []],                            // 中秋
    ['2027-10-01', 7, ['2027-09-26', '2027-10-09']]  // 国庆
  ]
};
for (const [y, segs] of Object.entries(OFFICIAL)) {
  const wantOff = new Set(), wantWork = new Set();
  for (const [st, len, ws] of segs) {
    const [sy, sm, sd] = st.split('-').map(Number);
    for (let i = 0; i < len; i++) wantOff.add(K(addDays(D(sy, sm, sd), i)));
    ws.forEach(w => wantWork.add(w));
  }
  const gotOff = Object.keys(api.off).filter(k => k.startsWith(y)).sort();
  const gotWork = Object.keys(api.work).filter(k => k.startsWith(y)).sort();
  eq(gotOff, [...wantOff].sort(), `${y} 年「休」日期集合与国办通知一致`);
  eq(gotWork, [...wantWork].sort(), `${y} 年「班」日期集合与国办通知一致`);
  for (const [st, len, ws] of segs) {
    const p = api.off[st];
    ok(p && p.len === len, `${st} 放假天数应为 ${len} 天`);
    ok(p && K(p.st) === st, `${st} 放假起始日正确`);
    ok(p && p.ws.slice().sort().join() === ws.slice().sort().join(), `${st} 补班日正确`);
  }
  eq(gotOff.length, y === '2026' ? 33 : 29, `${y} 年共 ${gotOff.length} 个「休」日`);
  eq(gotWork.length, y === '2026' ? 6 : 5, `${y} 年共 ${gotWork.length} 个「班」日`);
}
eq([...new Set(Object.keys(api.off).map(k => k.slice(0, 4)))].sort(), ['2026', '2027'],
  '调休数据覆盖年份为 2026、2027（新增年份需同步更新本脚本）');
eq(Object.keys(api.off).some(k => k.startsWith('2028')), false, '2028 年不应有调休数据（官方通知尚未发布）');
ok(api.off['2026-02-16'] && api.off['2026-02-17'], '2026 除夕(2/16)与春节(2/17)均在 9 天春节假期内');
ok(api.off['2027-02-05'] && api.off['2027-02-06'], '2027 除夕(2/5)与春节(2/6)均在 9 天春节假期内');
eq(api.off['2026-02-16'].len, 9, '2026 春节假期 9 天');
eq(api.off['2027-02-05'].len, 9, '2027 春节假期 9 天');
const restOf = (y, m, d, name) => {
  const e = api.day(D(y, m, d)).ev.find(e => e.n === name && e.c === 'cn');
  return e ? api.rest(e) : null;
};
eq(restOf(2026, 2, 17, '春节'), '放假9天（2月15日至2月23日），2月14日、2月28日补班', '2026 春节放假文案');
eq(restOf(2026, 10, 1, '国庆节'), '放假7天（10月1日至10月7日），9月20日、10月10日补班', '2026 国庆放假文案');
eq(restOf(2026, 6, 19, '端午节'), '放假3天（6月19日至6月21日），无补班', '2026 端午放假文案');
eq(restOf(2026, 12, 13, '公祭日'), '', '非法定节假日不显示放假文案');

// ================= 2. 复活节 =================
section('2. 复活节');
const EASTER = {
  1818: '1818-03-22', 1900: '1900-04-15', 1943: '1943-04-25', 1954: '1954-04-18',
  1961: '1961-04-02', 1974: '1974-04-14', 1981: '1981-04-19', 1991: '1991-03-31',
  2000: '2000-04-23', 2005: '2005-03-27', 2008: '2008-03-23', 2011: '2011-04-24',
  2016: '2016-03-27', 2019: '2019-04-21', 2020: '2020-04-12', 2021: '2021-04-04',
  2022: '2022-04-17', 2023: '2023-04-09', 2024: '2024-03-31', 2025: '2025-04-20',
  2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01',
  2030: '2030-04-21', 2031: '2031-04-13', 2038: '2038-04-25'
};
for (const [y, want] of Object.entries(EASTER)) {
  eq(K(api.easter(Number(y))), want, `${y} 年复活节应为 ${want}`);
  eq(K(easterRef(Number(y))), want, `${y} 年复活节（独立算法交叉验证）`);
}
for (let y = 1990; y <= 2035; y++) {
  eq(dow(api.easter(y)), 0, `${y} 年复活节必须落在周日`);
  eq(K(api.easter(y)), K(easterRef(y)), `${y} 年复活节与独立算法一致`);
}

// ================= 3. 节假日（中美） =================
section('3. 节假日计算');
const jan1Sat = y => (dow(D(y, 1, 1)) === 6 ? 1 : 0);
for (let y = 2024; y <= 2035; y++) {
  const um = usMap(y);
  for (const [t, n] of FED_REF(y)) ok((um[K(t)] || []).includes(n), `${y} 联邦假日 ${n} 应在 ${K(t)}`);
  for (const [t, n] of CIVIL_REF(y)) ok((um[K(t)] || []).includes(n), `${y} 民间节日 ${n} 应在 ${K(t)}`);
  eq(dow(nthWd(y, 1, 1, 3)), 1, `${y} 马丁·路德·金日必须是1月第3个周一`);
  eq(dow(nthWd(y, 2, 1, 3)), 1, `${y} 总统日必须是2月第3个周一`);
  eq(dow(lastWd(y, 5, 1)), 1, `${y} 阵亡将士纪念日必须是5月最后一个周一`);
  eq(dow(nthWd(y, 9, 1, 1)), 1, `${y} 美国劳动节必须是9月第1个周一`);
  eq(dow(nthWd(y, 10, 1, 2)), 1, `${y} 哥伦布日必须是10月第2个周一`);
  eq(dow(nthWd(y, 11, 4, 4)), 4, `${y} 感恩节必须是11月第4个周四`);
  eq(dow(nthWd(y, 5, 0, 2)), 0, `${y} 母亲节必须是5月第2个周日`);
  eq(dow(nthWd(y, 6, 0, 3)), 0, `${y} 父亲节必须是6月第3个周日`);
  let weekendFed = 0;
  for (const [t] of FED_REF(y)) {
    const w = dow(t);
    if (w === 6 || w === 0) {
      weekendFed++;
      const obs = addDays(t, w === 6 ? -1 : 1);
      ok(dow(obs) >= 1 && dow(obs) <= 5, `${y} ${K(t)} 的补休日 ${K(obs)} 必须是工作日`);
      ok((usAll[K(obs)] || []).some(n => n.endsWith('补休')), `${y} ${K(t)} 应在 ${K(obs)} 生成补休`);
    } else {
      ok(!(usAll[K(t)] || []).some(n => n.endsWith('补休')), `${y} ${K(t)} 是工作日，不应有补休`);
    }
  }
  // 1/1 落周六时补休日在上一年 12/31；次年 1/1 落周六时补休日在本年 12/31
  const got = Object.keys(um).filter(k => um[k].some(n => n.endsWith('补休'))).length;
  eq(got, weekendFed - jan1Sat(y) + jan1Sat(y + 1), `${y} 年补休条目数应为 ${weekendFed - jan1Sat(y) + jan1Sat(y + 1)}`);
}
ok((usMap(2027)['2027-12-31'] || []).includes('元旦补休'), '2027-12-31 应有 2028 元旦的补休');
for (let y = 2024; y <= 2036; y++) {                   // 元旦的周末规则：周六→上年12/31，周日→次年1/2
  const w = dow(D(y, 1, 1));
  if (w === 6) {
    const obs = K(addDays(D(y, 1, 1), -1));
    ok((usAll[obs] || []).some(n => n.endsWith('补休')), `${y}-01-01 是周六，应在 ${obs} 补休`);
  } else if (w === 0) {
    const obs = K(addDays(D(y, 1, 1), 1));
    ok((usAll[obs] || []).some(n => n.endsWith('补休')), `${y}-01-01 是周日，应在 ${obs} 补休`);
  } else {
    ok(!(usAll[K(D(y, 1, 1))] || []).some(n => n.endsWith('补休')), `${y}-01-01 是工作日，不应有补休`);
  }
}

// 公历固定节日：solarCN 每个键在一年中恰好命中一次
for (const [k, n] of Object.entries(api.solarCN)) {
  const [m, d] = k.split('-').map(Number);
  for (const y of [2026, 2027]) {
    const hits = [];
    for (let dd = 1; dd <= D(y, m, 0).getUTCDate(); dd++) if (evOn(y, m, dd).includes(n)) hits.push(dd);
    eq(hits, [d], `${y} 年「${n}」应且仅应在 ${m} 月 ${d} 日`);
  }
}
// 农历固定节日：lunarCN 每个键在一年中恰好命中一次（日期由农历库换算）
for (const [k, n] of Object.entries(api.lunarCN)) {
  const [lm, ld] = k.split('-').map(Number);
  for (const y of [2026, 2027]) {
    const hits = [];
    let t = D(y, 1, 1);
    while (t.getUTCFullYear() === y) {
      const l = api.lun(t);
      if (l && l.getMonth() === lm && l.getDay() === ld) {
        const yy = t.getUTCFullYear(), mm = t.getUTCMonth() + 1, dd = t.getUTCDate();
        if (evOn(yy, mm, dd).includes(n)) hits.push(K(t));
      }
      t = addDays(t, 1);
    }
    eq(hits.length, 1, `${y} 年农历${lm}月${ld} 的「${n}」应恰好出现一次`);
  }
}
for (const [k, n] of Object.entries({ '2026-01-01': '元旦', '2026-03-08': '妇女节', '2026-03-12': '植树节',
  '2026-05-01': '劳动节', '2026-05-04': '青年节', '2026-06-01': '儿童节', '2026-07-01': '建党节',
  '2026-08-01': '建军节', '2026-09-10': '教师节', '2026-10-01': '国庆节', '2026-12-13': '公祭日' })) {
  const [y, m, d] = k.split('-').map(Number);
  ok(evOn(y, m, d).includes(n), `${k} 应为 ${n}`);
}
for (const [y, want] of Object.entries(CN_NEW_YEAR)) {
  const t = D(...want.split('-').map(Number));
  ok(evOn(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()).includes('春节'), `${want} 应为春节`);
  const ny = addDays(t, -1);
  ok(evOn(ny.getUTCFullYear(), ny.getUTCMonth() + 1, ny.getUTCDate()).includes('除夕'), `${want} 前一天应为除夕`);
}
ok(api.day(D(2026, 1, 1)).ev.some(e => e.n === '元旦' && e.both), '2026-01-01 中美元旦应标记为「中+美」');

// ================= 4. 按月节日 =================
section('4. 按月节日计算');
const MONTH_FEST = {
  '2026-01': { 1: ['元旦'], 19: ['马丁·路德·金日'], 26: ['腊八节'] },
  '2026-02': { 10: ['北方小年'], 14: ['情人节'], 16: ['除夕', '总统日'], 17: ['春节'] },
  '2026-03': { 3: ['元宵节'], 8: ['妇女节'], 12: ['植树节'], 17: ['圣帕特里克节'], 20: ['龙抬头'] },
  '2026-05': { 1: ['劳动节'], 4: ['青年节'], 10: ['母亲节'], 25: ['阵亡将士纪念日'] },
  '2026-07': { 1: ['建党节'], 3: ['独立日补休'], 4: ['独立日'] },
  '2026-09': { 7: ['美国劳动节'], 10: ['教师节'], 25: ['中秋节'] },
  '2026-10': { 1: ['国庆节'], 12: ['哥伦布日'], 18: ['重阳节'], 31: ['万圣节'] },
  '2026-11': { 11: ['退伍军人节'], 26: ['感恩节'], 27: ['黑色星期五'] },
  '2026-12': { 13: ['公祭日'], 24: ['平安夜'], 25: ['圣诞节'] },
  '2027-01': { 1: ['元旦'], 15: ['腊八节'], 18: ['马丁·路德·金日'], 30: ['北方小年'] },
  '2027-02': { 5: ['除夕'], 6: ['春节'], 14: ['情人节'], 15: ['总统日'], 20: ['元宵节'] },
  '2027-06': { 1: ['儿童节'], 9: ['端午节'], 18: ['六月节补休'], 19: ['六月节'], 20: ['父亲节'] },
  '2027-09': { 6: ['美国劳动节'], 10: ['教师节'], 15: ['中秋节'] },
  '2027-10': { 1: ['国庆节'], 8: ['重阳节'], 11: ['哥伦布日'], 31: ['万圣节'] },
  '2027-12': { 13: ['公祭日'], 24: ['平安夜', '圣诞节补休'], 25: ['圣诞节'], 31: ['元旦补休'] }
};
for (const [ym, want] of Object.entries(MONTH_FEST)) {
  const [y, m] = ym.split('-').map(Number);
  const expect = Object.fromEntries(Object.entries(want).map(([d, v]) => [d, v.slice().sort()]));
  eq(monthFest(y, m), expect, `${ym} 的节日分布`);
}
for (const y of [2026, 2027]) {
  const all = [];
  for (let m = 1; m <= 12; m++) {
    const j = jieqiOf(y, m);
    eq(j.length, 2, `${y} 年 ${m} 月应有 2 个节气`);
    all.push(...j);
  }
  eq(all.length, 24, `${y} 年应有 24 个节气`);
  eq(all.map(x => x[1]), JIEQI, `${y} 年 24 个节气名称与顺序`);
}

// ================= 5. 来源说明与覆盖年份 =================
section('5. 来源说明与覆盖年份');
const note = ctx.__els.get('hnote').innerHTML;
const src = ctx.__els.get('src').innerHTML;
const covYears = [...new Set(Object.keys(api.off).map(k => +k.slice(0, 4)))].sort((a, b) => a - b);
eq(covYears, [2026, 2027], '调休数据覆盖年份');
ok(/目前收录\s*2026\s*和\s*2027\s*年/.test(note), `备注应动态显示覆盖年份，实际: ${note}`);
for (const y of covYears) ok(src.includes(`${y} 年`), `来源说明应包含 ${y} 年`);
ok(covYears.every(y => note.includes(String(y))), '备注应列出全部覆盖年份');
ok(src.includes('国办发明电〔2025〕7号') && src.includes('国办发明电〔2026〕10号'), '来源说明应包含国办文号');
ok(src.includes('gov.cn'), '来源说明应包含中国政府网链接');
ok(src.includes('opm.gov'), '来源说明应包含 OPM 联邦假日来源');
const links = [...src.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
eq(links.length, 3, '来源说明应有 3 个链接（2026 通知、2027 通知、OPM）');
ok(links.every(u => u.startsWith('https://')), '来源链接应全部使用 https');
ok(links.filter(u => u.includes('gov.cn')).length === 2, '两个国办通知链接应指向 gov.cn');

// ================= 6. 内联图片体积 =================
section('6. 内联图片体积');
const imgs = [...html.matchAll(/data:image\/(\w+);base64,([A-Za-z0-9+/=]+)/g)].map(m => ({ type: m[1], len: m[2].length }));
eq(imgs.length, 1, '只应有 1 个内联图片');
eq(imgs[0]?.type, 'webp', '内联图片应为 webp');
ok((imgs[0]?.len || 0) <= 20000, `内联图片 base64 应 ≤ 20000 字符，实际 ${imgs[0]?.len}`);
const fileBytes = Buffer.byteLength(html, 'utf8');
ok(fileBytes <= 80000, `HTML 文件应 ≤ 80000 字节，实际 ${fileBytes}`);
const fav = html.match(/<link rel="icon" href="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"[^>]*>/);
ok(!!fav, '应内联 svg favicon');
ok((fav?.[1]?.length || 0) <= 1000, `favicon base64 应 ≤ 1000 字符，实际 ${fav?.[1]?.length}`);
ok((fav?.[1] ? Buffer.from(fav[1], 'base64').toString('utf8') : '').includes('<svg'), 'favicon 应为合法 svg');

// ================= 7. 分类归属与偏好迁移 =================
section('7. 分类归属与偏好迁移');
for (const [t, n] of FED_REF(2026)) {
  const e = (api.yearEv(2026)[K(t)] || []).find(x => x.n === n);
  eq(e?.c, 'us', `${K(t)} ${n} 应归类为 us（联邦假日）`);
}
for (const [t, n] of CIVIL_REF(2026)) {
  const e = (api.yearEv(2026)[K(t)] || []).find(x => x.n === n);
  eq(e?.c, 'folk', `${K(t)} ${n} 应归类为 folk（民间节日）`);
}
eq((api.yearEv(2026)['2026-07-03'] || [])[0]?.c, 'us', '周末补休仍归类为 us');
ok(!(api.yearEv(2026)['2026-05-10'] || []).some(e => e.c === 'us'), '母亲节不应再归入 us');
ok(!(api.yearEv(2026)['2026-02-14'] || []).some(e => e.c === 'us'), '情人节不应再归入 us');
const fhtml = ctx.__els.get('filters').innerHTML;
for (const c of ['cn', 'us', 'folk', 'jq']) ok(fhtml.includes(`data-f="${c}"`), `筛选器应包含 ${c}`);
eq((fhtml.match(/data-f=/g) || []).length, 4, '筛选器应有 4 个分类');
// localStorage 旧值迁移
const oldCtx = loadApp({ show: JSON.stringify({ cn: true, us: false, jq: true }) });
eq(oldCtx.__api.show.folk, true, '旧勾选值没有 folk，应默认开启（母亲节等重新可见）');
eq(oldCtx.__api.show.us, false, '旧勾选值里的 us=false 应被保留');
eq(oldCtx.__api.show.cn, true, '旧勾选值里的 cn=true 应被保留');
eq(oldCtx.__api.show.jq, true, '旧勾选值里的 jq=true 应被保留');
const badCtx = loadApp({ show: 'not-json' });
eq(badCtx.__api.show, { cn: true, us: true, jq: true, folk: true }, '损坏的偏好值应回落到默认全开');
const weirdCtx = loadApp({ show: JSON.stringify({ us: 'yes', jq: null }) });
eq(weirdCtx.__api.show.us, true, '非布尔值应被忽略');
eq(weirdCtx.__api.show.jq, true, 'null 值应被忽略');
const partialCtx = loadApp({ show: JSON.stringify({ folk: false }) });
eq(partialCtx.__api.show.folk, false, '显式存过 folk=false 的用户应保持关闭');
eq(partialCtx.__api.show.us, true, '未提及的分类应保持默认开启');

// ================= 8. 性能与缓存 =================
section('8. 性能与缓存');
const c0 = ctx.__lc;
const y0 = ctx.__yec;
api.render();
eq(ctx.__lc - c0, 0, '重复渲染不应再触发农历换算（应命中缓存）');
eq(ctx.__yec - y0, 0, '重复渲染不应重建事件列表（info 缓存命中）');
ok(api.lun(api.D(2026, 5, 10)) === api.lun(api.D(2026, 5, 10)), '同一日期应复用同一个农历对象');
const c1 = ctx.__lc;
api.go(api.key(api.D(2028, 3, 1)));            // 2028-03 未被前面的节气断言预热，属冷缓存
const delta = ctx.__lc - c1;
ok(delta > 0 && delta <= 150, `换月应只换算新增日期（实际 ${delta} 次；无缓存时约 900 次）`);
const t0 = Date.now();
for (let i = 0; i < 10; i++) api.render();
const ms = (Date.now() - t0) / 10;
ok(ms < 30, `重复渲染平均应 < 30ms，实际 ${ms.toFixed(1)}ms`);
ok(ms < 30 && delta <= 150, '性能目标：换月渲染 < 30ms');
console.log(`   重复渲染 ${ms.toFixed(1)}ms · 换月新增农历换算 ${delta} 次 · 累计换算 ${ctx.__lc} 次`);

// ================= 9. 主题切换 =================
section('9. 主题切换');
const th = ctx.__els.get('theme');
ok(typeof th.onclick === 'function', '主题按钮应有切换处理函数');
const tIcon = th.textContent;
th.onclick({ currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 40 }) } });
ok(th.textContent !== tIcon, `点击应切换主题图标（${tIcon} → ${th.textContent}）`);
ok(['light', 'dark'].includes(ctx.document.documentElement.dataset.theme), 'documentElement 上应写入主题名');
ok(ctx.__ls.get('theme') === ctx.document.documentElement.dataset.theme, '主题应写入 localStorage');

// ================= 10. 交互动效 =================
section('10. 交互动效');
ok(html.includes('@keyframes tw-pulse'), '应有「今天」标记的呼吸动画');
ok(html.includes('animation:tw-pulse'), '今天标记应挂上 tw-pulse 动画');
ok(html.includes('@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}'), '应支持系统「减弱动态效果」');
ok(html.includes('@media(hover:hover)'), 'hover 反馈应限定在 @media(hover:hover) 内（避免触屏残留）');
for (const sel of ['.btn:hover', '.row:hover', '.day:not(.sel):hover', '.checks input:hover', '.tabs button:hover', '.views button:hover'])
  ok(html.includes(sel), `应提供 ${sel} 的 hover 反馈`);
ok(html.includes('.btn:active') && html.includes('.checks input:active'), '应有按下反馈');
ok(html.includes('transition:background .16s') && html.includes('transition:transform .14s'), '交互元素应声明 transition');

// ================= 11. 信息与导航 =================
section('11. 信息与导航');
const listHtml = ctx.__els.get('list').innerHTML;
eq((listHtml.match(/class="jq"/g) || []).length, 2, '「本月」列表应包含当月的 2 个节气');
ok(html.includes('本月节日 · 节气'), '列表标签页应说明包含节气');
ok(/<meta name="description" content="[^"]+"/.test(html), '应有 meta description');
ok(/<meta property="og:title" content="[^"]+"/.test(html), '应有 og:title');
ok(/<meta property="og:description" content="[^"]+"/.test(html), '应有 og:description');
ok(/<meta name="theme-color" content="#[0-9a-f]{6}"/.test(html), '应有 theme-color');
ok(appSrc.includes("e.key=='ArrowLeft'") && appSrc.includes("e.key=='ArrowRight'"), '应支持方向键翻月');

// ================= 12. 星座页星图 =================
section('12. 星座页星图');
ok(html.includes('<canvas id="stars"'), '星座页应有星图画布');
ok(html.indexOf('id="stars"') > html.indexOf('id="zodiac"'), '星图画布应位于星座页内');
ok(html.includes('#stars{position:absolute') && html.includes('pointer-events:none'), '星图画布应绝对定位且不拦截点击');
ok(appSrc.includes('starOn()') && appSrc.includes('starOff()'), '星图应随视图切换启停');
ok(appSrc.includes('cancelAnimationFrame(sraf)'), '切走时必须取消动画帧');
ok(appSrc.includes('prefers-reduced-motion: reduce'), '星图应尊重「减弱动态效果」');
ok(appSrc.includes("if(srm)starPaint(0);else"), '减弱动效时应只画静态一帧');
ok(appSrc.includes('getComputedStyle') && appSrc.includes('--ink'), '星点颜色应跟随主题的 --ink');

// ================= 13. v1.1 回归测试（边界、筛选、假期详情、历史规则、离线） =================
section('13. v1.1 回归测试');
// 清明节双分类：只勾节气时 4 月应同时出现清明与谷雨
const jqOnly = loadApp({ show: JSON.stringify({ cn: false, us: false, folk: false, jq: true }) });
jqOnly.__api.go('2026-04-01');
const aprJq = jqOnly.__els.get('list').innerHTML;
ok(aprJq.includes('清明') && aprJq.includes('谷雨'), '只勾选节气时，4 月列表应同时包含清明与谷雨');
eq((aprJq.match(/class="jq"/g) || []).length, 2, '只勾选节气时，4 月应有 2 个节气');
ok(!jqOnly.__els.get('count').innerHTML.includes('请勾选至少一个'), '只勾选节气时，倒计时不应为空');

// 只勾选民间节日时，倒计时卡片应显示民间节日而非空
const folkOnly = loadApp({ show: JSON.stringify({ cn: false, us: false, folk: true, jq: false }) });
ok(folkOnly.__els.get('count').innerHTML.includes('class="folk"'), '只勾选民间节日时，倒计时卡片应显示民间节日');

// 假期详情：点击春节假期中间几天与补班日应有放假/补班说明
const holCtx = loadApp();
holCtx.__api.go('2026-02-18');
ok(holCtx.__els.get('detail').innerHTML.includes('放假9天'), '点击春节假期中间日期（2026-02-18）应显示放假9天');
holCtx.__api.go('2026-02-14');
ok(holCtx.__els.get('detail').innerHTML.includes('调休上班日'), '点击补班日（2026-02-14）应显示调休上班日');

// 年份边界：1950-2080 越界日期点击不应跳转
holCtx.__api.go('1950-01-01');
holCtx.__api.go('1949-12-31');
eq(holCtx.__els.get('ys').value, 1950, '点击 1949-12-31 不应越界离开 1950 年');
holCtx.__api.go('2080-12-31');
holCtx.__api.go('2081-01-01');
eq(holCtx.__els.get('ys').value, 2080, '点击 2081-01-01 不应越界离开 2080 年');

// 历史联邦假日设立年份规则：六月节（2021 起）、马丁·路德·金日（1986 起）
ok(!(usMap(2020)['2020-06-19'] || []).includes('六月节'), '2020 年不应显示美国六月节（2021 年设立）');
ok((usMap(2021)['2021-06-19'] || []).includes('六月节'), '2021 年起应显示美国六月节');
ok(!Object.values(usMap(1985)).flat().includes('马丁·路德·金日'), '1985 年不应显示马丁·路德·金日（1986 年起实行）');
ok(Object.values(usMap(1986)).flat().includes('马丁·路德·金日'), '1986 年起应显示马丁·路德·金日');

// 离线降级与异步恢复：无 lunar-javascript 时不抛错，公历节日与调休仍正常；异步加载后应清空缓存并隐藏警告条
const offCtx = loadApp({}, false);
ok(offCtx.__api.lun(D(2026, 1, 1)) === null, '离线时 lun() 应返回 null');
ok(offCtx.__els.get('grid').innerHTML.includes('day'), '离线时月历网格应正常渲染');
offCtx.__api.go('2026-10-01');
ok(offCtx.__els.get('detail').innerHTML.includes('国庆节') && offCtx.__els.get('detail').innerHTML.includes('放假7天'), '离线时公历节日与调休详情应正常显示');
vm.runInContext(lunarSrc, offCtx, { filename: 'lunar.js' });
offCtx.__api.onLun();
ok(offCtx.__els.get('lwarn').hidden === true, '异步加载 lunar-javascript 成功后应隐藏警告条');
ok(offCtx.__api.lun(D(2026, 1, 1)) !== null, '异步加载 lunar-javascript 成功后应清空旧 null 缓存');

// 警告条置顶 + 异步脚本 + 快捷键作用域检查
ok(html.indexOf('id="lwarn"') < html.indexOf('id="views"'), '农历加载警告条应位于页面顶部导航前');
ok(/<script async[^>]+lunar\.js/.test(html), 'lunar-javascript 应异步加载避免阻塞首屏');
ok(appSrc.includes("curView!='cal'"), '键盘方向键监听应仅在日历页生效');
ok(typeof api.syncDay === 'function', '应具备跨午夜日期同步函数 syncDay');

// ================= 14. 智能拼假攻略（v1.2） =================
section('14. 智能拼假攻略');
const planBy = (y, name, maxL) => {
  const p = api.offList.find(x => x.y === y && x.name === name);
  return p ? api.bestPlan(p, maxL) : null;
};
// 2026 国庆：9/25-27 中秋 + 10/1-7 国庆，请 9/28-30（3天）可连休 13 天（白嫖中秋 3 天）
const cn26 = planBy(2026, '国庆节', 3);
eq(cn26?.lv, ['2026-09-28', '2026-09-29', '2026-09-30'], '2026 国庆请 3 天应选 9/28-9/30');
eq(cn26?.span, 13, '2026 国庆请 3 天应连休 13 天');
eq(cn26?.extra, 3, '2026 国庆请 3 天应多赚 3 天免费休');
// 最多请 5 天时，2026 国庆仍应优先推荐高性价比的请 3 休 13（不浪费年假）
eq(planBy(2026, '国庆节', 5)?.lv.length, 3, '2026 国庆 maxLeave=5 时不应浪费多余年假');

// 2027 端午（6/9 周三，放假 1 天）：请 2 休 5，请 4 休 9
const dw27_2 = planBy(2027, '端午节', 2);
eq(dw27_2?.lv.length, 2, '2027 端午 maxLeave=2 应请 2 天');
eq(dw27_2?.span, 5, '2027 端午请 2 天应连休 5 天');
const dw27_4 = planBy(2027, '端午节', 4);
eq(dw27_4?.lv, ['2027-06-07', '2027-06-08', '2027-06-10', '2027-06-11'], '2027 端午请 4 天应请 6/7-6/8 与 6/10-6/11');
eq(dw27_4?.span, 9, '2027 端午请 4 天应连休 9 天');

// 2027 劳动节（5/1-5/5，5/8 补班）：请 5/6-5/8（3 天）连休 9 天（5/1-5/9）
const ld27 = planBy(2027, '劳动节', 3);
eq(ld27?.lv, ['2027-05-06', '2027-05-07', '2027-05-08'], '2027 劳动节请 3 天应覆盖 5/8 补班日');
eq(ld27?.span, 9, '2027 劳动节请 3 天应连休 9 天');

// 2027 春节（2/5-2/13，1/31 与 2/14 补班）：请 4 休 13，请 5 休 15（衔接到 1/30 周六）
eq(planBy(2027, '春节', 4)?.span, 13, '2027 春节 maxLeave=4 应连休 13 天');
const sf27_5 = planBy(2027, '春节', 5);
eq(sf27_5?.span, 15, '2027 春节 maxLeave=5 应衔接到 1/30 周六连休 15 天');
eq(sf27_5?.extra, 1, '2027 春节请 5 休 15 应多赚 1 天（1/30 周六）');

// 离线状态下拼假视图仍正常渲染节日名称
const offP = loadApp({}, false);
offP.__api.setView('plan');
ok(offP.__els.get('pbody').innerHTML.includes('春节') && offP.__els.get('pbody').innerHTML.includes('国庆节'), '离线时拼假视图仍应渲染法定节日名称');

// ================= 15. 年历统计与日期计算器（v1.3） =================
section('15. 年历统计与日期计算器');
// 2026 年（平年 365 天，已收录调休）与 2028 年（闰年 366 天，未收录调休）
const s26 = api.yearStats(2026);
eq(s26.workD + s26.restD, 365, '2026 年工作日 + 休息日应等于 365 天');
eq(s26.offD, 33, '2026 年法定休假应为 33 天');
eq(s26.mkD, 6, '2026 年调休补班应为 6 天');
eq(s26.maxR, 9, '2026 年最长连续假期应为 9 天（春节）');
ok(s26.maxW >= 6, `2026 年因调休最长连续上班应 ≥ 6 天（实际 ${s26.maxW} 天）`);
const s28 = api.yearStats(2028);
eq(s28.workD + s28.restD, 366, '2028 闰年工作日 + 休息日应等于 366 天');
eq(s28.hasOff, false, '2028 年尚未收录调休');

// 日期间隔（结合调休表）
const dfSf = api.diffDays('2026-02-14', '2026-02-23');
eq(dfSf?.abs, 9, '2026-02-14 至 2026-02-23 应相差 9 天');
eq(dfSf?.wk, 0, '2026-02-15 至 2026-02-23 全部春节放假，期间工作日应为 0');
eq(dfSf?.rs, 9, '期间休息日应为 9 天');
const dfMk = api.diffDays('2026-02-13', '2026-02-14');
eq(dfMk?.wk, 1, '2026-02-14 为周六补班，应计入 1 个工作日');

// 日期推算（自然日 + 工作日 + 越界拦截）
eq(K(api.shiftDate('2026-01-01', 100, false)), '2026-04-11', '2026-01-01 往后 100 自然日应为 2026-04-11');
eq(K(api.shiftDate('2026-02-13', 1, true)), '2026-02-14', '2026-02-13 往后 1 个工作日应落在周六补班日 2026-02-14');
eq(K(api.shiftDate('2026-02-14', 1, true)), '2026-02-24', '2026-02-14 往后 1 个工作日应跳过 9 天春节落在 2026-02-24');
eq(api.shiftDate('2026-01-01', 9999, true), null, '超过 ±5000 天的推算应安全拦截');

// 农历转公历（含正常日期、闰月校验、小月三十兜底、离线降级）
eq(K(api.lunarToSolar(2026, 1, 1, false).t), '2026-02-17', '2026 农历正月初一应转为 2026-02-17');
eq(K(api.lunarToSolar(2025, 6, 1, true).t), '2025-07-25', '2025 闰六月初一应转为 2025-07-25');
ok(!!api.lunarToSolar(2026, 6, 1, true).err, '2026 年无闰六月应返回错误提示');
ok(!!offP.__api.lunarToSolar(2026, 1, 1, false).err, '离线时农历转公历应返回离线提示而非抛错');

// ================= 16. 自定义纪念日与 .ics 导出（v1.4） =================
section('16. 自定义纪念日与 .ics 导出');
const seedCustoms = [
  { id: 'c1', name: '妈妈生日', type: 'lunar', y: 1970, m: 1, d: 1, leap: false },
  { id: 'c2', name: '闰日纪念', type: 'solar', y: 2024, m: 2, d: 29, leap: false },
  { id: 'c3', name: '项目上线', type: 'once', y: 2026, m: 1, d: 1, leap: false },
  { id: 'c4', name: '<script>xss</script>', type: 'solar', y: 2026, m: 8, d: 8, leap: false }
];
const myCtx = loadApp({ customs: JSON.stringify(seedCustoms) });
eq(myCtx.__api.customs.length, 4, '应从 localStorage 正确恢复 4 条自定义纪念日');
// 农历纪念日自动换算到 2026 年春节公历日期（2026-02-17）
eq(K(myCtx.__api.customOnYear(myCtx.__api.customs[0], 2026)), '2026-02-17', '农历正月初一纪念日在 2026 年应落在 2026-02-17');
// 2 月 29 日在平年（2026）应回退到 2 月 28 日而非漂移到 3 月 1 日
eq(K(myCtx.__api.customOnYear(myCtx.__api.customs[1], 2026)), '2026-02-28', '公历 2/29 纪念日在平年应回退到 2/28');
// 正计时测试（单次过去日期）
const pastSt = myCtx.__api.customStatus(myCtx.__api.customs[2], D(2026, 1, 11));
eq(pastSt.txt, '已过 10 天', '单次过去纪念日应显示正计时「已过 10 天」');
// 月历与详情联动 + HTML 转义防 XSS
ok(myCtx.__api.day(D(2026, 2, 17)).ev.some(e => e.c === 'my' && e.n === '妈妈生日'), '自定义农历纪念日应出现在对应公历日期的事件列表中');
myCtx.__api.go('2026-08-08');
ok(!myCtx.__els.get('detail').innerHTML.includes('<script>xss'), '纪念日名称渲染必须进行 HTML 转义');
// 损坏的 customs 数据不应导致崩溃
const badC = loadApp({ customs: '{bad' });
eq(badC.__api.customs.length, 0, '损坏的 customs 存储应安全回落为空数组');

// .ics 导出校验（RFC 5545 格式、全天 DTEND 独占次日、补班日、美国假日、自定义纪念日）
const ics26 = myCtx.__api.buildICS({ year: 2026, incCN: true, incUS: true, incMy: true });
ok(ics26.startsWith('BEGIN:VCALENDAR\r\n') && ics26.endsWith('END:VCALENDAR\r\n'), '.ics 必须以 CRLF 换行并包含合法首尾');
ok(ics26.includes('DTSTART;VALUE=DATE:20260215\r\nDTEND;VALUE=DATE:20260224'), '2026 春节 9 天放假全天事件 DTEND 应为次日 20260224');
ok(ics26.includes('春节调休补班'), '.ics 应包含调休补班事件');
ok(ics26.includes('[美] 独立日'), '.ics 勾选美国假后应包含美国联邦假日');
ok(ics26.includes('⭐ 妈妈生日') && ics26.includes('DTSTART;VALUE=DATE:20260217'), '.ics 应包含换算为公历日期的自定义农历纪念日');

// ================= 输出 =================
console.log('');
if (fails.length) {
  console.log(`❌ 校验失败：${fails.length} 项未通过（通过 ${pass} 项）`);
  fails.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  process.exit(1);
}
console.log(`✅ 全部通过：${pass} 项断言`);
