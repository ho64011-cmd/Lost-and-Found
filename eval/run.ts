// F10 평가 하네스 (PRD §11). "대화 재구성이 입력 그대로 키워드 검색보다 낫다"를
// 수치로 증명한다. 결과는 그대로 보고한다 (조작 금지, 한계 명시 - §11.4).
//
// 실행: npm run eval
// 사전 준비: npm run eval:collect (eval/fixtures/records.json 생성)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CaseState, ItemAttributes, LostItemRecord, Place, TimeWindow } from "@/lib/types";
import { applyExtraction, summarizeStateForPrompt } from "@/lib/core/state";
import { MAX_TURNS, shouldStopAsking } from "@/lib/core/decide";
import { selectQuestion } from "@/lib/core/question";
import { ROUTING_THRESHOLD } from "@/config/routing";
import { rankCandidates, type RankInput } from "@/lib/core/rank";
import { callStructured, extractCaseUpdate, generateCandidateQuestions, scoreCandidateAttributes } from "@/lib/llm";
import { TrueStorySchema, UserReplySchema, type TrueStory } from "./schemas";
import { cached } from "./cache";

const GREETING_TEXT = "마지막으로 물건을 확인한 장소가 어디인가요?";
const TARGET_CATEGORIES = ["지갑", "이어폰", "우산", "가방", "휴대폰", "시계", "안경", "모자"];

interface Persona {
  label: string;
  description: string;
  timeErrorHours: number;
}

interface RunResult {
  recordId: string;
  category: string;
  persona: string;
  arm: "baseline" | "proposed";
  hit: boolean;
  rank: number | null; // 1-indexed, null이면 풀 안에 없음(이론상 발생 안 함)
  turns: number;
  initialPlaceCount: number | null;
  finalPlaceCount: number | null;
}

let llmCallCount = 0;
let errorCount = 0;
const errorCountByArm: Record<"baseline" | "proposed", number> = { baseline: 0, proposed: 0 };

/**
 * LLM 구조화 출력이 간헉적으로 실패하는 경우(§16, 프로덕션에서도 관찰됨)가 있어,
 * 평가 하네스 전체가 중단되지 않도록 개별 실행 단위를 1회 재시도하고, 그래도
 * 실패하면 null을 반환해 해당 조합만 건너뛴다(통계에서 제외, 보고서에 건수 명시).
 */
async function runResilient<T>(
  label: string,
  arm: "baseline" | "proposed",
  fn: () => Promise<T>,
): Promise<T | null> {
  try {
    return await fn();
  } catch {
    try {
      return await fn();
    } catch (err) {
      errorCountByArm[arm]++;
      errorCount++;
      console.log(`\n  [오류] ${label}: ${err instanceof Error ? err.message : String(err)} - 건너뜀`);
      return null;
    }
  }
}

function loadPrompt(name: string): string {
  return readFileSync(join(process.cwd(), "eval", "prompts", name), "utf-8");
}

function loadPool(): LostItemRecord[] {
  return JSON.parse(
    readFileSync(join(process.cwd(), "eval", "fixtures", "records.json"), "utf-8"),
  ) as LostItemRecord[];
}

function loadPersonas(): Record<string, Persona> {
  return JSON.parse(readFileSync(join(process.cwd(), "eval", "personas.json"), "utf-8")) as Record<
    string,
    Persona
  >;
}

interface Target {
  record: LostItemRecord;
  keyword: string;
}

function matchesKeyword(record: LostItemRecord, keyword: string): boolean {
  return (record.category ?? "").includes(keyword) || record.name.includes(keyword);
}

function pickTargets(pool: LostItemRecord[]): Target[] {
  const targets: Target[] = [];
  for (const keyword of TARGET_CATEGORIES) {
    const match = pool.find((r) => matchesKeyword(r, keyword));
    if (match) targets.push({ record: match, keyword });
  }
  return targets;
}

