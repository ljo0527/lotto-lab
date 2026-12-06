#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════════════════════
   check-more.mjs — 추천 20줄(로또)·20장(연금) 구조의 독립 검증기 (CLAUDE.md 규칙 10, docs/more-picks.md, r20 PLAN §3·§4·§5)

   원칙 — 이 파일은 index.html·pension.html·rank-core.js 등 엔진 코드를 import·실행하지 않는다. 산출물(JSON)과 역대 이력만 보고
     20줄·20장의 구조를 자기 코드로 다시 센다. weekly-brief.mjs·brief.html 은 «문구 검사»를 위해 글자로만 읽는다(실행하지 않음).
     읽기 전용이다. 종료 코드 0(통과·건너뜀)/1(실패). 실패는 `::error title=check-more::…` 한 줄씩.

   사용
     node scripts/check-more.mjs --summary brief/latest-summary.json --week brief/week.json --history lotto-history.json
          [--root .] [--src scripts/weekly-brief.mjs] [--html brief.html] [--no-prob] [--prob-only]
     --summary/--week  weekly-brief 산출. 로또 앞 10줄 = summary.lotto.picks(10개) = week.lotto.buy(5)+spares(5), 뒤 10줄 = more.
     --history         lotto-history.json — «11~20번에 역대 1등 조합 없음» 검사에 쓴다.
     --src/--html      문구 검사 대상(기본 <root>/scripts/weekly-brief.mjs, 요약 파일 옆 ../brief.html 이 있으면 그것). 글자로만 읽는다.
     --no-prob         20줄 «한 줄이라도 3개 이상» 정확 확률 전수 계산을 생략한다(빠른 시험).
     --prob-only       정확 확률만 찍고 0 으로 끝낸다(전수 구현의 자기 확인용).

   more 가 없으면(summary.lotto.more·week.lotto.more 둘 다 없음) 로또 쪽은 «건너뜀» ::notice 로 통과한다. 한쪽에만 있으면 오류다(MS0).
   연금도 같다(summary.pension.more·week.pension.more). 문구 검사는 건너뛰든 아니든 늘 한다.

   로또 검사 (L)
     L0 입력   picks 10 · more 10(문자열 "a,b,c,d,e,f") · week.buy 5 + spares 5 + more 10 · 모든 줄이 «6개 서로 다른 1..45 오름차순» · 20줄이 서로 다름
     L1 순서   picks = week.buy+spares(줄 순서까지) · summary.more = week.more · summary.next = week.round
     L2 사용   1..45 를 모두 쓴다 · 번호마다 2~3번 (20줄 = 120칸)
     L3 겹침   190쌍 전수 — 어느 두 줄도 번호 2개 이상 겹치지 않는다
     L4 이력   11~20번에 역대 1등 조합이 없다(항상 오류)
     L5 필드   moreLayout.{name:'spread20',from,used,minUse,maxUse,maxOv,pairs,degraded} 가 실측과 일치 · from <= 대상 회차 · summary 와 week 의 것이 같음
               · degraded 는 구조(L2·L3)를 다 지키면 false, 못 지켰으면 true
   연금 검사 (P)
     P0 입력   picks 10 · more 10 (문자열 "N조 dddddd") · week.pension.more [{band,num}] 10 · 20장 모두 «조 1..5, 6자리» · more 가 week 와 같음 · summary.next = week.round
     P1 번호   11~20번의 번호(6자리)는 서로 다르고 1~5번의 번호와도 다르다(항상 오류)
     P2 끝자리 20장(picks 10 + more 10)에 끝자리 0~9 가 모두 있다 · 11~20번은 1~5번이 쓰지 않은 숫자 5개를 각각 2장씩
     P3 끝2자리 1~5번·11~20번의 서로 다른 번호 15개끼리 끝 2자리가 겹치지 않는다
     P4 필드   moreInfo.{name:'spread20',from,lastDigits,sfx2,degraded} 가 실측과 일치(lastDigits·sfx2 는 20장 기준 또는 15장 기준 중 하나) · degraded 는 P2·P3 를 다 지키면 false
     P5 조     조 분포 — 같은 조 3장 이상이면 ::warning(권장 위반, 실패 아님)
   degraded 주 — moreLayout/moreInfo 가 degraded=true 이고 필드가 실측과 정확히 같고 구조가 실제로 안 지켜졌을 때에 한해 구조 위반(L2·L3, P2·P3)을
     ::warning 으로 세고 exit 0 으로 둔다. 그 밖(degraded=false 인데 어긋남, degraded=true 인데 구조 충족, 필드 불일치)은 모두 오류다.
     이유: 기준을 낮추는 것이므로 범위를 «엔진이 스스로 밝히고 실측과 일치하는 경우»로 좁혔다(check-spread.mjs 와 같은 원칙).
     1~10번 이 깨진 주(옛 degraded 10줄)는 11~20번이 고칠 수 없다.
   문구 M
     M1 산출 JSON 의 모든 문자열 + weekly-brief.mjs 의 11~20번 문구를 정의하는 줄(const moreTitle·spareTitle·spNote)과 그다음 4줄 + brief.html 의
        «N~M번» 묶음 제목(<summary>·slip-hd)에 금지 문구(확률·기대·높인·높여·올려·올라·보장·반드시류, 규칙 9)가 없다.
     M2 brief.html 보이는 글에 «A~E»·«F~J»·«A~J» 가 없다 · summary.lotto.more 가 있으면 로또 카드에 1~20번 줄이, 연금도 있으면 20장이 보인다.
   정보(::notice, 화면·JSON 에는 쓰지 않음): 20줄 중 «한 줄이라도 3개 이상»(5등 이상) 정확 확률 — C(45,6)=8,145,060 전수 세기.
   ═══════════════════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const ROOT = path.resolve(arg('--root', process.cwd()));
