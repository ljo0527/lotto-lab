# 추천 기록 장부 (`brief/rec-log.json`)

회차마다 «추첨 전에 공개한 추천»(로또 줄 · 연금 장)을 덧붙여 적는 append-only 장부. 기록 탭의 «회차별 추천 · 당첨번호» 화면이 이 장부를 읽어 당첨번호와 나란히 보여 준다.
생성 `scripts/rec-log.mjs` · 독립 검증 `scripts/check-rec-log.mjs` · 규칙 계약 `일확천금/.lab/r20/PLAN.md` 6절. 계산이 없다 — 추천 요약의 문자열을 그대로 적을 뿐이다.

## 1. 스키마

```
{ "v":1, "kind":"rec-log", "generated":"<ISO UTC>", "note":"…",
  "lotto":   { "from":<첫 r>, "rows":[ {"r":1254,"made":"<ISO UTC>","late":false,"src":"ci","lines":["3,21,22,26,43,45", …]} ] },
  "pension": { "from":<첫 r>, "rows":[ {"r":345, "made":"<ISO UTC>","late":false,"src":"ci","tickets":["5조 843608", …]} ] } }
```
- 행은 한 줄에 하나(git 차이를 작게). 키 순서 `r made late src [sha] lines|tickets`. 허용 키 밖은 검증기가 거부한다.
- `lines`/`tickets` 개수는 5 · 10 · 20 중 하나. 로또 줄은 오름차순·서로 다른 1..45 6개(`"a,b,c,d,e,f"`), 연금은 `"N조 dddddd"`(N 1..5, 옛 게시본의 `"1조373068"` 은 정리해서 적는다).
- `src:"git"` 행(씨앗)은 `sha`(10자)를 더 가진다. `made` = 그 커밋 시각(UTC, 초 단위).
- `from` = 첫 행 `r`. 한 번 정해지면 바뀌지 않는다.
- 커밋 작성자·이메일은 읽지도 적지도 않는다(sha · 시각 · 요약 내용만). 장부에 `@` 가 있으면 검증기가 거부한다.

## 2. 적기 규칙

실행마다 요약(`brief/latest-summary.json`)의 `lotto.next`(= `week.json` 의 `lotto.round`)를 본다. 연금도 같다(`pension.next`).
1. 장부에 그 회차 행이 없고 마지막 `r` 보다 크면 `picks`(10) + `more`(요약에 있으면 10) 를 행으로 덧붙인다(10 또는 20줄·장).
2. 그 회차 행이 이미 있고 줄이 다르면 `::warning` 후 **처음 값을 유지**한다(추첨 전에 공개한 값이 증거다).
3. 요약 회차가 장부 마지막 `r` 보다 작으면(역행) 쓰지 않는다(`::warning`).
4. 요약과 week 의 회차가 다르거나 `picks` 가 10개가 아니거나 `more` 가 있는데 10개 배열이 아니면 쓰지 않고 exit 1.
5. 바뀐 것이 없으면 파일을 쓰지 않는다. `$GITHUB_OUTPUT` 에 `wrote=true|false`(어떤 경로로 끝나도 한 번).
6. 기존 파일이 깨졌거나 형식이 맞지 않으면 덮어쓰지 않고 exit 1.
7. 쓰기 전에 크기(<1MB)와 직렬화 되읽기를 확인하고, 임시 파일(`*.tmp-<pid>`, `.gitignore` 에 이미 있음) → rename.
8. 하루에 여러 번 돌아도 같은 회차는 한 번만 적힌다(1번의 «이미 있음»). 행은 그 회차를 처음 본 실행의 값이다.

## 3. late

- 로또: `made ≥ 추첨일 20:00 KST`(= 11:00Z). 매매 일지·학습 장부(규칙 15·17)와 같은 마감.
- 연금: `made ≥ 추첨일 00:00 KST`(= 전날 15:00Z). 규칙 19 와 같은 보수적 기준 [확인 필요: 판매 마감 시각].
- 추첨일: 지난 회차는 `lotto-history.json`(`draws[].date`) / `brief/pension-history.json`(`[].date`), 이번 회차는 `week.json` 의 `drawDate`.
- late 행도 장부에는 남기고 화면이 «늦은 기록» 으로 표시한다(성적에서 빼는 것은 화면의 몫).
- 씨앗 행은 가져온 커밋 시각으로 같은 식을 쓴다. 예: 로또 1242회(9/23 게시, 추첨 9/19 이후)·연금 333회가 late=true — 그때 게시본이 추첨 뒤에 나왔기 때문이다.

