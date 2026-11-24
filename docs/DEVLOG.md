# DEVLOG

PRD §14 일정에 따른 Phase별 진행 기록.

## P0 기반 (2026-11-23)

### 달성

- GitHub 저장소(`ho64011-cmd/Lost-and-Found`) 연결, 커밋 단위로 지속 push, CI(lint/typecheck/test) 통과 확인
- Next.js 16 + TypeScript + Tailwind + Vitest 스캐폴드 (`npm run build` 성공)
- `CaseState` 데이터 모델(§7)과 LLM 출력 zod 스키마(§8 프롬프트 규칙 반영) 작성
- 코어 순수 로직 구현 + 단위 테스트 56개 전부 통과:
  - `updatePosterior` (F2) — 증거등급→고정배수→정규화, 결정론적, 합 1 (오차 1e-9)
  - `selectQuestion` (F3) — 기대 사후 엔트로피로 정보이득 계산, 이미 물은 질문 제외, 어려운 질문 감점
  - `planRouting` (F5) — `config/routing.ts` 규칙표 기반 자동 탐색/직접 문의 분리
  - `rankCandidates` (F6) — attr(LLM 입력값) + time/place(코드 계산) 가중합
  - `applyExtraction` / `shouldStopAsking` — F1 추출 결과를 `CaseState`에 반영, 종료조건 판단
- `lib/sources`: `LostItemSource` 공통 인터페이스 + `mock.ts`(fixtures 4건)로 파이프라인 검증. `police.ts`/`portal.ts`는 활용가이드 확인 전까지 스텁(`TODO: verify with guide`)
- `lib/llm.ts`: Anthropic 구조화 출력(tool use) 래퍼. zod 검증 실패 시 1회 재시도. `prompts/extract.md`, `prompts/questions.md` 작성
- `POST /api/chat`: Extract → Update → Decide → Ask 전체 연결 (F1~F3 뼈대)

### 미달 / 다음 Phase(P1)로 이동

- `/api/chat`의 실제 Anthropic API 호출 검증 — `ANTHROPIC_API_KEY`가 아직 `.env.local`에 없어 실행 전 확인 필요
- 공공데이터포털 인증키 미발급으로 `police.ts`/`portal.ts` 미구현 (현재 `mock.ts` fixtures로 대체)
- `/api/plan`, `/api/search`, `/api/guide`, `/api/watch` 라우트
- 타임라인 UI(F4), 결과 화면(F5/F6/F7 UI), 데모 모드(F9), 평가 하네스(F10), 알림(F8)

### 리스크

- 공공데이터포털 활용신청 승인 지연 시 P1 일정에 영향. 어댑터 인터페이스가 이미 분리되어 있어 승인 즉시 `police.ts`/`portal.ts`만 교체하면 된다
- `/api/chat`의 실제 LLM 호출은 API 키가 없어 아직 검증되지 않았다. 구조화 출력 스키마·재시도 로직은 코드 레벨에서 준비돼 있으나, 실제 모델 응답 품질은 키 확보 후 확인이 필요하다

### P0 추가 진행 (같은 날, 키 확보 후)

- `ANTHROPIC_API_KEY` 확보 후 `/api/chat` 실제 호출 3턴 검증 완료 (카페/지하철 가설 생성 → route 기록 → 증거 반영 → "그냥 찾아줘" 종료까지 end-to-end 확인). 간헉적 스키마 검증 실패 1건 발견 → `ExtractionResultSchema`의 보조 필드(route/userWantsSearchNow/corrections)에 기본값을 둬서 완화
- 사용자가 공유한 OpenAPI 활용가이드 PDF 2건(`docs/guides/`)을 확인한 결과, PRD가 가정한 "포털기관 통합 서비스"는 존재하지 않고 **경찰청 습득물정보조회서비스(LosfundInfoInqireService)** 단일 기관 서비스만 확인됨. `portal.ts`는 근거 없는 채널로 남겨두고, `police.ts`를 이 서비스의 실제 XML API 호출로 교체
- `DATA_GO_KR_SERVICE_KEY` 확보 후 실제 호출 시 403(`SERVICE_KEY_IS_NOT_REGISTERED_ERROR`) 발생 → 원인은 (1) `.env.local` 값에 섞인 공백 (2) 이미 URL-인코딩된 "Encoding" 키를 코드가 다시 인코딩한 이중 인코딩이었다. `normalizeServiceKey()`로 공백 제거 + 인코딩 여부 자동 판별하도록 수정. 추가로 `fast-xml-parser`가 `resultCode "00"`을 숫자로 파싱해 성공 응답을 실패로 오판하던 버그도 `parseTagValue: false`로 수정. 실제 호출로 검증 완료(지갑 검색 20건, 당일 습득물 포함)
- `portal_lostfund` 채널은 미구현 상태 유지(근거 문서 없음) — Promise.allSettled 구조상 라우팅/검색 파이프라인 전체는 정상 동작