const rel = (p) => path.resolve(ROOT, p);
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const errors = [];
const warns = [];                                  // degraded 주의 구조 위반 — 경고(exit 0)로만 센다
const err = (id, m) => errors.push(`${id} ${m}`);
const notice = (m) => console.log(`::notice title=check-more::${esc(m)}`);

if (has('-h') || has('--help')) {
  console.log('사용: node scripts/check-more.mjs --summary brief/latest-summary.json --week brief/week.json --history lotto-history.json [--root .] [--src f] [--html f] [--no-prob] [--prob-only]');
  process.exit(0);
}

/* 금지 문구(규칙 9). BAN 은 check-spread·check-trade 와 같은 값에 «보장·반드시» 와 효과 낱말을 더한 것이다.
   독립성 원칙(규칙 10)상 일부러 복사해 뒀으니 바꿀 때 같이 바꾼다. */
const BAN = /확률을 높|잘 나오|당첨 보장|가능성이? 높|적중률 높|보장|반드시|높인|높여|올려|올라/;
const THEORY = /기대값|표준편차|σ|p값|몬테카를로|정확 확률|이론값/;
/* 11~20번 문구에만 더 엄격하게 거는 낱말(효과를 말하는 표현). */
const STRICT = /확률|기대|높인|높여|올려|올라|보장|반드시/;
const MORE_MARK = /\bconst\s+(?:moreTitle|spareTitle|spNote)\b/;
const MARK_SPAN = 4;

function fatal(msg) { console.log(`::error title=check-more::${esc(msg)}`); process.exit(1); }
function readJSON(p, label) {
  let t;
  try { t = fs.readFileSync(p, 'utf8'); } catch (e) { fatal(`${label} 을(를) 읽을 수 없습니다: ${p}`); }
  try { return JSON.parse(t); } catch (e) { fatal(`${label} 이(가) JSON 이 아닙니다: ${p}`); }
}

/* ── 정확 확률: 20줄 중 한 줄이라도 추첨 번호 6개 중 3개 이상 맞힐 확률 ───────────────────────────────
   C(45,6) 모든 추첨(a<b<c<d<e<f)을 직접 세어, 줄마다 «맞힌 번호 수»를 한 칸씩 올리며 내려간다. 어느 줄이 중간에 3개에 닿으면
   남은 가지는 모두 «한 줄이라도 3개 이상» 이므로 가지 전체(조합 수 C(45-x, 남은 개수))를 한꺼번에 센다(가지치기 — 결과는 같다).
   공식·근사 없음 — 센 추첨 수가 8,145,060 인지 같이 확인한다. check-spread.mjs 의 가지치기 없는 전수 세기와 10줄에서 같은 값이어야 한다. */
