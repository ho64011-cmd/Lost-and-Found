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
