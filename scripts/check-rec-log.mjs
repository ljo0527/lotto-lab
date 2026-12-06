#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════════════════
   check-rec-log.mjs — 추천 기록 장부 독립 검증 (규격 docs/rec-log.md §6, 계약 .lab/r20/PLAN.md 6절)

   scripts/rec-log.mjs(생성기)를 가져오지 않는다. 읽는 것 = 장부 · 요약 · week.json · 이력 · (선택) 이전 판 · (선택) git 이력. 읽기 전용.

   사용
     node scripts/check-rec-log.mjs --root . --file brief/rec-log.json --summary brief/latest-summary.json --week brief/week.json
            --history lotto-history.json --pension-history brief/pension-history.json [--prev-git HEAD | --prev <이전 파일>]
       --prev-git REF  이전 판 = git 의 REF:<file>. REF 에 파일이 없으면 «처음» 으로 본다(씨앗 포함 첫 장부).
       --prev <파일>   로컬 시험용 이전 판.
       둘 다 없으면 append-only(K4)·«새 행» 판정을 하지 않는다.
     종료 코드: 0 통과 · 1 실패. 실패는 ::error title=check-rec-log::K<번호> …, 경고는 ::warning, 건너뜀은 ::notice.

   검사 목록
     K1 스키마(v·kind·generated·note·lotto·pension, 허용 키만, 실명·이메일 흔적 «@» 없음)
     K2 행 형식: r 정수 오름차순 · from===첫 행 r · made ISO Z · late boolean · src ci|git · git 행은 sha · 줄 수 5/10/20 · 줄 유효성
     K3 요약·week 일치: 요약 next = week round, 요약 줄 = week 줄(buy+spares(+more) / buy+alts(+more))
     K4 append-only: 이전 판의 행이 그대로 앞부분 · from 불변(바이트 비교는 한 행 = 한 줄의 JSON 문자열)
     K5 새 행 = 요약: 새 행은 ci · r = 요약 next · 줄 = 요약 picks(+more). 장부 마지막 r ≥ next(next 가 더 크면 누락).
        이미 있던 행이 요약과 다르면 경고(처음 값 유지 원칙). 역행(next < 마지막 r)은 notice.
     K6 late 재계산: 로또 made ≥ 추첨일 11:00Z · 연금 made ≥ 추첨일 전날 15:00Z (추첨일은 이력, 이번 회차는 week.json)
     K7 git 행 대조: sha 의 요약에서 next===r 이고 줄이 같고 made = 커밋 시각이고, 그 회차에서 가장 이른 커밋(이력이 없거나 얕으면 notice 로 건너뜀)
     K8 크기·형식: 1MB 미만 · LF · BOM 없음 · 끝 줄바꿈
   ═══════════════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TITLE = 'check-rec-log';
const MAX_BYTES = 1000000;
const SUMMARY_PATH = 'brief/latest-summary.json';
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const errs = [], warns = [];
const err = (id, m) => errs.push(`${id} ${m}`);
const wrn = (id, m) => warns.push(`${id} ${m}`);
const note = (m) => console.log(`::notice title=${TITLE}::${esc(m)}`);
const fatal = (m) => { console.log(`::error title=${TITLE}::${esc(m)}`); process.exit(1); };

function parseArgs(argv) {
  const o = { root: '.', file: 'brief/rec-log.json', summary: 'brief/latest-summary.json', week: 'brief/week.json', history: 'lotto-history.json',
    pensionHistory: 'brief/pension-history.json', prevGit: null, prev: null };
  const keys = { '--root': 'root', '--file': 'file', '--summary': 'summary', '--week': 'week', '--history': 'history', '--pension-history': 'pensionHistory', '--prev-git': 'prevGit', '--prev': 'prev' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log('사용: node scripts/check-rec-log.mjs --root . --file brief/rec-log.json --summary f --week f --history f --pension-history f [--prev-git HEAD | --prev f]'); process.exit(0); }
    if (!keys[a]) fatal('알 수 없는 옵션 ' + a);
    if (i + 1 >= argv.length) fatal(`${a} 값이 없습니다`);
    o[keys[a]] = argv[++i];
  }
  if (o.prev !== null && o.prevGit !== null) fatal('--prev 와 --prev-git 을 함께 줄 수 없음');
  return o;
}

