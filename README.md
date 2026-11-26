# Retrace

> 기억을 되짚어 찾는 분실물 에이전트

기억 복원형 분실물 탐색 에이전트. 사용자가 분실 장소를 정확히 기억하지 못해도, 대화로 상황을 "가설 집합"으로 재구성하고, 가설을 가장 잘 가르는 질문을 능동적으로 던지며, 공공 분실물 데이터를 자동 탐색/직접 문의 안내로 나눠 처리하고, 새 습득물이 올라오면 먼저 알려주는 서비스입니다.

전체 요구사항은 [PRD.md](./PRD.md) 참고.

> 개발 진행 중입니다. 아래 섹션은 각 Phase가 끝날 때마다 갱신됩니다.

## 실행 방법 (로컬)

```bash
npm install
cp .env.example .env.local   # 값 채우기
npm run dev
```

## 환경변수

`.env.example` 참고. 공공데이터포털 인증키가 없는 동안은 `lib/sources/mock.ts` fixtures로 동작합니다.

## 테스트

```bash
npm test        # vitest (코어 로직 단위 테스트)
npm run typecheck
npm run lint
```

## 평가 재현

```bash
npm run eval:collect   # eval/fixtures/records.json 갱신 (실제 API에서 후보 풀 재수집)
npm run eval            # docs/eval-report.md, docs/eval-results.csv 생성
```

## 데모

```bash
npm run demo:verify   # 사전 검증된 3개 시나리오가 상위 5건에 포함되는지 확인
npm run notify:demo    # F8 알림 흐름(등록→확인메일→확인→모의후보→알림메일) 로컬 재현
```

## 배포

- 배포 URL: https://lost-and-found-delta-brown.vercel.app (Vercel)
- GitHub: https://github.com/ho64011-cmd/Lost-and-Found

### 재탐색 알림 스케줄 (F8)

`vercel.json`에 크론이 등록되어 있다. 매일 09시대에 `/api/cron/rescan`이
호출되어 확인된 구독을 재조회하고 새 후보가 있으면 메일을 보낸다.

```json
{ "crons": [{ "path": "/api/cron/rescan", "schedule": "0 9 * * *" }] }
```

동작시키려면 **Vercel 프로젝트에 `CRON_SECRET` 환경변수를 설정해야 한다.**
설정하면 Vercel이 호출할 때 `Authorization: Bearer <CRON_SECRET>` 헤더를
자동으로 붙여 주고, 라우트가 그 값을 검증한다. 설정하지 않으면 라우트가 모든
요청을 401로 막아 알림이 발송되지 않는다.

알아둘 점:
- **Hobby 플랜은 크론이 하루 1회로 제한**된다. 더 자주 도는 표현식을 쓰면
  배포 자체가 실패한다. 더 촘촘한 주기가 필요하면 GitHub Actions `schedule`로
  같은 엔드포인트를 호출하면 된다(같은 Bearer 토큰 사용).
- Hobby는 지정한 "시" 안의 아무 시각에 실행될 수 있다(09:00~09:59).
- 크론은 **프로덕션 배포에서만** 실행된다. 프리뷰 배포에서는 돌지 않는다.
- 중복/누락 실행에 견디도록 설계되어 있다 — 이미 알린 후보 ID는 다시 보내지
  않고, 같은 주소로는 하루 3회까지만 발송한다.

## 아키텍처

[docs/architecture.md](./docs/architecture.md) 참고 (LLM/코드 역할 분리, mermaid 다이어그램).

## 진행 기록

[docs/DEVLOG.md](./docs/DEVLOG.md) 참고.