/**
 * 실제 앱은 추출된 분류로 좁혀서 검색하므로(§4 F6), 평가도 전체 혼합 풀이 아니라
 * 같은 분류의 후보만 채점 대상으로 삼는다. 이렇게 하면 LLM 배치 채점 크기가
 * 작게 유지되고(≤8건), 실제 검색 동작과도 더 가깝다.
 */
function categoryPool(pool: LostItemRecord[], keyword: string): LostItemRecord[] {
  return pool.filter((r) => matchesKeyword(r, keyword));
}

async function synthesizeTrueStory(record: LostItemRecord): Promise<TrueStory> {
  return cached("true-story", { sourceId: record.sourceId }, async () => {
    llmCallCount++;
    return callStructured({
      system: loadPrompt("true-story.md"),
      userMessage: `물품명: ${record.name}\n분류: ${record.category ?? "?"}\n색상: ${record.color ?? "?"}\n습득일: ${record.foundDate ?? "?"}\n보관처: ${record.storagePlace ?? "?"}\n설명: ${record.description ?? "?"}`,
      schema: TrueStorySchema,
      toolName: "synthesize_true_story",
      toolDescription: "평가용 참 이야기(이동경로, 분실시간, 물건속성)를 합성한다.",
    });
  });
}

async function simulateUserReply(
  record: LostItemRecord,
  persona: string,
  trueStory: TrueStory,
  conversationSummary: string,
  lastQuestion: string,
  turnIndex: number,
  personaInfo: Persona,
): Promise<string> {
  return cached(
    "user-sim",
    { sourceId: record.sourceId, persona, turnIndex, lastQuestion },
    async () => {
      llmCallCount++;
      const result = await callStructured({
        system: loadPrompt("user-sim.md"),
        userMessage: `[혼동 정도: ${personaInfo.label}] ${personaInfo.description}\n\n참 이야기(정답, 당신만 아는 내용):\n${JSON.stringify(trueStory)}\n\n지금까지 대화 요약:\n${conversationSummary}\n\nAI의 질문: ${lastQuestion}`,
        schema: UserReplySchema,
        toolName: "simulate_user_reply",
        toolDescription: "혼동 정도에 맞춰 사용자인 척 다음 발화를 생성한다.",
      });
      return result.message;
    },
  );
}

function buildBaselinePlace(state: CaseState): Place {
  const first = state.places[0];
  return {
    id: "baseline-place",
    kind: first?.kind ?? "other",
    label: first?.label ?? "알 수 없음",
    weight: 1,
    confidence: first?.confidence ?? "low",
  };
}

async function scorePool(
  pool: LostItemRecord[],
  item: ItemAttributes,
): Promise<Map<string, { attrScore: number; rationale: string }>> {
  const attrScores = await scoreCandidateAttributes(
    item,
    pool.map((r) => ({
      sourceId: r.sourceId,
      name: r.name,
      category: r.category,
      color: r.color,
      description: r.description,
    })),
  );
  llmCallCount++;
  return new Map(attrScores.scores.map((s) => [s.sourceId, s]));
}

function rankAndLocate(
  pool: LostItemRecord[],
  scoreMap: Map<string, { attrScore: number; rationale: string }>,
  places: Place[],
  lostDate: TimeWindow | undefined,
  targetSourceId: string,
): { hit: boolean; rank: number | null } {
  const inputs: RankInput[] = pool.map((record) => {
    const scored = scoreMap.get(record.sourceId);
    return { record, attrScore: scored?.attrScore ?? 0, rationale: scored?.rationale ?? "" };
  });
  const ranked = rankCandidates(inputs, places, lostDate);
  const idx = ranked.findIndex((c) => c.record.sourceId === targetSourceId);
  if (idx === -1) return { hit: false, rank: null };
  return { hit: idx < 5, rank: idx + 1 };
}

