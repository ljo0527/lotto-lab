#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════════════════
   rec-log.mjs — 추천 기록 장부 CI 생성 스크립트 (규격 docs/rec-log.md, 계약 .lab/r20/PLAN.md 6절)

   하는 일: 회차마다 «추첨 전에 공개한 추천(로또 줄 / 연금 장)» 을 brief/rec-log.json 에 덧붙인다(append-only).
     · 읽는 파일 = 추천 요약(latest-summary.json) · week.json · 로또 이력 · 연금 이력 · 기존 out. 외부 접속 없음(git 도 로컬 저장소만 읽는다).
     · 계산이 없다. 요약의 picks(10) + more(있으면 10) 를 문자열 그대로 정리해 적을 뿐이다.
     · 독립 검증은 scripts/check-rec-log.mjs(이 파일을 가져오지 않음)가 따로 한다.

   사용
     node scripts/rec-log.mjs --root . --summary brief/latest-summary.json --week brief/week.json --history lotto-history.json
                              --pension-history brief/pension-history.json --out brief/rec-log.json [--now ISO] [--no-seed]
       상대 경로는 모두 --root 기준. --out 을 빼면 추적 파일 brief/rec-log.json 에 쓴다(시험은 반드시 --out).
       --now      시험용 고정 시각(ISO). made·generated 에 쓴다.
       --no-seed  파일이 없어도 git 이력 씨앗을 만들지 않는다.
     종료 코드: 0 = 정상(쓰지 않은 경우 포함) · 1 = 실패(쓰기 없음). $GITHUB_OUTPUT 에 wrote=true|false 를 한 번 쓴다.

   절차
     1 입력 읽기·검증(요약 next = week round, picks 10, more 는 있으면 10)  2 기존 out 읽기(깨졌으면 exit 1, 덮어쓰지 않음)
     3 없으면 씨앗: 회차마다 «처음 게시된 판»(next===r 인 가장 이른 커밋)의 줄을 src:"git" 로(next 보다 작은 회차만, 얕은 클론이면 건너뜀+::warning)
     4 이번 회차 행 덧붙이기: 행이 없고 마지막 r 보다 크면 추가 / 있고 다르면 ::warning 후 처음 값 유지 / 마지막 r 보다 작으면(역행) 쓰지 않음
     5 바뀐 게 없으면 쓰지 않음(wrote=false). 있으면 크기(<1MB) 확인 후 임시 파일 → rename.
   late: 로또 = made ≥ 추첨일 20:00 KST(11:00Z) · 연금 = made ≥ 추첨일 00:00 KST(전날 15:00Z, 규칙 19 와 같은 보수적 기준).
   커밋 작성자·이메일은 읽지도 적지도 않는다(sha · 커밋 시각 · 요약 내용만).
   ═══════════════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TITLE = 'rec-log';
const MAX_BYTES = 1000000;                                   // CLAUDE.md 규칙 4
const SUMMARY_PATH = 'brief/latest-summary.json';            // git 씨앗을 읽는 저장소 안 경로
const NOTE = '추첨 전에 공개한 추천을 회차별로 덧붙여 적은 장부입니다(고치지 않음). src ci = 자동 실행이 적은 행, git = 옛 게시본에서 가져온 씨앗 행. late = 마감 뒤에 적힌 행.';
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const warn = (m) => console.log(`::warning title=${TITLE}::${esc(m)}`);
const notice = (m) => console.log(`::notice title=추천 기록::${esc(m)}`);

class Fail extends Error {}                                  // 예상된 실패: ::error 한 줄 + exit 1, 쓰기 없음
const state = { wrote: false };