const BIN = Array.from({ length: 46 }, () => new Array(7).fill(0));
for (let n = 0; n <= 45; n++) { BIN[n][0] = 1; for (let k = 1; k <= 6; k++) BIN[n][k] = n === 0 ? 0 : BIN[n - 1][k - 1] + BIN[n - 1][k]; }
function exactAny3(lines) {
  const m = lines.length, has = new Uint8Array(m * 46);
  lines.forEach((c, i) => c.forEach((n) => { has[i * 46 + n] = 1; }));
  const lv = Array.from({ length: 7 }, () => new Int8Array(m));
  let hit = 0, total = 0;
  const any3 = (k, x) => { for (let i = 0; i < m; i++) if (lv[k][i] >= 3) { const w = BIN[45 - x][6 - k]; hit += w; total += w; return true; } return false; };
  for (let a = 1; a <= 40; a++) {
    for (let i = 0; i < m; i++) lv[1][i] = has[i * 46 + a];
    for (let b = a + 1; b <= 41; b++) {
      for (let i = 0; i < m; i++) lv[2][i] = lv[1][i] + has[i * 46 + b];
      for (let c = b + 1; c <= 42; c++) {
        for (let i = 0; i < m; i++) lv[3][i] = lv[2][i] + has[i * 46 + c];
        if (any3(3, c)) continue;
        for (let d = c + 1; d <= 43; d++) {
          for (let i = 0; i < m; i++) lv[4][i] = lv[3][i] + has[i * 46 + d];
          if (any3(4, d)) continue;
          for (let e = d + 1; e <= 44; e++) {
            for (let i = 0; i < m; i++) lv[5][i] = lv[4][i] + has[i * 46 + e];
            if (any3(5, e)) continue;
            for (let f = e + 1; f <= 45; f++) {
              total++;
              for (let i = 0; i < m; i++) if (lv[5][i] + has[i * 46 + f] >= 3) { hit++; break; }
            }
          }
        }
      }
    }
  }
  return { p: hit / total, hit, total };
}

/* ── 줄 해석 ───────────────────────────────────────────────────────────────────────────── */
const asLine = (x) => (typeof x === 'string' ? x.split(',').map((s) => +s.trim()) : Array.isArray(x) ? x.map(Number) : null);
const validLine = (c) => Array.isArray(c) && c.length === 6 && c.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 45 && (i === 0 || n > c[i - 1]));
const ov = (a, b) => { let k = 0; for (const n of a) if (b.includes(n)) k++; return k; };
const stringsOf = (o, out = []) => {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach((x) => stringsOf(x, out));
  else if (o && typeof o === 'object') for (const v of Object.values(o)) stringsOf(v, out);
  return out;
};
const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, v[q]])) : v);
const asTicket = (x) => { const m = typeof x === 'string' ? /^([1-5])조 (\d{6})$/.exec(x) : null; return m ? { band: +m[1], num: m[2] } : null; };
const asWeekTicket = (x) => (x && typeof x === 'object' && Number.isInteger(x.band) && x.band >= 1 && x.band <= 5 && typeof x.num === 'string' && /^\d{6}$/.test(x.num)) ? { band: x.band, num: x.num } : null;

/* ── 문구 검사 ─────────────────────────────────────────────────────────────────────────── */
function checkSourceText(file) {
  let t;
  try { t = fs.readFileSync(file, 'utf8'); } catch (e) { err('M1', `weekly-brief.mjs 을(를) 읽을 수 없습니다: ${file}`); return 0; }
  let nStrict = 0, strictUntil = -1;
  t.split(/\r?\n/).forEach((ln, i) => {
    if (MORE_MARK.test(ln)) strictUntil = i + MARK_SPAN;
    if (i > strictUntil) return;
    nStrict++;
    if (BAN.test(ln)) err('M1', `weekly-brief.mjs:${i + 1} 금지 문구`);
    if (THEORY.test(ln)) err('M1', `weekly-brief.mjs:${i + 1} 화면에 새로 넣지 않는 이론값 낱말`);
    if (STRICT.test(ln)) err('M1', `weekly-brief.mjs:${i + 1} 11~20번 문구에 효과를 말하는 낱말(확률·기대·높인·높여·올려·올라·보장·반드시)`);
  });
  if (nStrict === 0) err('M1', 'weekly-brief.mjs 에서 문구 표지(const moreTitle·spareTitle·spNote)를 찾지 못함 — 문구 검사가 꺼져 있다');
  return nStrict;
}
const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
function checkHtml(file, needLotto, needPension) {
  let h;
  try { h = fs.readFileSync(file, 'utf8'); } catch (e) { notice(`brief.html 이 없어 화면 문구 검사는 건너뜀: ${file}`); return false; }
  const vis = textOf(h);
  for (const m of vis.match(/[A-J]~[A-J]/g) || []) if (/^(A~E|F~J|A~J)$/.test(m)) { err('M2', `brief.html 보이는 글에 알파벳 줄 이름 «${m}»`); break; }
  const heads = [];
  for (const m of h.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g)) heads.push(textOf(m[1]).trim());
  for (const m of h.matchAll(/<div class="slip-hd[^"]*">([\s\S]*?)<\/div>/g)) heads.push(textOf(m[1]).trim());
  for (const s of heads) if (/\d+~\d+번/.test(s)) {
    if (BAN.test(s) || STRICT.test(s) || THEORY.test(s)) err('M1', `brief.html 묶음 제목에 금지 문구: ${s.slice(0, 50)}`);
  }
  const labels = (id) => {
    const i = h.indexOf(`<section id="${id}"`); if (i < 0) return null;
    const j = h.indexOf('</section>', i);
    return [...h.slice(i, j).matchAll(/<span class="slip-k">(\d+)<\/span>/g)].map((m) => +m[1]);
  };
  for (const [id, need, n] of [['lotto', needLotto, 20], ['pension', needPension, 20]]) {
    if (!need) continue;
    const L = labels(id);
    if (!L) { err('M2', `brief.html 에 ${id} 카드가 없음`); continue; }
    const want = Array.from({ length: n }, (_, k) => k + 1).join();
    if (L.slice().sort((a, b) => a - b).join() !== want) err('M2', `brief.html ${id} 카드의 줄 번호가 1~${n} 이 아님: ${L.join(',')}`);
  }
  return true;
}

