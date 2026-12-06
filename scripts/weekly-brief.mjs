#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   주간 복권 브리핑 생성기 — 연금복권720+ / 로또 6/45
   매주 실행. 결과물: <out>/brief.html (= «이번 주», 새 홈) + <out>/brief/<날짜>.html
   + <out>/brief/index.html(지난 호) + <out>/brief/latest-summary.json
   + <out>/brief/week.json(같은 데이터 blob) + <out>/brief/pension-history.json

   설계 핵심 — 추천 번호 로직을 여기에 다시 구현하지 않는다.
   pension.html·index.html 을 헤드리스 브라우저에 실제로 띄우고,
   네트워크만 로컬에서 받아온 데이터로 가로채 먹인 뒤 결과를 꺼낸다.
   → 도구를 고치면 브리핑도 자동으로 따라온다. 두 벌 관리가 생기지 않는다.

   «지난주 추천» 은 페이지 안에서 DB 를 한 회차 잘라내고 다시 계산시킨다.
   추천이 회차번호 시드로 결정되므로 지난주에 보였던 것과 동일하게 재현된다.

   [2026-09] PLAN §2 신규 함수(코드 지도 R1/R3, D1/D2)는 이 스크립트와 병행해
   다른 작업자가 index.html/pension.html 에 추가하는 중이다. 모두 typeof 로
   존재를 먼저 확인하고, 없으면 예전 방식(legacy)으로 그대로 동작한다 —
   이 스크립트가 실행되는 시점에 어느 쪽이 아직 반영 전이어도 죽지 않는다.
   ═══════════════════════════════════════════════════════════════════ */
import fs from 'fs';
import path from 'path';
import http from 'http';
import { lottoApiWindow, assertLottoRows, assertPageDb } from './data-guard.mjs';
import { siteCSS, siteJS, gnav as sharedGnav, FOOT } from './site-shared.mjs';

const arg=(k,d)=>{ const i=process.argv.indexOf(k); return i>0?process.argv[i+1]:d; };
const ROOT=path.resolve(arg('--root', process.cwd()));
const OUT =path.resolve(arg('--out', ROOT));
const KST =()=>new Date(Date.now()+9*3600e3);
const kstStr=d=>d.toISOString().slice(0,10);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const WEEKDAY_KO='일월화수목금토';

async function jget(url,tries=8){
  for(let i=0;i<tries;i++){
    try{
      const r=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 (lotto-lab)'}});
      if(!r.ok) throw new Error('HTTP '+r.status);
      return await r.json();
    }catch(e){ if(i===tries-1) throw e; await sleep(Math.min(20000,1000*2**i)); }
  }
}

/* ── 1. 데이터 수집 ─────────────────────────────────────────── */
const P720='https://www.dhlottery.co.kr/pt720/';
const L645='https://www.dhlottery.co.kr/lt645/selectPstLt645InfoNew.do?srchDir=center&srchLtEpsd=';

async function getPension(){
  const list=(await jget(P720+'selectPstPt720WnList.do')).data.result;
  const rows=list.map(r=>({ep:+r.psltEpsd,date:String(r.psltRflYmd),band:+r.wnBndNo,
    num:String(r.wnRnkVl).padStart(6,'0'),bonus:String(r.bnsRnkVl).padStart(6,'0')}))
    .sort((a,b)=>a.ep-b.ep);
  // 당첨매수는 브리핑에 쓰는 최근 12회만 (전량은 느리고 브리핑에 불필요)
  const recent=rows.slice(-12);
  for(const r of recent){
    try{
      const j=await jget(P720+'selectPstPt720WnInfo.do?srchPsltEpsd='+r.ep);
      const cnt={},net={};
      (j.data.result||[]).forEach(x=>{ cnt[x.wnRnk]=x.wnTotalCnt; net[x.wnRnk]=x.wnInternetCnt; });
      if(Object.keys(cnt).length){ r.cnt=cnt; r.net=net; }
    }catch(e){}
  }
  return rows;
}
/* 최신 회차 탐지
   근거 — API 는 center-5..center+4 를 주고 center 가 아직 없으면 빈 배열을 준다.
          따라서 «center=latest+1 이 비었다» == «latest 가 마지막 회차» 다.

   [2026-08-30 버그 수정] 구버전은 상수 1238 에서 시작해 latest+5 를 찔렀다.
   주 1회 추첨이라 실제로는 늘 1회만 뒤처지고, 그 +5 자리는 아직 비어 있으므로
   첫 반복에서 곧바로 break → latest 가 1238 에 영구 고정됐다.
   brief.html 이 계속 «최신 1238회 / 다음 1239회» 로 나온 직접 원인이다.
   시작점도 상수 대신 추첨 달력(1회차 2002-12-07, 주 1회)에서 추정한다. */
async function getLotto(){
  const est=Math.floor((Date.now()-Date.UTC(2002,11,7))/(7*864e5))+1;
  let latest=0;
  for(let g=est+5,t=0; g>=1 && t<12; g-=5,t++){
    const l=(await jget(L645+g)).data.list||[];
    if(l.length){ latest=Math.max(...l.map(x=>+x.ltEpsd)); break; }
  }
  if(!latest) throw new Error('최신 회차 탐지 실패 — API 응답이 모두 비어 있습니다');
  for(let i=0;i<20;i++){
    const l=(await jget(L645+(latest+1))).data.list||[];
    if(!l.length) break;
    const m=Math.max(...l.map(x=>+x.ltEpsd));
    if(m>latest) latest=m; else break;
  }
  const all={};
  for(let c=latest;c>-4;c-=10){
    const l=(await jget(L645+Math.max(c,3))).data.list||[];
    l.forEach(x=>{ all[+x.ltEpsd]=x; });
    await sleep(50);
  }
  const eps=Object.keys(all).map(Number).sort((a,b)=>a-b);
  return {latest, rows:eps.map(e=>all[e])};
}

/* 데이터 캐시 — 같은 실행(Actions 한 잡) 안에서 스크립트끼리 한 번 받은 데이터를 나눠 쓴다.
   [2026-09-23] weekly-brief → validate 가 연달아 동행복권을 수백 번 부르자
   세 번째 호출자(validate)가 «fetch failed» 로 죽었다. --cache 를 주면 먼저 받은 쪽이 저장하고
   다음 쪽은 네트워크 없이 그대로 읽는다. 주지 않으면 예전처럼 직접 받는다. */
async function getData(){
  const cache=arg('--cache',null);
  if(cache && fs.existsSync(cache)){
    try{
      const o=JSON.parse(fs.readFileSync(cache,'utf8'));
      if(o.pension&&o.pension.length&&o.lotto&&o.lotto.rows&&o.lotto.rows.length){
        assertLottoRows(o.lotto,'데이터 캐시'); console.error('      데이터 캐시 사용: '+cache); return [o.pension,o.lotto];
      }
    }catch(e){ console.error('      캐시 읽기 실패, 새로 받습니다: '+e.message); }
  }
  const [pension, lotto] = await Promise.all([getPension(), getLotto()]);
  assertLottoRows(lotto,'동행복권 수집');   // 1..latest 연속성 — 구멍이 있으면 여기서 실패 (data-guard.mjs)
  if(cache){ try{ fs.writeFileSync(cache, JSON.stringify({at:new Date().toISOString(),pension,lotto})); }catch(e){} }
  return [pension, lotto];
}

/* ── 2. 도구를 실제로 띄워 추천을 꺼낸다 ─────────────────────── */
async function withBrowser(fn){
  let chromium;
  for(const p of ['playwright','/home/claude/.npm-global/lib/node_modules/playwright/index.mjs',
                  '/usr/lib/node_modules/playwright/index.mjs']){
    try{ ({chromium}=await import(p)); break; }catch(e){}
  }
  if(!chromium) throw new Error('playwright 없음');
  const b=await chromium.launch({args:['--no-sandbox','--disable-dev-shm-usage']});
  try{ return await fn(b); } finally{ await b.close(); }
}
function serve(dir){
  const types={'.html':'text/html; charset=utf-8','.json':'application/json','.js':'text/javascript'};
  const s=http.createServer((q,res)=>{
    const f=path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/,'')||'index.html');
    if(!f.startsWith(dir)||!fs.existsSync(f)){ res.statusCode=404; return res.end('nf'); }
    res.setHeader('Content-Type', types[path.extname(f)]||'application/octet-stream');
    res.end(fs.readFileSync(f));
  });
  return new Promise(r=>s.listen(0,'127.0.0.1',()=>r({srv:s,port:s.address().port})));
}
async function mockRoutes(ctx, pension, lotto){
  const pRows=pension.slice().sort((a,b)=>b.ep-a.ep);
  await ctx.route('**dhlottery.co.kr/**', route=>{
    const u=route.request().url();
    const json=o=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(o)});
    if(u.includes('selectPstPt720WnList')) return json({data:{result:pRows.map(r=>({
      psltEpsd:r.ep,psltRflYmd:r.date,wnBndNo:String(r.band),wnRnkVl:r.num,bnsRnkVl:r.bonus}))}});
    if(u.includes('selectPstPt720WnInfo')){
      const ep=+(u.match(/srchPsltEpsd=(\d+)/)||[])[1];
      const r=pension.find(x=>x.ep===ep);
      if(!r||!r.cnt) return json({data:{result:[]}});
      return json({data:{result:Object.keys(r.cnt).map(k=>({wnRnk:+k,
        wnTotalCnt:r.cnt[k], wnInternetCnt:(r.net||{})[k]||0, wnStoreCnt:0}))}});
    }
    if(u.includes('selectPstLt645InfoNew')){
      const c=+(u.match(/srchLtEpsd=(\d+)/)||[])[1];
      let l=lottoApiWindow(lotto.rows,c);   // 실 API 처럼 하한(1회)에서 창을 위로 민다 (data-guard.mjs)
      if(!l.length) l=lotto.rows.slice(-10);
      return json({data:{list:l.slice().sort((a,b)=>b.ltEpsd-a.ltEpsd)}});
    }
    return json({data:{}});
  });
  await ctx.route('**fonts.googleapis.com/**', r=>r.abort());
  await ctx.route('**fonts.gstatic.com/**', r=>r.abort());
}