const root0 = (() => { const i = process.argv.indexOf('--root'); return path.resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : '.'); })();
function git(args) { return execFileSync('git', ['-C', root0, ...args], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] }); }

/* ═════════════ 형식 ═════════════ */
const LOTTO_RE = /^(\d{1,2})(?:,(\d{1,2})){5}$/;
const PEN_RE = /^[1-5]조 \d{6}$/;
function lottoOk(s) {
  if (typeof s !== 'string' || !LOTTO_RE.test(s)) return false;
  const n = s.split(',').map(Number);
  return n.every((x, i) => x >= 1 && x <= 45 && (!i || x > n[i - 1]));
}
const penOk = (s) => typeof s === 'string' && PEN_RE.test(s);
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const isoOk = (s) => typeof s === 'string' && ISO_Z.test(s) && Number.isFinite(Date.parse(s)) && new Date(Date.parse(s)).toISOString().startsWith(s.slice(0, 19));
const isoZ = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const ymd = (d) => (/^\d{8}$/.test(String(d)) ? [+String(d).slice(0, 4), +String(d).slice(4, 6), +String(d).slice(6, 8)] : null);
function cutoffMs(kind, date) {
  const p = ymd(date); if (!p) return null;
  return kind === 'lotto' ? Date.UTC(p[0], p[1] - 1, p[2], 11, 0, 0) : Date.UTC(p[0], p[1] - 1, p[2]) - 9 * 3600e3;
}
const KEYS = { lotto: 'lines', pension: 'tickets' };
const ROW_KEYS = { lotto: ['r', 'made', 'late', 'src', 'sha', 'lines'], pension: ['r', 'made', 'late', 'src', 'sha', 'tickets'] };

/* 요약·week 의 한 줄 → 장부 문자열. 오류면 null */
const fromSummaryLotto = (s) => (typeof s === 'string' ? s.replace(/\s+/g, '') : null);
const fromSummaryPen = (s) => { const m = /^\s*([1-5])\s*조\s*(\d{6})\s*$/.exec(String(s)); return m ? `${m[1]}조 ${m[2]}` : null; };
const fromWeekLotto = (a) => (Array.isArray(a) ? a.join(',') : null);
const fromWeekPen = (t) => (t && Number.isInteger(t.band) && typeof t.num === 'string' ? `${t.band}조 ${t.num}` : null);

function readJSON(p, label) {
  let t; try { t = fs.readFileSync(p, 'utf8'); } catch (e) { fatal(`${label} 를 읽을 수 없음: ${e.message}`); }
  try { return JSON.parse(t); } catch (e) { fatal(`${label} JSON 이 깨져 있음: ${e.message}`); }
}

/* ═════════════ 이전 판 ═════════════ */
function loadPrev(o, relFile) {
  if (o.prev !== null) {
    let t; try { t = fs.readFileSync(path.resolve(root0, o.prev), 'utf8'); } catch (e) { fatal(`--prev 를 읽을 수 없음: ${e.message}`); }
    try { return { kind: 'file', text: t, doc: JSON.parse(t) }; } catch (e) { fatal(`--prev JSON 이 깨져 있음: ${e.message}`); }
  }
  if (o.prevGit !== null) {
    const rel = relFile.split(path.sep).join('/');
    try { git(['rev-parse', '--verify', '--quiet', `${o.prevGit}^{commit}`]); }
    catch (e) { fatal(`--prev-git ${o.prevGit} 를 git 에서 찾을 수 없음(저장소가 아니거나 REF 없음)`); }
    let listed;
    try { listed = git(['ls-tree', '--name-only', o.prevGit, '--', rel]).trim(); } catch (e) { fatal(`git ls-tree 실패: ${e.message}`); }
    if (!listed) return { kind: 'first' };                   // REF 에 파일이 없음 = 처음
    let t; try { t = git(['show', `${o.prevGit}:${rel}`]); } catch (e) { fatal(`git show ${o.prevGit}:${rel} 실패`); }
    try { return { kind: 'git', text: t, doc: JSON.parse(t) }; } catch (e) { fatal(`이전 판(git ${o.prevGit}) JSON 이 깨져 있음`); }
  }
  return { kind: 'none' };
}

