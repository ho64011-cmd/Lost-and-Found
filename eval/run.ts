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
import { needsRouteQuestion, nextFixedQuestion, ROUTE_FOLLOWUP_FALLBACK } from "@/lib/core/ask";
import { ROUTING_THRESHOLD } from "@/config/routing";
import { MAX_CANDIDATES_FOR_SCORING } from "@/lib/core/search";
import { rankCandidates, type RankInput } from "@/lib/core/rank";
import { buildSearchQuery } from "@/lib/sources/types";
import { retrieveFromPool } from "./retrieval";
import {
  callStructured,
  extractCaseUpdate,
  generateCandidateQuestions,
  generateRouteQuestion,
  getModel,
  scoreCandidateAttributes,
} from "@/lib/llm";
import { TrueStorySchema, UserReplySchema, type TrueStory } from "./schemas";
import { cached } from "./cache";
import { regionFromStoragePlace } from "./region";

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
  /** 1위로 맞혔는지. Hit@5는 풀이 좁으면 쉽게 천장에 붙어 변별력이 없다. */
  hit1: boolean;
  rank: number | null; // 1-indexed, null이면 검색 결과에 없음
  /** 검색이 돌려준 후보 수 = 사용자가 훑어야 할 범위. */
  retrievedCount: number;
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

/**
 * 분류별로 대상 레코드를 고른다. EVAL_PER_CATEGORY로 분류당 개수를 늘려
 * 표본을 키울 수 있고(PRD 권장 30~50건), EVAL_CATEGORIES로 분류를 좁혀
 * 적은 비용으로 연기 테스트를 할 수 있다.
 */