/* ── 3. 페이지에서 값 꺼내기 ─────────────────────────────────── */
async function readPension(browser, base, pension, lotto){
  // D2 D6 / PLAN: 두 스크립트 모두 서비스워커를 막는다(생성 실행에 캐시가 끼어들지 않게).
  const ctx=await browser.newContext({serviceWorkers:'block'}); await mockRoutes(ctx,pension,lotto);
  const p=await ctx.newPage();
  await p.goto(base+'/pension.html',{waitUntil:'load'});
  await p.waitForFunction(()=>typeof DB!=='undefined'&&DB.rounds&&DB.rounds.length>50,{timeout:90000});
  await p.waitForTimeout(1500);
  const r=await p.evaluate(()=>{
    const S=predSettings(), nx=nextDraw(), rows=R();
    const last=rows[rows.length-1];
    const start=Math.min(100,Math.floor(rows.length*0.3));
    const bt=backtest(S.model,S.K,S.J,start);

    const hasWeekly = typeof pensionWeekly==='function';
    const hasPortfolio = typeof pensionPortfolio==='function';
    const modeConst = (typeof PENSION_MODE!=='undefined') ? PENSION_MODE : 'spread';
    const seedNext = nx.ep*7919;

    // 이번 주 추천 — PLAN §1.1/§1.3: pensionWeekly() 가 있으면 그걸(=포트폴리오 규칙),
    // 없으면 예전 generate() top-10 (앞 5장=구매, 뒤 5장=예비) 그대로.
    // [F1 픽스] pensionWeekly() 는 게이팅 회차 이전(§1.1)엔 legacy 모양 {picks, rule:'legacy'}
    // (buy/alts 없음)을 돌려줄 수 있다 — 이땐 picks 10개를 5+5 로 나눠 기존 모양을 채운다.
    const fillBuyAlts=w=>(w && !w.buy && Array.isArray(w.picks))
      ? Object.assign({}, w, {buy:w.picks.slice(0,5), alts:w.picks.slice(5,10)}) : w;
    let nextW;
    if(hasWeekly){
      try{ nextW = fillBuyAlts(pensionWeekly()); }catch(e){ nextW=null; }
    }
    if(!nextW){
      const picks10 = generate(S.model,S.K,S.J,10,seedNext);
      nextW = {mode:null, seed:seedNext, buy:picks10.slice(0,5), alts:picks10.slice(5,10),
        fallback:null, picks:picks10, dist:null, rule:'legacy'};
    }

    // 두 매수 구조(분산/세트) 미리보기 — D2 §2.2 토글용. 있으면 둘 다 계산해 embed.
    let planSpread=null, planSet=null;
    if(hasPortfolio){
      try{ planSpread = pensionPortfolio('spread', S, seedNext); }catch(e){}
      try{ planSet   = pensionPortfolio('set',   S, seedNext); }catch(e){}
    }

    const {pos,band}=currentScores(S.model,seedNext);
    const tops=pos.map(s=>topIdx(s,S.K).map(d=>({d,v:s[d]})));
    const bTop=topIdx(band,S.J).map(i=>({b:i+1,v:band[i]}));

    // 지난주 재현 — 마지막 회차를 빼고 같은 규칙으로 다시 뽑는다
    const keep=rows.slice();
    DB.rounds=rows.slice(0,-1);
    let prevW;
    if(hasWeekly){
      try{ prevW = fillBuyAlts(pensionWeekly()); }catch(e){ prevW=null; }
    }
    if(!prevW){
      const prevPicks10 = generate(S.model,S.K,S.J,10,last.ep*7919);
      prevW = {buy:prevPicks10.slice(0,5), alts:prevPicks10.slice(5,10), picks:prevPicks10};
    }
    const btPrev=backtest(S.model,S.K,S.J,Math.min(100,Math.floor(DB.rounds.length*0.3)));
    DB.rounds=keep;

    const gradeIt=c=>({...c, g:gradeOf(c.band,c.num,last)});
    const prevBuyGraded = (prevW.buy||[]).map(gradeIt);
    const prevAltsGraded = (prevW.alts||[]).map(gradeIt);
    const prevAllGraded = (prevW.picks||prevW.buy.concat(prevW.alts||[])).map(gradeIt);
    const prevMoreGraded = (Array.isArray(prevW.more)?prevW.more:[]).map(gradeIt);   // r20: 그 주에 11~20번이 있었으면 같이 채점

    const cnt=last.cnt||{};
    return {
      settings:S, last, next:{ep:nx.ep,date:nx.date},
      mode: nextW.mode || modeConst, rule: nextW.rule || 'portfolio',
      buy: nextW.buy, alts: nextW.alts||[], fallback: nextW.fallback||null,
      more: Array.isArray(nextW.more) ? nextW.more.map(c=>({band:c.band,num:c.num})) : [],   // r20(PLAN §4): 11~20번. 엔진이 안 주면 []
      moreInfo: nextW.moreInfo || null,
      planSpread, planSet,
      prevPicks: prevAllGraded, prevBuy: prevBuyGraded, prevAlts: prevAltsGraded, prevMore: prevMoreGraded,
      bt:{rate:bt.rateD,base:bt.baseD,ci:bt.ciD,p:bt.pD,n:bt.totD,from:bt.start,to:bt.end},
      btPrevRate: btPrev? btPrev.rateD : null,
      tops, bTop, rounds: rows.length,
      sold: cnt[7]!=null ? cnt[7]/9e-2 : null,
      w1: cnt[1], w2: cnt[2], wB: cnt[8],
      ranks: RANKS.map(x=>({name:x.name,p:x.p,amt:x.amt}))
    };
  });
  await ctx.close(); return r;
}
async function readLotto(browser, base, pension, lotto){
  const ctx=await browser.newContext({serviceWorkers:'block'}); await mockRoutes(ctx,pension,lotto);
  const p=await ctx.newPage();
  await p.goto(base+'/index.html',{waitUntil:'load'});
  await p.waitForFunction(()=>typeof DB!=='undefined'&&DB.latest>100
    &&DB.draws&&DB.draws[DB.latest],{timeout:120000});
  await p.waitForTimeout(2000);
  await assertPageDb(p, lotto, 'weekly-brief');   // 페이지 DB 1..latest 연속·최신 일치 단언 (data-guard.mjs)
  const r=await p.evaluate(()=>{
    /* [2026-09-03] index.html 이 캐시를 DB.rev 로 무효화하도록 바뀌었다.
       rows(0) 결과를 담는 ROWS_CACHE 가 새로 생겼는데 이 함수는 그걸 모른다 →
       DB 를 잘라도 낡은 배열이 그대로 나와 «지난주 추천»이 조용히 틀린다.
       페이지가 제공하는 bumpDB() 를 쓰는 것이 정답이고, 옛 index.html 과도 호환되게 fallback 을 둔다. */
    const reset=()=>{
      WEEKLY=null; WEEKLY_R=0; POPFIT=null; POPFIT_N=-1; WINSET=null; WINSET_N=-1;
      if(typeof WEEKLY_REV!=='undefined') WEEKLY_REV=-1;
      if(typeof bumpDB==='function') bumpDB();
      else if(typeof ROWS_CACHE!=='undefined') ROWS_CACHE=null;
    };
    reset();
    const L=DB.latest, last=DB.draws[L];
    const C456v=(typeof C456!=='undefined')?C456:8145060;
    const TICKETv=(typeof TICKET!=='undefined')?TICKET:1000;
    const P_LINEv=(typeof P_LINE!=='undefined')?P_LINE:194130/C456v;

    const W=weeklyPicks();                       // L+1 회차 대상
    const F=(typeof fitPop==='function')?fitPop():{};

    // 지난주 재현
    const savedRow=DB.draws[L];
    DB.draws[L]=undefined; DB.latest=L-1; reset();
    const prev=weeklyPicks();                    // L 회차 대상
    DB.draws[L]=savedRow; DB.latest=L; reset();

    const gradeLine=(c,d)=>{
      if(typeof rankOf==='function') return rankOf(c,d);
      const hit=c.filter(n=>d.n.includes(n)).length, bonus=c.includes(d.b);
      if(hit===6) return 1; if(hit===5&&bonus) return 2; if(hit===5) return 3;
      if(hit===4) return 4; if(hit===3) return 5; return 0;
    };
    const gradeOne=c=>{
      const hit=c.filter(n=>last.n.includes(n)).length;
      const bonus=c.includes(last.b);
      const g=gradeLine(c,last);
      return {c,hit,bonus,g};
    };
    const graded = prev.combos.map(gradeOne);
    const prevBuyGraded=graded.slice(0,5), prevSparesGraded=graded.slice(5,10);
    const prevMoreGraded=(Array.isArray(prev.more)?prev.more:[]).map(gradeOne);   // r20: 그 주에 11~20번이 있었으면 같이 채점

    // 이번 주 구매 5게임(1~5번) / 예비 5게임(6~10번)
    const buy5=W.combos.slice(0,5), spares5=W.combos.slice(5,10);

    // 정확 분포(coverExact) — PORTFOLIO 로직이 반영된 뒤에만(typeof 가드). D1 §2/§4.
    let cover=null;
    if(typeof coverExact==='function'){
      try{ cover=coverExact(buy5); }catch(e){}
    }
    const p0 = 1-Math.pow(1-P_LINEv,5);   // 아무렇게나 고른 5게임의 이론적 P(any) — 페이지 상수만 사용, 로직 재구현 아님

    // [F1] 무작위 5게임의 P(4등 이상) 기준선. p4plus=(1+6+228+11115)/C456 의 1-(1-p4plus)^5 는
    // 독립 가정의 닫힌 식(근사) — coverExact 가 있으면 실제로 회차 시드의 독립 구성 무작위 5줄을
    // 뽑아 정확 계산한다(페이지 자체 RNG/pickWeighted/coverExact 재사용, 로직 재구현 아님).
    const WAYSv=(typeof WAYS!=='undefined')?WAYS:{1:1,2:6,3:228,4:11115};
    const p4plus=(WAYSv[1]+WAYSv[2]+WAYSv[3]+WAYSv[4])/C456v;
    const p4plusApprox=1-Math.pow(1-p4plus,5);
    let randomCover=null;
    if(typeof coverExact==='function' && typeof mulberry32==='function'
       && typeof pickWeighted==='function' && typeof weightsFor==='function'){
      try{
        const prevRNG=RNG;
        const rndLines=[];
        for(let i=0;i<5;i++){
          RNG=mulberry32((W.round*97+i+1)>>>0);
          rndLines.push(pickWeighted(weightsFor(),new Set(),6).sort((a,b)=>a-b));
        }
        RNG=prevRNG;
        randomCover=coverExact(rndLines);
      }catch(e){ randomCover=null; }
    }
    const randomP4 = randomCover ? randomCover.pAny4 : p4plusApprox;

    // 라인당 EV(₩) — zOf/lineEV/lottoEVctx 가 모두 있을 때만(그 전엔 —).
    let evBuy=null, evCalib=null;
    if(typeof lineEV==='function' && typeof lottoEVctx==='function' && typeof zOf==='function'){
      try{
        const ctxEV=lottoEVctx();
        evCalib = !!ctxEV.calib;
        const prevN = last ? last.n : null;
        const evs = buy5.map(c=>{
          const z=zOf(c);
          const carry=(typeof carryOf==='function' && prevN) ? carryOf(c,prevN) : 0;
          return lineEV(z,carry,ctxEV);
        });
        if(evs.every(x=>x!=null && !isNaN(x))) evBuy = evs.reduce((a,b)=>a+b,0);
      }catch(e){}
    }

    // 전주 반영 §2.5.1 — λ(무작위 기대 1등 인원), 1인 수령액과 최근 52회 중앙값
    const lambda = (last && last.s!=null) ? last.s/TICKETv/C456v : null;
    let med52=null;
    if(typeof rows==='function'){
      try{
        const a0=rows(52).map(x=>x.a&&x.a[0]).filter(x=>x!=null).sort((a,b)=>a-b);
        if(a0.length) med52=a0[Math.floor((a0.length-1)/2)];
      }catch(e){}
    }
    // 겹침 — 이번 주 추천(1~5번) 번호 전체와 직전 당첨번호 6개의 교집합 크기
    const buyUnion=new Set(buy5.flat());
    const overlapK = last ? last.n.filter(n=>buyUnion.has(n)).length : 0;

    return {
      latest:L, last:{r:last.r,ymd:last.ymd,n:last.n,b:last.b,w:last.w,a:last.a,s:last.s,t:last.t},
      target:W.round, picks:W.combos, buy:buy5, spares:spares5,
      rule: W.rule || (W.portfolio ? 'portfolio' : 'legacy'), degraded: W.portfolio ? !!W.portfolio.degraded : null,
      layout: W.layout || null, prevLayout: prev.layout || null,   // 갈래 배치(index.html LAYOUT_RULES) — 옛 index.html 이면 null
      moreWon: (Array.isArray(W.more) && typeof everWon==='function') ? W.more.filter(c=>everWon(c)).length : 0,   // 11~20번 중 역대 1등 조합인 줄 수(제목에 이유로만 쓴다, 계약 필드 아님)
      more: Array.isArray(W.more) ? W.more : [], moreLayout: W.moreLayout || null,   // r20(PLAN §3): 11~20번 10줄 + 20줄 구조 실측. 엔진이 안 주면 []·null
      prevMoreLayout: prev.moreLayout || null,
      prevPicks: graded, prevBuy:prevBuyGraded, prevSpares:prevSparesGraded, prevMore:prevMoreGraded, prevTarget:prev.round,
      agree: F&&F.agree!=null?F.agree:null,
      cover, p0, evBuy, evRandom: 5*500, evCalib,
      randomP4, randomP4Exact: !!randomCover,
      lambda, med52, overlapK,
      C456:C456v, TICKET:TICKETv
    };
  });
  await ctx.close(); return r;
}

/* ── 4. 브리핑 HTML ─────────────────────────────────────────── */
const fmt=n=>(n==null||isNaN(n))?'—':Math.round(n).toLocaleString('ko-KR');
const pctS=(x,d=2)=>(x==null||isNaN(x))?'—':(x*100).toFixed(d)+'%';
const eok=(n,d=1)=>(n==null||isNaN(n))?'—':(n/1e8).toFixed(d)+'억';
const mmdd=s=>s?`${s.slice(4,6)}.${s.slice(6,8)}`:'—';
const wdOf=ymd=>{ if(!ymd) return ''; const y=+ymd.slice(0,4),m=+ymd.slice(4,6),d=+ymd.slice(6,8);
  return WEEKDAY_KO[new Date(Date.UTC(y,m-1,d)).getUTCDay()]; };
const ballVar=n=>n<=10?'var(--b-yellow)':n<=20?'var(--b-blue)':n<=30?'var(--b-red)':n<=40?'var(--b-grey)':'var(--b-green)';
const ball=(n,hit)=>`<span class="ball" style="background:${ballVar(n)};${hit?'':'opacity:.28'}">${n}</span>`;
const digits=(num,hi)=>String(num).padStart(6,'0').split('')
  .map((c,i)=>`<span class="dg${hi&&hi.includes(i)?' hi':''}">${c}</span>`).join('');