/* ═════════════════════════════ 실행 ═════════════════════════════ */
const summaryP = rel(arg('--summary', 'brief/latest-summary.json'));
const weekP = rel(arg('--week', 'brief/week.json'));
const historyP = rel(arg('--history', 'lotto-history.json'));
const srcP = rel(arg('--src', 'scripts/weekly-brief.mjs'));
const htmlArg = arg('--html', null);
const htmlP = htmlArg ? rel(htmlArg) : path.resolve(path.dirname(summaryP), '..', 'brief.html');

const summary = readJSON(summaryP, 'summary');
const week = readJSON(weekP, 'week');
const SL = summary && summary.lotto, WL = week && week.lotto;
const SP = summary && summary.pension, WP = week && week.pension;
if (!SL) fatal('summary.lotto 가 없습니다');
if (!WL) fatal('week.lotto 가 없습니다');
if (!SP) fatal('summary.pension 이 없습니다');
if (!WP) fatal('week.pension 이 없습니다');

/* 정확 확률 자기 확인(--prob-only) */
if (has('--prob-only')) {
  const L = (Array.isArray(SL.picks) ? SL.picks : []).concat(Array.isArray(SL.more) ? SL.more : []).map(asLine);
  if (!L.length || !L.every(validLine)) fatal('정확 확률을 셀 수 있는 줄이 없습니다');
  const t0 = Date.now(); const r = exactAny3(L);
  notice(`내부 정확 확률(${L.length}줄 중 한 줄이라도 3개 이상) = ${r.p.toFixed(6)} (${r.hit.toLocaleString('en-US')} / ${r.total.toLocaleString('en-US')} 추첨 전수, ${(Date.now() - t0) / 1000}초)`);
  process.exit(r.total === 8145060 ? 0 : 1);
}

/* S6 문구 — 산출 JSON 의 모든 문자열 (more 유무와 무관하게 늘 본다) */
for (const s of stringsOf(summary).concat(stringsOf(week))) if (BAN.test(s)) err('M1', `산출 JSON 에 금지 문구: ${s.slice(0, 40)}`);

