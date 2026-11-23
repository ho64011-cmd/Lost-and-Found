# PRD — 되짚어 찾기 (가칭): 기억 복원형 분실물 탐색 에이전트

> 이 문서는 Claude Code가 읽고 바로 구현하기 위한 PRD다. 1인 개발, 마감 2026-12-31(목표 제출 12-24)이다.
> 모호하거나 문서에 없는 사항은 추측하지 말고 §16의 "사용자에게 물어볼 것"에 따라 질문한다.

---

## 0. 한 줄 요약

사용자는 물건을 어디서 잃어버렸는지 정확히 기억하지 못한다. 이 서비스는 **대화로 분실 상황·이동 경로를 "가설 집합"으로 재구성**하고, 가설을 가장 잘 가르는 질문을 능동적으로 던지며, 공공 분실물 데이터를 **자동 탐색 + 직접 문의 안내**로 나눠 처리하고, 새 습득물이 올라오면 **먼저 알려 주는** 에이전트다.

## 1. 공모전 맥락 (구현 제약)

- 공모전: 세종사이버대 AI응용소프트웨어공학과 「일상을 바꿀 생성형 AI·AI 에이전트 활용 공모전」
- 제출물 5종: ①참가신청서/작품소개서 ②동의서 ③AI 서비스 소개자료(PPT/PDF 5~10쪽) ④시연 동영상(MP4 5분 이내, 홍보영상 불가·실제 동작) ⑤구현 결과물(소스코드 ZIP 또는 GitHub + README + 실행 URL)
- 단순 아이디어 제안서·소개 영상만 제출 시 심사 제외 → **실제로 동작하는 배포 서비스가 필수**
- 심사기준(100점): 창의성 20 / 실용성 20 / AI 기술 활용성 25 / 서비스 구현 완성도 25 / 제출자료 충실도 10

### 1.1 심사기준 → 기능 → 증거 산출물 매핑 (이 표가 설계의 기준)

| 심사항목 | 점수를 받기 위한 요건 | 대응 기능 | 증거 산출물 |
|---|---|---|---|
| 창의성 20 | "검색"이 아니라 "기억 재구성"이라는 접근이 구조로 보일 것 | F1 가설 재구성, F4 타임라인 시각화 | 타임라인 UI, 소개자료 비교 도식 |
| 실용성 20 | 결과가 없어도 사용자가 다음 행동을 얻을 것 | F5 검색/문의 분리, F7 문의 안내, F8 재탐색 알림 | 문의 스크립트 화면, 알림 데모 |
| AI 활용성 25 | LLM의 역할과 코드의 역할이 분리되고 에이전트 구조가 보일 것 | F2 가설 갱신, F3 능동 질문 정책, F6 매칭, 도구 호출 | 아키텍처 문서, 평가 리포트 |
| 구현 완성도 25 | 시연에서 실제 데이터로 끝까지 동작, 빈 화면 없음 | F9 데모 모드(검증된 시나리오), F5 폴백 | 배포 URL, 시연 영상, README |
| 제출자료 10 | 5요소(목적·서비스·AI기술·구현·기대효과) 구성, 수치 근거 | F10 평가 하네스 | `docs/eval-report.md`, 스크린샷 |

---

## 2. 문제 정의 / 사용자 / 시나리오

**문제:** 기존 분실물 서비스는 사용자가 정확한 장소·시간·분류를 입력해야 검색된다. 실제 분실 상황에서 사용자는 "카페였던 것 같기도 하고 지하철이었던 것 같기도" 하다. 입력이 모호하면 검색이 실패하고, 어디에 문의해야 하는지도 모른다.

**주 사용자:** 대중교통·상점 이용 중 물건(지갑, 휴대폰, 이어폰, 우산, 가방 등)을 잃어버린 일반 시민. 모바일 웹 우선.

**대표 시나리오 (제품이 반드시 지원해야 함):**

```
AI: 마지막으로 물건을 확인한 장소가 어디인가요?
사용자: 카페였던 것 같기도 하고 지하철이었던 것 같아요.
AI: 카페에서 지하철로 이동하셨나요?
사용자: 네. 카페에서 나와서 지하철을 탔어요.
AI: 지하철에서 자리에 앉으셨나요?          ← 가설(역사 vs 열차 내부)을 가르는 질문
사용자: 앉았던 것 같아요.
AI: (탐색 계획 제시) 열차 내부 > 역사 > 카페 순으로 우선 탐색합니다.
    - 자동 탐색: 지하철/경찰청 습득물 조회 → 후보 N건
    - 직접 문의 필요: 카페 (전화 스크립트 제공)
```

---

## 3. 범위

### 3.1 MVP (반드시 구현)

- 대화형 상황 재구성 + 가설 상태 관리 (F1~F4)
- 탐색 라우터 + 공공 API 검색 + 후보 랭킹 (F5, F6)
- 문의 안내 생성 (F7)
- 재탐색 알림 (F8)
- 데모 모드 (F9), 평가 하네스 (F10), 개인정보 처리 (F11)

### 3.2 범위 밖 (하지 말 것)

- 로그인/회원가입, 결제, 네이티브 앱
- 실제 기관에 대한 자동 전화·문의 전송 (스크립트 "생성"까지만)
- 사진 기반 이미지 매칭 (시간 여유 시 선택 확장, MVP 아님)
- 대화 기록의 서버 영구 저장
- 분실물 신고 접수 자동화 (안내 링크 제공까지만)

---

## 4. 기능 요구사항

각 기능에는 수용 기준(AC)이 있다. AC를 만족해야 완료다.

### F1. 대화형 상황 재구성

사용자 발화에서 **장소, 이동 순서, 시간대, 물건 속성, 확신 수준**을 구조화 추출해 `CaseState`(§7)를 갱신한다.

