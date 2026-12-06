# 추천 20줄·20장 — 요약·week 필드와 독립 검증 (r20)

규격 정본은 r20 PLAN 3·4·5절이다. 이 문서는 브리핑(`scripts/weekly-brief.mjs`)이 쓰는 필드와 독립 검증기(`scripts/check-more.mjs`)의 검사 목록을 적는다.
엔진(`index.html` 로또, `pension.html` 연금)이 11~20번을 주는 회차부터(로또 1254회, 연금 345회) 나온다. 엔진이 주지 않으면 아래 필드는 **쓰지 않는다**(예전 산출물과 바이트 동일).

## 1. 화면의 줄 이름

알파벳이 아니라 숫자다. 묶음: 1~5번 이번 주 구매(5,000원) / 6~10번 / 11~20번. 코드 식별자·주석의 A~J 는 그대로다(화면 문구만 바꿨다).
11~20번 묶음 제목은 구조를 사실로만 적는다. 구조를 못 지킨 주(`degraded`)는 실측값(쓴 번호 수·번호당 사용 횟수·최대 겹침, 연금은 끝자리 가짓수·끝 2자리 겹침 쌍)을 적는다.

## 2. `brief/latest-summary.json`

- `lotto.picks`·`pension.picks` 는 **지금처럼 10개**(학습 장부·`check-spread` 가 정확히 10개를 가정한다).
- `lotto.hits`·`lotto.hitDetail`·`pension.hits`·`pension.hitDetail` 은 r20 이후에도 **1~10번 기준 그대로**다. 지난주에 11~20번이 있었던 주에만 `hitsMore`·`hitDetailMore`(11~20번의 당첨 수·내역)를 따로 더한다.
- 더하는 필드(엔진이 more 를 주지 않으면 쓰지 않는다)
  - `lotto.more`: 11~20번 10줄, 문자열 `"a,b,c,d,e,f"`. `lotto.moreLayout`: `{name:'spread20', from, used, minUse, maxUse, maxOv, pairs, degraded}` — 20줄 실측. `pairs` 는 번호가 정확히 1개 겹치는 줄 쌍의 수(`layout.pairs` 와 같은 정의).
  - `pension.more`: 11~20번 10장, 문자열 `"N조 dddddd"`. `pension.moreInfo`: `{name:'spread20', from, lastDigits, sfx2, degraded}`.

## 3. `brief/week.json`

- `lotto.more`(줄 배열), `lotto.moreLayout`, `pension.more`(`{band,num}` 배열), `pension.moreInfo`. 같은 규칙으로 더한다. 기존 필드(`buy`·`spares`·`layout`·`alts` 등)는 그대로다.
- 지난주 채점(`brief.html` «지난주 결과»)은 그 주에 있던 줄 전부다. 11~20번이 없던 주는 1~10번만 보인다.

## 4. `scripts/check-more.mjs`

`node scripts/check-more.mjs --summary brief/latest-summary.json --week brief/week.json --history lotto-history.json [--root .] [--src scripts/weekly-brief.mjs] [--html brief.html] [--index index.html] [--pension pension.html] [--prev-git HEAD] [--no-prob] [--prob-only]`

- `--prev-git REF`: `git show REF:brief/latest-summary.json` 에 `lotto.more`(또는 `pension.more`)가 있었는데 이번 요약에 없으면 오류(MS1, 단조 검사 — 엔진 회귀로 11~20번이 조용히 사라지는 것을 막는다). REF 에 파일이 없거나 git 이 없으면 notice 후 건너뜀. 회차 상수를 쓰지 않는다. CI 는 `--prev-git HEAD`(리드가 배선).
- `--index`/`--pension`: 엔진 화면 문구를 글자로만 읽어 11~20번 문구 표지(`const moreLabel`·`mWhy`, `$('#dashMore')`, `MI.lastDigits`) 뒤 3줄에 금지 문구(M3)를 건다. 표지가 0줄이면 오류. 기본 경로는 통합 뒤의 `index.html`·`pension.html` 에 맞춰져 있다(엔진이 없는 B 가지 단독에서 기본 경로로 돌리면 표지 0줄 오류가 난다).

엔진 코드(`index.html`·`pension.html`·`rank-core.js`)를 가져오지 않는다. 산출 JSON·역대 이력만으로 구조를 다시 센다. 읽기 전용.