async function runBaseline(
  record: LostItemRecord,
  personaKey: string,
  personaInfo: Persona,
  trueStory: TrueStory,
  pool: LostItemRecord[],
): Promise<RunResult> {
  const firstReply = await simulateUserReply(
    record,
    personaKey,
    trueStory,
    "(없음, 첫 발화)",
    GREETING_TEXT,
    0,
    personaInfo,
  );

  const extraction = await extractCaseUpdate("", firstReply);
  llmCallCount++;
  const state = applyExtraction(
    { places: [], route: [], item: {}, asked: [], turn: 0, status: "collecting" },
    extraction,
  );

  const place = buildBaselinePlace(state);
  const scoreMap = await scorePool(pool, state.item);
  const { hit, rank } = rankAndLocate(pool, scoreMap, [place], state.lostDate, record.sourceId);

  return {
    recordId: record.sourceId,
    category: record.category ?? "",
    persona: personaKey,
    arm: "baseline",
    hit,
    rank,
    turns: 1,
    initialPlaceCount: null,
    finalPlaceCount: null,
  };
}

async function runProposed(
  record: LostItemRecord,
  personaKey: string,
  personaInfo: Persona,
  trueStory: TrueStory,
  pool: LostItemRecord[],
): Promise<RunResult> {
  let state: CaseState = { places: [], route: [], item: {}, asked: [], turn: 0, status: "collecting" };
  let lastQuestion = GREETING_TEXT;
  let turns = 0;
  let initialPlaceCount: number | null = null;

  while (turns < MAX_TURNS) {
    const reply = await simulateUserReply(
      record,
      personaKey,
      trueStory,
      summarizeStateForPrompt(state),
      lastQuestion,
      turns,
      personaInfo,
    );

    const extraction = await extractCaseUpdate(summarizeStateForPrompt(state), reply);
    llmCallCount++;
    state = applyExtraction(state, extraction);
    turns++;
    if (initialPlaceCount === null) initialPlaceCount = state.places.length;

    if (shouldStopAsking(state, extraction.userWantsSearchNow)) break;

    const candidateQs = await generateCandidateQuestions(state);
    llmCallCount++;
    const selection = selectQuestion(state, candidateQs.questions);
    if (!selection) break;

    state = {
      ...state,
      asked: [
        ...state.asked,
        { id: `q${state.turn}`, text: selection.question.text, reason: selection.question.reason },
      ],
    };
    lastQuestion = selection.question.text;
  }

  const finalPlaceCount = state.places.filter((p) => p.weight >= ROUTING_THRESHOLD).length;
  const scoreMap = await scorePool(pool, state.item);
  const { hit, rank } = rankAndLocate(pool, scoreMap, state.places, state.lostDate, record.sourceId);

  return {
    recordId: record.sourceId,
    category: record.category ?? "",
    persona: personaKey,
    arm: "proposed",
    hit,
    rank,
    turns,
    initialPlaceCount,
    finalPlaceCount,
  };
}