/* ── 로또 ──────────────────────────────────────────────────────────────────────────────── */
const hasLS = SL.more !== undefined && SL.more !== null, hasLW = WL.more !== undefined && WL.more !== null;
const hasLMLs = SL.moreLayout !== undefined && SL.moreLayout !== null, hasLMLw = WL.moreLayout !== undefined && WL.moreLayout !== null;
let lottoChecked = false;
if (hasLS !== hasLW) err('MS0', `로또 more 가 ${hasLS ? 'summary' : 'week'} 에만 있음 (둘 다 있거나 둘 다 없어야 함)`);
else if (!hasLS) {
  if (hasLMLs || hasLMLw) err('MS0', '로또 more 가 없는데 moreLayout 만 있음');
  notice('건너뜀 — 로또 20줄(more)이 없는 회차입니다. 로또 구조 검사는 하지 않습니다.');
} else {
  lottoChecked = true;
  const picksRaw = Array.isArray(SL.picks) ? SL.picks : [];
  const picks = picksRaw.map(asLine);
  const moreS = (Array.isArray(SL.more) ? SL.more : []).map(asLine);
  const buy = (WL.buy || []).map(asLine), spares = (WL.spares || []).map(asLine), moreW = (Array.isArray(WL.more) ? WL.more : []).map(asLine);
  /* L0 입력 */
  if (picks.length !== 10) err('L0', `summary.lotto.picks 가 ${picks.length}개 (10개여야 함)`);
  if (moreS.length !== 10) err('L0', `summary.lotto.more 가 ${moreS.length}개 (10개여야 함)`);
  if (buy.length !== 5) err('L0', `week.lotto.buy 가 ${buy.length}개 (5개여야 함)`);
  if (spares.length !== 5) err('L0', `week.lotto.spares 가 ${spares.length}개 (5개여야 함)`);
  if (moreW.length !== 10) err('L0', `week.lotto.more 가 ${moreW.length}개 (10개여야 함)`);
  const named = [['summary.picks', picks], ['summary.more', moreS], ['week.buy', buy], ['week.spares', spares], ['week.more', moreW]];
  for (const [nm, arr] of named) arr.forEach((c, i) => { if (!validLine(c)) err('L0', `${nm}[${i}] 이(가) «6개 서로 다른 1..45 오름차순» 이 아님`); });
  const all = picks.concat(moreS);
  const okAll = picks.length === 10 && moreS.length === 10 && all.every(validLine);
  /* L1 순서 */
  if (picks.length === 10 && buy.length === 5 && spares.length === 5) {
    const w10 = buy.concat(spares);
    for (let i = 0; i < 10; i++) if (!picks[i] || !w10[i] || picks[i].join() !== w10[i].join()) err('L1', `${i + 1}번: summary.picks 와 week.${i < 5 ? 'buy' : 'spares'} 가 다름`);
  }
  if (moreS.length === 10 && moreW.length === 10) {
    for (let i = 0; i < 10; i++) if (!moreS[i] || !moreW[i] || moreS[i].join() !== moreW[i].join()) err('L1', `${i + 11}번: summary.more 와 week.more 가 다름`);
  }
  if (SL.next !== WL.round) err('L1', `summary.lotto.next(${SL.next}) ≠ week.lotto.round(${WL.round})`);

  /* 실측 */
  let used = 0, minUse = 0, maxUse = 0, maxOv = 0, pairs = 0, structOk = false;
  if (okAll) {
    const keys = new Set(all.map((c) => c.join(',')));
    if (keys.size !== 20) err('L0', `20줄에 같은 줄이 있음(서로 다른 줄 ${keys.size}개)`);
    const cnt = new Uint8Array(46);
    all.forEach((c) => c.forEach((n) => { cnt[n]++; }));
    const missing = [], over = [], under = [];
    minUse = 99;
    for (let n = 1; n <= 45; n++) {
      if (cnt[n]) used++;
      if (cnt[n] > maxUse) maxUse = cnt[n];
      if (cnt[n] < minUse) minUse = cnt[n];
      if (cnt[n] === 0) missing.push(n); else if (cnt[n] === 1) under.push(n);
      if (cnt[n] >= 4) over.push(`${n}(${cnt[n]}회)`);
    }
    const bad = [];
    for (let i = 0; i < 20; i++) for (let j = i + 1; j < 20; j++) {
      const o = ov(all[i], all[j]);
      if (o > maxOv) maxOv = o;
      if (o === 1) pairs++;
      if (o >= 2) bad.push(`${i + 1}-${j + 1}번=${o}`);
    }
    /* L4 이력 — 11~20번이 역대 1등 조합이면 항상 오류 */
    const H = readJSON(historyP, 'history');
    const won = new Set((H.draws || []).map((d) => (d.numbers || []).slice().sort((a, b) => a - b).join(',')));
    if (won.size < 100) err('L4', `이력이 너무 짧음(${won.size}회) — 역대 1등 조합 대조 불가`);
    moreS.forEach((c, i) => { if (won.has(c.join(','))) err('L4', `${i + 11}번 줄이 역대 1등 조합: ${c.join(',')}`); });
    const hLatest = H.meta && H.meta.latest;
    if (hLatest != null && SL.last != null && +hLatest !== +SL.last) notice(`참고 — 이력 최신 ${hLatest}회 ≠ summary.lotto.last ${SL.last}회(이력 갱신 순서 차이일 수 있음)`);

    structOk = used === 45 && minUse >= 2 && maxUse <= 3 && maxOv <= 1;
    const ML = hasLMLs ? SL.moreLayout : WL.moreLayout;
    /* 구조 위반은 «엔진이 degraded=true 로 알렸고, 필드가 실측과 정확히 같고, 구조가 실제로 안 지켜졌을 때»에 한해 경고다(머리 설명). */
    const degradedOk = !!(ML && ML.degraded === true && !structOk && ML.used === used && ML.minUse === minUse && ML.maxUse === maxUse && ML.maxOv === maxOv && ML.pairs === pairs);
    const soft = (id, m) => { if (degradedOk) warns.push(`${id} ${m}`); else err(id, m); };
    /* L2 사용 */
    if (missing.length) soft('L2', `쓰지 않은 번호 ${missing.length}개: ${missing.join(',')}`);
    if (under.length) soft('L2', `1번만 쓰인 번호 ${under.length}개(2~3번이어야 함): ${under.join(',')}`);
    if (over.length) soft('L2', `4번 이상 쓰인 번호(3번 이하여야 함): ${over.join(',')}`);
    /* L3 겹침 */
    if (bad.length) soft('L3', `두 줄 겹침 ≥2 (≤1 이어야 함): ${bad.slice(0, 8).join(' ')}${bad.length > 8 ? ' …' : ''}`);
  }

  /* L5 필드 */
  if (hasLMLs !== hasLMLw) err('L5', `moreLayout 이 ${hasLMLs ? 'summary' : 'week'} 에만 있음 (둘 다 있어야 함)`);
  else if (!hasLMLs) err('L5', 'more 가 있는데 moreLayout 이 없음');
  else {
    if (canon(SL.moreLayout) !== canon(WL.moreLayout)) err('L5', `summary.lotto.moreLayout 과 week.lotto.moreLayout 이 다름: ${canon(SL.moreLayout)} ≠ ${canon(WL.moreLayout)}`);
    const ML = SL.moreLayout;
    if (ML.name !== 'spread20') err('L5', `moreLayout.name=${JSON.stringify(ML.name)} (spread20 이 아님)`);
    if (!Number.isInteger(ML.from)) err('L5', `moreLayout.from 이 정수가 아님: ${JSON.stringify(ML.from)}`);
    else if (Number.isInteger(SL.next) && ML.from > SL.next) err('L5', `moreLayout.from(${ML.from}) > 대상 회차(${SL.next})`);
    if (okAll) {
      for (const [k, v] of [['used', used], ['minUse', minUse], ['maxUse', maxUse], ['maxOv', maxOv], ['pairs', pairs]]) if (ML[k] !== v) err('L5', `moreLayout.${k}=${JSON.stringify(ML[k])} ≠ 실측 ${v}`);
      if (ML.degraded !== !structOk) err('L5', `moreLayout.degraded=${JSON.stringify(ML.degraded)} ≠ 실측 판정 ${!structOk}`);
    }
  }

  /* 정확 확률 — 구조 판정과 무관한 정보. 20줄이 해석되면 찍는다(--no-prob 제외). */
  if (!has('--no-prob') && okAll) {
    const t0 = Date.now(); const r = exactAny3(all);
    notice(`내부 정확 확률(20줄 중 한 줄이라도 3개 이상) = ${r.p.toFixed(6)} (${r.hit.toLocaleString('en-US')} / ${r.total.toLocaleString('en-US')} 추첨 전수, ${((Date.now() - t0) / 1000).toFixed(1)}초)`);
    if (r.total !== 8145060) err('L0', `전수 세기 구현 오류: 추첨 수 ${r.total} ≠ 8145060`);
  }
}

