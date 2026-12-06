# 연금 11~20번 (spread20)

pension.html 의 `PENSION_MORE_RULES`(덧붙이기만, 지금 `{from:345, name:'spread20'}`)와 `pensionMoreFor(ep)`·`pensionMoreBuild(buy,S,seed,rule)` 가 만든다. `pensionWeekly()` 는 기존 필드(buy·alts·picks·fallback·dist 등)를 그대로 두고 `more`(10장 `{band,num}`)·`moreInfo`(`{name,from,lastDigits,sfx2,degraded}`)를 더한다. 규칙이 null(345회 이전)·legacy·mode `set` 이면 `more=[]`, `moreInfo=null`.

## 구조(하드)
1. 11~20번 번호(6자리)는 서로 다르고 1~5번 번호와도 다르다.
2. 끝자리는 1~5번이 쓰지 않은 숫자 5개를 각각 2장씩 쓴다. 20장 전체에 끝자리 0~9 가 모두 있다.
3. 1~5번과 11~20번의 서로 다른 번호 15개끼리 끝 2자리가 겹치지 않는다(`sfx2=0`).
4. 조는 1..5 에 고르게, 같은 조는 최대 2장.

## 만드는 법(결정적)
- 끝자리: `topIdx(currentScores().pos[5],10)` 순서에서 1~5번이 쓴 숫자를 뺀 앞 5개.
- 앞 5자리: `generate(model,K,J,50,ep*7919)` 후보를 5번부터(이어 0~4번) 고정 순서로 읽어 «앞 5자리 + 지정 끝자리». 번호가 이미 쓰였거나 끝 2자리가 겹치면 다음 후보.
- 후보가 바닥나면 십의 자리를 쓰이지 않은 가장 작은 숫자로 바꾸고 `degraded=true`.
- 조는 후보의 조를 쓰되 이미 2장이면 `topIdx(band)` 점수순에서 2장 미만인 첫 조.
- 시계·`Math.random` 없음. `generate`·`currentScores` 는 호출마다 자기 mulberry32(seed)를 새로 만들어 buy/alts 계산과 RNG 상태를 공유하지 않는다.
- 시험: ep 100~345 각각 구조 충족 246/246, 두 번 돌려 동일(도구는 `.lab/r20/pen/`, 커밋 안 함).

## 화면 원칙
이번 주 화면은 1~5번(구매), 6~10번(품절 시 대체), 11~20번을 보인다. 구조를 사실로만 적는다(예: «20장 전체에 끝자리 0~9 가 모두 들어 있음», 실측 끝자리 종류·끝 2자리 겹침 쌍 수). 확률·기대값·«높인다»·«보장» 문구는 쓰지 않는다. 연금 등수는 `gradeOf` 가 정본.