- AC1: "카페였던 것 같기도 하고 지하철이었던 것 같아요" → 장소 가설 2개(카페, 지하철)가 생성되고 서로 다른 확신 수준으로 기록된다.
- AC2: "카페에서 나와서 지하철을 탔어요" → 두 장소 사이 `route` 순서(카페 → 지하철)가 기록된다.
- AC3: 사용자가 이전 답을 정정하면(예: "아니 버스였어요") 가설이 수정된다. 대화 처음부터 다시 시작하지 않는다.
- AC4: LLM은 구조화 출력(JSON schema)만 반환한다. 자유 텍스트 파싱 금지.

### F2. 가설 모델과 갱신 (LLM은 증거 유형만, 확률은 코드가 계산)

- 가설 단위는 `Place` 노드이다(`id`, `kind`, `label`, `timeWindow?`, `weight`).
- 사용자 답변마다 LLM이 각 장소에 대한 **증거 등급**을 **열거형**으로 반환한다: `strong_for | weak_for | neutral | weak_against | strong_against`.
- 코드가 등급을 고정 배수로 변환해 `weight`에 곱하고 정규화한다.

  | 등급 | 배수 |
  |---|---|
  | strong_for | 3.0 |
  | weak_for | 1.5 |
  | neutral | 1.0 |
  | weak_against | 0.6 |
  | strong_against | 0.25 |

- 초기 prior: 확신 수준 `high=0.6 / medium=0.3 / low=0.1` 가중 후 정규화.
- **LLM이 확률 값을 직접 내지 않는다.** (이 분리가 AI 활용성 설명의 핵심이다. 반드시 지킨다.)
- AC: 같은 입력에 대해 `updatePosterior()`는 결정론적이며 단위 테스트가 있다. 합은 항상 1(허용오차 1e-9).

### F3. 능동 질문 정책 (정보 이득 기반)

고정된 질문 목록을 순서대로 던지지 않는다. 매 턴 다음 절차로 질문을 고른다.

1. LLM이 후보 질문 3~5개를 생성한다. 각 질문은 `answerOptions[]`를 가지며, 각 옵션은 **장소별 우도** `likelihood[placeId] ∈ [0,1]`(해당 장소에서 잃어버렸다면 이 답을 할 확률)를 포함한다.
2. 코드가 질문별 **기대 사후 엔트로피**를 계산한다.
   `E[H] = Σ_option P(option) · H(posterior | option)`
3. 현재 엔트로피 대비 감소량(정보 이득)이 가장 큰 질문을 선택한다. 이미 한 질문과 사용자가 답하기 어려운 질문(예: 정확한 시각)은 감점한다.
4. **UI에 질문 이유를 한 줄로 노출한다.** 예: "열차 안인지 역사인지 가르기 위한 질문입니다."
5. 종료 조건(하나라도 만족): 최상위 가설 확률 ≥ 0.6 / 질문 6턴 도달 / 사용자가 "그냥 찾아줘" 의사 표시.

- AC1: 선택 로직은 순수 함수(`selectQuestion(state, candidates)`)이며 단위 테스트가 있다.
- AC2: 질문 이유 문자열이 응답에 포함된다.
- AC3: 이미 답이 확정된 속성(예: 장소 1개로 수렴)에 대한 질문은 나오지 않는다.

### F4. 재구성 타임라인 시각화

화면 우측(모바일은 접이식 패널)에 이동 경로를 **타임라인**으로 보여 준다.

- 노드: 장소 가설(아이콘 + 이름 + 확률 막대). 노드 사이는 이동 순서 화살표.
- 대화가 진행될 때마다 확률 막대가 갱신된다(애니메이션 약하게).
- 확신 낮은 노드는 점선 테두리.
- AC: 사용자가 "카페에서 나와 지하철" 이후 타임라인에 `카페 → 지하철` 두 노드와 순서가 보인다.

### F5. 탐색 라우터 (검색 가능 vs 문의 필요 분리)

확률이 임계값(기본 0.10) 이상인 장소마다 **탐색 채널**을 결정한다. 규칙표는 설정 파일(`config/routing.ts`)로 둔다.

| 장소 kind | 자동 검색 채널 | 직접 문의 |
|---|---|---|
| subway_station, subway_car, bus, airport | 포털기관 분실물 API + 경찰청 습득물 API | 해당 운영기관 분실물센터 안내 |
| street, public_facility, other | 경찰청 습득물 API | 관할 경찰서 안내 |
| cafe, store, restaurant, private_place | (API에 없을 가능성이 높음, 경찰청 검색만 낮은 우선순위로 병행) | **직접 문의 안내 생성(F7)이 주 경로** |

> 위 라우팅은 "가정"이다. 실제 API가 어떤 기관의 보관물을 포함하는지는 활용가이드로 확인하고 규칙표를 수정한다. 확인 전에는 `routing.ts`에 `// TODO: verify with guide`를 남긴다.

- AC1: 탐색 계획 화면에 "자동 탐색 N곳 / 직접 문의 필요 M곳"이 분리되어 표시된다.
- AC2: API 결과가 0건이어도 결과 화면에 빈 화면이 나오지 않고, 문의 안내와 재탐색 알림이 항상 제시된다.

### F6. 검색 실행과 후보 랭킹

- 채널별 API 호출은 **병렬**로 수행한다(`Promise.allSettled`). 한 채널 실패가 전체를 막지 않는다. 실패 채널은 UI에 "일부 조회 실패"로 표시한다.
- 조회 조건은 가설에서 생성: 기간(시간 불확실하면 넓게), 지역 코드, 물품 분류, 색상 등. 모를 때는 조건을 비워 넓게 조회한다.
- 후보 점수(0~1): `score = wA·attr + wT·time + wP·place`
  - `attr`: 물건 속성 일치(분류·색상·브랜드·특징). LLM이 후보별로 0~1과 근거 한 줄을 구조화 출력(배치 호출로 비용 절감).
  - `time`: 분실 추정 시간 윈도우와 습득 일시의 근접도(코드 계산).
  - `place`: 후보의 습득/보관 장소와 가설 장소의 일치도 × 해당 가설 확률(코드 계산).
  - 기본 가중치 `wA=0.5, wT=0.2, wP=0.3`, 설정 파일로 분리.