## 4. 씨앗 (파일이 없을 때 한 번)

`git log --reverse -- brief/latest-summary.json` 의 커밋을 오래된 순으로 읽어, 회차마다 **처음 게시된 판**(그 회차가 `next` 인 가장 이른 커밋)의 줄을 `src:"git"` 로 적는다.
- 대상은 이번 `next` 보다 작은 회차만. 처음 게시된 판이 쓸 수 없는 형식이면 뒤 판으로 넘어가지 않고 건너뛴다(`::notice`).
- 실측(main `5f3a23d`, 커밋 40개): 로또 15행(1239~1253) · 연금 14행(331~344) + 이번 1254·345 의 `ci` 행.
- 얕은 클론·git 이 아님이면 씨앗을 건너뛰고 `::warning`(`ci` 행만 적힌다). 씨앗은 파일이 없을 때만 만들므로 나중에 이력을 늘려도 채워지지 않는다 — 워크플로 checkout 에 `fetch-depth: 0`.
- `--no-seed` 로 끌 수 있다(시험용).
- **CI 가드**: 새 장부를 만들 차례인데 git 이 얕거나 없고 `--no-seed` 가 아니면, `GITHUB_ACTIONS=true` 에서는 쓰지 않고 `::error`(fetch-depth: 0 안내) 후 exit 1. 로컬은 경고 후 `ci` 행만 적고 진행한다.
- **git 행의 `made` 는 커밋 시각이다.** 봇이 아닌 초기 커밋은 공개(push) 시각을 보장하지 않는다. 씨앗은 버리지 않고, 화면이 `src:"git"` 를 «게시 기록»(git 커밋 시각 기준), `src:"ci"` 를 «추첨 전 기록», late 를 «늦은 기록»(우선)으로 나눠 보인다(화면은 R 갈래 몫).
- 외부 접속 없음: git 은 로컬 저장소만 읽는다.

## 5. 독립 검증 (`check-rec-log.mjs`, 생성기를 가져오지 않음)

`--root . --file brief/rec-log.json --summary … --week … --history lotto-history.json --pension-history brief/pension-history.json [--prev-git HEAD | --prev <파일>]` · exit 0/1.
- K1 스키마(허용 키만, ISO, `@` 없음) · K2 행 형식(r 오름차순·from·src/sha·개수·줄 유효성)
- K3 요약 = week(요약 next = week round, 요약 줄 = week 의 buy+spares(+more) / buy+alts(+more))
- K4 append-only(이전 판 행의 **원문 한 줄(끝 쉼표 제외)** 이 현재 판 앞부분과 문자열로 같아야 한다 — 공백 하나도 안 됨. 값 비교는 보조. 행 삭제·from 변경 거부) — `--prev-git HEAD` 에 파일이 없으면 «처음» 으로 보고 생략, `--prev` 는 로컬 시험용
- K5 모든 판에서 `src:"git"` 행의 r 은 요약 next 보다 작아야 하고, «처음» 장부의 r = next 행은 `ci` 여야 한다. 새 행 = 요약(새 행은 `ci` · r = 요약 next · 줄 = picks(+more) · 한 번에 1행). 이미 있던 행이 요약과 다르면 경고만(처음 값 유지 원칙). next 가 장부 마지막보다 크면 누락 오류, 작으면 notice(역행)
- K6 late 재계산(추첨일을 이력에서 못 찾으면 경고로 건너뜀)
- K7 git 행 대조: `git show <sha>:brief/latest-summary.json` 의 next 와 줄이 같고, 그 회차에서 가장 이른 커밋이고, made = 커밋 시각. 얕은 클론·sha 없음이면 notice 로 건너뜀
- K8 크기(<1MB) · LF · BOM 없음 · 끝 줄바꿈
- `--prev-git` 는 `--file` 이 `--root` 안일 때만(저장소 안 경로가 필요).