const GRADE=['미당첨','1등','2등','3등','4등','5등','6등','7등','보너스'];
const esc=s=>String(s).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026'); // JSON-in-<script> 이스케이프(</script> 탈출 방지) 전용
const escAttr=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); // HTML 속성값 이스케이프
// 큰 금액(원)을 억 단위로 줄여 보여주되, 정확한 값은 title 속성에 남긴다 — [QA fixer] 전주 반영 1인 수령액·중앙값용.
const eokWon=n=>(n==null||isNaN(n))?'—':`<span title="${escAttr(fmt(n)+'원')}">${eok(n)}원</span>`;

/* {g} — 정직 문구의 효과 수치. index.html 의 valPayoutGain() 과 같은 방식으로 고른다:
   validation.json.lotto.per[lotto.current || 'portfolio'].payoutGain, 그 키가 없으면
   per.portfolio → per.minshare 순으로 물러난다(옛 validation.json 은 minshare 만 있을 수 있다).
   아무것도 없으면 고정 문구 "약 +7%". 이전 실행(=이미 커밋된 값)만 읽는다 —
   이 스크립트가 새로 계산하지 않는다(그건 validate.mjs 의 역할).
   [라운드3 fixer] key 가 minshare 로 물러난 경우(=현재 규칙 결과가 아직 없는 옛 파일)엔
   이 수치를 현재 규칙(포트폴리오 등) 효과라고 말하지 않는다 — «이전 규칙(분배 최소) 기준»으로 표시. */
function readHonestyG(){
  try{
    const vp=path.join(ROOT,'brief','validation.json');
    if(!fs.existsSync(vp)) return {g:null, label:'약 +7%'};
    const v=JSON.parse(fs.readFileSync(vp,'utf8'));
    const per=v&&v.lotto&&v.lotto.per;
    if(!per || typeof per!=='object') return {g:null, label:'약 +7%'};
    const want = (v.lotto && v.lotto.current) || 'portfolio';
    const key = per[want] ? want : (per.portfolio ? 'portfolio' : (per.minshare ? 'minshare' : null));
    if(!key) return {g:null, label:'약 +7%'};
    const pg = per[key] && per[key].payoutGain;
    if(pg==null || isNaN(pg)) return {g:null, label:'약 +7%'};
    const pct=(pg*100);
    const pctLabel=(pct>=0?'+':'')+pct.toFixed(1)+'%';
    if(key==='minshare') return {g:pct, label:'이전 규칙(분배 최소) 기준 '+pctLabel};
    return {g:pct, label:pctLabel};
  }catch(e){ return {g:null, label:'약 +7%'}; }
}

/* 모의 원장(brief/sim-lotto.json · brief/sim-pension.json, PLAN2 §1/§4 — Opus scripts/backfill.mjs 산출물,
   스키마는 maps/SIM-SCHEMA.md v1). CI 파이프라인에서 backfill 단계가 아직 없거나 실패해도(이 스크립트는
   backfill 보다 먼저 돈다 — PLAN2 §5) 브리핑 자체는 절대 죽으면 안 되므로 fs 읽기를 통째로 try/catch 한다. */
function readSimLedger(kind){
  try{
    const p=path.join(ROOT,'brief',`sim-${kind}.json`);
    if(!fs.existsSync(p)) return null;
    const o=JSON.parse(fs.readFileSync(p,'utf8'));
    if(!o || o.kind!==kind || !o.summary || !Array.isArray(o.rows)) return null;
    return o;
  }catch(e){ return null; }
}
// «내 돈» — 로또/연금 모의 원장 요약을 한 줄로(있는 쪽만).
function simMoneyLine(simLotto, simPension){
  const bits=[];
  if(simLotto && simLotto.summary){
    const s=simLotto.summary;
    bits.push(`로또 ${simLotto.from}회~ ${fmt(s.weeks)}주 · 회수율 ${pctS(s.roi,1)}`);
  }
  if(simPension && simPension.summary){
    const s=simPension.summary;
    bits.push(`연금 ${simPension.from}회~ ${fmt(s.weeks)}주 · 회수율 ${pctS(s.roi,1)}`);
  }
  return bits.length ? bits.join(' / ') : null;
}
// «전주 반영» — 방금 추첨된 이번 회차가 모의 원장의 notable(우연 일치) 목록에 draw 로 등장하면 한 줄.
// cls==='after' 만 쓴다(그 이전 회차를 알고 고른 'before' 는 증거가 아니라는 SIM-SCHEMA §3.1 의 정직성 규칙 그대로).
function simCarryoverLine(sim, kind, lastRound){
  try{
    if(!sim || !sim.summary || !sim.summary.cross || !Array.isArray(sim.summary.cross.notable)) return null;
    const hits=sim.summary.cross.notable.filter(x=>x && x.draw===lastRound && x.cls==='after');
    if(!hits.length) return null;
    const top=hits.slice(0,2).map(x=>{
      return kind==='lotto'
        ? `${x.boughtIn}회에 산 줄이 ${x.hit}개${x.bonus?'+보너스':''} 일치(${GRADE[x.rank]||x.rank+'등'} 상당)`
        : `${x.boughtIn}회에 산 ${x.line}이 ${GRADE[x.grade]||x.grade+'등'} 상당 일치`;
    }).join(', ');
    const rest = hits.length>2 ? ` 외 ${hits.length-2}건` : '';
    return `모의 원장: 이번 회차 당첨번호가 그 전에 산 줄과 우연히 겹쳤습니다 — ${top}${rest} (실제 당첨이 아니라 우연의 일치 → 기록)`;
  }catch(e){ return null; }
}

// pct(0=순위표 맨 위/1위, 1=맨 아래/꼴찌)를 "상위 X%"/"하위 X%"로 방향까지 맞춰 표기.
// rank.html sideText()/adaptivePct(), record.html sideText()(§13-2 에서 이미 같은 버그를 고친 자리)와 같은 로직 —
// keep in sync. pct<=0.5 면 상위권이라 그대로, pct>0.5 면 하위권이므로 (1-pct)를 "하위"에 붙인다.
function rankSideText(pct){
  if(pct==null||isNaN(pct)) return '—';
  const side = pct<=0.5 ? '상위' : '하위';
  return side+' '+pctS(side==='상위'?pct:1-pct,1);
}

/* 「전주 반영」 무한 순위 한 줄 — brief/rank-lotto.json · brief/rank-pension.json
   (Opus-A scripts/rank-track.mjs 산출물, PLAN3 §3) 의 마지막 행에서 지난 회차 당첨번호가
   무한 순위표의 몇 위였는지 한 줄로 뽑는다. 로또는 pop(분배 모델), 연금은 site(그 시점 사이트 설정 모델 별칭).
   우연 기준선 문구("추첨이 공정하면 평균 상위 50%")·site 모델 이름("사이트 설정 모델")은 rank-track.mjs 의 표준
   용어를 그대로 따른다(Sonnet-8 정직성·용어 리뷰, .lab/review-copy.md §1 반영 — 다른 파일도 같은 용어로 통일 중).
   파일이 아직 없거나(순위 파이프라인이 이 스크립트보다 늦게/독립적으로 돌 수 있다) 마지막 행 회차가
   이번 브리핑의 최신 회차와 안 맞으면(스테일) 조용히 건너뛴다 — validation.json/sim-*.json 과 같은
   fs try/catch 관례(readHonestyG/readSimLedger 참고), ROOT 기준(다른 brief/*.json 읽기와 동일). */
function readRankLine(kind, expectRound, modelKey, modelLabel){
  try{
    const p=path.join(ROOT,'brief',`rank-${kind}.json`);
    if(!fs.existsSync(p)) return null;
    const o=JSON.parse(fs.readFileSync(p,'utf8'));
    if(!o || o.kind!==kind || !Array.isArray(o.rows) || !o.rows.length) return null;
    const row=o.rows[o.rows.length-1];
    if(!row) return null;
    const rr = row.round!=null ? row.round : row.ep;
    if(rr!==expectRound) return null;
    const r=row.ranks && row.ranks[modelKey];
    if(!r || r.excluded || r.mid==null || r.pct==null) return null;
    return `지난 회차 당첨번호: ${modelLabel} 순위 ${fmt(r.mid)}위(${rankSideText(r.pct)}) · 추첨이 공정하면 평균 상위 50%`;
  }catch(e){ return null; }
}

function median(arr){
  if(!arr.length) return null;
  const s=arr.slice().sort((a,b)=>a-b);
  return s[Math.floor((s.length-1)/2)];
}

/* 카드 하나(로또 또는 연금)의 슬립/토글/액션을 담는 마크업 조각들을 만든다. */
function lottoBuyCard(L, meta, honesty){
  /* 줄 이름은 숫자(1~20번)다 — 1~5번 이번 주 구매 · 6~10번 · 11~20번(r20, PLAN §0-2) */
  const lineRow=(c,k)=>{
    const s=c.reduce((a,b)=>a+b,0), odd=c.filter(n=>n%2).length;
    return `<div class="slip-row"><span class="slip-k">${k}</span>
      <span class="balls">${c.map(n=>ball(n,true)).join('')}</span>
      <span class="slip-meta mono">합 ${s} · 홀${odd}:짝${6-odd}</span></div>`;
  };
  const rows5=L.buy.map((c,i)=>lineRow(c,i+1)).join('');
  const spareRows=L.spares.map((c,i)=>lineRow(c,i+6)).join('');
  const moreRows=(L.more||[]).map((c,i)=>lineRow(c,i+11)).join('');
  /* 6~10번 접이 제목 — 갈래(spread) 회차면 10줄 구조를 사실 그대로(못 지켰으면 실측값), 아니면 예전 «예비» 문구 */
  const spreadOn=!!(L.layout && L.layout.name==='spread');
  /* 쓴 번호 45개·최대 겹침 ≤1 인데 겹침 1인 쌍이 15개가 아니면 1~5번이 한 번호를 3번 이상 쓴 주다(쌍 수 = Σ C(사용 횟수, 2), 합계 60칸) — index.html spNote 와 같은 규칙 */
  const spNote=(x)=>(x.used===45 && x.maxOv<=1 && x.pairs!==15) ? ' · 한 번호를 3번 이상 씀(1~5번)' : '';
  const spareTitle=!spreadOn ? '6~10번 예비 — 1~5번 중 마음에 안 드는 줄 대신'
    : L.layout.degraded ? `6~10번 — 1~5번과 함께 10줄 · 쓴 번호 ${L.layout.used}개 · 최대 겹침 ${L.layout.maxOv}개${spNote(L.layout)} (이번 주는 일부 조건 미달)`
    : '6~10번 — 1~5번과 같이 10줄을 사면 45개 번호를 모두 나눠 씀 · 어느 두 줄도 번호 2개 이상 겹치지 않음';
  /* 11~20번 접이 제목 — 엔진이 20줄 구조 실측(moreLayout)을 주면 그대로, 못 지켰으면 실측값. 구조를 사실로만 적는다 */
  const moreOn=!!(L.more && L.more.length);
  const ML=L.moreLayout;
  const moreTitle=!moreOn ? ''
    : !ML ? '11~20번 — 1~10번과 함께 20줄'
    : ML.degraded ? `11~20번 — 1~10번과 함께 20줄 · 쓴 번호 ${ML.used}개 · 번호마다 ${ML.minUse}~${ML.maxUse}회 씀 · 최대 겹침 ${ML.maxOv}개${(L.layout&&L.layout.degraded)?' · 1~10번이 구조를 다 못 지킴':''}${L.moreWon>0?` · 11~20번에 역대 1등 조합 ${L.moreWon}줄`:''} (이번 주는 일부 조건 미달)`
    : '11~20번 — 1~10번과 같이 20줄을 사면 45개 번호를 모두 2~3번씩 씀 · 어느 두 줄도 번호 2개 이상 겹치지 않음';
  const drawYmd=meta.lottoDrawYmd;
  const copyText=[`로또 6/45 제${L.target}회 (${mmdd(drawYmd)} ${wdOf(drawYmd)})`,
    ...L.buy.map((c,i)=>`${i+1} ${c.map(n=>String(n).padStart(2,'0')).join(' ')}`)].join('\\n');

  let distHTML='';
  if(L.cover){
    distHTML=`<div class="dist-row">5게임 중 1개 이상 5등 이상 <b>${pctS(L.cover.pAny)}</b> · 아무렇게나 고른 5게임 ${pctS(L.p0)}</div>
      <div class="dist-row">4등 이상 <b>${pctS(L.cover.pAny4,3)}</b> · 무작위 5게임 ${pctS(L.randomP4,3)}</div>
      <div class="dist-row">기대 수령액은 번호와 무관</div>`;
  } else {
    distHTML=`<div class="dist-row">정확 분포는 이번 계산에 아직 반영되지 않았습니다(로또 로직 갱신 대기). 아무렇게나 고른 5게임 기준 이론값은 ${pctS(L.p0)}.</div>
      <div class="dist-row">4등 이상 무작위 5게임 ${pctS(L.randomP4,3)}</div>`;
  }

  return `
<section id="lotto" class="card buycard" data-kind="lotto" data-draw="${drawYmd}" data-draw-kind="lotto">
  <div class="card-head">
    <div><b>로또 6/45</b> · 제${L.target}회 · ${mmdd(drawYmd)}(${wdOf(drawYmd)}) 20:35 추첨</div>
    <span class="chip" data-countdown data-kind="lotto" data-drawymd="${drawYmd}">계산 중…</span>
  </div>
  <div class="slip-hd mono">1~5번 이번 주 구매 5게임 · 5,000원</div>
  <div class="slip">${rows5}</div>
  <div class="actions">
    <button class="btn" data-act="copy" data-kind="lotto" data-text="${escAttr(copyText)}">번호 복사</button>
    <button class="btn" data-act="share" data-kind="lotto" data-title="로또 6/45 제${L.target}회" data-text="${escAttr(copyText)}" hidden>공유</button>
    <button class="btn" data-act="buy" data-kind="lotto" data-round="${L.target}">샀어요</button>
    <a class="btn" href="./index.html#sheet">마크시트</a>
  </div>
  <details><summary>${spareTitle}</summary><div class="slip">${spareRows}</div></details>
  ${moreOn?`<details data-more><summary>${moreTitle}</summary><div class="slip">${moreRows}</div></details>`:''}
  <p class="honest">1등 확률은 1/8,145,060 그대로입니다. 바뀌는 건 당첨 시 나눠 갖는 인원이며,
    검증 보드 walk-forward 실측 효과는 <b>${honesty.label}</b>입니다 → <a href="./validate.html">검증</a>.
    ${L.degraded?'<span class="tag sig">주의 · 이번 주는 다양성 제약을 일부 완화했습니다</span>':''}</p>
  <details><summary>결과 분포</summary>${distHTML}</details>
</section>`;
}