- 상위 5건을 카드로 표시: 물품명, 습득일, 보관처(연락처 포함, 응답에 있을 때), 점수, **왜 후보인가 / 확인할 점**(LLM 생성, 100자 내외).
- AC1: 랭킹 함수 `rankCandidates()`는 LLM 속성 점수를 입력으로 받고 나머지는 결정론적이다(단위 테스트).
- AC2: 카드의 모든 사실(날짜, 보관처 등)은 API 응답 필드에서만 가져온다. LLM이 새 사실을 만들면 안 된다(프롬프트 규칙 + 출력 스키마에서 사실 필드 제외).

### F7. 직접 문의 안내 생성

API로 조회할 수 없는 장소(카페·매장 등)와 결과가 없을 때를 위한 기능.

- 장소별 **전화/방문 문의 스크립트**(30초 분량): 인사, 방문 시간대, 물건 특징, 연락처 남기는 방법.
- **체크리스트**: 몇 시에 가능성이 높은지, 영업시간 확인, 분실물 신고 등록(안내 링크).
- 모든 안내는 복사 버튼 제공.
- AC: 카페 가설이 있을 때 카페용 스크립트가 생성된다. 스크립트에 사용자 입력에 없는 사실이 포함되지 않는다.

### F8. 재탐색 알림 (능동형)

- 사용자가 알림을 켜면 **검색 조건(구조화된 JSON)**과 **이메일 주소**만 저장한다. 대화 내용은 저장하지 않는다.
- 스케줄러가 주기적으로 같은 조건으로 재조회하고, **이전에 알린 적 없는 새 후보**가 있으면 이메일로 알린다. (알림 채널은 **이메일만** 사용한다. 다른 채널은 구현하지 않는다.)
- 이메일 발송은 `lib/notify.ts`에 `sendEmail()`로 추상화한다. 발송 수단은 Resend 같은 이메일 API 또는 SMTP(예: nodemailer) 중 구현이 쉬운 쪽을 선택한다. 무료 플랜의 발신 도메인·수신자 제한은 시작 전에 확인하고 사용자에게 알린다.
- **구독 확인(옵트인):** 알림 등록 직후 확인 메일을 보내고, 확인 링크를 누른 주소에만 알림을 보낸다. 모든 메일 하단에 **수신거부 링크**(`/api/watch/:id/unsubscribe?token=...`)를 넣는다. 토큰은 서명된 값(HMAC)으로 검증한다.
- 알림 메일 내용: 새 후보 요약(물품명, 습득일, 보관처, 점수, 근거 한 줄)과 서비스 링크. 대화 내용은 포함하지 않는다.
- 같은 주소로의 발송은 하루 최대 3회로 제한하고(스팸 방지), 이미 알린 후보 ID는 중복 발송하지 않는다.
- 보존 기간 14일 후 이메일 주소와 검색 조건을 자동 삭제한다.
- 스케줄러: Vercel Cron 또는 GitHub Actions `schedule`. (무료 플랜의 실행 빈도 제한이 있을 수 있으니 배포 시 확인한다.)
- AC1: 알림 등록 → 확인 메일 → 확인 → (모의 새 후보 주입) → 알림 메일 수신까지 로컬에서 재현 가능한 스크립트(`npm run notify:demo`)가 있다. 실제 발송 대신 개발용 "메일 미리보기/콘솔 출력" 모드도 지원한다.
- AC2: 수신거부 링크를 열면 구독이 즉시 삭제된다.
- AC3: 확인되지 않은 주소에는 알림이 발송되지 않는다.

### F9. 데모 모드

- 화면에 "데모 시나리오" 버튼 3개를 둔다. 각 시나리오는 **사전 검증된 실제 습득물**을 정답으로 갖는다.
- 제작 절차(필수): API에서 최근 등록된 습득물 중 대표 물품(예: 이어폰, 지갑, 우산)을 골라 `demo/scenarios.json`에 **레코드 스냅샷 + 사용자 발화 스크립트**를 저장한다. 시연 전에 실제 API 재호출로 해당 레코드가 아직 조회되는지 확인하는 스크립트(`npm run demo:verify`)를 둔다.
- 스냅샷 폴백: API가 응답하지 않을 때만 스냅샷으로 대체하고, 화면에 "저장된 샘플 데이터" 배지를 표시한다(속이지 않는다).
- AC: `npm run demo:verify`가 3개 시나리오의 정답 레코드가 상위 5건에 포함되는지 검증하고 통과/실패를 출력한다.

### F10. 평가 하네스 (제품 요구사항, 소개자료의 핵심 근거)

§11에 상세. `npm run eval`로 재현 가능해야 하며 결과는 `docs/eval-report.md`로 출력된다.

### F11. 개인정보·안전

- 대화 내용은 서버에 저장하지 않는다(세션 상태는 클라이언트 메모리, 요청마다 전달).
- 로그에 사용자 발화 원문 기록 금지(요청 ID와 상태 요약만).
- 화면 상단에 한 줄 고지: "대화 내용은 저장되지 않으며, 알림을 켠 경우 검색 조건과 이메일 주소만 14일간 보관됩니다."
- 전화번호 등 다른 연락처는 입력받지 않는다. 알림용 이메일 주소만 받으며, 이메일 주소는 로그에 평문으로 남기지 않는다(마스킹).
- 습득물 API 응답에 포함된 정보는 표시 외 용도로 저장하지 않는다(평가용 스냅샷은 `eval/fixtures`에 로컬 보관, 레포 공개 시 포함 여부를 사용자에게 확인).