/* ═════════════ git 씨앗 대조용: 회차별 가장 이른 커밋 ═════════════ */
let gitIndexCache;
function gitIndex() {                                        // { shallow, commits:[{sha,t}], first:{lotto:Map(r→{sha,t,lines}), pension:Map}, status:'ok'|'shallow'|'nogit' }
  if (gitIndexCache) return gitIndexCache;
  let shallow;
  try { shallow = git(['rev-parse', '--is-shallow-repository']).trim(); } catch (e) { return (gitIndexCache = { status: 'nogit' }); }
  if (shallow === 'true') return (gitIndexCache = { status: 'shallow' });
  let list;
  try { list = git(['log', '--reverse', '--format=%H %cI', '--', SUMMARY_PATH]).split('\n').map((x) => x.trim()).filter(Boolean); } catch (e) { return (gitIndexCache = { status: 'nogit' }); }
  const first = { lotto: new Map(), pension: new Map() };
  for (const line of list) {
    const [sha, cd] = line.split(' ');
    let s; try { s = JSON.parse(git(['show', `${sha}:${SUMMARY_PATH}`])); } catch (e) { continue; }
    for (const kind of ['lotto', 'pension']) {
      const sec = s && s[kind];
      if (sec && Number.isInteger(sec.next) && !first[kind].has(sec.next)) first[kind].set(sec.next, { sha, t: Date.parse(cd), sec });
    }
  }
  return (gitIndexCache = { status: 'ok', first });
}

/* ═════════════ 본체 ═════════════ */
const o = parseArgs(process.argv.slice(2));
const P = (f) => path.resolve(root0, f);
const rawText = (() => { try { return fs.readFileSync(P(o.file), 'utf8'); } catch (e) { fatal(`장부 ${o.file} 를 읽을 수 없음: ${e.message}`); } })();
let doc; try { doc = JSON.parse(rawText); } catch (e) { fatal(`장부 JSON 이 깨져 있음: ${e.message}`); }
const S = readJSON(P(o.summary), '요약'), W = readJSON(P(o.week), 'week.json');
const H = readJSON(P(o.history), '로또 이력'), PH = readJSON(P(o.pensionHistory), '연금 이력');
const relFile = path.relative(root0, P(o.file));
if (o.prevGit !== null && (relFile.startsWith('..') || path.isAbsolute(relFile))) fatal('--prev-git 는 --file 이 --root 안에 있을 때만 쓸 수 있음(저장소 안 경로가 필요)');
const prev = loadPrev(o, relFile);
const draws = new Map((Array.isArray(H.draws) ? H.draws : []).map((d) => [d.round, d.date]));
const pdraws = new Map((Array.isArray(PH) ? PH : []).map((d) => [d.ep, d.date]));
const next = { lotto: S.lotto && S.lotto.next, pension: S.pension && S.pension.next };

/* K8 크기·형식 */
{
  const n = Buffer.byteLength(rawText);
  if (n >= MAX_BYTES) err('K8', `장부가 1MB 이상(${n}바이트)`);
  if (rawText.charCodeAt(0) === 0xfeff) err('K8', 'BOM 이 있음');
  if (rawText.includes('\r')) err('K8', 'CR 이 있음(LF 만 허용)');
  if (!rawText.endsWith('\n')) err('K8', '끝 줄바꿈이 없음');
}