function pensionBuyCard(P, meta){
  const drawYmd=meta.pensionDrawYmd;
  const hasPlans = !!(P.planSpread && P.planSet);
  const spreadBuy = (P.planSpread && P.planSpread.buy) || (P.mode==='spread'? P.buy : null);
  const setBuy = (P.planSet && P.planSet.buy) || (P.mode==='set'? P.buy : null);
  const spreadAlts = (P.planSpread && P.planSpread.alts) || (P.mode==='spread'? P.alts : []);
  const setAlts = (P.planSet && P.planSet.alts) || (P.mode==='set'? P.alts : []);

  const ticketRows=(list,hiLast,off=0)=>(list||[]).map((t,i)=>
    `<div class="slip-row"><span class="slip-k">${i+1+off}</span>
      <span class="tk"><span class="bnd">${t.band}</span><span class="bndlabel">조</span>
      ${digits(t.num, hiLast?[5]:null)}</span></div>`).join('');

  // [F1] 분산/세트/무작위 5장을 나란히 — D2 §2.2 + 새 계약: 새 확률 수치는 항상 무작위 기준선과 나란히.
  // 무작위 EV·pAny 는 RANKS 자체에서 나오는 상수(1−(1−ΣRANKS.p)^5, EV 3,750원 불변)이므로 hasPlans 와 무관하게 항상 계산된다.
  const sumP = (P.ranks||[]).reduce((a,r)=>a+(r&&r.p||0),0);
  const randomPAny = sumP ? 1-Math.pow(1-sumP,5) : null;
  const spreadDist = P.planSpread && P.planSpread.dist, setDist = P.planSet && P.planSet.dist;
  const cell=(v,f)=>v==null?'—':f(v);
  const distCompareHTML = `<table class="dist-table cmp">
    <thead><tr><th></th><th class="num">분산</th><th class="num">세트</th><th class="num">무작위 5장</th></tr></thead>
    <tbody>
      <tr><td>1장 이상 당첨</td><td class="num">${cell(spreadDist&&spreadDist.pAny,x=>pctS(x,2))}</td><td class="num">${cell(setDist&&setDist.pAny,x=>pctS(x,2))}</td><td class="num">${cell(randomPAny,x=>pctS(x,2))}</td></tr>
      <tr><td>기대값</td><td class="num">${cell(spreadDist&&spreadDist.EV,x=>fmt(x)+'원')}</td><td class="num">${cell(setDist&&setDist.EV,x=>fmt(x)+'원')}</td><td class="num">${randomPAny!=null?'3,750원':'—'}</td></tr>
      <tr><td>최대 당첨금</td><td class="num">${cell(spreadDist&&spreadDist.max,eok)}</td><td class="num">${cell(setDist&&setDist.max,eok)}</td><td class="num">—</td></tr>
    </tbody></table>`;

  /* 11~20번 접이 제목 — 엔진이 구조 실측(moreInfo)을 주면 그대로, 못 지켰으면 실측값. 구조를 사실로만 적는다(r20, PLAN §4) */
  const moreOn=!!(P.more && P.more.length);
  const MI=P.moreInfo;
  const moreTitle=!moreOn ? ''
    : !MI ? '11~20번 — 1~10번과 함께 20장'
    : MI.degraded ? `11~20번 — 1~10번과 함께 20장 · 끝자리 ${MI.lastDigits}가지 · 끝 2자리 겹침 ${MI.sfx2}쌍 (이번 주는 일부 조건 미달)`
    : '11~20번 — 1~10번과 함께 20장 · 끝자리 0~9를 모두 씀 · 서로 다른 번호 15개의 끝 2자리가 모두 다름';
  const copyText=(mode,list)=>[`연금복권720+ 제${P.next.ep}회 (${mmdd(drawYmd)} ${wdOf(drawYmd)}) — ${mode==='set'?'세트':'분산'}`,
    ...(list||[]).map((t,i)=>`${i+1} ${t.band}조 ${t.num}`)].join('\\n');

  return `
<section id="pension" class="card buycard" data-kind="pension" data-draw="${drawYmd}" data-draw-kind="pension">
  <div class="card-head">
    <div><b>연금복권720+</b> · 제${P.next.ep}회 · ${mmdd(drawYmd)}(${wdOf(drawYmd)}) 19:05 추첨</div>
    <span class="chip" data-countdown data-kind="pension" data-drawymd="${drawYmd}">계산 중…</span>
  </div>
  ${hasPlans ? `<div class="seg" role="radiogroup" aria-label="구매 방식" data-pension-toggle>
    <button role="radio" aria-checked="${P.mode!=='set'}" data-mode="spread">분산 5장</button>
    <button role="radio" aria-checked="${P.mode==='set'}" data-mode="set">세트 1세트</button>
  </div>` : `<div class="slip-hd mono">${P.mode==='set'?'세트 1세트':'분산 5장'} · 5,000원</div>`}
  <div class="slip" data-pension-tickets
    data-spread='${JSON.stringify(spreadBuy||[])}' data-set='${JSON.stringify(setBuy||[])}'>
    ${ticketRows(P.mode==='set'?setBuy:spreadBuy, P.mode!=='set')}
  </div>
  <div class="actions">
    <button class="btn" data-act="copy" data-kind="pension" data-copy-spread="${escAttr(copyText('spread',spreadBuy))}" data-copy-set="${escAttr(copyText('set',setBuy))}">번호 복사</button>
    <button class="btn" data-act="share" data-kind="pension" data-title="연금복권720+ 제${P.next.ep}회" hidden>공유</button>
    <button class="btn" data-act="buy" data-kind="pension" data-round="${P.next.ep}">샀어요</button>
    <a class="btn" href="./pension.html">연금 상세</a>
  </div>
  <details><summary>품절 시 대체 6~10번</summary>
    <div class="slip" data-pension-alts data-spread='${JSON.stringify(spreadAlts||[])}' data-set='${JSON.stringify(setAlts||[])}'>
      ${ticketRows(P.mode==='set'?setAlts:spreadAlts, P.mode!=='set', 5)}
    </div>
    <p class="note">실시간 재고 조회는 불가 — 매진이면 대체 번호로.</p>
  </details>
  ${moreOn?`<details data-more><summary>${moreTitle}</summary>
    <div class="slip">${ticketRows(P.more, true, 10)}</div>
  </details>`:''}
  ${distCompareHTML}
  <p class="note">번호 선택은 확률도 당첨금도 바꾸지 못합니다. 5장의 결과가 어떻게 흩어지는지만 고릅니다.</p>
</section>`;
}

function lastWeekLotto(L){
  const buyRows=L.prevBuy.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+1}</td>
    <td><span class="balls">${x.c.map(n=>ball(n, L.last.n.includes(n)||n===L.last.b)).join('')}</span></td>
    <td class="num">${x.hit}개${(x.bonus&&x.hit===5)?'+보너스':''} ${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  const spareRows=L.prevSpares.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+6}</td>
    <td><span class="balls">${x.c.map(n=>ball(n, L.last.n.includes(n)||n===L.last.b)).join('')}</span></td>
    <td class="num">${x.hit}개${(x.bonus&&x.hit===5)?'+보너스':''} ${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  /* 그 주에 11~20번이 있었으면(1254회부터) 같이 채점해 보인다 — 없던 주는 아무것도 보이지 않는다 */
  const prevMore=L.prevMore||[];
  const moreRows=prevMore.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+11}</td>
    <td><span class="balls">${x.c.map(n=>ball(n, L.last.n.includes(n)||n===L.last.b)).join('')}</span></td>
    <td class="num">${x.hit}개${(x.bonus&&x.hit===5)?'+보너스':''} ${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  const hitBuy=L.prevBuy.filter(x=>x.g>0);
  const prevSp=!!(L.prevLayout && L.prevLayout.name==='spread');   // 그 주가 갈래 회차면 6~10번은 «예비» 가 아니라 10줄의 나머지
  return `
<div class="card flat">
  <h3>로또 · ${L.last.r}회</h3>
  <div class="balls" style="padding-bottom:8px">${L.last.n.map(n=>ball(n,true)).join('')}
    <span style="color:var(--ink-40);padding:0 4px">+</span>${ball(L.last.b,true)}</div>
  <p class="note" style="padding:0 0 8px">산 5장 중 <b>${hitBuy.length}</b> · ${prevSp?'6~10번':'예비'} <b>${L.prevSpares.filter(x=>x.g>0).length}</b>${prevMore.length?` · 11~20번 <b>${prevMore.filter(x=>x.g>0).length}</b>`:''}
    ${hitBuy.length?'· '+hitBuy.map(x=>GRADE[x.g]).join(', '):''}</p>
  <div class="scroll"><table><tr><th>순위</th><th>번호</th><th class="num">결과</th></tr>${buyRows}</table></div>
  <details><summary>${prevSp?'같이 샀다면(6~10번)':'예비였다면(6~10번)'}</summary><div class="scroll"><table>${spareRows}</table></div></details>
  ${prevMore.length?`<details><summary>같이 샀다면(11~20번)</summary><div class="scroll"><table>${moreRows}</table></div></details>`:''}
</div>`;
}
function lastWeekPension(P){
  const buyRows=P.prevBuy.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+1}</td>
    <td><span class="tk"><span class="bnd" style="font-size:15px">${x.band}</span><span class="bndlabel">조</span>
    ${digits(x.num, x.g>=3&&x.g<=7?Array.from({length:8-x.g},(_,k)=>5-k):(x.g&&x.g!==0?[0,1,2,3,4,5]:null))}</span></td>
    <td class="num">${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  const altRows=P.prevAlts.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+6}</td>
    <td><span class="tk"><span class="bnd" style="font-size:15px">${x.band}</span><span class="bndlabel">조</span>
    ${digits(x.num, x.g>=3&&x.g<=7?Array.from({length:8-x.g},(_,k)=>5-k):(x.g&&x.g!==0?[0,1,2,3,4,5]:null))}</span></td>
    <td class="num">${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  /* 그 주에 11~20번이 있었으면(345회부터) 같이 채점해 보인다 — 없던 주는 아무것도 보이지 않는다 */
  const prevMore=P.prevMore||[];
  const moreRows=prevMore.map((x,i)=>`<tr class="${x.g?'win':''}"><td class="rk">${i+11}</td>
    <td><span class="tk"><span class="bnd" style="font-size:15px">${x.band}</span><span class="bndlabel">조</span>
    ${digits(x.num, x.g>=3&&x.g<=7?Array.from({length:8-x.g},(_,k)=>5-k):(x.g&&x.g!==0?[0,1,2,3,4,5]:null))}</span></td>
    <td class="num">${x.g?`<span class="tag sig">${GRADE[x.g]}</span>`:'<span class="tag noi">미당첨</span>'}</td></tr>`).join('');
  const hitBuy=P.prevBuy.filter(x=>x.g>0);
  return `
<div class="card flat">
  <h3>연금 · ${P.last.ep}회</h3>
  <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;padding-bottom:8px">
    <span class="tk"><span class="bnd">${P.last.band}</span><span class="bndlabel">조</span>${digits(P.last.num)}</span>
    <span style="font-size:12px;color:var(--ink-60)">보너스 ${digits(P.last.bonus)}</span>
  </div>
  <p class="note" style="padding:0 0 8px">산 5장 중 <b>${hitBuy.length}</b> · 6~10번 <b>${P.prevAlts.filter(x=>x.g>0).length}</b>${prevMore.length?` · 11~20번 <b>${prevMore.filter(x=>x.g>0).length}</b>`:''}
    ${hitBuy.length?'· '+hitBuy.map(x=>GRADE[x.g]).join(', '):''}</p>
  <div class="scroll"><table><tr><th>순위</th><th>조 · 번호</th><th class="num">결과</th></tr>${buyRows}</table></div>
  <details><summary>예비였다면(6~10번)</summary><div class="scroll"><table>${altRows}</table></div></details>
  ${prevMore.length?`<details><summary>같이 샀다면(11~20번)</summary><div class="scroll"><table>${moreRows}</table></div></details>`:''}
</div>`;
}