---

## 5. 에이전트 아키텍처

```
사용자 발화
   │
   ▼
[1 Extract]  LLM(구조화 출력) → 장소/순서/시간/물건속성/확신수준/증거등급
   │
   ▼
[2 Update]   코드: updatePosterior(), route 갱신
   │
   ▼
[3 Decide]   코드: 종료 조건 판단
   │   ├─ 계속 → [4 Ask]  LLM이 후보질문+우도 생성 → 코드가 정보이득으로 선택 → 질문+이유 출력
   │   └─ 종료 → [5 Plan]
   ▼
[5 Plan]     코드: 라우팅 규칙표로 장소별 채널 결정 (자동검색 / 직접문의)
   │
   ├──► [6 Search]  코드: API 병렬 호출 (allSettled) → 후보 풀
   │        │
   │        ▼
   │     [7 Rank]   LLM: 후보별 속성 일치 0~1 + 근거(배치)  →  코드: 최종 점수
   │
   └──► [8 Guide]   LLM: 문의 스크립트·체크리스트 생성 (입력에 없는 사실 금지)
        │
        ▼
     결과 화면 + [9 Watch] 재탐색 알림 등록
```

**LLM과 코드의 역할 분리 원칙(문서·소개자료에 그대로 사용):**

| LLM 담당 | 코드 담당 |
|---|---|
| 자연어 → 구조화 추출 | 확률 갱신·정규화 |
| 후보 질문 생성, 답변 우도 추정 | 정보 이득 계산·질문 선택·종료 판단 |
| 후보 속성 일치 판단 + 근거 문장 | 시간/장소 점수, 최종 랭킹 |
| 문의 스크립트 작성 | 라우팅 규칙, API 호출, 알림 스케줄 |

---

## 6. 기술 스택 (권장, 이견 있으면 사용자에게 질문)

- **Next.js (App Router) + TypeScript**, Vercel 배포, Tailwind CSS
- LLM: Anthropic Claude API. 호출은 `lib/llm.ts` 한 곳으로 추상화하고 모델명은 환경변수(`LLM_MODEL`)로 둔다. 구조화 출력은 tool use(JSON schema) 방식으로 강제한다.
- 상태: 대화 세션은 stateless(클라이언트가 `CaseState`를 매 요청에 전달). 알림 구독(이메일, 검색 조건, 확인 여부, 이미 알린 후보 ID, 만료일)만 저장 → Supabase(Postgres) 또는 Vercel KV 중 간단한 쪽.
- 이메일: 이메일 API 또는 SMTP (§4 F8). 알림 채널은 이메일만 사용한다.
- 테스트: Vitest (코어 로직 단위 테스트), 평가 스크립트는 `tsx`로 실행.
- 외부 API: 공공데이터포털(data.go.kr) 경찰청 분실물/습득물 계열 OpenAPI (XML 응답 가능성 → 파서 필요).

### 6.1 데이터 소스 (확인된 사실과 미확인 사항 구분)

확인된 것:
- 공공데이터포털에 경찰청 "분실물/습득물 정보 조회 서비스"(LostGoodsInfoInqireService)와 포털기관 분실물 서비스(LosfundInfoInqireService)가 존재한다. 후자는 경찰 외 지하철·공항·쇼핑몰 등 포털기관 보관 정보를 통합 조회한다고 설명돼 있다.
- 요청 파라미터에 등록일 범위(START_YMD, END_YMD), 색상 코드(COL_CD), 지역구분 코드(FD_LCT_CD) 등이 존재한다(휴대폰 조회 서비스 명세 기준).
- 응답 포맷은 XML이다. 서비스 이용에는 활용신청과 인증키가 필요하다.

**미확인(구현 전 활용가이드로 반드시 확인):**
- 각 서비스의 정확한 엔드포인트, 필수/선택 파라미터, 응답 필드명, 이미지 URL 제공 여부, 호출 제한량
- 포털기관 서비스에 실제로 포함된 기관 목록(지하철 운영사별 포함 여부)

**규칙:** 응답 필드를 추측해 코드를 짜지 않는다. 명세 확인 전에는 `fixtures/`의 샘플과 `// TODO: verify field` 주석으로 작성하고, 사용자에게 가이드 확인을 요청한다. 어댑터는 `lib/sources/`에 채널별로 두고 공통 인터페이스 `LostItemSource`를 구현한다.

---

## 7. 데이터 모델 (TypeScript)

```ts
type Confidence = 'high' | 'medium' | 'low';
type PlaceKind =
  | 'cafe' | 'store' | 'restaurant' | 'private_place'
  | 'subway_station' | 'subway_car' | 'bus' | 'airport'
  | 'street' | 'public_facility' | 'other';
type Evidence = 'strong_for' | 'weak_for' | 'neutral' | 'weak_against' | 'strong_against';

interface Place {
  id: string;
  kind: PlaceKind;
  label: string;                 // 예: "카페", "2호선 열차 내부"
  timeWindow?: { from?: string; to?: string; fuzzy: boolean };
  weight: number;                // 정규화된 확률 (코드만 수정)
  confidence: Confidence;        // 사용자 발화 기반 초기 확신
}

interface ItemAttributes {
  category?: string; color?: string; brand?: string;
  features?: string[];           // 특징 (스티커, 흠집 등)
  confidenceNote?: string;
}

interface QuestionRecord { id: string; text: string; reason: string; answer?: string }

interface CaseState {
  places: Place[];
  route: string[];               // Place.id 순서 (확신 낮으면 일부만)
  item: ItemAttributes;
  lostDate?: { from?: string; to?: string; fuzzy: boolean };
  region?: string;               // 시/도·구 수준
  asked: QuestionRecord[];
  turn: number;
  status: 'collecting' | 'planning' | 'done';
}

interface ExtractionResult {     // LLM 출력 스키마
  places: Array<Pick<Place,'kind'|'label'|'timeWindow'|'confidence'> & { evidence?: Evidence }>;
  route: string[];               // label 기준 순서, 코드가 id로 매핑
  item: ItemAttributes;
  lostDate?: CaseState['lostDate'];
  region?: string;
  userWantsSearchNow: boolean;
  corrections: string[];         // 정정 내용
}

interface CandidateQuestion {
  text: string;
  reason: string;
  answerOptions: Array<{ label: string; likelihood: Record<string /*placeId*/, number> }>;
}

interface LostItemRecord {       // 정규화된 후보 (필드명은 API 명세 확인 후 확정)
  sourceId: string; channel: string; name: string; category?: string;
  color?: string; foundDate?: string; foundPlace?: string;
  storagePlace?: string; contact?: string; description?: string; raw: unknown;
}

interface RankedCandidate {
  record: LostItemRecord; score: number;
  parts: { attr: number; time: number; place: number };
  rationale: string;             // LLM 생성, 사실 필드 인용 금지
}
```