## P1 MVP (2026-11-23)

### 달성

- `lib/apiSchemas.ts`: CaseState/ChannelPlan/ManualPlan zod 스키마를 라우트 공통으로 분리
- F6 속성채점(`scoreCandidateAttributes`, `prompts/rank.md`), F7 문의스크립트(`generateGuideScripts`, `prompts/guide.md`) LLM 함수 추가 — 둘 다 입력에 없는 사실을 만들지 않도록 프롬프트 규칙 적용
- `lib/core/search.ts`: F6 실행 오케스트레이터. 자동 채널을 `Promise.allSettled`로 병렬 조회하고, LLM 채점 실패 시에도 time/place 점수만으로 결과를 계속 제공(빈 화면 금지, AC2)
- `POST /api/plan`, `/api/search`, `/api/guide` 라우트 구현 (§9)
- UI 전체 구현: `components/ChatPanel.tsx`(질문+이유, "그냥 찾아줘"), `components/Timeline.tsx`(F4, 확률 막대/점선 테두리/이동경로 화살표), `components/ResultsScreen.tsx`(F5/F6/F7, 자동탐색/직접문의 탭, 채널 상태 배지, 빈 상태)
- `app/page.tsx`: collecting → loading → results 전체 플로우 오케스트레이션, 각 단계 오류를 배너로 표시(빈 화면 없음)
- **브라우저로 실제 시나리오 전체 검증 완료**: "카페였던 것 같기도 하고 지하철이었던 것 같아요" → 가설 생성+질문 → "그냥 찾아줘" → 실제 경찰청 API 검색(5건) + LLM 채점/랭킹 + 카페 문의 스크립트까지 end-to-end 확인. 채널 상태 배지("경찰청 습득물: 정상 / 포털기관 분실물: 조회 실패")도 의도대로 표시됨

### 발견한 이슈

- F6 LLM 채점 호출이 간헉적으로 실패하는 사례 관찰(네트워크/모델 변동으로 추정). `executeSearch`의 catch 폴백이 의도대로 동작해 화면은 깨지지 않았지만(점수만 time/place 기준으로 낮게 표시), 재현을 위해 `console.error`로 기술 오류 로깅 추가. 추후 재시도 횟수 조정이 필요할 수 있음(P2 검토 대상)

### 미달 / 다음 Phase(P2)로 이동

- F8 재탐색 알림(구독/확인메일/수신거부), F9 데모 모드, F10 평가 하네스
- 상단바 "데모 시나리오" 메뉴는 F9와 함께 구현 예정(현재 미포함)

### Vercel 배포 (같은 날)

- https://lost-and-found-delta-brown.vercel.app 배포 완료. 실제 브라우저로 전체 시나리오(F1~F7) 재검증 완료
- 배포 직후 `/api/chat`이 100% 502로 실패 — 원인은 Vercel 환경변수 `ANTHROPIC_API_KEY` 값에 줄바꿈과 `LLM_MODEL=...`이 함께 들어가 Anthropic SDK가 "is not a legal HTTP header value" 오류를 던진 것. 원인 조사 중 임시 디버그 코드로 상세 오류를 노출했다가 **API 키 일부가 공개 HTTP 응답에 잠깐 노출되는 보안 사고가 있었다** — 즉시 디버그 코드를 되돌려 push했고(git 커밋 이력에는 키가 남지 않음), 사용자에게 키 폐기·재발급을 안내해 조치 완료
- 환경변수를 정리(키 값만 단독으로 재설정)하고 재배포 후 정상 동작 확인
- F1 LLM 호출이 간헉적으로(관찰상 약 20~25%) 스키마 검증에 실패하는 현상을 프로덕션에서도 확인(로컬에서도 동일 관찰) — PRD §16의 "1회 재시도" 정책(서버 쪽)은 그대로 유지하되, 사용자가 수동으로 다시 입력하지 않도록 클라이언트에서 502 응답 시 동일 요청을 1회 자동 재전송하도록 보강

## P2 (2026-11-23)

### 달성