function parseArgs(argv) {
  const o = { root: '.', summary: 'brief/latest-summary.json', week: 'brief/week.json', history: 'lotto-history.json',
    pensionHistory: 'brief/pension-history.json', out: 'brief/rec-log.json', now: null, seed: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], need = () => { if (i + 1 >= argv.length) throw new Fail(`${a} 값이 없습니다`); return argv[++i]; };
    switch (a) {
      case '--root': o.root = need(); break;
      case '--summary': o.summary = need(); break;
      case '--week': o.week = need(); break;
      case '--history': o.history = need(); break;
      case '--pension-history': o.pensionHistory = need(); break;
      case '--out': o.out = need(); break;
      case '--now': o.now = need(); break;
      case '--no-seed': o.seed = false; break;
      case '-h': case '--help': o.help = true; break;
      default: throw new Fail('알 수 없는 옵션 ' + a);
    }
  }
  return o;
}

const isoZ = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
function readJSON(p, label) {
  let t; try { t = fs.readFileSync(p, 'utf8'); } catch (e) { throw new Fail(`${label} 를 읽을 수 없음: ${e.message}`); }
  try { return JSON.parse(t); } catch (e) { throw new Fail(`${label} JSON 이 깨져 있음: ${e.message}`); }
}

/* ═════════════ 줄 정리·검증 ═════════════ */
function normLotto(s) {                                      // "3,21,22,26,43,45" → 그대로(오름차순·서로 다름·1..45), 아니면 null
  if (typeof s !== 'string' && !Array.isArray(s)) return null;
  const a = (Array.isArray(s) ? s : String(s).split(',')).map((x) => (typeof x === 'number' ? String(x) : String(x).trim()));
  if (a.length !== 6 || !a.every((x) => /^\d{1,2}$/.test(x))) return null;
  const n = a.map(Number);
  for (let i = 0; i < 6; i++) if (n[i] < 1 || n[i] > 45 || (i && n[i] <= n[i - 1])) return null;
  return n.join(',');
}
function normPen(s) {                                        // "5조 843608" / 옛 "5조843608" → "5조 843608"
  const m = /^\s*([1-5])\s*조\s*(\d{6})\s*$/.exec(String(s));
  return m ? `${m[1]}조 ${m[2]}` : null;
}
const NORM = { lotto: normLotto, pension: normPen };

/* 요약 한쪽(lotto|pension)에서 적을 줄. picks 는 10개, more 는 있으면 10개. 하나라도 어긋나면 null + 이유 */
function linesOf(sec, kind) {
  if (!sec || !Array.isArray(sec.picks)) return { why: 'picks 가 없음' };
  if (sec.picks.length !== 10) return { why: `picks 가 ${sec.picks.length}개(10개여야 함)` };
  let all = sec.picks.slice();
  if (sec.more !== undefined) {
    if (!Array.isArray(sec.more) || sec.more.length !== 10) return { why: `more 가 배열 10개가 아님` };
    all = all.concat(sec.more);
  }
  const out = [];
  for (let i = 0; i < all.length; i++) {
    const v = NORM[kind](all[i]);
    if (v === null) return { why: `${i + 1}번째 줄 형식이 맞지 않음(${JSON.stringify(all[i])})` };
    out.push(v);
  }
  return { lines: out };
}

/* ═════════════ 추첨일·늦음 ═════════════ */
const ymd = (d) => (/^\d{8}$/.test(String(d)) ? [+String(d).slice(0, 4), +String(d).slice(4, 6), +String(d).slice(6, 8)] : null);
function cutoffMs(kind, date) {
  const p = ymd(date); if (!p) return null;
  return kind === 'lotto' ? Date.UTC(p[0], p[1] - 1, p[2], 11, 0, 0) : Date.UTC(p[0], p[1] - 1, p[2], 0, 0, 0) - 9 * 3600e3;
}