/* K1 스키마 */
let schemaOk = true;
{
  const top = ['v', 'kind', 'generated', 'note', 'lotto', 'pension'];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) { err('K1', '최상위가 객체가 아님'); schemaOk = false; }
  else {
    for (const k of Object.keys(doc)) if (!top.includes(k)) err('K1', `허용되지 않은 키 ${k}`);
    for (const k of top) if (!(k in doc)) { err('K1', `키 ${k} 가 없음`); schemaOk = false; }
    if (doc.v !== 1) err('K1', `v 가 1 이 아님(${JSON.stringify(doc.v)})`);
    if (doc.kind !== 'rec-log') err('K1', `kind 가 rec-log 가 아님(${JSON.stringify(doc.kind)})`);
    if (!isoOk(doc.generated)) err('K1', `generated 가 ISO(…Z) 가 아님(${JSON.stringify(doc.generated)})`);
    if (typeof doc.note !== 'string' || !doc.note) err('K1', 'note 가 문자열이 아님');
    if (rawText.includes('@')) err('K1', "장부에 '@' 가 있음 — 이메일·계정 흔적 금지(sha·시각·요약 내용만)");
    for (const kind of ['lotto', 'pension']) {
      const s = doc[kind];
      if (!s || typeof s !== 'object' || !Number.isInteger(s.from) || !Array.isArray(s.rows) || !s.rows.length) { err('K1', `${kind}: from(정수)·rows(비어 있지 않은 배열) 가 없음`); schemaOk = false; continue; }
      for (const k of Object.keys(s)) if (k !== 'from' && k !== 'rows') err('K1', `${kind}: 허용되지 않은 키 ${k}`);
    }
  }
}

if (!schemaOk) finish();

/* K2 행 형식 */
for (const kind of ['lotto', 'pension']) {
  const s = doc[kind], valid = kind === 'lotto' ? lottoOk : penOk, key = KEYS[kind];
  s.rows.forEach((row, i) => {
    const tag = `${kind} 행${i + 1}`;
    if (!row || typeof row !== 'object' || Array.isArray(row)) { err('K2', `${tag}: 객체가 아님`); return; }
    const where = `${tag}(r=${row.r})`;
    for (const k of Object.keys(row)) if (!ROW_KEYS[kind].includes(k)) err('K2', `${where}: 허용되지 않은 키 ${k}`);
    if (!Number.isInteger(row.r)) { err('K2', `${where}: r 가 정수가 아님`); return; }
    if (i && !(row.r > s.rows[i - 1].r)) err('K2', `${where}: r 가 앞 행(${s.rows[i - 1].r})보다 크지 않음(오름차순 위반)`);
    if (!isoOk(row.made)) err('K2', `${where}: made 가 ISO(…Z) 가 아님`);
    if (typeof row.late !== 'boolean') err('K2', `${where}: late 가 boolean 이 아님`);
    if (row.src !== 'ci' && row.src !== 'git') err('K2', `${where}: src 가 ci|git 이 아님`);
    if (row.src === 'git') { if (!(typeof row.sha === 'string' && /^[0-9a-f]{7,40}$/.test(row.sha))) err('K2', `${where}: git 행에 sha(7자 이상 16진수)가 없음`); }
    else if ('sha' in row) err('K2', `${where}: ci 행에 sha 가 있음`);
    const a = row[key];
    if (!Array.isArray(a) || ![5, 10, 20].includes(a.length)) err('K2', `${where}: ${key} 개수가 5·10·20 이 아님`);
    else a.forEach((v, j) => { if (!valid(v)) err('K2', `${where}: ${key}[${j}] 형식 오류(${JSON.stringify(v)})`); });
  });
  if (s.from !== s.rows[0].r) err('K2', `${kind}: from(${s.from}) ≠ 첫 행 r(${s.rows[0].r})`);
}