---

## 8. 프롬프트 설계 규칙

모든 프롬프트는 `prompts/` 폴더에 파일로 분리하고, 사용 목적·입출력 스키마·금지사항을 파일 상단 주석에 적는다.

공통 규칙:
- 출력은 JSON schema를 따른다. 자유 서술 금지(스크립트·근거 문장 필드 제외).
- **확률·점수 수치를 임의로 만들지 않는다.** 증거 등급(열거형)과 우도만 반환한다. 우도는 "추정"임을 전제로 한다.
- **입력에 없는 사실을 만들지 않는다.** 사용자가 말하지 않은 장소·시간·물건 특징을 채우지 않는다. 모르면 비워 둔다.
- 사용자 말이 모호하면 모호한 그대로 `confidence: low`로 기록한다.
- 질문은 한 번에 하나, 한 문장, 예/아니오 또는 짧은 선택으로 답할 수 있게 한다. 기억이 흐린 사용자를 압박하는 표현 금지("정확히", "반드시" 금지).
- 한국어 존댓말, 짧고 차분한 어조.

---

## 9. API 라우트

| 메서드/경로 | 입력 | 출력 |
|---|---|---|
| `POST /api/chat` | `{ state: CaseState, message: string }` | `{ state, reply, question?: {text, reason}, done: boolean }` |
| `POST /api/plan` | `{ state }` | `{ plan: { auto: ChannelPlan[], manual: ManualPlan[] } }` |
| `POST /api/search` | `{ state, plan }` | `{ candidates: RankedCandidate[], channelStatus: Record<string,'ok'|'failed'|'empty'> }` |
| `POST /api/guide` | `{ state, places }` | `{ scripts: Script[], checklist: string[] }` |
| `POST /api/watch` | `{ queryJson, email: string }` | `{ id, expiresAt, confirmationSent: true }` (확인 메일 발송) |
| `GET /api/watch/:id/confirm?token=...` | 서명 토큰 | 구독 활성화 후 확인 페이지 |
| `GET /api/watch/:id/unsubscribe?token=...` | 서명 토큰 | 구독 즉시 삭제 후 안내 페이지 |
| `DELETE /api/watch/:id` | 서명 토큰 | 204 |
| `GET /api/cron/rescan` | cron 헤더 인증 | 신규 후보 이메일 발송 결과(발송 건수, 실패 건수) |
| `GET /api/demo/scenarios` | - | 데모 시나리오 목록 |

서버에서 환경변수 비밀값은 클라이언트로 노출하지 않는다. cron 라우트는 비밀 토큰 헤더로 보호한다.

---

## 10. UI 명세

모바일 우선 단일 페이지, 3개 영역.

1. **상단 바**: 서비스명, 개인정보 고지 한 줄, "데모 시나리오" 메뉴.
2. **재구성 화면(메인)**: 데스크톱은 좌측 채팅 + 우측 타임라인, 모바일은 채팅 + 접이식 타임라인. 질문 말풍선 아래에 이유 한 줄. 입력창 옆 "그냥 찾아줘" 버튼(F3 종료 조건).
3. **결과 화면**: 탭 2개 `자동 탐색 결과 (N)` / `직접 문의 필요 (M)`.
   - 자동 탐색: 후보 카드(점수, 근거, 보관처, 복사/전화 안내), 채널별 상태 배지(성공/일부 실패/0건).
   - 직접 문의: 장소별 스크립트 + 체크리스트 + 복사 버튼.
   - 하단: "새 습득물이 올라오면 알려 드릴까요?" 알림 등록 카드.

접근성: 대비 4.5:1 이상, 키보드 조작 가능, 이미지에는 alt. (이 프로젝트는 접근성 시연이 목적은 아니지만 공공 서비스 품질 기준을 지킨다.)

빈 상태/오류 상태는 반드시 설계한다: API 실패, 0건, LLM 오류 시 사용자에게 다음 행동(문의 안내/재시도)을 보여 준다.

---

## 11. 평가 설계 (`eval/`)

목적: "대화 재구성이 입력 그대로 키워드 검색보다 낫다"를 수치로 증명한다. 결과가 기대와 달라도 **그대로 보고한다**(조작 금지, 한계 명시).

### 11.1 데이터

1. API에서 습득물 레코드 N건(권장 30~50)을 수집해 `eval/fixtures/records.json`에 저장한다. 같은 지역·기간의 다른 레코드도 함께 수집해 **방해 후보 풀(distractor pool)**로 쓴다.
2. 정답 레코드마다 LLM이 "참 이야기(true story)"를 합성한다: 실제 분실 장소·이동 경로·시간·물건 특징(레코드와 일치).
3. **불확실한 사용자 시뮬레이터**(LLM)가 참 이야기를 일부 잊거나 혼동한 채 답한다(예: 장소 2개 혼동, 시간 ±1시간, 색상 모호). 혼동 정도는 `eval/personas.json`에 3단계(low/mid/high)로 정의한다.

