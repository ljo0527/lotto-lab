/* rounds-view.js — 기록 탭 맨 위: «회차별 추천 · 당첨번호» + «흐름 · 번호 추리기». (r20 개편 PLAN 7절)
   - 자료: brief/rec-log.json(추첨 전 기록, 있으면 우선) → 없는 회차는 brief/sim-lotto.json·sim-pension.json 의 1~5번(재현·가정).
           당첨번호는 lotto-history.json · brief/pension-history.json. brief/latest-summary.json 은 이번 주 줄(추리기 결과)에만.
   - 기준선은 «무작위 대조군의 실제 결과» 뿐이다(규칙 9). 이론값은 계산도 표시도 하지 않는다.
   - 대조군은 mulberry32 시드 고정(카드: 회차·벌 번호, 추리기: 회차·벌·k). Math.random·Date 를 계산에 쓰지 않는다.
   - 외부 접속 없음(동일 출처 JSON 만). 저장소 키 없음.
   - 이 파일이 없어도 record.html 의 다른 섹션은 그대로 그려진다(실패는 이 섹션 안에서만 삼킨다). */
(function(){
"use strict";

var NCTRL = 1000;           // 대조군 벌 수
var PAGE = 10;              // 회차 카드 첫 화면 개수 = 더 보기 한 번에 늘리는 개수
var BOARD_ROUNDS = 20;      // 흐름 보드 회차 수
var BACK_ROUNDS = 52;       // 추리기 돌아보기 회차 수
var KS = [6, 10, 15];
var RULES = [
  { id:'hot',  name:'최근 10회 자주 나온', desc:'직전 10회에 많이 나온 번호부터(많이 나온 순, 같으면 작은 번호).' },
  { id:'cold', name:'오래 안 나온',       desc:'마지막으로 나온 뒤 회차가 많이 지난 번호부터(같으면 작은 번호).' },
  { id:'near', name:'직전 회차 이웃',     desc:'직전 회차 번호 2점, 그 번호의 ±1 이웃 1점(같으면 최근 10회 출현이 많은 번호, 그다음 작은 번호).' },
  { id:'with', name:'직전 회차와 함께 나온', desc:'직전 회차 번호들과 같은 회차에 나온 횟수의 합(직전 100회 안, 직전 번호 자체는 제외, 같으면 작은 번호).' }
];

var LOTTO_NAME = {0:'미당첨',1:'1등',2:'2등',3:'3등',4:'4등',5:'5등'};
var PENSION_NAME = {0:'미당첨',1:'1등',2:'2등',3:'3등',4:'4등',5:'5등',6:'6등',7:'7등',8:'보너스'};

var S = {
  kind:'lotto', shown:PAGE, rule:0, k:10,
  LD:null, lLatest:0, PD:null, pLatest:0,
  log:null, simL:null, simP:null, summary:null,
  paintMs:null, paintAt:null, t0:0
};

/* ───────── 작은 도구 ───────── */
function $(id){ return document.getElementById(id); }
function nowMs(){ return (window.performance && performance.now) ? performance.now() : 0; }
function nf(n){ return Number(n).toLocaleString('ko-KR'); }
function mb(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; var t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
function sample(rnd, k){ // 1..45 중 서로 다른 k 개(부분 피셔–예이츠)
  var a=[], i, j, t;
  for(i=1;i<=45;i++) a.push(i);
  for(i=0;i<k;i++){ j=i+Math.floor(rnd()*(45-i)); t=a[i]; a[i]=a[j]; a[j]=t; }
  return a.slice(0,k);
}
function ballColor(n){ return n<=10?'var(--b-yellow)':n<=20?'var(--b-blue)':n<=30?'var(--b-red)':n<=40?'var(--b-grey)':'var(--b-green)'; }
function ball(n, cls){ return '<span class="ball'+(cls?' '+cls:'')+'" style="background:'+ballColor(n)+'">'+n+'</span>'; }
function ymd(s){ s=String(s||''); return s.length>=8 ? s.slice(0,4)+'.'+s.slice(4,6)+'.'+s.slice(6,8) : '—'; }
function getJSON(u, fresh){
  return fetch(u, fresh ? {cache:'no-store'} : undefined).then(function(r){ return r.ok ? r.json() : null; }).catch(function(){ return null; });
}
function parseLine(s){ // 서로 다른 정수 6개(1..45) 아니면 null
  if(typeof s!=='string') return null;
  var p=s.split(','), out=[], i, v, seen={};
  if(p.length!==6) return null;
  for(i=0;i<6;i++){
    if(!/^\s*\d{1,2}\s*$/.test(p[i])) return null;
    v=Number(p[i]); if(v<1 || v>45 || seen[v]) return null;
    seen[v]=1; out.push(v);
  }
  return out;
}
function parseTicket(s){ var m=(typeof s==='string') ? /^([1-5])조 (\d{6})$/.exec(s) : null; return m ? {band:Number(m[1]), num:m[2]} : null; }
function okCount(n){ return n===5 || n===10 || n===20; }
function okRound(r){ return Number.isInteger(r) && r>0; }
var dropped = {lotto:0, pension:0, hist:0};
function mapAll(arr, fn){ var out=[], i, v; for(i=0;i<arr.length;i++){ v=fn(arr[i]); if(v===null) return null; out.push(v); } return out; }
function okDraw(d){
  if(!d || !okRound(d.round) || !Array.isArray(d.numbers) || d.numbers.length!==6 || !Number.isInteger(d.bonus) || d.bonus<1 || d.bonus>45) return false;
  var seen={}, i, v;
  for(i=0;i<6;i++){ v=d.numbers[i]; if(!Number.isInteger(v) || v<1 || v>45 || seen[v]) return false; seen[v]=1; }
  return !seen[d.bonus];
}
function quant(sorted, p){ return sorted[Math.min(sorted.length-1, Math.floor(p*sorted.length))]; }

/* ───────── 채점(record.html·pension.html 의 채점기와 같은 규칙) ───────── */
function lottoHits(line, d){
  var m=0, i;
  for(i=0;i<line.length;i++) if(d.n.indexOf(line[i])>=0) m++;
  return m;
}
function lottoRank(line, d){
  var m=lottoHits(line,d);
  if(m===6) return 1;
  if(m===5) return line.indexOf(d.b)>=0 ? 2 : 3;
  if(m===4) return 4;
  if(m===3) return 5;
  return 0;
}
function pensionGrade(band, num, rd){
  var wn=rd.num, bn=rd.bonus, n;
  if(num===wn) return band===rd.band ? 1 : 2;
  if(num===bn) return 8;
  for(n=5;n>=1;n--) if(num.slice(6-n)===wn.slice(6-n)) return 8-n;
  return 0;
}
function suffixLen(num, win){ var L=0, i; for(i=5;i>=0;i--){ if(num.charAt(i)===win.charAt(i)) L++; else break; } return L; }

/* ───────── 대조군(카드) ───────── */
var ctrlCache = {};
function lottoCtrl(round, nLines, win){
  var key='L'+round+':'+nLines;
  if(ctrlCache[key]) return ctrlCache[key];
  var maxes=[], t, i, j, rnd, line, m, mx;
  for(t=0;t<NCTRL;t++){
    rnd=mb(round*1000+t); mx=0;
    for(i=0;i<nLines;i++){
      line=sample(rnd,6); m=0;
      for(j=0;j<6;j++) if(win.indexOf(line[j])>=0) m++;
      if(m>mx) mx=m;
    }
    maxes.push(mx);
  }
  maxes.sort(function(a,b){ return a-b; });
  return (ctrlCache[key]={ lo:quant(maxes,0.05), hi:quant(maxes,0.95), maxes:maxes });
}
function pensionCtrl(ep, tix, win){
  // 실제 장 목록의 구조(서로 다른 번호 u개, 끝자리별 번호 수)를 그대로 두고 끝자리 숫자만 0~9 순열로 바꾼다.
  var seen={}, cnt=[0,0,0,0,0,0,0,0,0,0], u=0, i;
  for(i=0;i<tix.length;i++){ var nm=tix[i].num; if(!seen[nm]){ seen[nm]=1; u++; cnt[Number(nm.charAt(5))]++; } }
  var key='P'+ep+':'+u+':'+cnt.join('');
  if(ctrlCache[key]) return ctrlCache[key];
  var lens=[], t, d, j, p, k, c, rnd, perm, digs, mx, L, nd;
  for(t=0;t<NCTRL;t++){
    rnd=mb(ep*1000+t); mx=0; perm=[0,1,2,3,4,5,6,7,8,9];
    for(p=9;p>0;p--){ k=Math.floor(rnd()*(p+1)); c=perm[p]; perm[p]=perm[k]; perm[k]=c; }
    for(d=0;d<10;d++){
      nd=String(perm[d]);
      for(j=0;j<cnt[d];j++){
        digs=''; for(i=0;i<5;i++) digs+=String(Math.floor(rnd()*10));
        L=suffixLen(digs+nd, win);
        if(L>mx) mx=L;
      }
    }
    lens.push(mx);
  }
  lens.sort(function(a,b){ return a-b; });
  return (ctrlCache[key]={ lo:quant(lens,0.05), hi:quant(lens,0.95), maxes:lens, u:u });
}
function atLeast(sorted, v){ var c=0, i; for(i=0;i<sorted.length;i++) if(sorted[i]>=v) c++; return c; }

/* ───────── 줄 모으기 ───────── */
function lottoEntries(){
  var map={}, i, r, row;
  var bad=0, ls;
  if(S.simL && Array.isArray(S.simL.rows)) S.simL.rows.forEach(function(x){
    ls = (x && okRound(x.round) && Array.isArray(x.picks) && okCount(x.picks.length)) ? mapAll(x.picks, parseLine) : null;
    if(ls) map[x.round]={ r:x.round, lines:ls, src:'sim' }; else bad++;
  });
  if(S.log && S.log.lotto && Array.isArray(S.log.lotto.rows)) S.log.lotto.rows.forEach(function(x){
    ls = (x && okRound(x.r) && Array.isArray(x.lines) && okCount(x.lines.length)) ? mapAll(x.lines, parseLine) : null;
    if(ls) map[x.r]={ r:x.r, lines:ls, src:x.late===true ? 'late' : (x.src==='git' ? 'git' : 'log') }; else bad++;
  });
  if(bad!==dropped.lotto){ dropped.lotto=bad; if(window.console) console.warn('rounds-view: 형식이 맞지 않아 건너뛴 로또 추천 행 '+bad+'개'); }
  return map;
}
function pensionEntries(){
  var map={};
  var bad=0, ts;
  if(S.simP && Array.isArray(S.simP.rows)) S.simP.rows.forEach(function(x){
    ts = (x && okRound(x.round) && Array.isArray(x.picks) && okCount(x.picks.length)) ? mapAll(x.picks, parseTicket) : null;
    if(ts) map[x.round]={ r:x.round, tix:ts, src:'sim' }; else bad++;
  });
  if(S.log && S.log.pension && Array.isArray(S.log.pension.rows)) S.log.pension.rows.forEach(function(x){
    ts = (x && okRound(x.r) && Array.isArray(x.tickets) && okCount(x.tickets.length)) ? mapAll(x.tickets, parseTicket) : null;
    if(ts) map[x.r]={ r:x.r, tix:ts, src:x.late===true ? 'late' : (x.src==='git' ? 'git' : 'log') }; else bad++;
  });
  if(bad!==dropped.pension){ dropped.pension=bad; if(window.console) console.warn('rounds-view: 형식이 맞지 않아 건너뛴 연금 추천 행 '+bad+'개'); }
  return map;
}
function srcTag(src){
  if(src==='log') return '<span class="tag ok">추첨 전 기록</span>';
  if(src==='git') return '<span class="tag ok" title="git 커밋 시각 기준">게시 기록</span>';
  if(src==='late') return '<span class="tag sig">늦은 기록</span>';
  return '<span class="tag noi">재현(가정)</span>';
}
function groupLabel(i, n, pending){
  if(n===5) return '';
  if(i===0) return pending ? '1~5번 이번 주 구매' : '1~5번 구매';
  if(i===5) return n>=10 ? '6~10번' : '';
  if(i===10 && n>10) return '11~'+n+'번';
  return '';
}

/* ───────── 로또 카드 ───────── */
function lottoLineRow(line, i, n, d){
  var hit = d ? d.n : null, h='';
  var lab=groupLabel(i,n,!d);
  if(lab) h+='<div class="rvgrp">'+lab+'</div>';
  var balls=line.map(function(x){
    if(!d) return ball(x);
    var inMain=d.n.indexOf(x)>=0;
    if(inMain) return ball(x,'hit');
    if(x===d.b) return ball(x,'bon');
    return ball(x,'off');
  }).join('');
  var tag;
  if(!d) tag='<span class="tag noi">추첨 대기</span>';
  else {
    var m=lottoHits(line,d), rk=lottoRank(line,d);
    tag='<span class="tag '+(rk?'sig':'noi')+'">'+m+'개'+(rk?' · '+LOTTO_NAME[rk]:'')+'</span>';
  }
  return h+'<div class="rvline"><span class="rvno">'+(i+1)+'</span><span class="balls">'+balls+'</span>'+tag+'</div>';
}
function lottoCard(e, open){
  var d=S.LD ? S.LD[e.r] : null, n=e.lines.length;
  var head='<div class="whead"><div><div class="wk">'+e.r+'회</div><div class="wksub">'+(d ? '추첨 '+ymd(d.date) : '추첨 대기')+' · '+n+'줄</div></div>'+srcTag(e.src)+'</div>';
  var win='', sum='';
  var used={}, U=0;
  e.lines.forEach(function(L){ L.forEach(function(x){ if(!used[x]){ used[x]=1; U++; } }); });
  var useP='<p class="rvsum">이 '+n+'줄이 쓴 번호 <b>'+U+'개</b>(45개 중)'+(d && U===45 ? ' · 1~45를 모두 써서 당첨번호 6개가 모두 어느 줄엔가 들어 있음' : '')+'</p>';
  if(d){
    win='<div class="rvwin"><span class="rvlab">당첨번호</span><span class="balls">'+d.n.map(function(x){ return ball(x); }).join('')+'<span class="rvplus">+</span>'+ball(d.b,'bon2')+'</span></div>';
    var K=0, M=0, seen={}, X=0, i, j, m;
    e.lines.forEach(function(L){
      m=lottoHits(L,d); if(m>0) K++; if(m>M) M=m;
      L.forEach(function(x){ seen[x]=1; });
    });
    for(j=0;j<6;j++) if(!seen[d.n[j]]) X++;
    var c=lottoCtrl(e.r, n, d.n);
    sum=useP+'<p class="rvsum">당첨번호 6개가 <b>'+n+'줄 중 '+K+'줄</b>에 들어 있음 · 한 줄 최대 <b>'+M+'개</b> · 추천에 없던 당첨번호 <b>'+X+'개</b></p>'+
      '<p class="rvctrl">같은 회차 무작위 '+n+'줄 '+nf(NCTRL)+'벌: 한 줄 최대 가운데 90% <b>'+c.lo+'~'+c.hi+'개</b> · '+nf(NCTRL)+'벌 중 '+nf(atLeast(c.maxes,M))+'벌이 같거나 더 많이 모음</p>';
  }
  if(!d) sum=useP;
  var rows=e.lines.map(function(L,i){ return lottoLineRow(L,i,n,d); }).join('');
  return '<div class="weekcard rvcard">'+head+win+sum+
    '<details class="rvlines"'+(open?' open':'')+'><summary>줄 보기 ('+n+'줄)</summary><div class="rvlist">'+rows+'</div></details></div>';
}

/* ───────── 연금 카드 ───────── */
function pensionRow(t, i, n, rd){
  var lab=groupLabel(i,n,!rd), h='';
  if(lab) h+='<div class="rvgrp">'+lab+'</div>';
  var L = rd ? suffixLen(t.num, rd.num) : 0;
  var digs=t.num.split('').map(function(c,j){ return '<span class="dg'+(rd && L>0 && j>=6-L ? ' hi' : '')+'">'+c+'</span>'; }).join('');
  var tag;
  if(!rd) tag='<span class="tag noi">추첨 대기</span>';
  else {
    var g=pensionGrade(t.band, t.num, rd);
    tag='<span class="tag '+(g?'sig':'noi')+'">끝 '+L+'자리'+(g ? ' · '+PENSION_NAME[g] : '')+'</span>';
  }
  return h+'<div class="rvline"><span class="rvno">'+(i+1)+'</span><span class="tk"><span class="bnd">'+t.band+'</span>'+digs+'</span>'+tag+'</div>';
}
function pensionCard(e, open){
  var rd=S.PD ? S.PD[e.r] : null, n=e.tix.length;
  var head='<div class="whead"><div><div class="wk">'+e.r+'회</div><div class="wksub">'+(rd ? '추첨 '+ymd(rd.date) : '추첨 대기')+' · '+n+'장</div></div>'+srcTag(e.src)+'</div>';
  var win='', sum='';
  if(rd){
    var wd=rd.num.split('').map(function(c){ return '<span class="dg hi">'+c+'</span>'; }).join('');
    win='<div class="rvwin"><span class="rvlab">당첨번호</span><span class="tk"><span class="bnd">'+rd.band+'</span>'+wd+'</span></div>'+
      '<div class="rvwin"><span class="rvlab">보너스</span><span class="tk">'+rd.bonus.split('').map(function(c){ return '<span class="dg">'+c+'</span>'; }).join('')+'</span></div>';
    var best=0;
    e.tix.forEach(function(t){ var L=suffixLen(t.num, rd.num); if(L>best) best=L; });
    var c=pensionCtrl(e.r, e.tix, rd.num);
    sum='<p class="rvsum">끝에서부터 가장 길게 맞힌 자리 수 <b>'+best+'자리</b></p>'+
      '<p class="rvctrl">같은 회차 무작위 '+n+'장 '+nf(NCTRL)+'벌(서로 다른 번호 '+c.u+'개 · 끝자리 구성은 실제와 같게): 가장 길게 맞힌 자리 수 가운데 90% <b>'+c.lo+'~'+c.hi+'자리</b> · '+nf(NCTRL)+'벌 중 '+nf(atLeast(c.maxes,best))+'벌이 같거나 더 길게 맞힘</p>';
  }
  var rows=e.tix.map(function(t,i){ return pensionRow(t,i,n,rd); }).join('');
  return '<div class="weekcard rvcard">'+head+win+sum+
    '<details class="rvlines"'+(open?' open':'')+'><summary>장 보기 ('+n+'장)</summary><div class="rvlist">'+rows+'</div></details></div>';
}

/* ───────── 섹션 1: 회차별 추천 · 당첨번호 ───────── */
function renderRounds(){
  var body=$('roundsBody'); if(!body) return;
  var isL=S.kind==='lotto';
  var map=isL ? lottoEntries() : pensionEntries();
  var keys=Object.keys(map).map(Number).sort(function(a,b){ return b-a; });
  var hist = isL ? S.LD : S.PD;
  var h='<div class="rvtabs" role="group" aria-label="복권 종류">'+
    '<button class="btn" type="button" data-kind="lotto" aria-pressed="'+(isL?'true':'false')+'">로또</button>'+
    '<button class="btn" type="button" data-kind="pension" aria-pressed="'+(isL?'false':'true')+'">연금복권</button></div>';
  if(isL) h+='<p class="note">당첨은 당첨번호 6개 중 <b>3개 이상이 한 줄에 모여야</b> 납니다.</p>';
  if(!(S.log && ((isL && S.log.lotto) || (!isL && S.log.pension)))){
    h+='<p class="note">추첨 전 기록은 자동 실행이 쌓기 시작하면 보입니다. 지금 보이는 줄은 그 회차 직전까지의 자료로 다시 만든 <b>재현(가정)</b>입니다.</p>';
  }
  if(!hist) h+='<p class="note">당첨번호 파일을 불러오지 못해 모든 회차를 «추첨 대기»로 표시합니다.</p>';
  if(!keys.length){
    h+='<div class="card flat"><p class="note" style="padding-bottom:0">보여 줄 추천 기록이 아직 없습니다.</p></div>';
    body.innerHTML=h; wire(); return;
  }
  var shown=Math.min(S.shown, keys.length);
  h+='<div class="weeklist">'+keys.slice(0,shown).map(function(r,i){ try{ return isL ? lottoCard(map[r], i===0) : pensionCard(map[r], i===0); }catch(e){ if(window.console) console.warn('rounds-view card', r, e); return ''; } }).join('')+'</div>';
  if(shown<keys.length) h+='<div class="btnrow"><button class="btn" type="button" id="rvMore">더 보기 ('+(keys.length-shown)+'회차 남음)</button></div>';
  body.innerHTML=h;
  wire();
}

/* ───────── 섹션 2: 흐름 · 번호 추리기(로또) ───────── */
function drawN(t){ var d=S.LD[t]; return d ? d.n : null; }
function recentCount(R){ // R 직전 10회 출현 수
  var c=[], x, t, d, i;
  for(x=0;x<=45;x++) c.push(0);
  for(t=Math.max(1,R-10);t<=R-1;t++){ d=drawN(t); if(d) for(i=0;i<d.length;i++) c[d[i]]++; }
  return c;
}
function rankBy(score, tie, k){
  var xs=[], x;
  for(x=1;x<=45;x++) xs.push(x);
  xs.sort(function(a,b){
    if(score[b]!==score[a]) return score[b]-score[a];
    if(tie && tie[b]!==tie[a]) return tie[b]-tie[a];
    return a-b;
  });
  return xs.slice(0,k);
}
// 회차 R 에 쓸 번호 k 개 — R-1 회까지의 자료만 읽는다.
function pickFor(rule, R, k){
  var id=RULES[rule].id, sc=[], x, t, d, i, last, prev, m, p, c10;
  for(x=0;x<=45;x++) sc.push(0);
  if(id==='hot') return rankBy(recentCount(R), null, k);
  if(id==='cold'){
    last=[]; for(x=0;x<=45;x++) last.push(0);
    for(t=1;t<=R-1;t++){ d=drawN(t); if(d) for(i=0;i<d.length;i++) last[d[i]]=t; }
    for(x=1;x<=45;x++) sc[x]=R-last[x];
    return rankBy(sc, null, k);
  }
  prev=drawN(R-1) || [];
  if(id==='near'){
    for(i=0;i<prev.length;i++){
      p=prev[i]; sc[p]=2;
    }
    for(i=0;i<prev.length;i++){
      p=prev[i];
      if(p>1 && sc[p-1]<1) sc[p-1]=1;
      if(p<45 && sc[p+1]<1) sc[p+1]=1;
    }
    c10=recentCount(R);
    return rankBy(sc, c10, k);
  }
  // with
  var inPrev={}; prev.forEach(function(v){ inPrev[v]=1; });
  for(t=Math.max(1,R-100);t<=R-2;t++){
    d=drawN(t); if(!d) continue;
    m=0; for(i=0;i<d.length;i++) if(inPrev[d[i]]) m++;
    if(m) for(i=0;i<d.length;i++) if(!inPrev[d[i]]) sc[d[i]]+=m;
  }
  return rankBy(sc, null, k);
}
function backS(rule, k){
  var sum=0, R, picks, win, i;
  for(R=S.lLatest-BACK_ROUNDS+1;R<=S.lLatest;R++){
    picks=pickFor(rule,R,k); win=drawN(R);
    for(i=0;i<picks.length;i++) if(win.indexOf(picks[i])>=0) sum++;
  }
  return sum;
}
var backCtrlCache = {};
function backCtrl(k){
  if(backCtrlCache[k]) return backCtrlCache[k];
  var sums=[], t, R, rnd, pk, win, i, s;
  for(t=0;t<NCTRL;t++){
    s=0;
    for(R=S.lLatest-BACK_ROUNDS+1;R<=S.lLatest;R++){
      rnd=mb((R*1000+t)*16+k); pk=sample(rnd,k); win=drawN(R);
      for(i=0;i<k;i++) if(win.indexOf(pk[i])>=0) s++;
    }
    sums.push(s);
  }
  sums.sort(function(a,b){ return a-b; });
  return (backCtrlCache[k]={ sums:sums, lo:quant(sums,0.05), hi:quant(sums,0.95) });
}
function thisWeekLines(next){
  var rows = S.log && S.log.lotto && S.log.lotto.rows;
  if(Array.isArray(rows) && rows.length){
    var last=rows[rows.length-1];
    if(last && last.r===next && Array.isArray(last.lines)) return last.lines.map(parseLine);
  }
  var s=S.summary && S.summary.lotto;
  if(s && s.next===next && Array.isArray(s.picks)) return s.picks.concat(Array.isArray(s.more)?s.more:[]).map(parseLine);
  return null;
}
function boardHTML(picks){
  var pk={}, x, t, d, h, R0=S.lLatest-BOARD_ROUNDS+1;
  picks.forEach(function(v){ pk[v]=1; });
  h='<div class="rvboard" tabindex="0" role="region" aria-label="최근 20회 당첨번호 흐름 보드"><table><thead><tr><th class="rvr">회차</th>';
  for(x=1;x<=45;x++) h+='<th'+(pk[x]?' class="pk"':'')+'>'+x+'</th>';
  h+='</tr></thead><tbody>';
  for(t=S.lLatest;t>=R0;t--){
    d=S.LD[t]; if(!d) continue;
    h+='<tr><th class="rvr">'+t+'</th>';
    for(x=1;x<=45;x++){
      var on=d.n.indexOf(x)>=0, bn=d.b===x;
      h+='<td'+(pk[x]||on||bn ? ' class="'+(pk[x]?'pk ':'')+(on?'on':(bn?'bn':''))+'"' : '')+'>'+(on?'●':(bn?'○':''))+'</td>';
    }
    h+='</tr>';
  }
  return h+'</tbody></table></div>';
}
function renderFlow(){
  var body=$('flowBody'), wrap=$('flowWrap');
  if(!body) return;
  if(!S.LD || !S.lLatest || S.lLatest<BACK_ROUNDS+101){ if(wrap) wrap.hidden=true; return; }
  if(wrap) wrap.hidden=false;
  var next=S.lLatest+1, k=S.k, rule=S.rule;
  var picks=pickFor(rule,next,k), asc=picks.slice().sort(function(a,b){ return a-b; });
  var sVal=backS(rule,k), ctl=backCtrl(k);
  var more=0, same=0, less=0, i;
  for(i=0;i<ctl.sums.length;i++){ if(ctl.sums[i]>sVal) more++; else if(ctl.sums[i]===sVal) same++; else less++; }
  var h='<p class="note">지난 당첨번호를 엮어 번호를 추려 보는 도구입니다. 과거 기록일 뿐 <b>다음 추첨과 이어진다는 근거가 아닙니다</b>. 보너스 번호는 쓰지 않습니다.</p>';
  h+='<div class="card flat">';
  h+='<div class="rvlab2">추리는 규칙</div><div class="rvrules" role="group" aria-label="추리는 규칙">'+RULES.map(function(r,j){
    return '<button class="btn" type="button" data-rule="'+j+'" aria-pressed="'+(j===rule?'true':'false')+'">'+r.name+'</button>';
  }).join('')+'</div>';
  h+='<p class="wksub" style="padding:6px 0 10px">'+RULES[rule].desc+'</p>';
  h+='<div class="rvlab2">추릴 개수</div><div class="rvks" role="group" aria-label="추릴 개수">'+KS.map(function(v){
    return '<button class="btn" type="button" data-k="'+v+'" aria-pressed="'+(v===k?'true':'false')+'">'+v+'개</button>';
  }).join('')+'</div>';
  h+='<h3 style="margin-top:18px">'+next+'회용 추린 번호 <span class="sub">'+RULES[rule].name+' · '+k+'개 · '+S.lLatest+'회까지의 자료만 사용</span></h3>';
  h+='<div class="balls" id="rvPicked">'+asc.map(function(x){ return ball(x); }).join('')+'</div>';

  var lines=thisWeekLines(next);
  h+='<h3>이번 주 추천 줄 가운데 추린 번호가 많이 든 줄 <span class="sub">상위 3줄 · 같으면 앞 번호 줄</span></h3>';
  if(lines && lines.length){
    var pset={}; asc.forEach(function(v){ pset[v]=1; });
    var sc=lines.map(function(L,j){ var c=0; L.forEach(function(x){ if(pset[x]) c++; }); return {i:j, c:c, L:L}; });
    sc.sort(function(a,b){ return b.c-a.c || a.i-b.i; });
    h+='<div class="rvlist" id="rvTop">'+sc.slice(0,3).map(function(o){
      return '<div class="rvline"><span class="rvno">'+(o.i+1)+'</span><span class="balls">'+o.L.map(function(x){ return ball(x, pset[x]?'hit':'off'); }).join('')+'</span><span class="tag '+(o.c?'sig':'noi')+'">'+o.c+'개</span></div>';
    }).join('')+'</div><p class="wksub" style="padding-top:4px">이번 주 '+lines.length+'줄 가운데. 줄 이름은 이번 주 추천의 번호(1번~)입니다.</p>';
  } else {
    h+='<p class="note">이번 주 추천 줄을 아직 읽지 못했습니다.</p>';
  }

  h+='<h3>지난 '+BACK_ROUNDS+'회 이 규칙으로 추렸다면 <span class="sub">'+(S.lLatest-BACK_ROUNDS+1)+'~'+S.lLatest+'회, 회차마다 그 직전 회차까지의 자료만 사용</span></h3>';
  h+='<div class="kpi" id="rvBack"><div><div class="k">당첨번호가 모두</div><div class="v">'+sVal+'개</div><div class="s">'+BACK_ROUNDS+'회 × 6개 중 들어감</div></div>'+
     '<div><div class="k">같은 개수 무작위</div><div class="v" style="font-size:19px">'+ctl.lo+'~'+ctl.hi+'개</div><div class="s">'+nf(NCTRL)+'벌 가운데 90%</div></div>'+
     '<div><div class="k">'+nf(NCTRL)+'벌 중</div><div class="v" style="font-size:17px">더 많이 '+more+'벌</div><div class="s">같은 '+same+'벌 · 더 적은 '+less+'벌</div></div></div>';
  h+='<p class="note">대조군 '+nf(NCTRL)+'벌: 회차마다 1~45 가운데 '+k+'개를 무작위로 골라 같은 방식으로 센 합계입니다. 같은 값은 따로 셉니다. 대조군과 비슷하면 이 규칙이 한 일은 없습니다.</p>';
  h+='</div>';

  h+='<h3>최근 '+BOARD_ROUNDS+'회 흐름 보드 <span class="sub">● 당첨번호 · ○ 보너스 · 굵은 열 = 위에서 추린 번호 · 옆으로 밀어서 보기</span></h3>'+boardHTML(asc);
  body.innerHTML=h;
  wire();
}

/* ───────── 이벤트 ───────── */
function wire(){
  var root=$('roundsWrap'); if(!root || root.__rvWired) return;
  root.__rvWired=true;
  root.addEventListener('click', function(ev){
    var b=ev.target.closest ? ev.target.closest('button') : null;
    if(!b || !root.contains(b)) return;
    try{
      if(b.hasAttribute('data-kind')){ S.kind=b.getAttribute('data-kind'); S.shown=PAGE; renderRounds(); }
      else if(b.id==='rvMore'){ S.shown+=PAGE; renderRounds(); }
      else if(b.hasAttribute('data-rule')){ S.rule=Number(b.getAttribute('data-rule')); renderFlow(); }
      else if(b.hasAttribute('data-k')){ S.k=Number(b.getAttribute('data-k')); renderFlow(); }
    }catch(e){ if(window.console) console.warn('rounds-view', e); }
  });
}

/* ───────── 스타일 ───────── */
function css(){
  var st=document.createElement('style');
  st.textContent=
   '#roundsWrap .rvtabs{display:flex;gap:6px;padding-bottom:10px}#roundsWrap .rvtabs .btn{flex:1 1 0;min-width:0;justify-content:center}'+
   '#roundsWrap .rvcard{margin-bottom:0}'+
   '#roundsWrap .rvwin{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 0}'+
   '#roundsWrap .rvlab{font:700 10px ui-monospace,monospace;letter-spacing:.08em;color:var(--ink-60);min-width:48px}'+
   '#roundsWrap .rvplus{font-weight:800;color:var(--ink-60);padding:0 2px}'+
   '#roundsWrap .ball.hit{box-shadow:0 0 0 2px var(--ink)}'+
   '#roundsWrap .ball.bon{box-shadow:0 0 0 2px var(--sig)}'+
   '#roundsWrap .ball.bon2{box-shadow:0 0 0 2px var(--sig)}'+
   '#roundsWrap .rvsum{font-size:13px;line-height:1.6;padding:6px 0 2px}'+
   '#roundsWrap .rvctrl{font-size:12px;line-height:1.6;color:var(--ink-60);padding-bottom:4px}'+
   '#roundsWrap .rvsum b,#roundsWrap .rvctrl b{color:var(--ink)}'+
   '#roundsWrap details.rvlines{margin-top:6px;border-top:1px solid var(--ink-12);padding-top:8px}'+
   '#roundsWrap details.rvlines summary{font-size:12px;color:var(--ink-60);font-weight:700;cursor:pointer}'+
   '#roundsWrap .rvlist{display:flex;flex-direction:column;padding-top:6px}'+
   '#roundsWrap .rvgrp{font:700 10px ui-monospace,monospace;letter-spacing:.06em;color:var(--ink-60);padding:8px 0 2px}'+
   '#roundsWrap .rvline{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:3px 0}'+
   '#roundsWrap .rvno{font:700 11px var(--f-mono);color:var(--ink-60);min-width:20px;text-align:right}'+
   '#roundsWrap .rvlab2{font:700 10.5px ui-monospace,monospace;letter-spacing:.08em;color:var(--ink-60);padding-bottom:4px}'+
   '#roundsWrap .rvrules{display:grid;grid-template-columns:1fr 1fr;gap:6px}'+
   '#roundsWrap .rvrules .btn{justify-content:center;text-align:center;padding:8px 6px;line-height:1.3;min-width:0}'+
   '#roundsWrap .rvks{display:flex;gap:6px}#roundsWrap .rvks .btn{flex:1 1 0;min-width:0;justify-content:center;padding:9px 4px}'+
   '#roundsWrap .kpi .v{overflow-wrap:anywhere}'+
   '#roundsWrap .rvboard{overflow-x:auto;max-width:100%;border:1px solid var(--ink-12);background:var(--paper)}'+
   '#roundsWrap .rvboard table{border-collapse:collapse;font:10px var(--f-mono)}'+
   '#roundsWrap .rvboard th,#roundsWrap .rvboard td{width:17px;min-width:17px;height:17px;padding:0;text-align:center;line-height:17px;font-weight:400;color:var(--ink-60)}'+
   '#roundsWrap .rvboard th.rvr{position:sticky;left:0;background:var(--paper-2);width:40px;min-width:40px;font-weight:700;color:var(--ink);z-index:1;border-right:1px solid var(--ink-12)}'+
   '#roundsWrap .rvboard thead th{border-bottom:1px solid var(--ink-12)}'+
   '#roundsWrap .rvboard td.on{color:var(--ink);font-size:11px}'+
   '#roundsWrap .rvboard td.bn{color:var(--ink-60)}'+
   '#roundsWrap .rvboard th.pk,#roundsWrap .rvboard td.pk{background:var(--ink-12);font-weight:800;color:var(--ink)}'+
   '#roundsWrap .rvboard td.pk.on{background:var(--ink);color:var(--paper)}';
  document.head.appendChild(st);
}

/* ───────── 시작 ───────── */
function start(){
  S.t0=nowMs();
  var root=$('roundsWrap'); if(!root) return;
  css();
  Promise.all([ getJSON('./lotto-history.json'), getJSON('./brief/pension-history.json'), getJSON('./brief/rec-log.json', true),
                getJSON('./brief/sim-lotto.json'), getJSON('./brief/sim-pension.json'), getJSON('./brief/latest-summary.json', true) ]).then(function(r){
    var lh=r[0], ph=r[1];
    if(lh && Array.isArray(lh.draws)){
      S.LD={}; lh.draws.forEach(function(d){
        if(okDraw(d)){ S.LD[d.round]={ n:d.numbers.slice(), b:d.bonus, date:String(d.date||'') }; if(d.round>S.lLatest) S.lLatest=d.round; } else dropped.hist++;
      });
    }
    var prow = Array.isArray(ph) ? ph : (ph && Array.isArray(ph.rounds) ? ph.rounds : null);
    if(prow){
      S.PD={}; prow.forEach(function(x){ var n6=x ? String(x.num).padStart(6,'0') : '', b6=x ? String(x.bonus).padStart(6,'0') : '';
        if(x && okRound(x.ep) && /^\d{6}$/.test(n6) && /^\d{6}$/.test(b6) && [1,2,3,4,5].indexOf(Number(x.band))>=0){ S.PD[x.ep]={ num:n6, bonus:b6, band:Number(x.band), date:String(x.date||'') }; if(x.ep>S.pLatest) S.pLatest=x.ep; } else dropped.hist++; });
    }
    if(dropped.hist && window.console) console.warn('rounds-view: 형식이 맞지 않아 건너뛴 당첨번호 행 '+dropped.hist+'개');
    S.log = (r[2] && r[2].kind==='rec-log') ? r[2] : null;
    S.simL=r[3]; S.simP=r[4]; S.summary=r[5];
    try{ renderRounds(); }catch(e){ var b=$('roundsBody'); if(b) b.innerHTML='<p class="note">회차별 추천을 그리지 못했습니다.</p>'; if(window.console) console.warn('rounds-view', e); }
    S.paintMs=Math.round((nowMs()-S.t0)*10)/10; S.paintAt=Math.round(nowMs());
    try{ renderFlow(); }catch(e2){ var w=$('flowWrap'); if(w) w.hidden=true; if(window.console) console.warn('rounds-view flow', e2); }
    S.flowMs=Math.round((nowMs()-S.t0)*10)/10;
    S.ready=true;
  });
}
window.RoundsView = { state:S, pickFor:pickFor, backS:backS, lottoRank:lottoRank, pensionGrade:pensionGrade, suffixLen:suffixLen };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