/* K3 요약·week 일치 */
const want = { lotto: null, pension: null };
for (const kind of ['lotto', 'pension']) {
  const sec = S[kind], wk = W[kind];
  if (!sec || !Number.isInteger(sec.next)) { err('K3', `요약 ${kind}.next 가 정수가 아님`); continue; }
  if (!wk || wk.round !== sec.next) { err('K3', `요약 ${kind}.next(${sec.next}) ≠ week.json ${kind}.round(${wk && wk.round})`); continue; }
  if (!Array.isArray(sec.picks) || sec.picks.length !== 10) { err('K3', `요약 ${kind}.picks 가 10개가 아님`); continue; }
  const conv = kind === 'lotto' ? fromSummaryLotto : fromSummaryPen;
  const wconv = kind === 'lotto' ? fromWeekLotto : fromWeekPen;
  let lines = sec.picks.map(conv);
  const hasMore = sec.more !== undefined;
  if (hasMore) {
    if (!Array.isArray(sec.more) || sec.more.length !== 10) { err('K3', `요약 ${kind}.more 가 10개 배열이 아님`); continue; }
    lines = lines.concat(sec.more.map(conv));
  }
  const bad = lines.findIndex((v) => v === null || !(kind === 'lotto' ? lottoOk : penOk)(v));
  if (bad >= 0) { err('K3', `요약 ${kind} ${bad + 1}번째 줄 형식 오류`); continue; }
  /* week 와 같은 줄인지 */
  const wlines = (kind === 'lotto' ? [].concat(wk.buy || [], wk.spares || []) : [].concat(wk.buy || [], wk.alts || [])).map(wconv);
  if (hasMore) {
    if (!Array.isArray(wk.more)) err('K3', `요약에 ${kind}.more 가 있는데 week.json 에는 없음`);
    else wlines.push(...wk.more.map(wconv));
  } else if (Array.isArray(wk.more) && wk.more.length) err('K3', `week.json ${kind}.more 가 있는데 요약에는 없음`);
  if (JSON.stringify(wlines) !== JSON.stringify(lines)) err('K3', `${kind}: 요약 줄과 week.json 줄이 다름`);
  want[kind] = lines;
}

/* 행 원문 줄(섹션별, 끝 쉼표 제외) — 한 행 = 한 줄. K4 는 이 문자열을 그대로 비교한다 */
function rawRows(text) {
  const out = { lotto: [], pension: [] }; let cur = null;
  for (const ln of text.split('\n')) {
    if (ln === ' "lotto": {') cur = 'lotto'; else if (ln === ' "pension": {') cur = 'pension';
    else if (cur && ln.startsWith('   {')) out[cur].push(ln.slice(3).replace(/,$/, ''));
  }
  return out;
}
const craw = rawRows(rawText), praw = prev.text ? rawRows(prev.text) : { lotto: [], pension: [] };
for (const kind of ['lotto', 'pension']) if (craw[kind].length !== doc[kind].rows.length) err('K2', `${kind}: 행 원문 줄 수(${craw[kind].length}) ≠ rows(${doc[kind].rows.length}) — 한 행 = 한 줄 형식이 아님`);