function carryoverSection(L,P,simLotto,simPension){
  const w1flag = P.w1===0 ? ' <b>(1등 미판매 — 그 조합을 아무도 사지 않았습니다)</b>' : '';
  const simLottoLine = simCarryoverLine(simLotto,'lotto',L.last.r);
  const simPensionLine = simCarryoverLine(simPension,'pension',P.last.ep);
  const rankLottoLine = readRankLine('lotto', L.last.r, 'pop', '분배 모델');
  const rankPensionLine = readRankLine('pension', P.last.ep, 'site', '사이트 설정 모델');
  return `
<section>
  <h2>전주 반영</h2>
  <div class="card flat">
    <h3>로또 · ${L.last.r}회</h3>
    <p class="note">1등 ${fmt(L.last.w[0])}명 — 무작위로 샀다면 기대 <b>${L.lambda!=null?L.lambda.toFixed(2):'—'}명</b><br>
      1인 ${eokWon(L.last.a[0])} (최근 52회 중앙값 ${eokWon(L.med52)})</p>
    <p class="note">이번 주 추천과 직전 당첨번호의 겹침 <b>${L.overlapK}개</b><br>
      직전 번호를 따르거나 피하는 규칙은 확률을 바꾸지 않습니다.</p>
    ${simLottoLine?`<p class="note">${simLottoLine}</p>`:''}
    ${rankLottoLine?`<p class="note">${rankLottoLine} → <a href="./rank.html#lotto" style="color:inherit">순위</a></p>`:''}
  </div>
  <div class="card flat">
    <h3>연금 · ${P.last.ep}회</h3>
    <p class="note">1등 ${P.w1!=null?P.w1+'매':'—'} · 2등 ${P.w2!=null?P.w2+'매':'—'} · 보너스 ${P.wB!=null?P.wB+'매':'—'}${w1flag}<br>
      추정 판매 ${P.sold?pctS(P.sold/1e7,0):'—'}</p>
    ${simPensionLine?`<p class="note">${simPensionLine}</p>`:''}
    ${rankPensionLine?`<p class="note">${rankPensionLine} → <a href="./rank.html#pension" style="color:inherit">순위</a></p>`:''}
  </div>
</section>`;
}

function staleBannerPlaceholder(){
  return `<div class="stale" data-stale hidden></div>`;
}

/* [F1] 375px 요약 스트립 — H1 바로 아래, 카드까지 가지 않아도 회차·마감·5줄 요약이 한눈에 보이게.
   #lotto/#pension 앵커로 아래 매수 카드까지 바로 스크롤한다. */
function summaryStrip(L,P,meta){
  const lFirst = L.buy && L.buy[0];
  const lottoLine = lFirst ? ('1번 '+lFirst.map(n=>String(n).padStart(2,'0')).join(' ')) : '—';
  const lottoN = (L.picks||[]).length + (L.more||[]).length;                       // 1~N번 (엔진이 11~20번을 주면 20)
  const pensionN = (P.buy||[]).length + (P.alts||[]).length + (P.more||[]).length;
  const pFirst = P.buy && P.buy[0];
  const pensionLine = pFirst ? ('1번 '+pFirst.band+'조 '+pFirst.num) : '—';
  return `
<div class="sumstrip">
  <a class="sumrow" href="#lotto">
    <span class="l1"><span class="sumhd">로또 ${L.target}회 · 토 20:35</span>
      <span class="sumchip" data-countdown data-kind="lotto" data-drawymd="${meta.lottoDrawYmd}">계산 중…</span></span>
    <span class="sumpicks mono">${lottoLine} <span class="sumrest">· 1~${lottoN}번</span></span>
  </a>
  <a class="sumrow" href="#pension">
    <span class="l1"><span class="sumhd">연금 ${P.next.ep}회 · 목 19:05</span>
      <span class="sumchip" data-countdown data-kind="pension" data-drawymd="${meta.pensionDrawYmd}">계산 중…</span></span>
    <span class="sumpicks mono">${pensionLine} <span class="sumrest" data-pension-n data-n-spread="· 1~${pensionN}번" data-n-set="· 1~10번">· 1~${pensionN}번</span></span>
  </a>
</div>`;
}