/* ── 연금 ──────────────────────────────────────────────────────────────────────────────── */
const hasPS = SP.more !== undefined && SP.more !== null, hasPW = WP.more !== undefined && WP.more !== null;
const hasPIs = SP.moreInfo !== undefined && SP.moreInfo !== null, hasPIw = WP.moreInfo !== undefined && WP.moreInfo !== null;
let pensionChecked = false;
if (hasPS !== hasPW) err('MS0', `연금 more 가 ${hasPS ? 'summary' : 'week'} 에만 있음 (둘 다 있거나 둘 다 없어야 함)`);
else if (!hasPS) {
  if (hasPIs || hasPIw) err('MS0', '연금 more 가 없는데 moreInfo 만 있음');
  notice('건너뜀 — 연금 20장(more)이 없는 회차입니다. 연금 구조 검사는 하지 않습니다.');
} else {
  pensionChecked = true;
  const picks = (Array.isArray(SP.picks) ? SP.picks : []).map(asTicket);
  const moreS = (Array.isArray(SP.more) ? SP.more : []).map(asTicket);
  const moreW = (Array.isArray(WP.more) ? WP.more : []).map(asWeekTicket);
  /* P0 입력 */
  if (picks.length !== 10) err('P0', `summary.pension.picks 가 ${picks.length}개 (10개여야 함)`);
  if (moreS.length !== 10) err('P0', `summary.pension.more 가 ${moreS.length}개 (10개여야 함)`);
  if (moreW.length !== 10) err('P0', `week.pension.more 가 ${moreW.length}개 (10개여야 함)`);
  picks.forEach((t, i) => { if (!t) err('P0', `summary.pension.picks[${i}] 이(가) «N조 dddddd»(조 1..5, 6자리) 가 아님`); });
  moreS.forEach((t, i) => { if (!t) err('P0', `summary.pension.more[${i}] 이(가) «N조 dddddd»(조 1..5, 6자리) 가 아님`); });
  moreW.forEach((t, i) => { if (!t) err('P0', `week.pension.more[${i}] 이(가) {band 1..5, num 6자리} 가 아님`); });
  if (moreS.length === 10 && moreW.length === 10) for (let i = 0; i < 10; i++) {
    if (moreS[i] && moreW[i] && (moreS[i].band !== moreW[i].band || moreS[i].num !== moreW[i].num)) err('P0', `${i + 11}번: summary.more 와 week.more 가 다름`);
  }
  if (SP.next !== WP.round) err('P0', `summary.pension.next(${SP.next}) ≠ week.pension.round(${WP.round})`);
  const okAll = picks.length === 10 && moreS.length === 10 && picks.every(Boolean) && moreS.every(Boolean);

  let lastDigits20 = 0, lastDigits15 = 0, sfx2_20 = 0, sfx2_15 = 0, structOk = false;
  if (okAll) {
    const buy = picks.slice(0, 5), alts = picks.slice(5, 10), more = moreS;
    const buyNums = new Set(buy.map((t) => t.num));
    /* P1 번호 (항상 오류) */
    const moreNums = more.map((t) => t.num);
    if (new Set(moreNums).size !== 10) err('P1', `11~20번의 번호가 서로 다르지 않음(서로 다른 번호 ${new Set(moreNums).size}개)`);
    moreNums.forEach((n, i) => { if (buyNums.has(n)) err('P1', `${i + 11}번 번호 ${n} 이(가) 1~5번과 같음`); });
    /* P2 끝자리 */
    const ld = (ts) => new Set(ts.map((t) => t.num[5]));
    lastDigits20 = ld(picks.concat(more)).size;
    lastDigits15 = ld(buy.concat(more)).size;
    const buyD = ld(buy);
    const moreCnt = {}; more.forEach((t) => { moreCnt[t.num[5]] = (moreCnt[t.num[5]] || 0) + 1; });
    const moreEach2 = Object.keys(moreCnt).length === 5 && Object.values(moreCnt).every((v) => v === 2) && Object.keys(moreCnt).every((d) => !buyD.has(d));
    /* P3 끝2자리 — 1~5번·11~20번의 서로 다른 번호 15개끼리 */
    const pairsSfx = (nums) => { const u = [...new Set(nums)]; let k = 0; for (let i = 0; i < u.length; i++) for (let j = i + 1; j < u.length; j++) if (u[i].slice(4) === u[j].slice(4)) k++; return k; };
    sfx2_15 = pairsSfx(buy.map((t) => t.num).concat(moreNums));
    sfx2_20 = pairsSfx(picks.concat(more).map((t) => t.num));
    structOk = lastDigits20 === 10 && moreEach2 && sfx2_15 === 0;
    const MI = hasPIs ? SP.moreInfo : WP.moreInfo;
    const degradedOk = !!(MI && MI.degraded === true && !structOk
      && (MI.lastDigits === lastDigits20 || MI.lastDigits === lastDigits15) && (MI.sfx2 === sfx2_15 || MI.sfx2 === sfx2_20));
    const soft = (id, m) => { if (degradedOk) warns.push(`${id} ${m}`); else err(id, m); };
    if (lastDigits20 !== 10) soft('P2', `20장의 서로 다른 끝자리가 ${lastDigits20}개 (0~9 모두여야 함)`);
    if (!moreEach2) soft('P2', `11~20번 끝자리가 «1~5번이 쓰지 않은 숫자 5개를 각각 2장씩» 이 아님: ${JSON.stringify(moreCnt)} (1~5번 끝자리 ${[...buyD].join('')})`);
    if (sfx2_15 !== 0) soft('P3', `1~5번·11~20번의 서로 다른 번호 15개 중 끝 2자리가 겹치는 쌍 ${sfx2_15}개 (0이어야 함)`);
    /* P5 조 분포 — 권장 */
    const bandCnt = {}; more.forEach((t) => { bandCnt[t.band] = (bandCnt[t.band] || 0) + 1; });
    const crowded = Object.entries(bandCnt).filter(([, v]) => v > 2).map(([b, v]) => `${b}조 ${v}장`);
    if (crowded.length) console.log(`::warning title=check-more::${esc('P5 11~20번 조 분포(같은 조 최대 2장 권장): ' + crowded.join(', '))}`);
  }
  /* P4 필드 */
  if (hasPIs !== hasPIw) err('P4', `moreInfo 가 ${hasPIs ? 'summary' : 'week'} 에만 있음 (둘 다 있어야 함)`);
  else if (!hasPIs) err('P4', 'more 가 있는데 moreInfo 가 없음');
  else {
    if (canon(SP.moreInfo) !== canon(WP.moreInfo)) err('P4', `summary.pension.moreInfo 와 week.pension.moreInfo 가 다름: ${canon(SP.moreInfo)} ≠ ${canon(WP.moreInfo)}`);
    const MI = SP.moreInfo;
    if (MI.name !== 'spread20') err('P4', `moreInfo.name=${JSON.stringify(MI.name)} (spread20 이 아님)`);
    if (!Number.isInteger(MI.from)) err('P4', `moreInfo.from 이 정수가 아님: ${JSON.stringify(MI.from)}`);
    else if (Number.isInteger(SP.next) && MI.from > SP.next) err('P4', `moreInfo.from(${MI.from}) > 대상 회차(${SP.next})`);
    if (okAll) {
      if (MI.lastDigits !== lastDigits20 && MI.lastDigits !== lastDigits15) err('P4', `moreInfo.lastDigits=${JSON.stringify(MI.lastDigits)} ≠ 실측 ${lastDigits20}(20장) / ${lastDigits15}(15장)`);
      if (MI.sfx2 !== sfx2_15 && MI.sfx2 !== sfx2_20) err('P4', `moreInfo.sfx2=${JSON.stringify(MI.sfx2)} ≠ 실측 ${sfx2_15}(1~5번+11~20번) / ${sfx2_20}(20장)`);
      if (MI.degraded !== !structOk) err('P4', `moreInfo.degraded=${JSON.stringify(MI.degraded)} ≠ 실측 판정 ${!structOk}`);
    }
  }
}