/* K4·K5 이전 판 대조 + 새 행 = 요약 */
for (const kind of ['lotto', 'pension']) {
  const s = doc[kind], key = KEYS[kind], n = next[kind];
  const pdoc = prev.doc && prev.doc[kind];
  let oldLen = 0;
  if (prev.kind === 'file' || prev.kind === 'git') {
    if (!pdoc || !Array.isArray(pdoc.rows)) err('K4', `이전 판에 ${kind}.rows 가 없음`);
    else {
      oldLen = pdoc.rows.length;
      if (s.rows.length < oldLen) err('K4', `${kind}: 행이 줄었음(이전 ${oldLen} → ${s.rows.length}) — 행 삭제 금지`);
      if (pdoc.from !== s.from) err('K4', `${kind}: from 이 바뀜(${pdoc.from} → ${s.from})`);
      for (let i = 0; i < Math.min(oldLen, s.rows.length); i++) {
        if (praw[kind][i] !== craw[kind][i]) err('K4', `${kind}: 이전 행 ${i + 1}(r=${pdoc.rows[i] && pdoc.rows[i].r})의 원문 줄이 바뀜(공백 하나도 안 됨) — append-only 위반`);
        else if (JSON.stringify(pdoc.rows[i]) !== JSON.stringify(s.rows[i])) err('K4', `${kind}: 이전 행 ${i + 1}(r=${pdoc.rows[i] && pdoc.rows[i].r})이 바뀜 — append-only 위반`);
      }
    }
  }
  const known = prev.kind === 'file' || prev.kind === 'git' || prev.kind === 'first';
  if (prev.kind === 'none') note(`${kind}: 이전 판(--prev/--prev-git)을 몰라 append-only(K4)·새 행 판정을 생략`);
  const newRows = s.rows.slice(prev.kind === 'first' ? 0 : oldLen);
  const last = s.rows[s.rows.length - 1].r;
  if (Number.isInteger(n)) {
    for (const row of s.rows) if (row.src === 'git' && row.r >= n) err('K5', `${kind}: git 씨앗 행 r=${row.r} 이 요약 회차(${n}) 이상 — 씨앗은 그보다 작은 회차만`);
    if (prev.kind === 'first') for (const row of s.rows) if (row.r === n && row.src !== 'ci') err('K5', `${kind}: 처음 장부의 r=${n} 행은 src ci 여야 함`);
    if (n > last) err('K5', `${kind}: 요약 회차(${n}) 행이 장부에 없음(마지막 ${last})`);
    if (n < last) note(`${kind}: 요약 회차(${n}) < 장부 마지막(${last}) — 역행 요약, 새로 적은 행 없음이 정상`);
    const rowN = s.rows.find((x) => x.r === n);
    const isNew = !!rowN && (prev.kind === 'none' ? rowN.src === 'ci' : newRows.includes(rowN));
    if (rowN && want[kind]) {
      if (JSON.stringify(rowN[key]) !== JSON.stringify(want[kind])) {
        if (isNew) err('K5', `${kind}: 새 행 r=${n} 의 ${key} 가 요약(picks${S[kind] && S[kind].more !== undefined ? '+more' : ''})과 다름`);
        else wrn('K5', `${kind}: 이미 있던 행 r=${n} 이 지금 요약과 다름 — 처음 값 유지 원칙에 따른 것이면 정상`);
      }
    }
  }
  if (known && prev.kind !== 'none') {
    for (const row of newRows) {
      if (prev.kind === 'first') continue;                   // 처음 장부: 씨앗(git) 행 + 이번 ci 행은 K7·위 대조가 맡는다
      if (row.src !== 'ci') err('K5', `${kind}: 새 행 r=${row.r} 의 src 가 ci 가 아님(씨앗은 파일이 없을 때만)`);
      if (Number.isInteger(n) && row.r !== n) err('K5', `${kind}: 새 행 r=${row.r} ≠ 요약 회차(${n})`);
    }
    if (prev.kind !== 'first' && newRows.length > 1) err('K5', `${kind}: 한 번에 ${newRows.length}행이 늘었음(1행이어야 함)`);
  }
}