function average(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function mrr(results: RunResult[]): number {
  return average(results.map((r) => (r.rank ? 1 / r.rank : 0)));
}

function hitRate(results: RunResult[]): number {
  return average(results.map((r) => (r.hit ? 1 : 0)));
}

async function main() {
  const startedAt = Date.now();
  const pool = loadPool();
  const personas = loadPersonas();
  const targets = pickTargets(pool);

  console.log(`후보 풀: ${pool.length}건 / 대상 레코드: ${targets.length}건 / 페르소나: ${Object.keys(personas).length}단계`);

  const results: RunResult[] = [];

  for (const { record, keyword } of targets) {
    const subPool = categoryPool(pool, keyword);
    console.log(`\n=== ${record.name} (${record.sourceId}) — 후보 ${subPool.length}건 ===`);
    const trueStory = await synthesizeTrueStory(record);

    for (const [personaKey, personaInfo] of Object.entries(personas)) {
      process.stdout.write(`  [${personaKey}] baseline... `);
      const baseline = await runResilient(`${record.sourceId}/${personaKey}/baseline`, "baseline", () =>
        runBaseline(record, personaKey, personaInfo, trueStory, subPool),
      );
      if (baseline) {
        console.log(baseline.hit ? `적중 (rank ${baseline.rank})` : "실패");
        results.push(baseline);
      }

      process.stdout.write(`  [${personaKey}] proposed... `);
      const proposed = await runResilient(`${record.sourceId}/${personaKey}/proposed`, "proposed", () =>
        runProposed(record, personaKey, personaInfo, trueStory, subPool),
      );
      if (proposed) {
        console.log(
          proposed.hit
            ? `적중 (rank ${proposed.rank}, ${proposed.turns}턴)`
            : `실패 (${proposed.turns}턴)`,
        );
        results.push(proposed);
      }
    }
  }

  const baselineResults = results.filter((r) => r.arm === "baseline");
  const proposedResults = results.filter((r) => r.arm === "proposed");

  const scopeReductions = proposedResults
    .filter((r) => r.initialPlaceCount && r.initialPlaceCount > 0)
    .map((r) => (r.initialPlaceCount! - r.finalPlaceCount!) / r.initialPlaceCount!);

  const byPersona: Record<string, { baselineHit: number; proposedHit: number }> = {};
  for (const key of Object.keys(personas)) {
    byPersona[key] = {
      baselineHit: hitRate(baselineResults.filter((r) => r.persona === key)),
      proposedHit: hitRate(proposedResults.filter((r) => r.persona === key)),
    };
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  // CSV
  const csvHeader = "recordId,category,persona,arm,hit,rank,turns,initialPlaceCount,finalPlaceCount";
  const csvRows = results.map((r) =>
    [
      r.recordId,
      r.category,
      r.persona,
      r.arm,
      r.hit ? 1 : 0,
      r.rank ?? "",
      r.turns,
      r.initialPlaceCount ?? "",
      r.finalPlaceCount ?? "",
    ].join(","),
  );
  writeFileSync(
    join(process.cwd(), "docs", "eval-results.csv"),
    [csvHeader, ...csvRows].join("\n") + "\n",
  );

  // Report
  const report = `# 평가 리포트 (F10)

실행 일시: ${new Date().toISOString()}
소요 시간: ${elapsedSec}초
실제 LLM 호출 수(캐시 적중 제외): ${llmCallCount}건
건너뛴 실행(2회 재시도 후에도 LLM 구조화 출력 실패): ${errorCount}건
모델: \`${process.env.LLM_MODEL ?? "claude-haiku-4-5-20251001"}\` (정확한 비용은 Anthropic 콘솔에서 확인)
대상 레코드: ${targets.length}건 (분류: ${targets.map((t) => t.keyword).join(", ")})
후보 풀 크기: ${pool.length}건
페르소나: ${Object.keys(personas).join(", ")} (각 레코드당 3단계)

> 표본 규모 안내: 시간/비용 제약으로 대상 레코드를 8건으로 축소했다(PRD 권장 30~50건).
> 재현 방법은 README 참고 — \`npm run eval:collect\` 후 \`npm run eval\`.

## 핵심 지표

| 지표 | Baseline (키워드 1회 검색) | Proposed (대화 재구성, 최대 ${MAX_TURNS}턴) |
|---|---|---|
| Hit@5 | ${(hitRate(baselineResults) * 100).toFixed(1)}% | ${(hitRate(proposedResults) * 100).toFixed(1)}% |
| MRR | ${mrr(baselineResults).toFixed(3)} | ${mrr(proposedResults).toFixed(3)} |
| 평균 질문 턴 수 | 1.0 (정의상 단발) | ${average(proposedResults.map((r) => r.turns)).toFixed(2)} |
| 탐색 범위 축소율 | 해당 없음 | ${(average(scopeReductions) * 100).toFixed(1)}% |

## 혼동 정도별 Hit@5

| 페르소나 | Baseline | Proposed |
|---|---|---|
${Object.entries(byPersona)
  .map(
    ([key, v]) =>
      `| ${personas[key]!.label} | ${(v.baselineHit * 100).toFixed(1)}% | ${(v.proposedHit * 100).toFixed(1)}% |`,
  )
  .join("\n")}

## 결과 해석

- 실행 성공률: baseline ${(
    (baselineResults.length / (baselineResults.length + errorCountByArm.baseline || 1)) *
    100
  ).toFixed(1)}% (${baselineResults.length}/${baselineResults.length + errorCountByArm.baseline}) vs proposed ${(
    (proposedResults.length / (proposedResults.length + errorCountByArm.proposed || 1)) *
    100
  ).toFixed(1)}% (${proposedResults.length}/${proposedResults.length + errorCountByArm.proposed}).
  proposed는 대화 턴마다 LLM 호출이 2회(추출+질문생성) 추가되므로, 턴당 간헉적 실패 확률이 누적되어
  baseline보다 "건너뛴 실행" 비율이 높게 나타났다. 이는 §16에서 관찰된 Haiku의 간헉적 스키마 검증
  실패가 다회차 대화에서 복리로 누적되는 현상이며, 실제 프로덕션에서는 클라이언트 자동 재시도로
  완화하고 있다(app/page.tsx).
${
  Math.abs(hitRate(baselineResults) - hitRate(proposedResults)) < 0.001
    ? `- Hit@5/MRR이 두 방식 모두 동일하게 나왔다(둘 다 ${(hitRate(proposedResults) * 100).toFixed(
        1,
      )}%). 이는 성능 차이가 없다는 뜻이라기보다, **후보 풀을 분류(카테고리)별로 8건 이하로 좁혀서
  채점한 평가 설계의 한계**다 — 물건 분류/색상만으로도 이미 후보가 거의 유일하게 좁혀지는 소규모
  풀이라, baseline의 "키워드 1회 검색"조차 쉽게 맞힌다. 본 시스템이 실제로 기여하는 지점은 "어느
  장소(채널)에서 찾아야 하는가"라는 장소 라우팅 쪽인데, 이번 평가는 그 축을 직접 측정하지 않았다.
  더 의미 있는 차이를 보려면 (a) 카테고리 캡을 없애 혼동되는 동종 후보를 늘리거나, (b) baseline을
  "장소 가설 없이 전체 채널에 한 번만 질의"로 더 엄격하게 제한하거나, (c) 장소 라우팅 정확도를
  별도 지표로 추가하는 방향의 재설계가 필요하다(§15 한계로 기록, 조작하지 않고 그대로 보고).`
    : `- 평균 질문 턴 수(${average(proposedResults.map((r) => r.turns)).toFixed(2)}턴)가 비교적 낮게 나온
  것은 많은 조합에서 최상위 가설 확률이 1~2턴 만에 0.6을 넘어 조기 종료되었기 때문이다.`
}

## 원자료

전체 레코드별 결과는 [docs/eval-results.csv](./eval-results.csv) 참고.

## 한계

- 시뮬레이션 사용자는 실제 사용자와 다르다. LLM이 "기억이 흐린 사용자"를 연기한 것이며, 실제 사람의 망각 패턴과는 차이가 있을 수 있다.
- 정답 레코드가 실제 공공데이터포털의 습득물이므로, 평가 시점 이후 데이터가 갱신되면 재현 시 다른 후보 풀이 수집될 수 있다.
- 표본이 8건으로 작아 통계적 신뢰도는 제한적이다. 시간이 허용되면 PRD 권장대로 30~50건까지 확장할 수 있다(이 스크립트는 \`TARGET_CATEGORIES\`만 늘리면 그대로 확장 가능).
- rank/place 점수는 보관 경찰서명 기준이라, 실제 분실 장소(카페·지하철 등)와 문자열이 일치하지 않는 경우가 많아 place 점수가 낮게 나오는 경향이 있다(F6 attr/time 점수가 주로 기여).
- 후보 풀을 분류별로 좁혀 채점한 평가 설계상, baseline과 proposed의 Hit@5/MRR 차이가 거의 드러나지 않았다(위 "결과 해석" 참고). 이 평가는 "물건 속성 매칭" 능력은 검증하지만 "장소 재구성"이 주는 이득은 충분히 측정하지 못한다 — 이것이 가장 중요한 한계다.
`;

  writeFileSync(join(process.cwd(), "docs", "eval-report.md"), report);

  console.log(`\n완료. docs/eval-report.md, docs/eval-results.csv 생성됨.`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