function buildHTML(P,L,meta,honesty,simLotto,simPension){
  const css=siteCSS(ROOT);
  const js=siteJS(ROOT);
  const gnavHTML=sharedGnav('brief','./');
  const lottoDrawYmd=meta.lottoDrawYmd, pensionDrawYmd=meta.pensionDrawYmd;

  const week={
    generated:meta.stamp, date:meta.date, weekday:meta.weekday,
    lotto:{round:L.target, drawDate:lottoDrawYmd, buy:L.buy, target:L.target},   // 브리핑 안에 심는 작은 blob(week.json 과 별개) — more 는 넣지 않는다
    pension:{round:P.next.ep, drawDate:pensionDrawYmd, mode:P.mode}
  };
  const weekJSON=esc(JSON.stringify(week));

  const extraCSS=`
*{box-sizing:border-box}
body{font-family:var(--f-body);font-size:15px;line-height:1.62;letter-spacing:-.01em}
.wrap{max-width:var(--maxw);margin:0 auto;padding:16px var(--gutter) 0}
.mono{font-family:var(--f-mono)}
header.top{border-bottom:1.5px solid var(--ink);padding-bottom:12px;margin-bottom:18px}
.eyebrow{font-family:var(--f-mono);font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-60);
 display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap}
.eyebrow .links{display:flex;gap:10px;align-items:center}
.eyebrow a{color:var(--ink-60)}
h1{font-size:clamp(22px,6.6vw,34px);line-height:1.14;font-weight:800;padding:10px 0 4px;letter-spacing:-.02em}
h1 .wonamt{white-space:nowrap}
h1 small{display:block;font-size:.4em;font-weight:600;color:var(--ink-60);letter-spacing:.02em;padding-top:6px}
h2{font-family:var(--f-mono);font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;
 padding:0 0 10px;display:flex;align-items:center;gap:10px;margin-top:28px}
h2::after{content:"";flex:1;height:1px;background:var(--ink-12)}
h3{font-size:14px;font-weight:700;padding:0 0 8px;color:var(--ink-60)}
.cards2{display:flex;flex-direction:column;gap:12px}
.card{background:var(--paper-2);border:1.5px solid var(--ink);padding:14px;margin-bottom:12px}
.card.flat{border-width:1px;border-color:var(--ink-12)}
.buycard{margin-bottom:0}
.card-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:10px}
.chip{font:700 11px/1 var(--f-mono);border:1px solid var(--ink-30);padding:5px 8px;white-space:nowrap;border-radius:2px}
.chip.sig{color:var(--sig);border-color:var(--sig)}
.slip-hd{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-60);padding-bottom:6px}
.slip{display:flex;flex-direction:column;gap:6px}
.slip-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.slip-k{font-weight:800;font-size:14px;min-width:22px;flex:none}
.slip-meta{font-size:11px;color:var(--ink-60);margin-left:auto}
.ball{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
 font-family:var(--f-mono);font-weight:700;font-size:12px;color:#16302B;flex:none}
.balls{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
.dg{width:23px;height:29px;border:1px solid var(--ink-40);display:inline-flex;align-items:center;justify-content:center;
 font-family:var(--f-mono);font-weight:700;font-size:13px;background:var(--paper);flex:none}
.dg.hi{background:var(--ink);color:var(--paper);border-color:var(--ink)}
.tk{display:inline-flex;gap:4px;align-items:center;flex-wrap:wrap}
.bnd{font-weight:800;font-size:17px;border:1.5px solid var(--ink);padding:1px 7px;line-height:1.25}
.bndlabel{font-size:10px;color:var(--ink-60)}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:12px}
.actions .btn[hidden]{display:none}
.actions>.btn:last-child:nth-child(odd){grid-column:1/-1}
.actions:has(>[hidden])>.btn:last-child{grid-column:1/-1}
.btn{min-height:44px;display:flex;align-items:center;justify-content:center;text-align:center;
 border:1.5px solid var(--ink);background:var(--paper);color:var(--ink);font:700 13px var(--f-body);
 text-decoration:none;cursor:pointer;padding:6px 8px}
.btn:active{background:var(--ink-12)}
.btn.on{background:var(--ink);color:var(--paper)}
details{margin-top:10px;border-top:1px solid var(--ink-12);padding-top:8px}
details summary{cursor:pointer;font-size:12.5px;color:var(--ink-60);font-weight:700}
.honest{font-size:12.5px;color:var(--ink-60);padding-top:10px;line-height:1.6}
.honest b{color:var(--ink)}
.dist-row{font-size:12.5px;color:var(--ink-60);padding:3px 0}
.dist-table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px}
.dist-table td{padding:5px 2px;border-bottom:1px solid var(--ink-12)}
.dist-table td.num{text-align:right;font-family:var(--f-mono)}
.seg{display:grid;grid-template-columns:1fr 1fr;border:1.5px solid var(--ink);margin-bottom:12px}
.seg button{min-height:40px;border:0;background:var(--paper);color:var(--ink-60);font:700 12.5px var(--f-body);cursor:pointer}
.seg button+button{border-left:1.5px solid var(--ink)}
.seg button[aria-checked="true"]{background:var(--ink);color:var(--paper)}
.note{font-size:12.5px;color:var(--ink-60);line-height:1.6}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:7px 5px;text-align:left;border-bottom:1px solid var(--ink-12);vertical-align:middle}
th{font-family:var(--f-mono);font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-60)}
td.num,th.num{text-align:right;font-family:var(--f-mono)}
tr.win td{background:var(--ink-06)}
.rk{font-weight:800;font-size:16px;width:24px;color:var(--ink-40)}
.scroll{overflow-x:auto}
.tag{font-family:var(--f-mono);font-size:10px;letter-spacing:.05em;padding:2px 6px;border:1px solid currentColor;white-space:nowrap}
.tag.sig{color:var(--sig)}.tag.noi{color:var(--ink-40)}.tag.ok{color:var(--ok)}
.verdict{border-left:3px solid var(--ink);padding:8px 0 8px 12px;margin:10px 0;font-size:13px;color:var(--ink-60);line-height:1.6}
.verdict b{color:var(--ink)}
.verdict.ok{border-color:var(--ok)}
.stale{background:var(--sig);color:#fff;font-size:12.5px;padding:10px 12px;margin-bottom:14px;line-height:1.5}
.mymoney{display:flex;flex-direction:column;gap:4px;font-size:13px}
.mymoney a{color:var(--ink)}
.sumstrip{display:flex;flex-direction:column;gap:6px;margin:0 0 14px}
.sumrow{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border:1px solid var(--ink-12);
 background:var(--paper-2);text-decoration:none;color:var(--ink);font-size:12px;line-height:1.3}
.sumrow .l1{display:flex;align-items:center;justify-content:space-between;gap:8px}
.sumhd{font-weight:700}
.sumchip{font:700 10px/1 var(--f-mono);border:1px solid var(--ink-30);padding:3px 6px;white-space:nowrap;flex:none}
.sumpicks{color:var(--ink-60);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sumrest{color:var(--ink-40)}
@media(min-width:640px){.sumstrip{flex-direction:row}.sumstrip>*{flex:1}}
.foot{font-size:12px;color:var(--ink-40);border-top:1px solid var(--ink-12);margin-top:24px;padding-top:14px;line-height:1.8}
.foot a{color:var(--ink-40)}
@media(min-width:640px){.cards2{flex-direction:row}.cards2>*{flex:1}}
@media print{.stale,.actions,details summary~*{}}
`;

  const cardLotto=lottoBuyCard(L,meta,honesty);
  const cardPension=pensionBuyCard(P,meta);

  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#16302B">
<title>이번 주 · 일확천금</title>
<meta name="description" content="이번 주 로또 6/45 · 연금복권720+ 5,000원+5,000원 추천과 지난주 결과">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="icon" href="./icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="./apple-touch-icon.png">
<script>try{var t=localStorage.getItem('lottolab.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>
<style>${css}
${extraCSS}</style></head><body>
${gnavHTML}
<div class="wrap">
<header class="top">
  <div class="eyebrow"><span>일확천금 · 이번 주</span>
    <span class="links"><button class="theme-btn" data-theme-btn type="button">테마</button><a href="./brief/index.html">지난 호</a></span></div>
  <h1>이번 주 <span class="wonamt">5,000원</span> + <span class="wonamt">5,000원</span><small>로또 ${L.target}회 · 연금 ${P.next.ep}회 · ${meta.stamp} KST (${meta.weekday})</small></h1>
</header>

${summaryStrip(L,P,meta)}
${staleBannerPlaceholder()}

<div class="cards2" data-cards>${cardLotto}${cardPension}</div>
<section class="card" id="tradeTip" hidden data-round="${L.target}" style="margin-top:12px"></section>

<h2>지난주 결과</h2>
<div class="cards2">${lastWeekLotto(L)}${lastWeekPension(P)}</div>

${carryoverSection(L,P,simLotto,simPension)}

<h2>내 돈</h2>
<div class="card flat mymoney" data-mymoney>
  <div>내 기록 · <span data-my-record>불러오는 중…</span></div>
  <div>추천 원장(추천대로 샀다면) · <span data-my-ledger>불러오는 중…</span></div>
  ${simMoneyLine(simLotto,simPension) ? `<div>모의 원장(1000회·100회부터 가정) · ${simMoneyLine(simLotto,simPension)}</div>` : ''}
  <div><a href="./record.html">기록 →</a></div>
</div>

<h2>기억할 것</h2>
<div class="verdict ok">
  <b>연금복권</b> — 당첨금이 고정액이라 당첨자가 여럿이어도 각자 정해진 금액을 그대로 받습니다.
  번호 선택은 «어떻게 흩어지는지»만 바꿉니다. 이 설정의 백테스트 적중률 ${pctS(P.bt.rate)} · 우연 기준선 ${pctS(P.bt.base,0)} (p=${P.bt.p.toFixed(3)}).
</div>
<div class="verdict">
  <b>로또</b> — 여기서는 «분배 인원»만 바꿀 수 있습니다. 1등 확률은 고정이고, 효과는 검증 보드 walk-forward 실측으로 <b>${honesty.label}</b>입니다 → <a href="./validate.html">검증</a>.
</div>

<div class="foot">
  동행복권 공식 API 자료로 자동 생성 · 생성 시각 ${meta.stamp} (KST)<br>
  연금복권 ${P.rounds}회 / 로또 ${L.latest}회 전수 반영. 번호는 예측이 아니라 규칙에 따른 선택입니다.<br>
  <a href="./remind.ics">캘린더에 알림 추가</a> · <a href="./brief/index.html">지난 호</a><br>
  ${FOOT}
</div>
</div>

<script type="application/json" id="week">${weekJSON}</script>
<script>${js}</script>
<script>
(function(){
"use strict";
try{
  var SITE = window.SITE || {};
  var weekEl = document.getElementById('week');
  var WEEK = {}; try{ WEEK = JSON.parse(weekEl.textContent||'{}'); }catch(e){}

  // 테마 버튼
  if(SITE.theme && SITE.theme.mount) SITE.theme.mount('[data-theme-btn]');

  // 카운트다운 칩 + 카드 순서(마감 임박 우선)
  var chips = Array.prototype.slice.call(document.querySelectorAll('[data-countdown]'));
  var deadlineMs = {};
  function toDash(ymd){ return ymd ? (ymd.slice(0,4)+'-'+ymd.slice(4,6)+'-'+ymd.slice(6,8)) : ymd; }
  function refreshCountdowns(){
    var now = Date.now();
    chips.forEach(function(el){
      var kind = el.getAttribute('data-kind'), ymd = el.getAttribute('data-drawymd');
      // site.js 의 SITE.countdown/parseYmd 는 'YYYY-MM-DD'(대시 포함)를 기대한다 —
      // data-drawymd 는 나머지 코드(week.json 등)와 맞추려고 'YYYYMMDD'로 두므로 여기서만 변환.
      var r = SITE.countdown ? SITE.countdown(el, {kind:kind, drawYmd:toDash(ymd), now:new Date(now)}) : null;
      if(r){
        var sec = SITE.SCHED ? SITE.SCHED[kind] : null;
        var d = ymd ? {y:+ymd.slice(0,4),mo:+ymd.slice(4,6),d:+ymd.slice(6,8)} : null;
        var ms = Infinity;
        if(d){
          function wallMs(h,mi){ return Date.UTC(d.y,d.mo-1,d.d,h,mi,0) - 9*3600*1000; }
          if(r.state==='before-close'||r.state==='before-stop'){
            ms = kind==='pension' ? wallMs(17,0)-now : wallMs(20,0)-now;
          } else if(r.state==='closing'){ ms = 0; }
          else { ms = Infinity; }
        }
        deadlineMs[kind]=ms;
      }
    });
    var cardWrap = document.querySelector('[data-cards]');
    if(cardWrap){
      var lottoMs = deadlineMs.lotto==null?Infinity:deadlineMs.lotto;
      var pensionMs = deadlineMs.pension==null?Infinity:deadlineMs.pension;
      var cards = Array.prototype.slice.call(cardWrap.children);
      cards.sort(function(a,b){
        var av = a.getAttribute('data-draw-kind')==='lotto'?lottoMs:pensionMs;
        var bv = b.getAttribute('data-draw-kind')==='lotto'?lottoMs:pensionMs;
        return av-bv;
      });
      cards.forEach(function(c,i){ c.style.order=i; });
    }
  }
  refreshCountdowns();
  setInterval(refreshCountdowns, 30000);

  // 마감 안내 배너 — 생성 시각 이후 추첨이 끝났는데도 이 페이지가 그대로면(자동 계산 실패 가능성)
  (function staleCheck(){
    var banner = document.querySelector('[data-stale]');
    if(!banner) return;
    var now = Date.now();
    function wallMs(ymd,h,mi){
      var y=+ymd.slice(0,4),mo=+ymd.slice(4,6),d=+ymd.slice(6,8);
      return Date.UTC(y,mo-1,d,h,mi,0) - 9*3600*1000;
    }
    var lotto = WEEK.lotto, pension = WEEK.pension;
    var staleMsg = null;
    if(lotto && lotto.drawDate && now > wallMs(lotto.drawDate,20,35) + 3*3600*1000){
      staleMsg = {kind:'로또', round:lotto.round};
    } else if(pension && pension.drawDate && now > wallMs(pension.drawDate,19,5) + 3*3600*1000){
      staleMsg = {kind:'연금', round:pension.round};
    }
    if(staleMsg){
      banner.hidden = false;
      banner.textContent = '이 페이지는 '+(WEEK.date||'')+' 계산본입니다. '+staleMsg.kind+' '+staleMsg.round+'회 추첨이 끝났지만 아직 갱신되지 않았어요 — 자동 계산이 실패했을 수 있습니다. 최신 계산은 로또/연금 탭에서 직접 할 수 있습니다.';
    }
  })();

  // 복사 / 공유
  document.querySelectorAll('[data-act="copy"]').forEach(function(btn){
    btn.addEventListener('click', function(){
      var text = btn.getAttribute('data-text');
      if(text==null && btn.getAttribute('data-kind')==='pension'){
        var toggle = document.querySelector('[data-pension-toggle]');
        var mode = toggle && toggle.querySelector('[aria-checked="true"]');
        var m = mode ? mode.getAttribute('data-mode') : 'spread';
        text = btn.getAttribute(m==='set'?'data-copy-set':'data-copy-spread');
      }
      if(text!=null && SITE.copy){ SITE.copy(text.replace(/\\\\n/g,'\\n')); btn.textContent='복사됨'; setTimeout(function(){btn.textContent='번호 복사';},1200); }
    });
  });
  document.querySelectorAll('[data-act="share"]').forEach(function(btn){
    if(!(typeof navigator!=='undefined' && navigator.share)) return;
    btn.hidden = false;
    btn.addEventListener('click', function(){
      var title = btn.getAttribute('data-title')||'';
      var text = btn.getAttribute('data-text')||'';
      if(SITE.share) SITE.share(title, text);
    });
  });

  // 이번엔 이거? 카드(§5.5) — CI 가 남긴 brief/trade-lotto.json 의 «다음 회차 제시»를 런타임에 채운다.
  // 파일 없음 · 낡음(window.next.t ≠ data-round) · 깨짐 · 아카이브 호(경로가 달라 404)는 전부 조용히 숨긴 채 둔다.
  (function tradeTip(){
    var box = document.getElementById('tradeTip');
    if(!box || typeof fetch!=='function') return;
    var round = +box.getAttribute('data-round');
    var NAME = {pat:'패턴', hot:'자주 나온 번호', cold:'오래 쉰 번호', rand:'무작위'};
    var ORDER = ['pat','hot','cold','rand'];
    function isNum(x){ return typeof x==='number' && isFinite(x); }
    function pad2(n){ return n<10 ? '0'+n : String(n); }
    function won(n){ return n.toLocaleString('ko-KR')+'원'; }
    function ballVar(n){ return n<=10?'var(--b-yellow)':n<=20?'var(--b-blue)':n<=30?'var(--b-red)':n<=40?'var(--b-grey)':'var(--b-green)'; }
    function ball(n){ return '<span class="ball" style="background:'+ballVar(n)+';">'+n+'</span>'; }
    // 무작위 20벌 같은 사후값의 가운데(§13-3): 오름차순(null=끝) 정렬 뒤 두 가운데 값. 가운데가 null 이면 없음.
    function middle(a){
      var s = a.slice().sort(function(x,y){ return (x==null?1e9:x)-(y==null?1e9:y); });
      var lo = s[Math.floor((s.length-1)/2)], hi = s[Math.floor(s.length/2)];
      if(lo==null || hi==null) return null;
      return lo===hi ? String(lo) : lo+'~'+hi;
    }
    function build(j){
      var N = j && j.window && j.window.next;
      if(!N || !isFinite(round) || +N.t!==round) return null;
      var picks = N.picks5;
      if(!Array.isArray(picks) || !picks.length) return null;
      for(var i=0;i<picks.length;i++){
        var p = picks[i];
        if(!p || !NAME[p.s] || !Array.isArray(p.c) || p.c.length!==6) return null;
        for(var k=0;k<6;k++) if(!isNum(p.c[k]) || p.c[k]<1 || p.c[k]>45) return null;
      }
      var cf = j.conf || {};
      var W = +cf.WINDOW || 50, W10 = +cf.WARM || 10, K0 = +cf.K0 || picks.length, prev = round-1;

      // 비중 — 일지 행(같은 회차)의 w, 없으면 점수에서 (sc+1)/Σ(sc+1) (표시 전용, §3.5)
      var w = null, rows = (j.journal && j.journal.rows) || [];
      for(var q=0;q<rows.length;q++) if(rows[q] && rows[q].r===round && Array.isArray(rows[q].w) && rows[q].w.length===4) w = rows[q].w;
      if(!w && Array.isArray(N.sc) && N.sc.length===4){
        var tot = 0; N.sc.forEach(function(x){ tot += x+1; });
        w = N.sc.map(function(x){ return (x+1)/tot*100; });
      }
      var cnt = {}, seen = {};
      picks.forEach(function(p){ cnt[p.s] = (cnt[p.s]||0)+1; });
      var slip = picks.map(function(p){
        seen[p.s] = (seen[p.s]||0)+1;
        var wi = w ? w[ORDER.indexOf(p.s)] : null;
        var meta = isNum(wi) ? '비중 '+wi.toFixed(1)+'%'+(cnt[p.s]>1 ? ' · '+cnt[p.s]+'장 중 '+seen[p.s]+'번째' : '') : '';
        return '<div class="slip-row"><span class="tag'+(p.s==='rand'?' noi':'')+'">'+NAME[p.s]+'</span>'+
          '<span class="balls">'+p.c.map(ball).join('')+'</span>'+(meta ? '<span class="slip-meta mono">'+meta+'</span>' : '')+'</div>';
      }).join('');

      // 힌트 7줄 — 각 줄: 제시 · 같은 규칙으로 지난 W회 냈다면 몇 번 · 기준선
      var v = N.hint && N.hint.v, st = (N.hint && N.hint.stat) || {}, bt = st.bt || {}, ba = st.base || {};
      var nb = Array.isArray(ba.numBand) && ba.numBand.length ? ba.numBand.slice().sort(function(a,b){ return a-b; }) : null;
      function same(key){ return isNum(bt[key]) ? ' · 같은 규칙으로 지난 '+W+'회 매번 냈다면 '+bt[key]+'번 맞음' : ''; }
      function numBase(){ return nb ? ' (무작위 번호 '+nb.length+'벌 '+nb[0]+'~'+nb[nb.length-1]+'번)' : ''; }
      function allBase(key){ var b = ba[key]; return Array.isArray(b) && isNum(b[0]) && isNum(b[1]) ? ' (전체 역사 '+b[0]+'/'+b[1]+')' : ''; }
      var hint = '';
      if(v){
        var hl = [];
        if(isNum(v.carry)) hl.push(['재출현 개수', '직전 '+prev+'회 번호 중 '+v.carry+'개가 다시 나오는 모양(최근 '+W+'회에서 가장 흔한 값)'+same('carry')+allBase('carry')]);
        if(isNum(v.rep)) hl.push(['재출현 번호', '직전 '+prev+'회 번호 중 최근 '+W10+'회 가장 많이 나온 '+v.rep+' → 이번엔 '+v.rep+'?'+same('rep')+numBase()]);
        if(isNum(v.gap)) hl.push(['오래 쉰 번호', v.gap+(isNum(st.gapOf) ? '('+st.gapOf+'회 연속 안 나옴)' : '')+same('gap')+numBase()]);
        if(isNum(v.heat)) hl.push(['자주 나온 번호', v.heat+(isNum(st.heatOf) ? '(최근 '+W10+'회 중 '+st.heatOf+'번)' : '')+same('heat')+numBase()]);
        if(Array.isArray(v.sum) && isNum(v.sum[0]) && isNum(v.sum[1])) hl.push(['합계', v.sum[0]+'~'+v.sum[1]+'(최근 '+W+'회 가운데 절반이 이 범위)'+same('sum')+allBase('sum')]);
        if(isNum(v.cons)) hl.push(['연속 번호', v.cons+'쌍(최근 '+W+'회에서 가장 흔한 값)'+same('cons')+allBase('cons')]);
        if(isNum(v.odd)) hl.push(['홀수 개수', v.odd+'개(최근 '+W+'회에서 가장 흔한 값)'+same('odd')+allBase('odd')]);
        if(hl.length) hint = '<details><summary>과거가 이랬으니 이번엔? — 근거 '+hl.length+'줄</summary>'+
          hl.map(function(x){ return '<div class="dist-row"><b>'+x[0]+'</b> — '+x[1]+'</div>'; }).join('')+
          '<div class="dist-row">‘맞음’은 지난 회차를 그 시점 자료만으로 다시 채점한 결과입니다. 무작위와 비슷하면 규칙이 한 일은 없는 것입니다.</div></details>';
      }

      // 돌아보면 — 최근 W회 K0장씩 / 미리 정한 장수 사다리 (모두 가정, 무작위 20벌과 나란히)
      var sK = j.summary && j.summary.K && j.summary.K[K0], bK = j.band && j.band.K, back = '';
      if(sK && sK.cnt){
        var n4 = 0; ['1','2','3','4'].forEach(function(g){ n4 += +sK.cnt[g] || 0; });
        var b0 = bK && bK[K0] && Array.isArray(bK[K0].n4) ? bK[K0].n4 : null;
        back += '<div class="dist-row">돌아보면 — 최근 '+W+'회 매 회차 '+K0+'장씩 샀다면 4등(5만원) 이상 '+n4+'번'+
          (b0 ? ' (무작위 '+K0+'장씩 '+b0.length+'벌 중 '+b0.filter(function(x){ return x>0; }).length+'벌은 1번 이상)' : '')+'</div>';
        var sy = sK.story;
        if(sy && (sy.tier==='K' || sy.tier==='ladder') && isNum(sy.k) && isNum(sy.t) && isNum(sy.week)){
          var f4 = bK && bK[sy.k] && Array.isArray(bK[sy.k].first4) ? bK[sy.k].first4 : null, md = f4 ? middle(f4) : null;
          back += '<div class="dist-row">'+(sy.tier==='K' ? '' : '미리 정한 장수를 늘려 ')+'회차당 '+sy.k+'장이면 '+sy.t+'회('+sy.week+'주째)에 첫 5만원'+
            (isNum(sy.spent) && isNum(sy.got) ? ' · 쓴 돈 '+won(sy.spent)+' · 받은 돈 '+won(sy.got) : '')+
            (f4 ? ' (무작위 '+sy.k+'장씩 '+f4.length+'벌: '+f4.filter(function(x){ return x!=null; }).length+'벌이 '+W+'회 안에 첫 5만원, 가운데 '+(md ? md+'회' : '없음')+')' : '')+'</div>';
        }
      }

      // 번호 복사 문구
      var d = String(N.date || ''), when = '';
      if(d.length===8 && !isNaN(+d)) when = ' ('+d.slice(4,6)+'.'+d.slice(6,8)+' '+'일월화수목금토'.charAt(new Date(Date.UTC(+d.slice(0,4), +d.slice(4,6)-1, +d.slice(6,8))).getUTCDay())+')';
      var text = ['로또 6/45 제'+round+'회'+when+' 매매 일지(재미용)'].concat(picks.map(function(p){
        return NAME[p.s]+' '+p.c.map(pad2).join(' ');
      })).join('\\n');

      return {text:text, html:
        '<div class="card-head"><div><b>매매 일지</b> · 제'+round+'회 제시</div><span class="chip">재미용</span></div>'+
        '<p class="note">종목 4개가 직전 회차까지의 당첨번호만 보고 낸 줄입니다. 지난 '+W10+'회 성적에 따라 '+picks.length+'장을 나눠 샀다고 가정합니다. 무작위는 아무 규칙 없는 대조 종목입니다.</p>'+
        '<div class="slip-hd mono">'+picks.length+'장 · '+won(picks.length*1000)+' (가정)</div><div class="slip">'+slip+'</div>'+
        '<div class="actions"><button class="btn" type="button" data-act="trade-copy">번호 복사</button>'+
        '<a class="btn" href="./record.html#trade">기록 › 매매 일지</a></div>'+
        hint+back+
        '<p class="honest">위 1~5번과 별개인 재미용 모의 매매입니다. 어느 줄이든 당첨 확률은 같고, 과거 모양이 다음 추첨을 바꾸지는 않습니다.</p>'};
    }
    fetch('./brief/trade-lotto.json').then(function(r){ if(!r.ok) throw new Error('http'); return r.json(); }).then(function(j){
      var out = build(j);
      if(!out) return;
      box.innerHTML = out.html;
      box.hidden = false;
      var btn = box.querySelector('[data-act="trade-copy"]');
      if(btn) btn.addEventListener('click', function(){
        if(SITE.copy){ SITE.copy(out.text); btn.textContent='복사됨'; setTimeout(function(){ btn.textContent='번호 복사'; },1200); }
      });
    }).catch(function(){ /* 조용히 숨김 유지 */ });
  })();

  // 샀어요 토글 — C2: isBought/unmark 도 item-aware(같은 items 를 markBought 와 동일하게 넘긴다)
  // [라운드3 fixer] 배치 꼬리표: 브리핑이 만든 행만 브리핑이 지운다. 로또는 'brief:lotto:<round>',
  // 연금은 현재 토글 모드까지 포함해 'brief:pension:<ep>:<mode>' — 분산/세트가 서로 다른 배치라서
  // 한쪽을 기록·취소해도 다른 쪽(또는 손으로 넣은 행)은 절대 건드리지 않는다.
  function pensionMode(){
    var toggle = document.querySelector('[data-pension-toggle]');
    var cur = toggle && toggle.querySelector('[aria-checked="true"]');
    return cur ? cur.getAttribute('data-mode') : ((WEEK.pension && WEEK.pension.mode) || 'spread');
  }
  function buyItemsFor(kind){
    if(kind==='lotto') return (WEEK.lotto && WEEK.lotto.buy) || [];
    var m = pensionMode();
    var tksEl = document.querySelector('[data-pension-tickets]');
    var items; try{ items = JSON.parse((tksEl && tksEl.getAttribute('data-'+m)) || '[]'); }catch(e){ items=[]; }
    return items;
  }
  function batchFor(kind, round){
    return kind==='lotto' ? ('brief:lotto:'+round) : ('brief:pension:'+round+':'+pensionMode());
  }
  function syncBuyBtn(btn){
    var kind = btn.getAttribute('data-kind'), round = +btn.getAttribute('data-round');
    var items = buyItemsFor(kind);
    var opts = {batch: batchFor(kind, round)};
    var bought = SITE.isBought ? SITE.isBought(kind, round, items, opts) : false;
    btn.textContent = bought ? '기록됨 · 취소' : '샀어요';
    btn.classList.toggle('on', bought);
  }
  document.querySelectorAll('[data-act="buy"]').forEach(function(btn){
    syncBuyBtn(btn);
    btn.addEventListener('click', function(){
      var kind = btn.getAttribute('data-kind'), round = +btn.getAttribute('data-round');
      var items = buyItemsFor(kind);
      var opts = {batch: batchFor(kind, round)};
      var bought = SITE.isBought ? SITE.isBought(kind, round, items, opts) : false;
      if(bought){
        if(!confirm('기록을 취소할까요?')) return;
        if(SITE.unmark) SITE.unmark(kind, round, items, opts);
        syncBuyBtn(btn);
        return;
      }
      if(SITE.markBought) SITE.markBought(kind, round, items, opts);
      syncBuyBtn(btn);
    });
  });
  function resyncBuyBtns(kind){
    document.querySelectorAll('[data-act="buy"][data-kind="'+kind+'"]').forEach(syncBuyBtn);
  }

  // 연금 분산/세트 토글 — 표시 전용(localStorage['pensionlab.buymode.v1'])
  (function pensionToggle(){
    var wrap = document.querySelector('[data-pension-toggle]');
    if(!wrap) return;
    var KEY='pensionlab.buymode.v1';
    function get(){ try{ var v=localStorage.getItem(KEY); return v==='set'?'set':(v==='spread'?'spread':null); }catch(e){ return null; } }
    function set(m){ try{ localStorage.setItem(KEY, m); }catch(e){} }
    function apply(mode){
      wrap.querySelectorAll('button').forEach(function(b){ b.setAttribute('aria-checked', String(b.getAttribute('data-mode')===mode)); });
      var tks = document.querySelector('[data-pension-tickets]');
      var alts = document.querySelector('[data-pension-alts]');
      [tks, alts].forEach(function(box){
        if(!box) return;
        var arr; try{ arr = JSON.parse(box.getAttribute('data-'+mode)||'[]'); }catch(e){ arr=[]; }
        var hiLast = mode!=='set';
        var off = box.hasAttribute('data-pension-alts') ? 5 : 0;   // 6~10번
        box.innerHTML = arr.map(function(t,i){
          var num = String(t.num).padStart(6,'0').split('').map(function(c,di){
            return '<span class="dg'+(hiLast&&di===5?' hi':'')+'">'+c+'</span>';
          }).join('');
          return '<div class="slip-row"><span class="slip-k">'+(i+1+off)+'</span>'+
            '<span class="tk"><span class="bnd">'+t.band+'</span><span class="bndlabel">조</span>'+num+'</span></div>';
        }).join('');
      });
      var nEl = document.querySelector('[data-pension-n]');   // 요약 띠: 세트 모드에서는 11~20번이 없으므로 1~10번
      if(nEl) nEl.textContent = nEl.getAttribute(mode==='set' ? 'data-n-set' : 'data-n-spread');
      // 11~20번은 분산(spread) 구조 기준이라 세트 모드에서는 숨긴다.
      var moreBox = document.querySelector('#pension details[data-more]');
      if(moreBox) moreBox.hidden = (mode==='set');
      // 분산/세트 비교표(§2.2)는 이제 두 구조를 나란히 보여주는 정적 표라 모드에 따라 다시 그리지 않는다.
      // 다만 «샀어요» 상태는 모드마다 items 가 다르므로(C2) 여기서 다시 맞춘다.
      resyncBuyBtns('pension');
    }
    var initial = get() || (WEEK.pension && WEEK.pension.mode) || 'spread';
    apply(initial);
    wrap.querySelectorAll('button').forEach(function(b){
      b.addEventListener('click', function(){ var m=b.getAttribute('data-mode'); set(m); apply(m); });
    });
  })();

  // 내 돈 peek
  (function myMoney(){
    var recEl = document.querySelector('[data-my-record]');
    var ledEl = document.querySelector('[data-my-ledger]');
    function storeGet(key){ try{ var v=localStorage.getItem(key); return v!=null?JSON.parse(v):[]; }catch(e){ return []; } }
    var lotto = storeGet('lottolab.my.v1'), pension = storeGet('pensionlab.my.v1');
    var weeks = {}; lotto.forEach(function(t){ weeks['l'+t.round]=1; }); pension.forEach(function(t){ weeks['p'+t.ep]=1; });
    var spend = lotto.length*1000 + pension.length*1000;
    if(recEl) recEl.textContent = Object.keys(weeks).length+'주 · 투입 '+spend.toLocaleString('ko-KR')+'원';
    if(ledEl){
      fetch('./brief/purchases.json').then(function(r){ return r.json(); }).then(function(j){
        var rounds=(j&&j.rounds)||[];
        var done=rounds.filter(function(r){ return r.status==='done'; });
        var sp=done.reduce(function(s,r){ return s+(r.spend||0); },0);
        var rt=done.reduce(function(s,r){ return s+(r.return||0); },0);
        ledEl.textContent = done.length+'건 · 투입 '+sp.toLocaleString('ko-KR')+'원 · 수령 '+rt.toLocaleString('ko-KR')+'원';
      }).catch(function(){ ledEl.textContent='—'; });
    }
  })();
}catch(e){}
})();
</script>
</body></html>`;
}

/* ── 5. main ────────────────────────────────────────────────── */
(async function main(){
  const t0=Date.now();
  console.error('[1/4] 데이터 수집…');
  const [pension, lotto] = await getData();
  console.error(`      연금 ${pension.length}회(최신 ${pension.at(-1).ep}) · 로또 ${lotto.rows.length}회(최신 ${lotto.latest})`);

  for(const f of ['pension.html','index.html']){
    if(!fs.existsSync(path.join(ROOT,f))) throw new Error(`${f} 를 ${ROOT} 에서 찾을 수 없습니다 (--root 확인)`);
  }
  for(const f of ['site.css','site.js']){
    if(!fs.existsSync(path.join(ROOT,f))) throw new Error(`${f} 를 ${ROOT} 에서 찾을 수 없습니다 (WP-C 산출물 확인)`);
  }
  console.error('[2/4] 도구 구동…');
  const {srv,port}=await serve(ROOT);
  const base='http://127.0.0.1:'+port;
  let P,L;
  try{
    await withBrowser(async b=>{
      P=await readPension(b,base,pension,lotto);
      console.error('      연금 OK · 다음 '+P.next.ep+'회 · 구매 '+P.buy.length+'장 · 규칙 '+P.rule);
      L=await readLotto(b,base,pension,lotto);
      console.error('      로또 OK · 다음 '+L.target+'회 · 구매 '+L.buy.length+'게임 · 규칙 '+L.rule);
    });
  } finally { srv.close(); }

  console.error('[3/4] 브리핑 작성…');
  const now=KST();
  const meta={
    date:kstStr(now), stamp:now.toISOString().slice(0,16).replace('T',' '),
    weekday:WEEKDAY_KO[now.getUTCDay()],
  };
  // 로또 추첨일(다음 토요일) / 연금 추첨일(다음 목요일) — 최신 회차 날짜에서 역산
  function nextDow(ymd, targetDow){
    const y=+ymd.slice(0,4), m=+ymd.slice(4,6), d=+ymd.slice(6,8);
    const dt=new Date(Date.UTC(y,m-1,d));
    let cur=dt.getUTCDay();
    let add=(targetDow-cur+7)%7; if(add===0) add=7;
    dt.setUTCDate(dt.getUTCDate()+add);
    return dt.toISOString().slice(0,10).replace(/-/g,'');
  }
  meta.lottoDrawYmd = nextDow(L.last.ymd, 6);     // 토요일
  meta.pensionDrawYmd = nextDow(P.last.date, 4);  // 목요일
  const honesty=readHonestyG();
  const simLotto=readSimLedger('lotto'), simPension=readSimLedger('pension');
  console.error('      모의 원장: 로또 '+(simLotto?'OK('+simLotto.summary.weeks+'주)':'없음(건너뜀)')
    +' · 연금 '+(simPension?'OK('+simPension.summary.weeks+'주)':'없음(건너뜀)'));
  const html=buildHTML(P,L,meta,honesty,simLotto,simPension);

  console.error('[4/4] 저장…');
  fs.mkdirSync(path.join(OUT,'brief'),{recursive:true});
  /* 예약 실행은 매번 빈 폴더에서 시작한다. 지난 호를 먼저 옮겨와야 목차가 끊기지 않는다. */
  const seed=arg('--seed-archive',null);
  if(seed && fs.existsSync(seed)){
    for(const f of fs.readdirSync(seed)){
      if(!/^\d{4}-\d{2}-\d{2}\.html$/.test(f)) continue;
      const dst=path.join(OUT,'brief',f);
      if(!fs.existsSync(dst)) fs.copyFileSync(path.join(seed,f),dst);
    }
  }
  const latestPath=path.join(OUT,'brief.html');
  const archPath=path.join(OUT,'brief',`${meta.date}.html`);
  fs.writeFileSync(latestPath,html);
  // 아카이브 사본은 brief/ 안에 놓이므로 루트 상대경로를 한 단계 올려준다.
  // (사이트 자산 · gnav · manifest 등 href="./..." 전부 동일 규칙으로 걸린다.)
  fs.writeFileSync(archPath, html.replace(/href="\.\/(?!\d{4}-)/g,'href="../'));

  // week.json — 브리핑에 embed 한 것과 같은 blob(추가 소비자를 위한 별도 파일)
  const weekBlob={
    generated:meta.stamp, date:meta.date, weekday:meta.weekday,
    lotto:{round:L.target, drawDate:meta.lottoDrawYmd, buy:L.buy, spares:L.spares, rule:L.rule,
      cover:L.cover, evBuy:L.evBuy, lambda:L.lambda, med52:L.med52, overlapK:L.overlapK,
      layout:L.layout,
      ...(L.more.length ? {more:L.more, moreLayout:L.moreLayout} : {})},          // r20(PLAN §5): 엔진이 11~20번을 줄 때만 쓴다
    pension:{round:P.next.ep, drawDate:meta.pensionDrawYmd, mode:P.mode, buy:P.buy, alts:P.alts,
      planSpread:P.planSpread, planSet:P.planSet,
      ...(P.more.length ? {more:P.more, moreInfo:P.moreInfo} : {})},
    honesty
  };
  fs.writeFileSync(path.join(OUT,'brief','week.json'), JSON.stringify(weekBlob,null,1));

  // pension-history.json — Node 에서 이미 받아온 연금 원본 rows 그대로(회차 오름차순).
  // pension.html 의 API 실패 폴백(D2 §3.B.7)이 이 파일을 읽는다.
  fs.writeFileSync(path.join(OUT,'brief','pension-history.json'), JSON.stringify(pension));

  // 아카이브 목차 — 각 항목에 회차 정보(§C.7): 각 아카이브의 #week 를 읽어 표시, 없으면 날짜만.
  const files=fs.readdirSync(path.join(OUT,'brief')).filter(f=>/^\d{4}-\d{2}-\d{2}\.html$/.test(f)).sort().reverse();
  const rowsHTML=files.map(f=>{
    let sub='';
    try{
      const body=fs.readFileSync(path.join(OUT,'brief',f),'utf8');
      const m=body.match(/<script type="application\/json" id="week">([\s\S]*?)<\/script>/);
      if(m){
        const w=JSON.parse(m[1]);
        if(w.lotto&&w.pension) sub=` · 로또 ${w.lotto.round}회 / 연금 ${w.pension.round}회`;
      }
    }catch(e){}
    return `<li><a href="./${f}">${f.replace('.html','')}</a>${sub}</li>`;
  }).join('');
  fs.writeFileSync(path.join(OUT,'brief','index.html'),
`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>지난 호 · 일확천금</title>
<script>try{var t=localStorage.getItem('lottolab.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>
<style>${siteCSS(ROOT)}
body{font-family:var(--f-body);line-height:1.7}
.wrap{max-width:640px;margin:0 auto;padding:24px var(--gutter) 0}
h1{font-size:22px;padding-bottom:6px}a{color:var(--ink)}
ul{list-style:none;padding:0}li{border-bottom:1px solid var(--ink-12);padding:11px 0;font-size:14px}
</style></head><body>
${sharedGnav('brief','../')}
<div class="wrap"><h1>지난 호</h1>
<p><a href="../brief.html">→ 최신 호</a></p>
<ul>${rowsHTML}</ul>
</div></body></html>`);

  const pHit=P.prevPicks.filter(x=>x.g>0), lHit=L.prevPicks.filter(x=>x.g>0);
  const rel=p=>path.relative(ROOT,p).split(path.sep).join('/');
  const summary={
    date:meta.date, seconds:Math.round((Date.now()-t0)/1000),
    files:[rel(latestPath),rel(archPath),rel(path.join(OUT,'brief','index.html'))],
    pension:{last:P.last.ep, next:P.next.ep, hits:pHit.length,   // hits·hitDetail 은 1~10번 기준 그대로(r20 이후에도). 11~20번이 있던 주에만 hitsMore·hitDetailMore 를 따로 더한다
      hitDetail:pHit.map(x=>`${x.band}조 ${x.num} → ${GRADE[x.g]}`),
      ...((P.prevMore||[]).length ? {hitsMore:P.prevMore.filter(x=>x.g>0).length, hitDetailMore:P.prevMore.filter(x=>x.g>0).map(x=>`${x.band}조 ${x.num} → ${GRADE[x.g]}`)} : {}),
      picks:P.buy.concat(P.alts).map(c=>`${c.band}조 ${c.num}`),   // 앞 5=구매(PENSION_MODE), 뒤 5=대체 (r20 이후에도 정확히 10개)
      ...(P.more.length ? {more:P.more.map(c=>`${c.band}조 ${c.num}`), moreInfo:P.moreInfo} : {}),   // 11~20번(PLAN §5) — 엔진이 안 주면 쓰지 않는다
      backtest:`${pctS(P.bt.rate)} (기준선 ${pctS(P.bt.base,0)}, p=${P.bt.p.toFixed(3)})`,
      mode:P.mode, rule:P.rule},
    lotto:{last:L.last.r, next:L.target, hits:lHit.length,   // hits·hitDetail 은 1~10번 기준 그대로(r20 이후에도). 11~20번이 있던 주에만 hitsMore·hitDetailMore 를 따로 더한다
      hitDetail:lHit.map(x=>`${x.c.join(',')} → ${GRADE[x.g]}`),
      ...((L.prevMore||[]).length ? {hitsMore:L.prevMore.filter(x=>x.g>0).length, hitDetailMore:L.prevMore.filter(x=>x.g>0).map(x=>`${x.c.join(',')} → ${GRADE[x.g]}`)} : {}),
      picks:L.picks.map(c=>c.join(',')),
      rule:L.rule, degraded:L.degraded,
      layout:L.layout,   // 갈래 배치 구조 실측
      ...(L.more.length ? {more:L.more.map(c=>c.join(',')), moreLayout:L.moreLayout} : {})}   // r20: 11~20번 10줄 + 20줄 구조 실측 — 엔진이 안 주면 쓰지 않는다. 구조 실측 {name,from,used,maxOv,pairs,degraded} — check-spread.mjs 가 읽는다(없으면 건너뜀)
  };
  fs.writeFileSync(path.join(OUT,'brief','latest-summary.json'),JSON.stringify(summary,null,2));
  console.log(JSON.stringify(summary,null,2));
  console.error(`완료 · ${summary.seconds}초 · ${latestPath}`);
})().catch(e=>{ console.error('실패:',e.stack||e.message); process.exit(1); });