/* ═════════════ git 씨앗 ═════════════ */
function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
}
function seedFromGit(root, next, dateOf) {
  let shallow;
  try { shallow = git(root, ['rev-parse', '--is-shallow-repository']).trim(); }
  catch (e) { warn('git 이력을 읽을 수 없어 씨앗을 건너뜁니다(저장소가 아니거나 git 실행 실패)'); return null; }
  if (shallow === 'true') { warn('얕은 클론이라 옛 게시본을 읽을 수 없어 씨앗을 건너뜁니다(워크플로 checkout 에 fetch-depth: 0 이 필요)'); return null; }
  let list;
  try { list = git(root, ['log', '--reverse', '--format=%H %cI', '--', SUMMARY_PATH]).split('\n').map((x) => x.trim()).filter(Boolean); }
  catch (e) { warn('git log 실패로 씨앗을 건너뜁니다'); return null; }
  const rows = { lotto: [], pension: [] }, seen = { lotto: new Set(), pension: new Set() };
  let bad = 0;
  for (const line of list) {
    const [sha, cdate] = line.split(' ');
    let s; try { s = JSON.parse(git(root, ['show', `${sha}:${SUMMARY_PATH}`])); } catch (e) { bad++; continue; }
    const t = Date.parse(cdate); if (!Number.isFinite(t)) { bad++; continue; }
    for (const kind of ['lotto', 'pension']) {
      const sec = s && s[kind], r = sec && sec.next;
      if (!Number.isInteger(r) || r >= next[kind] || seen[kind].has(r)) continue;
      seen[kind].add(r);                                     // 처음 게시된 판만. 그 판이 쓸 수 없으면 뒤 판으로 넘어가지 않고 건너뜀
      const L = linesOf(sec, kind);
      if (!L.lines) { bad++; notice(`씨앗 ${kind} ${r}회(${sha.slice(0, 7)}) 건너뜀: ${L.why}`); continue; }
      const date = dateOf(kind, r);
      const cut = cutoffMs(kind, date);
      if (cut === null) { bad++; notice(`씨앗 ${kind} ${r}회 건너뜀: 추첨일을 이력에서 찾을 수 없어 늦음 판정 불가`); continue; }
      const row = { r, made: isoZ(t), late: t >= cut, src: 'git', sha: sha.slice(0, 10) };
      row[kind === 'lotto' ? 'lines' : 'tickets'] = L.lines;
      rows[kind].push(row);
    }
  }
  for (const k of ['lotto', 'pension']) rows[k].sort((a, b) => a.r - b.r);
  notice(`씨앗: 커밋 ${list.length}개 중 로또 ${rows.lotto.length}행 · 연금 ${rows.pension.length}행${bad ? ` (건너뜀 ${bad})` : ''}`);
  return rows;
}

/* ═════════════ 직렬화 — rows 는 한 줄에 한 행(git 차이를 작게) ═════════════ */
function serialize(doc) {
  const sec = (s) => `{\n  "from": ${JSON.stringify(s.from)},\n  "rows": [\n${s.raw.map((r) => '   ' + r).join(',\n')}\n  ]\n }`;
  return `{\n "v": ${doc.v},\n "kind": ${JSON.stringify(doc.kind)},\n "generated": ${JSON.stringify(doc.generated)},\n "note": ${JSON.stringify(doc.note)},\n "lotto": ${sec(doc.lotto)},\n "pension": ${sec(doc.pension)}\n}\n`;
}

