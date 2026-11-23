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