/* ── 문구 검사(소스·화면) — 건너뛰든 아니든 늘 한다 ───────────────────────────────────────── */
const nStrictSrc = checkSourceText(srcP);
const htmlRead = checkHtml(htmlP, lottoChecked, pensionChecked);

console.log(`[L0~L5·P0~P5·M1~M2] 로또 ${lottoChecked ? '구조 검사' : '건너뜀'} · 연금 ${pensionChecked ? '구조 검사' : '건너뜀'} · 문구 대상 줄: weekly-brief.mjs ${nStrictSrc}(엄격) · brief.html ${htmlRead ? '검사' : '없음'}`);
if (warns.length) {
  for (const m of warns.slice(0, 10)) console.log(`::warning title=check-more::${esc('degraded 주 — ' + m)}`);
  notice(`degraded 주 — 구조 위반 ${warns.length}건 (moreLayout/moreInfo.degraded=true 이고 필드가 실측과 일치. 경고로만 세고${errors.length ? ' 다른 오류가 있어 실패' : ' 통과'})`);
}
if (errors.length) {
  for (const m of errors.slice(0, 20)) console.log(`::error title=check-more::${esc(m)}`);
  if (errors.length > 20) console.log(`::error title=check-more::${esc(`…외 ${errors.length - 20}건`)}`);
  console.log(`::error title=check-more::${esc(`20줄 구조 독립 검증 실패 — 오류 ${errors.length}건`)}`);
  process.exit(1);
}
notice(lottoChecked || pensionChecked ? (warns.length ? `20줄 구조 독립 검증 통과(degraded 주 — 경고 ${warns.length}건)` : '20줄 구조 독립 검증 통과') : '문구 검사 통과(구조 검사는 건너뜀)');
process.exit(0);