/* 행 원문: 섹션별로 «   {…}» 한 줄씩(끝 쉼표 제외). 이미 있던 행은 이 원문 그대로 다시 내보낸다(바이트 불변) */
function rawRowLines(text) {
  const out = { lotto: [], pension: [] }; let cur = null;
  for (const ln of text.split('\n')) {
    if (ln === ' "lotto": {') cur = 'lotto'; else if (ln === ' "pension": {') cur = 'pension';
    else if (cur && ln.startsWith('   {')) out[cur].push(ln.slice(3).replace(/,$/, ''));
  }
  return out;
}
function loadExisting(p) {
  if (!fs.existsSync(p)) return null;
  let d, text;
  try { text = fs.readFileSync(p, 'utf8'); d = JSON.parse(text); } catch (e) { throw new Fail(`기존 ${p} 가 깨져 있어 덮어쓰지 않습니다: ${e.message}`); }
  const okSec = (s) => s && Number.isInteger(s.from) && Array.isArray(s.rows) && s.rows.length > 0 && s.rows[0].r === s.from && s.rows.every((r, i) => r && Number.isInteger(r.r) && (!i || r.r > s.rows[i - 1].r));
  if (!d || d.v !== 1 || d.kind !== 'rec-log' || !okSec(d.lotto) || !okSec(d.pension)) throw new Fail(`기존 ${p} 의 형식이 맞지 않아 덮어쓰지 않습니다(v·kind·from·rows 오름차순)`);
  const raw = rawRowLines(text);
  for (const k of ['lotto', 'pension']) {
    if (raw[k].length !== d[k].rows.length || raw[k].some((l, i) => JSON.stringify(JSON.parse(l)) !== JSON.stringify(d[k].rows[i]))) throw new Fail(`기존 ${p} 의 ${k} 행이 «한 행 = 한 줄» 형식이 아니라 덮어쓰지 않습니다`);
    d[k].raw = raw[k];
  }
  return d;
}