## 6. CI (`weekly.yml` · `setup/workflows/weekly.yml`, 두 사본 동일)

- compute 의 checkout 에 `fetch-depth: 0`(씨앗·K7 이 전체 이력을 읽는다. 저장소 약 5MB).
- `갈래 배치 독립 검증`(checkspread) 뒤: `20줄 구조 독립 검증`(checkmore, `scripts/check-more.mjs` 는 갈래 B) → `추천 기록 (brief/rec-log.json)`(reclog) → `추천 기록 독립 검증`(checkreclog, `reclog` 가 `wrote=true` 일 때, `--prev-git HEAD`) → `추천 기록 검증 실패 시 되돌림`.
- 앞 셋은 `continue-on-error` 라 실패해도 브리핑 등의 커밋·배포는 이어진다. 끝쪽에 `20줄 구조 실패 표시` · `추천 기록 실패 표시`. `결과 요약` 에 `reclog` notice(행 수·마지막 행) 한 줄.
- `brief/` 아래라 `결과 커밋` 의 `git add -A -- … brief …` 화이트리스트는 그대로다.

### 되돌림이 있는 이유
장부는 append-only 이고 검증기는 `HEAD` 와만 비교한다. 잘못 쓰인 장부가 한 번 커밋되면 다음 주에는 그 상태가 기준이 되어 검증이 통과하고 잘못이 영구히 굳는다(매매 일지와 같은 이유, 규칙 15).
그래서 검증이 실패하면 장부 파일만 `HEAD` 것으로 되돌린다(`HEAD` 에 없으면 — 첫 실행 — 지운다; 다음 실행이 씨앗부터 다시 만든다). 되돌린 주의 `ci` 행은 사라지므로 그 주는 장부에 비는 대신 «추첨 전 공개» 보증은 지켜진다.

## 7. 크기

회차당(로또 1행 + 연금 1행): 20줄·20장 기준 로또 약 463B + 연금 약 360B ≈ **823B**(10줄·10장이면 270 + 220 ≈ 490B). 주 1회분이라 연 약 43KB.
현재 씨앗 포함 첫 파일 약 8.6KB. 20줄 기준 1MB 에 닿기까지 약 23년. 1MB 에 가까워지면 `rec-log.mjs` 가 쓰기 전에 멈추고(exit 1) 장부 갈아타기를 소유자와 정한다(규칙 4).

## 8. 시험 (이 PC, Git Bash, `N=.lab/bin/node`)

```
B=.lab/r20/base/brief
$N scripts/rec-log.mjs --root . --summary $B/latest-summary.json --week $B/week.json --history lotto-history.json \
   --pension-history brief/pension-history.json --out .lab/r20/log/t1/brief/rec-log.json --now 2026-12-06T07:00:00Z
$N scripts/check-rec-log.mjs --root . --file .lab/r20/log/t1/brief/rec-log.json --summary $B/latest-summary.json --week $B/week.json \
   --history lotto-history.json --pension-history brief/pension-history.json [--prev <이전 파일> | --prev-git HEAD]
```
- `--out` 을 빼면 추적 파일 `brief/rec-log.json` 에 쓴다 — 시험엔 반드시 `--out`. 첫 장부는 CI 가 만든다(로컬 계산본을 커밋하지 않는다).
- 변조 시험(모두 `--prev` 와 함께 exit 1 이어야 함): 옛 행 한 글자 변경 · **옛 행에 공백만 추가(`{"r":1241, "made"`)** · from 변경 · 행 삭제 · 새 행 ≠ 요약 · `src:"git"` 행의 r ≥ next · «처음» 장부에서 r = next 행이 `git`.
- 생성기는 기존 파일의 행 원문 줄을 그대로 다시 내보낸다(손으로 공백을 넣은 옛 행도 새 행을 붙일 때 바이트 불변). 새 행만 직렬화한다.
- CI 가드 시험: 얕은 클론(`--root <클론>`)에 `GITHUB_ACTIONS=true` → exit 1·파일 없음, stderr 에도 한 줄(워크플로가 stderr 꼬리를 실패 주석에 싣는다).
- 얕은 클론 시험: `git clone --depth 1 file:///<저장소 절대 경로> <빈 폴더>` 뒤 `--root <그 폴더>`(네트워크 아님).