### 11.2 비교 대상

- **Baseline:** 사용자의 첫 발화 하나에서 키워드(장소·분류)를 뽑아 한 번 검색 후 랭킹 (대화 재구성 없음)
- **Proposed:** 본 서비스의 전체 파이프라인 (최대 6턴)

두 방식 모두 동일한 후보 풀과 동일한 랭킹 가중치를 사용한다(차이를 대화 재구성 한 가지로 고정).

### 11.3 지표

- **Hit@5**: 정답 레코드가 상위 5건에 포함되는 비율
- **MRR**: 정답의 평균 역순위
- **평균 질문 턴 수**
- **탐색 범위 축소율**: (초기 후보 장소 수 − 최종 우선 탐색 장소 수) / 초기 후보 장소 수
- (선택) 혼동 정도별 Hit@5

### 11.4 산출물

- `npm run eval` → `docs/eval-report.md` + `docs/eval-results.csv` + 소개자료에 바로 쓸 표
- 재현성: 시드 고정, LLM 응답 캐시(`eval/cache/`), 실행 비용 추정치를 리포트 상단에 기록
- 한계 명시: 시뮬레이션 사용자는 실제 사용자와 다르다는 점, 정답 레코드가 실제 습득물이라는 점

---

## 12. 시연 시나리오 (5분, 화면 녹화)

| 시간 | 장면 | 보여 줄 것 |
|---|---|---|
| 0:00–0:30 | 문제 제기 | 기존 방식은 "정확한 장소를 입력"해야 함 → 사용자가 기억이 흐린 상황 |
| 0:30–2:00 | 대화 재구성 | 모호한 첫 발화 → 가설 2개 생성 → 질문 이유 노출 → 타임라인 확률 변화 |
| 2:00–3:15 | 탐색 계획·결과 | 자동 탐색 N곳 + 직접 문의 필요 1곳, 실제 API 후보 카드, 점수 근거 |
| 3:15–4:00 | 문의 안내 + 알림 | 카페 문의 스크립트 복사, 알림 등록 |
| 4:00–4:40 | 평가 근거 | Hit@5 비교 표 (baseline vs proposed) |
| 4:40–5:00 | 기대효과·마무리 | 한계와 확장 |

시연 조건: 실제 배포 URL에서 진행, F9로 사전 검증된 시나리오 사용, 화면 해상도 1920×1080 이상.

---

## 13. 제출물 체크리스트 (Claude Code가 만들 수 있는 것 / 사용자가 직접 할 것)

| 제출물 | 담당 | 비고 |
|---|---|---|
| ⑤ 구현 결과물 (소스 ZIP + README) | Claude Code | `README.md`: 소개, 실행 방법, 환경변수, 배포 URL, GitHub 저장소 링크, 데모 방법, 평가 재현 방법. 소스 ZIP은 `npm run pack`(§17.6)으로 생성 |
| 아키텍처 문서 | Claude Code | `docs/architecture.md` (mermaid 다이어그램 포함) |
| 평가 리포트 | Claude Code | `docs/eval-report.md` |
| 스크린샷 세트 | Claude Code(playwright) 또는 사용자 | `docs/screens/` |
| ③ 소개자료 초안 텍스트 | Claude Code | 목차: 개발 목적 / 서비스 소개 / AI 기술 활용 / 서비스 구현 / 기대효과, 10쪽 이내 |
| ④ 시연 영상 | **사용자** | 위 §12 스크립트(`docs/demo-script.md`)로 직접 화면 녹화 |
| ①② 신청서·동의서 | **사용자** | 지정 양식 작성 (팀 참가 시 전원) |
| 제출 이메일 | **사용자** | `[AI 공모전] 작품명_참가자명`, sjcusw@sjcu.ac.kr, ZIP 구성은 요강 따름 |

---

## 14. 개발 일정과 단계별 완료 정의 (DoD)

| 기간 | Phase | 완료 정의 |
|---|---|---|
| 11/23–11/30 | P0 기반 | GitHub `Lost-and-Found` 원격 연결·첫 push·CI 동작(§17), API 활용신청·키 확보, 어댑터 1개 이상 fixtures로 동작, `updatePosterior`·`selectQuestion` 구현 및 단위 테스트 통과, F1 추출 프롬프트 동작 |
| 12/01–12/10 | P1 MVP | F1~F7 end-to-end 동작, 타임라인 UI, 결과 화면, Vercel 배포, 실제 API 호출 성공 |
| 12/11–12/17 | P2 검증 | F8 알림, F9 데모 시나리오 검증 통과, F10 평가 실행·리포트, README, 오류/빈 상태 처리. **12/17 코드 프리즈** |
| 12/18–12/24 | P3 제출 | 소개자료, 시연 영상, 서류, ZIP, 제출 (12/24 목표) |
| 12/25–12/31 | 예비 | 보완·재제출 대비 |

각 Phase 종료 시 Claude Code는 달성/미달 항목과 리스크를 요약해 사용자에게 보고하고, `docs/DEVLOG.md`에 기록한 뒤 **Phase 태그를 붙여 push**한다(§17).

---

## 15. 리스크와 대응