/* ═════════════ 본체 ═════════════ */
function main(o) {
  const root = path.resolve(o.root);
  const P = (f) => path.resolve(root, f);
  const nowMs = o.now ? Date.parse(o.now) : Date.now();
  if (!Number.isFinite(nowMs)) throw new Fail('--now 가 ISO 시각이 아님');
  const nowIso = isoZ(nowMs);

  /* 1 입력 */
  const S = readJSON(P(o.summary), '요약'), W = readJSON(P(o.week), 'week.json');
  const H = readJSON(P(o.history), '로또 이력'), PH = readJSON(P(o.pensionHistory), '연금 이력');
  const next = {};
  for (const kind of ['lotto', 'pension']) {
    const n = S[kind] && S[kind].next, wr = W[kind] && W[kind].round;
    if (!Number.isInteger(n)) throw new Fail(`요약 ${kind}.next 가 정수가 아님`);
    if (wr !== n) throw new Fail(`요약 ${kind}.next(${n}) 와 week.json ${kind}.round(${wr}) 가 다름`);
    next[kind] = n;
  }
  const draws = new Map((Array.isArray(H.draws) ? H.draws : []).map((d) => [d.round, d.date]));
  const pdraws = new Map((Array.isArray(PH) ? PH : []).map((d) => [d.ep, d.date]));
  const dateOf = (kind, r) => {
    const wk = W[kind] && W[kind].round === r ? W[kind].drawDate : undefined;
    const hist = (kind === 'lotto' ? draws : pdraws).get(r);
    return wk !== undefined ? wk : hist;
  };

  /* 이번 회차에 적을 줄 */
  const want = {};
  for (const kind of ['lotto', 'pension']) {
    const L = linesOf(S[kind], kind);
    if (!L.lines) throw new Fail(`요약 ${kind}: ${L.why}`);
    want[kind] = L.lines;
  }

  /* 2 기존 out · 3 씨앗 */
  const outPath = P(o.out);
  let doc = loadExisting(outPath), changed = false;
  if (!doc) {
    let seeds = null;
    if (o.seed) seeds = seedFromGit(root, next, dateOf);
    else notice('--no-seed: 씨앗을 만들지 않음');
    doc = { v: 1, kind: 'rec-log', generated: nowIso, note: NOTE,
      lotto: { from: next.lotto, rows: [] }, pension: { from: next.pension, rows: [] } };
    if (o.seed && !seeds && process.env.GITHUB_ACTIONS === 'true') throw new Fail('CI 에서 새 장부를 만들어야 하는데 git 이력을 읽을 수 없습니다(얕은 클론 등) — 장부를 쓰지 않습니다. checkout 에 fetch-depth: 0 이 필요합니다');
    for (const k of ['lotto', 'pension']) { doc[k].rows = seeds ? seeds[k] : []; if (doc[k].rows.length) doc[k].from = doc[k].rows[0].r; doc[k].raw = doc[k].rows.map((r) => JSON.stringify(r)); }
    changed = true;
  }

  /* 4 이번 회차 행 */
  const added = { lotto: 0, pension: 0 };
  for (const kind of ['lotto', 'pension']) {
    const key = kind === 'lotto' ? 'lines' : 'tickets', sec = doc[kind], r = next[kind];
    const last = sec.rows.length ? sec.rows[sec.rows.length - 1].r : -1;
    const have = sec.rows.find((x) => x.r === r);
    if (have) {
      if (JSON.stringify(have[key]) !== JSON.stringify(want[kind])) warn(`${kind} ${r}회 추천이 이미 적힌 행과 다릅니다 — 처음 값을 유지합니다(append-only)`);
      continue;
    }
    if (r < last) { warn(`${kind} 요약 회차(${r})가 장부 마지막(${last})보다 앞서 있어 쓰지 않습니다(역행)`); continue; }
    const date = dateOf(kind, r), cut = cutoffMs(kind, date);
    if (cut === null) throw new Fail(`${kind} ${r}회 추첨일(week.json drawDate)이 8자리 숫자가 아님: 늦음 판정 불가`);
    const row = { r, made: nowIso, late: nowMs >= cut, src: 'ci' };
    row[key] = want[kind];
    sec.rows.push(row); sec.raw.push(JSON.stringify(row)); added[kind]++; changed = true;
    if (row.late) warn(`${kind} ${r}회 행이 마감 뒤에 적혔습니다(late=true)`);
  }

  /* 5 쓰기 */
  if (!changed) { notice(`바뀐 것 없음 · 로또 ${doc.lotto.rows.length}행 · 연금 ${doc.pension.rows.length}행`); return; }
  doc.generated = nowIso;
  const text = serialize(doc);
  if (Buffer.byteLength(text) >= MAX_BYTES) throw new Fail(`장부가 1MB 에 닿았습니다(${Buffer.byteLength(text)}바이트) — 장부 갈아타기를 소유자와 정하세요`);
  const plain = (d) => JSON.stringify({ v: d.v, kind: d.kind, generated: d.generated, note: d.note, lotto: { from: d.lotto.from, rows: d.lotto.rows }, pension: { from: d.pension.from, rows: d.pension.rows } });
  if (plain(JSON.parse(text)) !== plain(doc)) throw new Fail('직렬화가 값을 바꿨습니다(되읽기 불일치)');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmp = `${outPath}.tmp-${process.pid}`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, outPath); }
  catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* 없음 */ } throw new Fail(`쓰기 실패: ${e.message}`); }
  state.wrote = true;
  notice(`${next.lotto}회 로또 ${doc.lotto.rows.length}행(+${added.lotto}) · ${next.pension}회 연금 ${doc.pension.rows.length}행(+${added.pension}) · ${Buffer.byteLength(text)}바이트`);
}

let code = 0;
try {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) console.log('사용: node scripts/rec-log.mjs --root . --summary brief/latest-summary.json --week brief/week.json --history lotto-history.json --pension-history brief/pension-history.json --out brief/rec-log.json [--now ISO] [--no-seed]');
  else main(o);
} catch (e) {
  code = 1;
  const msg = e instanceof Fail ? e.message : '예기치 않은 오류: ' + (e && e.message);
  console.log(`::error title=${TITLE}::${esc(msg)}`);
  console.error(`rec-log 실패: ${msg}`);                   // 워크플로가 stderr 꼬리(/tmp/reclog.err)를 실패 주석에 싣는다
} finally {
  const f = process.env.GITHUB_OUTPUT;
  if (f) { try { fs.appendFileSync(f, `wrote=${state.wrote}\n`); } catch (e) { warn('GITHUB_OUTPUT 에 쓸 수 없음: ' + e.message); } }
}
process.exit(code);