| 종류 | 검사 |
|---|---|
| MS0 | more 가 summary·week 한쪽에만 있으면 오류. 둘 다 없으면 그쪽(로또/연금)은 «건너뜀» |
| L0~L1 | 줄 유효성(6개 서로 다른 1..45 오름차순)·20줄 모두 다름 · picks = week.buy+spares · summary.more = week.more · next = round |
| L2~L3 | 1..45 를 모두 쓰고 번호마다 2~3번 · 190쌍 전수 겹침 ≤1 |
| L4 | 11~20번에 역대 1등 조합이 없다(항상 오류) |
| L5 | moreLayout 필드(used·minUse·maxUse·maxOv·pairs·degraded)가 실측과 일치, summary = week |
| P0 | 20장 유효(조 1..5, 6자리) · 앞 10장 = picks · more = week · next = round |
| P1 | 11~20번 번호는 서로 다르고 1~5번과도 다르다(항상 오류) |
| P2 | 20장에 끝자리 0~9 가 모두 있다 · 11~20번 = 1~5번이 쓰지 않은 숫자 5개를 각각 2장씩 |
| P3 | 1~5번·11~20번의 서로 다른 번호 15개끼리 끝 2자리 겹침 0 |
| P4 | moreInfo 필드 일치 — 정본 정의는 **1~5번 + 11~20번의 서로 다른 번호 15개 기준**(lastDigits·sfx2). 20장 기준 값은 notice 로만. degraded 는 아래 규칙 |
| P5 | 같은 조 3장 이상이면 `::warning`(권장 위반, 실패 아님) |
| M3 | 엔진 화면 문구 표지 뒤 줄에 금지 문구가 없다(표지 0줄이면 오류). «보장 없음» 은 금지 문구가 아니다 |
| M1~M2 | 산출 JSON 문자열·`weekly-brief.mjs` 의 11~20번 문구 정의 줄·`brief.html` 의 «N~M번» 묶음 제목에 금지 문구(확률·기대·높인·높여·올려·올라·보장·반드시류, «보장 없음» 은 제외) 없음. `brief.html` 보이는 글에 «A~E»·«F~J»·«A~J» 없음, more 가 있으면 로또·연금 카드에 1~20번 줄이 보임 |

- **degraded 판정**(원인별)
  - `degraded=false` 인데 구조가 안 지켜짐, 필드가 실측과 다름 → 오류.
  - `degraded=true` 인데 구조는 실측으로 모두 충족(엔진의 보수적 판정): 로또는 `summary.lotto.layout.degraded=true`(1~10번이 구조를 못 지킨 주, 예: 1097·1171)이면 notice 로 통과, 그 밖에는 `::warning`(오류 아님). 연금은 `::warning`.
  - `degraded=true` 이고 필드가 실측과 같을 때 **경고로 둘 수 있는 위반은 1~10번 안에서 이미 생긴 것뿐**이다: 두 줄이 모두 1~10번인 쌍의 겹침 ≥2, 1~10번만으로 이미 4번 이상 쓴 번호(연금은 1~5번끼리 끝 2자리 겹침).
  - 11~20번 줄이 낀 겹침 ≥2, 안 쓴 번호·1번만 쓴 번호, 11~20번 때문에 4번째로 쓰인 번호, 연금 11~20번이 낀 P2·P3 위반은 degraded 와 무관하게 오류다.
- **정보(`::notice`, 화면·JSON 금지)**: 20줄 중 «한 줄이라도 3개 이상» 정확 확률. C(45,6) 전수 세기이고 중간에 3개에 닿은 가지는 한꺼번에 센다(같은 값). 20줄에서 약 0.4초. `--no-prob` 로 끈다.
- **종료 코드**: 0 = 통과 또는 건너뜀, 1 = 오류(`::error title=check-more::…` 한 줄씩).
- 문구 검사는 more 가 없어도 늘 한다.

## 5. CI 위치(갈래 G 가 배선)

`갈래 배치 독립 검증`(id `checkspread`) 바로 뒤에 `20줄 구조 독립 검증`(id `checkmore`, `continue-on-error`) + 끝쪽 실패 표시. 브리핑은 매 실행 덮어쓰는 파일이라 되돌리지 않는다. 워크플로 두 사본(`.github/workflows/`·`setup/workflows/`)은 `diff -q`.