/* K6 late 재계산 */
for (const kind of ['lotto', 'pension']) {
  doc[kind].rows.forEach((row) => {
    if (!isoOk(row.made) || typeof row.late !== 'boolean') return;
    const hist = (kind === 'lotto' ? draws : pdraws).get(row.r);
    const wk = W[kind] && W[kind].round === row.r ? W[kind].drawDate : undefined;
    const date = row.r === next[kind] ? (wk !== undefined ? wk : hist) : hist;
    const cut = cutoffMs(kind, date);
    if (cut === null) { wrn('K6', `${kind} r=${row.r}: 추첨일을 이력에서 찾을 수 없어 late 재계산을 건너뜀`); return; }
    if ((Date.parse(row.made) >= cut) !== row.late) err('K6', `${kind} r=${row.r}: late=${row.late} 인데 made(${row.made}) 와 마감(${isoZ(cut)}) 로 다시 계산하면 ${!row.late}`);
  });
}

/* K7 git 행 대조 */
{
  const gitRows = [];
  for (const kind of ['lotto', 'pension']) doc[kind].rows.forEach((row) => { if (row.src === 'git' && typeof row.sha === 'string') gitRows.push([kind, row]); });
  if (gitRows.length) {
    const gi = gitIndex();
    if (gi.status !== 'ok') note(`K7: git 이력을 쓸 수 없어(${gi.status === 'shallow' ? '얕은 클론' : 'git 저장소 아님'}) git 행 ${gitRows.length}개 대조를 건너뜀`);
    else {
      for (const [kind, row] of gitRows) {
        const tag = `${kind} r=${row.r}`;
        let full;
        try { full = git(['rev-parse', '--verify', '--quiet', `${row.sha}^{commit}`]).trim(); } catch (e) { note(`K7: ${tag} sha ${row.sha} 가 이 저장소에 없어 건너뜀`); continue; }
        let s; try { s = JSON.parse(git(['show', `${full}:${SUMMARY_PATH}`])); } catch (e) { err('K7', `${tag}: sha ${row.sha} 에 ${SUMMARY_PATH} 가 없거나 깨져 있음`); continue; }
        const sec = s && s[kind];
        if (!sec || sec.next !== row.r) { err('K7', `${tag}: sha ${row.sha} 의 요약 next(${sec && sec.next}) ≠ r`); continue; }
        const conv = kind === 'lotto' ? fromSummaryLotto : fromSummaryPen;
        let lines = Array.isArray(sec.picks) ? sec.picks.map(conv) : [];
        if (Array.isArray(sec.more)) lines = lines.concat(sec.more.map(conv));
        if (JSON.stringify(lines) !== JSON.stringify(row[KEYS[kind]])) err('K7', `${tag}: sha ${row.sha} 의 요약 줄과 다름`);
        const ft = gi.first[kind].get(row.r);
        if (!ft) err('K7', `${tag}: git 이력에 next===${row.r} 인 커밋이 없음`);
        else {
          if (ft.sha !== full) err('K7', `${tag}: sha ${row.sha} 는 처음 게시된 판(${ft.sha.slice(0, 7)})이 아님`);
          else if (row.made !== isoZ(ft.t)) err('K7', `${tag}: made(${row.made}) ≠ 커밋 시각(${isoZ(ft.t)})`);
        }
      }
    }
  }
}

finish();

function finish() {
  for (const m of warns) console.log(`::warning title=${TITLE}::${esc(m)}`);
  for (const m of errs.slice(0, 20)) console.log(`::error title=${TITLE}::${esc(m)}`);
  if (errs.length > 20) console.log(`::error title=${TITLE}::${esc(`…외 ${errs.length - 20}건`)}`);
  if (errs.length) { console.log(`::error title=${TITLE}::${esc(`추천 기록 독립 검증 실패 — 오류 ${errs.length} · 경고 ${warns.length}`)}`); process.exit(1); }
  const rl = doc && doc.lotto ? doc.lotto.rows.length : 0, rp = doc && doc.pension ? doc.pension.rows.length : 0;
  note(`추천 기록 독립 검증 통과 — 로또 ${rl}행 · 연금 ${rp}행 · 경고 ${warns.length}`);
  process.exit(0);
}