- **F9 데모 모드**: 실제 API에서 대표 습득물 3건(지갑-카페/지하철, 이어폰-지하철, 우산-버스) 선정해 `demo/scenarios.json`에 스냅샷+발화 스크립트 저장. `npm run demo:verify`로 3건 모두 상위 5건 내(1위) 포함 확인. `GET /api/demo/scenarios` + 상단바 데모 버튼 3개로 F1~F7 전체 자동 재생 구현, 브라우저로 "우산-버스" 시나리오 끝까지 검증(타겟 레코드 2위로 포함)
- **F10 평가 하네스**: `eval/collect-fixtures.ts`로 실제 API에서 10개 분류 77건 수집(카테고리별 최대 8건 캡). `eval/run.ts`가 레코드마다 LLM으로 "참 이야기"를 합성하고, 3단계 혼동 페르소나(low/mid/high)로 사용자 시뮬레이터를 돌려 baseline(키워드 1회 검색) vs proposed(최대 6턴 전체 파이프라인)를 비교. 시간/비용 제약으로 대상 레코드는 8건으로 축소(사용자 승인). `docs/eval-report.md` + `docs/eval-results.csv` 생성
  - 결과를 있는 그대로 보고: Hit@5/MRR이 두 방식 모두 100%/1.000으로 동일하게 나왔다. 원인은 평가용 후보 풀을 분류별 ≤8건으로 좁혀 채점한 설계상 baseline도 쉽게 맞히는 구조였기 때문 — "장소 재구성"의 이득을 이 지표가 충분히 측정하지 못했다는 한계로 리포트에 명시(조작 없음, PRD §11.4)
  - proposed의 실행 성공률(62.5%, 15/24)이 baseline(100%)보다 낮게 나옴 — 멀티턴 대화는 LLM 호출이 누적되어 간헉적 실패 확률이 복리로 쌓인다는 걸 수치로 확인. 평가 하네스 자체에도 1회 재시도 후 건너뛰는 복원력을 추가해 전체가 죽지 않게 함
- **F8 알림(코드 완성, 라이브 검증은 Upstash 설정 대기)**: `lib/notify.ts`(Resend, 키 없으면 콘솔 미리보기), `lib/watchToken.ts`(HMAC 서명/검증 + 테스트), `lib/watchStore.ts`(Upstash Redis, 14일 TTL, 하루 3회 발송 제한), `POST/DELETE /api/watch`, `GET /api/watch/:id/confirm|unsubscribe`(HTML 안내 페이지), `GET /api/cron/rescan`(CRON_SECRET 인증). 결과화면에 알림 등록 카드 추가. `npm run notify:demo`로 AC1(등록→확인메일→확인→모의후보→알림메일) 재현 스크립트 작성 — 단, Upstash 환경변수(`KV_REST_API_URL/TOKEN` 또는 `UPSTASH_REDIS_REST_URL/TOKEN`)가 아직 없어 실제 실행은 사용자의 Vercel 마켓플레이스 Upstash 생성 완료 후 검증 필요
- `WATCH_TOKEN_SECRET`은 외부 계정이 필요 없어 즉시 랜덤 생성해 `.env.local`에 채움(Vercel에도 동일 값 등록 필요)

### F8 라이브 검증 완료 (같은 날)

- Upstash Redis(Vercel 마켓플레이스) + Resend 계정 연동 완료. `npm run notify:demo`로 실제 이메일 수신 확인(`{"ok":true,"mode":"sent"}`)
- 프로덕션에서 `POST /api/watch` → 확인 토큰으로 `/api/watch/:id/confirm` → `GET /api/cron/rescan`(CRON_SECRET 인증)까지 실제 배포 환경에서 end-to-end 확인
- Resend 샌드박스 제약(도메인 미인증 시 계정 소유자 본인 이메일로만 발송 가능, `EMAIL_FROM`은 자체 도메인이 아니면 `onboarding@resend.dev` 사용)을 실제로 겪고 해결

### 비용 최적화 (2026-11-24)

- 사용자가 Haiku 비용이 예상보다 높다고 보고 → 조사 결과 두 가지 적용:
  1. **프롬프트 캐싱**: `lib/llm.ts`의 모든 LLM 호출에 `cache_control: { type: "ephemeral" }`를 system 프롬프트와 도구 스키마에 적용. SDK를 0.32.1 → 1.13.0으로 올려야 안정 채널에서 타입 지원됨
  2. **모델 교체**: `claude-haiku-4-5-20251001` → `claude-haiku-5-5` (2026-10-07 출시). 실측 결과 Haiku 4.5는 캐싱 최소 임계값이 4096토큰이라 우리 프롬프트(700~900토큰)로는 캐싱이 전혀 작동하지 않았음(`cache_creation/read_input_tokens` 모두 0). Haiku 5.5는 임계값이 512토큰이라 실제로 캐시 적중됨(`cache_read_input_tokens: 2026` 확인) + 토큰당 가격 자체도 Haiku 4.5보다 입력/출력 모두 10배 저렴 → 체감 호출당 비용 20배 이상 절감 추정
  - 실제 `/api/chat` 파이프라인(추출+질문생성)으로 여러 번 돌려 품질/안정성 확인 후 전환. `LLM_MODEL` 환경변수로 즉시 되돌릴 수 있음

### 미달 / 다음 Phase(P3)로 이동

- Vercel의 `LLM_MODEL` 환경변수를 `claude-haiku-5-5`로 갱신 + 재배포 (사용자 작업 필요)
- 소개자료, 시연 영상, 제출 서류 (§13)
- 평가 표본을 PRD 권장 30~50건으로 확장하는 선택지(시간이 허용되면)