| 리스크 | 대응 |
|---|---|
| API 승인 지연 | 즉시 활용신청, 그동안 fixtures로 개발, 어댑터 인터페이스 분리 |
| API 응답 형식 불명확 | 명세 확인 전 추측 금지, TODO 표시 후 사용자에게 확인 요청 |
| 시연 중 정답 후보 없음 | F9 사전 검증 스크립트 + 스냅샷 폴백(배지 표시) |
| 카페 등 비공개 장소는 데이터 없음 | F5/F7로 문의 안내를 주 경로로 설계 |
| LLM 환각 | 사실 필드는 API에서만, 확률·점수는 코드, 입력에 없는 사실 금지 프롬프트 |
| LLM 지연·비용 | 후보 속성 판단은 배치 호출, 평가는 캐시, 모델은 환경변수로 교체 가능 |
| 평가가 "합성 사용자"라는 한계 | 리포트에 한계 명시, 가능하면 사용자 본인과 지인 3~5명의 실제 대화 로그(동의 하에)를 보조 사례로 추가 |
| 1인 개발 일정 초과 | P1 이후 신규 기능 추가 금지(범위 동결), 이미지 매칭은 선택 확장 |

---

## 16. Claude Code 작업 지침

**원칙**
1. 위 순서대로 Phase 단위로 진행하고, Phase마다 테스트를 돌려 통과한 뒤 커밋하고 **GitHub `Lost-and-Found` 저장소에 push**한다. 커밋·push 규칙은 §17을 따른다.
2. 코어 로직(`updatePosterior`, `selectQuestion`, `rankCandidates`, 라우터)은 **순수 함수 + 단위 테스트**로 먼저 만든다.
3. LLM 호출은 `lib/llm.ts` 외부에서 직접 하지 않는다. 모든 LLM 출력은 스키마 검증(zod 등) 후 사용하고, 검증 실패 시 1회 재시도 후 사용자에게 안전한 오류를 보인다.
4. 비밀값은 `.env.local`, 레포에 커밋하지 않는다. `.env.example`을 제공한다.
5. 외부 API 응답 필드를 추측하지 않는다(§6.1).
6. UI에는 항상 빈 상태·오류 상태·로딩 상태를 구현한다.

**제안 레포 구조**
```
/.github/workflows  (ci.yml: lint·typecheck·test, 선택: rescan.yml)
/scripts        (pack.ts: 제출용 소스 ZIP 생성)
/app            (Next.js 페이지, /api 라우트)
/lib
  /core         (posterior.ts, question.ts, rank.ts, routing.ts)  ← 순수 로직
  /sources      (LostItemSource 구현: police.ts, portal.ts, mock.ts)
  llm.ts  notify.ts  schema.ts
/prompts        (extract.md, questions.md, rank.md, guide.md)
/config         (routing.ts, weights.ts)
/demo           (scenarios.json, verify.ts)
/eval           (fixtures/, personas.json, run.ts, cache/)
/docs           (architecture.md, eval-report.md, demo-script.md, screens/)
/tests
```

**사용자에게 물어볼 것 (시작 전/해당 시점에)**
1. 공공데이터포털 활용신청과 인증키 발급 완료 여부 및 키 전달 방법
2. Anthropic API 키, 사용할 모델명
3. 이메일 발송 수단 선택(이메일 API vs SMTP)과 발신 주소, 발송에 쓸 키/계정 (알림 채널은 이메일만 사용)
4. **GitHub `Lost-and-Found` 저장소의 정확한 URL(소유자/저장소명)과 push 인증 방법**, 저장소 공개 여부, Vercel 계정 (평가 fixtures 포함 여부 포함) — §17
5. API 활용가이드(.hwp/.docx)의 필드 명세 제공 — 어댑터 작성에 필요

**하지 말 것**
- 확률/점수를 LLM이 직접 산출하게 하기
- 대화 내용을 서버에 저장하거나 로그로 남기기
- 사용자 입력에 없는 사실로 문의 스크립트나 후보 근거를 채우기
- 데모 데이터를 실제 조회 결과인 것처럼 표시하기(스냅샷은 배지 필수)
- MVP 밖 기능(회원가입, 이미지 매칭 등)을 P1 종료 전에 시작하기

**완료 판정 체크리스트 (제출 전)**
- [ ] 배포 URL에서 대표 시나리오가 처음부터 끝까지 동작한다
- [ ] `npm test` 전체 통과
- [ ] `npm run demo:verify` 3개 시나리오 통과
- [ ] `npm run eval` 결과가 `docs/eval-report.md`에 기록됨
- [ ] API 0건/실패/LLM 오류 상태에서 빈 화면이 없다
- [ ] README만 보고 제3자가 로컬 실행·배포·평가 재현을 할 수 있다
- [ ] 개인정보 고지가 UI에 표시되고, 서버에 대화 원문이 남지 않는다
- [ ] 알림이 이메일로만 동작하고, 확인(옵트인)과 수신거부가 동작한다
- [ ] `git status`가 깨끗하고 `origin/main`과 로컬 `main`이 일치한다(모든 작업이 push됨)
- [ ] 제출 버전에 태그 `v1.0-submission`이 있고, `npm run pack`으로 만든 ZIP에 비밀값·`node_modules`가 없다
- [ ] 저장소 접근 방식(공개 또는 심사자 접근 가능)이 README의 링크와 일치한다

---

## 17. 저장소 운영 (Git / GitHub `Lost-and-Found`)

모든 작업물은 GitHub 저장소 **Lost and Found**(저장소 슬러그 `Lost-and-Found`, GitHub는 이름의 공백을 하이픈으로 바꾼다)에 **지속적으로 커밋·push하여 저장**한다. 로컬에만 남은 작업은 "저장되지 않은 것"으로 본다.

### 17.1 시작 시 설정 (P0 첫 작업)