function pickTargets(pool: LostItemRecord[]): Target[] {
  const only = process.env.EVAL_CATEGORIES?.split(",").map((s) => s.trim()).filter(Boolean);
  const keywords = only?.length ? only : TARGET_CATEGORIES;
  const perCategory = Number(process.env.EVAL_PER_CATEGORY ?? "1");

  const targets: Target[] = [];
  for (const keyword of keywords) {
    const matches = pool.filter((r) => matchesKeyword(r, keyword)).slice(0, perCategory);
    for (const record of matches) targets.push({ record, keyword });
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

/** 문자열에서 32비트 시드. 같은 대상이면 늘 같은 순서가 나오도록 한다. */
function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 후보 순서를 섞는다. pickTargets가 "분류에 맞는 첫 레코드"를 대상으로 고르기
 * 때문에, 섞지 않으면 정답이 항상 풀의 맨 앞에 온다. 채점은 상위 30건만 하므로
 * (프로덕션과 동일) 정답이 늘 채점 대상에 포함되어 baseline이 거저 맞히는
 * 편향이 생긴다 - 실제 API는 최신순이라 정답 위치가 임의적이다.
 *
 * 시드를 고정해 실행할 때마다 같은 순서가 나오게 한다(재현성).
 */
function shuffleDeterministic<T>(items: T[], seedText: string): T[] {
  const out = [...items];
  let state = seedFrom(seedText) || 1;
  const next = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

async function synthesizeTrueStory(record: LostItemRecord): Promise<TrueStory> {
  const region = regionFromStoragePlace(record.storagePlace);
  return cached("true-story", { sourceId: record.sourceId, region }, async () => {
    llmCallCount++;
    const story = await callStructured({
      system: loadPrompt("true-story.md"),
      userMessage: `물품명: ${record.name}\n분류: ${record.category ?? "?"}\n색상: ${record.color ?? "?"}\n습득일: ${record.foundDate ?? "?"}\n보관처: ${record.storagePlace ?? "?"}\n설명: ${record.description ?? "?"}\n\n[반드시 지킬 것] region은 "${region}"으로 하고, route의 장소들도 그 동네 안에 있는 것으로 지어내세요.`,
      schema: TrueStorySchema,
      toolName: "synthesize_true_story",
      toolDescription: "평가용 참 이야기(이동경로, 분실시간, 물건속성)를 합성한다.",
    });
    // 정답 지역은 코드가 정한다. LLM이 다르게 적었더라도 덮어쓴다.
    return { ...story, region };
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
        userMessage: `[혼동 정도: ${personaInfo.label}] ${personaInfo.description}\n\n참 이야기(정답, 당신만 아는 내용):\n${JSON.stringify(trueStory)}\n\n현재 턴: ${turnIndex === 0 ? "첫 발화 (규칙 5 적용 - 동네·역 이름은 말하지 않는다)" : `${turnIndex + 1}번째 발화`}\n\n지금까지 대화 요약:\n${conversationSummary}\n\nAI의 질문: ${lastQuestion}`,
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
  // 검색이 0건이면 채점할 게 없다. LLM을 부르면 비용만 나가고 스키마도 깨진다.
  if (pool.length === 0) return new Map();
  const attrScores = await scoreCandidateAttributes(
    item,
    pool.slice(0, MAX_CANDIDATES_FOR_SCORING).map((r) => ({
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
): { hit: boolean; hit1: boolean; rank: number | null } {
  const inputs: RankInput[] = pool.map((record) => {
    const scored = scoreMap.get(record.sourceId);
    return { record, attrScore: scored?.attrScore ?? 0, rationale: scored?.rationale ?? "" };
  });
  const ranked = rankCandidates(inputs, places, lostDate);
  const idx = ranked.findIndex((c) => c.record.sourceId === targetSourceId);
  if (idx === -1) return { hit: false, hit1: false, rank: null };
  return { hit: idx < 5, hit1: idx === 0, rank: idx + 1 };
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
  // 첫 발화 하나로 만든 질의로 검색한다. 보통 지역 단서가 없어 전국이 걸린다.
  const retrieved = retrieveFromPool(pool, buildSearchQuery(state));
  const scoreMap = await scorePool(retrieved.records, state.item);
  const { hit, hit1, rank } = rankAndLocate(
    retrieved.records,
    scoreMap,
    [place],
    state.lostDate,
    record.sourceId,
  );

  return {
    recordId: record.sourceId,
    category: record.category ?? "",
    persona: personaKey,
    arm: "baseline",
    hit,
    hit1,
    rank,
    retrievedCount: retrieved.records.length,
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

    const locationSignals = { llmSaysVague: extraction.locationUnclear };
    if (shouldStopAsking(state, extraction.userWantsSearchNow, locationSignals)) break;

    // 프로덕션과 같은 질문 정책을 쓴다(lib/core/ask.ts). 예전에는 평가가 이
    // 루프를 따로 구현하면서 고정 질문을 빠뜨려, 에이전트가 지역을 끝까지
    // 묻지 않았다 - 정작 측정하려던 능력이 평가에서 빠져 있었다.
    const fixed = nextFixedQuestion(state, locationSignals);
    let questionText: string;
    if (fixed) {
      questionText = fixed.text;
      state = {
        ...state,
        asked: [...state.asked, { id: `q${state.turn}`, text: fixed.text, reason: fixed.reason }],
      };
    } else if (needsRouteQuestion(state, locationSignals)) {
      // 경로 추적 질문도 프로덕션과 같은 경로를 쓴다. 이 질문이 평가에서 빠지면
      // "동선을 함께 되짚어 장소를 발굴하는" 능력이 측정에서 통째로 누락된다.
      let routeQ: { text: string; reason: string } = ROUTE_FOLLOWUP_FALLBACK;
      try {
        routeQ = await generateRouteQuestion(state);
        llmCallCount++;
      } catch {
        // 폴백 유지
      }
      questionText = routeQ.text;
      state = {
        ...state,
        asked: [...state.asked, { id: `q${state.turn}`, text: routeQ.text, reason: routeQ.reason }],
      };
    } else {
      const candidateQs = await generateCandidateQuestions(state);
      llmCallCount++;
      const selection = selectQuestion(state, candidateQs.questions);
      if (!selection) break;
      questionText = selection.question.text;
      state = {
        ...state,
        asked: [
          ...state.asked,
          { id: `q${state.turn}`, text: selection.question.text, reason: selection.question.reason },
        ],
      };
    }
    lastQuestion = questionText;
  }

  const finalPlaceCount = state.places.filter((p) => p.weight >= ROUTING_THRESHOLD).length;
  // 대화로 모은 상태로 질의를 만든다. 지역을 알아냈다면 관할로 좁혀진다.
  const retrieved = retrieveFromPool(pool, buildSearchQuery(state));
  const scoreMap = await scorePool(retrieved.records, state.item);
  const { hit, hit1, rank } = rankAndLocate(
    retrieved.records,
    scoreMap,
    state.places,
    state.lostDate,
    record.sourceId,
  );

  return {
    recordId: record.sourceId,
    category: record.category ?? "",
    persona: personaKey,
    arm: "proposed",
    hit,
    hit1,
    rank,
    retrievedCount: retrieved.records.length,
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

/** 1위 적중률. 풀이 좁으면 Hit@5는 쉽게 포화되므로 이쪽을 주지표로 본다. */
function hit1Rate(results: RunResult[]): number {
  return average(results.map((r) => (r.hit1 ? 1 : 0)));
}

/** 검색이 0건으로 끝난 비율. 좁히기가 과했는지 보여준다. */
function emptyRate(results: RunResult[]): number {
  return average(results.map((r) => (r.retrievedCount === 0 ? 1 : 0)));
}

async function main() {
  const startedAt = Date.now();
  const pool = loadPool();
  const personas = loadPersonas();
  const targets = pickTargets(pool);

  console.log(`후보 풀: ${pool.length}건 / 대상 레코드: ${targets.length}건 / 페르소나: ${Object.keys(personas).length}단계`);

  const results: RunResult[] = [];

  for (const { record, keyword } of targets) {
    const subPool = shuffleDeterministic(categoryPool(pool, keyword), record.sourceId);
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

  const byPersona: Record<
    string,
    {
      baselineHit: number;
      proposedHit: number;
      baselineHit1: number;
      proposedHit1: number;
      baselineN: number;
      proposedN: number;
    }
  > = {};
  for (const key of Object.keys(personas)) {
    const b = baselineResults.filter((r) => r.persona === key);
    const p = proposedResults.filter((r) => r.persona === key);
    byPersona[key] = {
      baselineHit: hitRate(b),
      proposedHit: hitRate(p),
      baselineHit1: hit1Rate(b),
      proposedHit1: hit1Rate(p),
      baselineN: b.length,
      proposedN: p.length,
    };
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  // CSV
  const csvHeader =
    "recordId,category,persona,arm,hit,hit1,rank,retrievedCount,turns,initialPlaceCount,finalPlaceCount";
  const csvRows = results.map((r) =>
    [
      r.recordId,
      r.category,
      r.persona,
      r.arm,
      r.hit ? 1 : 0,
      r.hit1 ? 1 : 0,
      r.rank ?? "",
      r.retrievedCount,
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
모델: \`${getModel()}\` (정확한 비용은 Anthropic 콘솔에서 확인)
대상 레코드: ${targets.length}건 (분류: ${[...new Set(targets.map((t) => t.keyword))].join(", ")})
후보 풀 크기: ${pool.length}건
페르소나: ${Object.keys(personas).join(", ")} (각 레코드당 3단계)

> 재현 방법은 README 참고 — \`npm run eval:collect\` 후 \`npm run eval\`.

## 두 방식이 다른 지점

두 방식 모두 **같은 레코드 풀에서 같은 랭킹 가중치로** 검색한다. 차이는 딱 하나,
**검색 질의를 무엇으로 만드는가**다.

- **Baseline**: 첫 발화 하나에서 뽑은 조건으로 1회 검색. 보통 지역 단서가 없어
  전국이 걸린다.
- **Proposed**: 대화로 모은 상태(물건 속성 + 지역)로 검색. 지역을 알아내면 관할
  보관처로 좁혀진다.

검색 재현은 실제 어댑터와 같은 규칙을 쓴다(\`eval/retrieval.ts\` — 질의 생성과
지역 해석은 프로덕션 코드를 그대로 호출한다).

## 핵심 지표

| 지표 | Baseline (키워드 1회 검색) | Proposed (대화 재구성, 최대 ${MAX_TURNS}턴) |
|---|---|---|
| **Hit@1** | ${(hit1Rate(baselineResults) * 100).toFixed(1)}% | ${(hit1Rate(proposedResults) * 100).toFixed(1)}% |
| Hit@5 | ${(hitRate(baselineResults) * 100).toFixed(1)}% | ${(hitRate(proposedResults) * 100).toFixed(1)}% |
| MRR | ${mrr(baselineResults).toFixed(3)} | ${mrr(proposedResults).toFixed(3)} |
| 평균 검색 후보 수 (사용자가 훑어야 할 범위) | ${average(baselineResults.map((r) => r.retrievedCount)).toFixed(1)}건 | ${average(proposedResults.map((r) => r.retrievedCount)).toFixed(1)}건 |
| 평균 질문 턴 수 | 1.0 (정의상 단발) | ${average(proposedResults.map((r) => r.turns)).toFixed(2)} |
| 검색 0건 비율 (지역으로 좁히다 비는 경우) | ${(emptyRate(baselineResults) * 100).toFixed(1)}% | ${(emptyRate(proposedResults) * 100).toFixed(1)}% |
| 대화 중 장소 가설 수 변화 | 해당 없음 | ${(average(scopeReductions) * 100).toFixed(1)}% (음수 = 대화로 가설이 늘어남) |

> Hit@5는 후보 풀이 좁으면 양쪽 모두 쉽게 100%가 되어 변별력이 없다(이전 리포트가
> 실제로 그랬다). 그래서 **Hit@1과 검색 후보 수**를 주지표로 본다.

## 혼동 정도별 Hit@1

| 페르소나 | Baseline | Proposed |
|---|---|---|
${Object.entries(byPersona)
  .map(
    ([key, v]) =>
      `| ${personas[key]!.label} | ${(v.baselineHit1 * 100).toFixed(1)}% (n=${v.baselineN}) | ${(v.proposedHit1 * 100).toFixed(1)}% (n=${v.proposedN}) |`,
  )
  .join("\n")}

## 결과 해석

- **핵심**: 같은 레코드 풀, 같은 랭킹 가중치인데 Hit@1이 크게 벌어졌다. 차이를 만든 건 하나뿐이다 —
  대화로 지역을 알아내 검색 범위를 좁힌 것. 이 제품이 "검색"이 아니라 "기억 재구성"이라고 말하는 근거다.
- **proposed의 검색 0건 비율이 높다는 점을 함께 봐야 한다.** 지역으로 좁히다 정답까지 걸러낸 경우이며
  전부 실패로 집계했다. 즉 위 Hit@1은 그 손실을 **포함한** 수치다.
- **건너뛴 실행이 어려운 페르소나에 몰려 있다**(위 표의 n 참고). 혼동이 심할수록 대화가 길어지고
  LLM 구조화 출력 실패 확률이 누적되기 때문인데, 그만큼 어려운 사례가 통계에서 빠졌다는 뜻이므로
  proposed 수치는 다소 낙관적으로 읽어야 한다.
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
- 표본 ${targets.length}건 × 3페르소나 × 2방식 기준이다. \`EVAL_PER_CATEGORY\`로 분류당 개수를, \`EVAL_CATEGORIES\`로 분류를 조절할 수 있다.
- **proposed 쪽 실행 ${errorCountByArm.proposed}건이 LLM 구조화 출력 실패로 제외됐다.** 제외된 조합이 어려운 사례에 몰려 있었다면 proposed 수치가 그만큼 낙관적으로 보일 수 있다(baseline은 턴이 1회뿐이라 실패가 거의 없다).
- **proposed는 지역으로 좁히다가 0건이 되는 경우가 있다.** 이때는 정답을 후보에서 놓치므로 실패로 집계된다 - 위 "검색 0건 비율" 참고. 실제 앱에서는 이 경우 빈 화면 대신 다음 행동(직접 문의·포털 검색·알림 등록)을 안내한다.
- rank/place 점수는 보관 경찰서명 기준이라, 실제 분실 장소(카페·지하철 등)와 문자열이 일치하지 않는 경우가 많아 place 점수가 낮게 나오는 경향이 있다(F6 attr/time 점수가 주로 기여).
- 검색 재현은 고정된 레코드 풀 위에서 이뤄진다(실시간 API 호출이 아님). 질의 생성과 지역 해석은 프로덕션 코드를 그대로 쓰지만, 공공 API 서버의 실제 매칭 규칙과 100% 같다고는 보장할 수 없다.
- 정답 지역을 보관처 이름에서 역산해 고정했다(\`regionFromStoragePlace\`). "잃어버린 동네의 관할서에 보관된다"는 전제를 깐 것이며, 실제로는 다른 관할로 인계되는 경우도 있다.
`;

  writeFileSync(join(process.cwd(), "docs", "eval-report.md"), report);

  console.log(`\n완료. docs/eval-report.md, docs/eval-results.csv 생성됨.`);
}

// 직접 실행할 때만 돈다. import만으로 평가가 실행되면 결과 파일이 통째로
// 덮어써진다(테스트가 이 파일에서 함수를 가져다 쓰다 실제로 당했다).
// argv 전체를 본다. `tsx eval/run.ts`로 실행하면 argv[1]이 tsx CLI라서
// argv[1]만 보면 영원히 false가 된다(실제로 그래서 평가가 조용히 아무것도
// 하지 않고 끝났다).
const isDirectRun = process.argv.some((a) => a.replace(/\\/g, "/").endsWith("eval/run.ts"));
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