1. `git remote -v`로 원격을 확인한다. 없으면 **사용자에게 저장소 URL(소유자/저장소명)을 물어** `origin`으로 연결한다. URL을 추측하지 않는다.
2. 기본 브랜치는 `main`. 로컬 저장소가 없으면 `git init` 후 첫 커밋(PRD.md, README 초안, `.gitignore`, `.env.example`)을 만들어 push한다.
3. push 인증이 필요하면 사용자에게 `gh auth login` 또는 토큰 설정을 안내한다. **인증이 안 돼도 작업을 멈추지 말고 로컬 커밋을 계속**하며, 인증 완료 후 밀린 커밋을 모두 push한다. 인증 문제는 Phase 보고에 반드시 적는다.
4. 저장소가 비어 있지 않으면 먼저 `git pull --rebase`로 맞춘 뒤 시작한다. 기존 내용을 덮어쓰지 않는다.

### 17.2 `.gitignore` (커밋 금지)

- `node_modules/`, `.next/`, `.vercel/`, `coverage/`, `dist/`, `*.log`
- `.env`, `.env.*` (단 `.env.example`은 커밋)
- `eval/cache/` (LLM 응답 캐시, 용량이 큼. 재현 방법은 README에 기재)
- `eval/fixtures/raw/` (API 원본 응답). 정제된 평가 데이터(`eval/fixtures/records.json`)는 커밋한다. 커밋 전에 개인 식별이 가능한 필드가 없는지 확인하고, **저장소를 공개로 할 경우 fixtures 포함 여부를 사용자에게 확인**한다.

### 17.3 커밋 규칙

- 작은 단위로 자주 커밋한다. 한 커밋은 한 가지 변경(기능, 수정, 문서, 테스트)만 담는다.
- Conventional Commits: `feat:` `fix:` `test:` `docs:` `refactor:` `chore:`. 제목은 한 줄, 한국어 가능. 예: `feat(core): 가설 사후확률 갱신 구현`, `test(core): selectQuestion 정보이득 케이스 추가`.
- **테스트가 깨진 상태로 `main`에 커밋하지 않는다.** 작업 중 임시 커밋은 작업 브랜치에서만 한다.
- 커밋 전 `git diff --cached`로 비밀값(API 키, 토큰, 이메일 계정 비밀번호)이 섞이지 않았는지 확인한다. **이미 push된 비밀값은 history를 고치지 말고 즉시 해당 키를 폐기·재발급하도록 사용자에게 알린다.**

### 17.4 push 주기 ("지속적으로 저장")

- **의미 있는 작업 단위(기능 하나, 모듈 하나, 문서 하나)를 완료할 때마다 push**한다.
- **작업 세션을 끝내기 전에 반드시 push**한다. 작업한 날에는 최소 1회 push한다.
- Phase 종료 시: 테스트 통과 → `docs/DEVLOG.md`에 달성/미달/리스크 기록 → 태그 → push (`git push && git push --tags`).
- 이미 push한 커밋에 대해 `--force`, `reset --hard`, history 재작성을 하지 않는다. 되돌릴 때는 `git revert`를 쓴다.
- push가 거부되면(원격이 앞선 경우) `git pull --rebase` 후 다시 push한다. 충돌이 나면 임의로 한쪽을 버리지 말고 사용자에게 보고한다.

### 17.5 브랜치와 태그

- `main`: 항상 동작하는 상태 유지, Vercel 배포 연결 대상.
- 작업 브랜치: `feat/<짧은-이름>`, `fix/<짧은-이름>`. 테스트 통과 후 `main`에 병합한다(PR 사용 권장, 1인 개발이므로 셀프 병합 가능).
- Phase 태그: `p0-base`, `p1-mvp`, `p2-freeze`, 제출본 `v1.0-submission`.
- 코드 프리즈(12/17) 이후에는 버그 수정과 문서 변경만 허용한다.

### 17.6 CI와 제출용 ZIP

- `.github/workflows/ci.yml`: push·PR마다 install → lint → typecheck → `npm test`를 실행한다. 실패 시 `main` 병합을 보류한다.
- (선택) `.github/workflows/rescan.yml`: 알림 재탐색 스케줄러를 GitHub Actions `schedule`로 실행하는 대안(§4 F8). 비밀값은 GitHub Secrets에 넣는다.
- `npm run pack`: `git archive`로 **커밋된 파일만** 담은 제출용 소스 ZIP을 `dist/`에 만든다. 추적되지 않는 파일(`.env`, `node_modules`)이 들어가지 않는다는 점을 확인한다. 제출 시 ZIP 내부 파일명과 ZIP 이름은 공모전 요강 형식(`AI공모전_작품명_참가자명.zip`)을 따르도록 사용자에게 작품명·참가자명을 확인해서 만든다.
- `docs/SUBMISSION.md`: GitHub 저장소 링크, 서비스 실행 URL, 실행 방법 요약(요강의 "구현 결과물 안내 파일" 용도).

### 17.7 저장소에 반드시 남길 것

| 위치 | 내용 |
|---|---|
| `README.md` | 소개, 실행·배포·평가 재현 방법, 환경변수, 데모 방법 |
| `docs/architecture.md` | 아키텍처 다이어그램과 LLM/코드 역할 분리 |
| `docs/eval-report.md`, `docs/eval-results.csv` | 평가 결과 (실제 결과 그대로) |
| `docs/DEVLOG.md` | Phase별 진행 기록 (제출자료 근거) |
| `docs/screens/` | 주요 화면 스크린샷 |
| `docs/demo-script.md` | 시연 영상 스크립트 |
| `docs/SUBMISSION.md` | 제출용 안내 (링크, 실행 방법) |
| `PRD.md` | 본 문서 (변경 시 변경 이력 기록) |

### 17.8 저장소 접근성 주의

심사자가 GitHub 링크로 열람할 수 있어야 한다. 저장소가 비공개면 심사자가 볼 수 없으므로, **공개로 할지 비공개 + ZIP 제출로 할지를 사용자에게 먼저 확인**한다(어느 쪽이든 소스 ZIP은 제출물에 포함). 공개 시에는 비밀값 점검(17.3)을 push 전마다 수행한다.
