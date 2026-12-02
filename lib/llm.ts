// 모든 Anthropic LLM 호출은 이 파일을 통해서만 이루어진다 (§16 원칙 3).
// 구조화 출력은 tool use(JSON schema)로 강제하고, zod로 검증한 뒤에만 사용한다.
// 검증 실패 시 1회 재시도하고, 그래도 실패하면 안전한 오류를 던진다.
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { CaseState, ItemAttributes } from "@/lib/types";
import {
  AttrScoresSchema,
  CandidateQuestionsSchema,
  ExtractionResultSchema,
  GuideResultSchema,
  InquiryCardsSchema,
  RouteQuestionSchema,
  type AttrScoresLLM,
  type CandidateQuestionsLLM,
  type ExtractionResultLLM,
  type GuideResultLLM,
  type InquiryCardsLLM,
  type RouteQuestionLLM,
} from "@/lib/schema";
import { INSTITUTION_TYPE_LABEL, type InstitutionType } from "@/config/institutions";

// Haiku 5.5: 동급 Haiku 4.5 대비 토큰당 약 10배 저렴하고, 캐싱 최소 임계값도
// 512토큰(Haiku 4.5는 4096토큰)이라 아래 프롬프트 캐싱이 실제로 적용된다.
const DEFAULT_MODEL = "claude-haiku-5-5";

/** 평가 리포트가 "실제로 쓴 모델"을 적을 수 있도록 내보낸다. */
export function getModel(): string {
  return process.env.LLM_MODEL ?? DEFAULT_MODEL;
}

let cachedClient: Anthropic | null = null;

function getClient(): Anthropic {
  if (cachedClient) return cachedClient;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new LLMOutputError("ANTHROPIC_API_KEY가 설정되지 않았습니다 (.env.local 확인).");
  }
  cachedClient = new Anthropic({ apiKey });
  return cachedClient;
}

export class LLMOutputError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "LLMOutputError";
  }
}

export interface StructuredCallInput<T> {
  system: string;
  userMessage: string;
  schema: z.ZodType<T>;
  toolName: string;
  toolDescription: string;
  maxTokens?: number;
}

async function callOnce<T>(input: StructuredCallInput<T>): Promise<T> {
  const anthropic = getClient();
  const jsonSchema = z.toJSONSchema(input.schema as z.ZodType) as Record<string, unknown>;

  const response = await anthropic.messages.create({
    model: getModel(),
    max_tokens: input.maxTokens ?? 1024,
    // 프롬프트 캐싱: system 프롬프트와 도구 스키마는 호출마다 동일한 정적 텍스트이므로
    // cache_control을 걸어 반복 호출 시 입력 토큰 비용을 1/10로 줄인다(5분 TTL).
    system: [{ type: "text", text: input.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: input.userMessage }],
    tools: [
      {
        name: input.toolName,
        description: input.toolDescription,
        input_schema: jsonSchema as Anthropic.Tool["input_schema"],
        cache_control: { type: "ephemeral" },
      },
    ],
    tool_choice: { type: "tool", name: input.toolName },
  });

  const toolUse = response.content.find(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
  );
  if (!toolUse) {
    throw new LLMOutputError("LLM이 구조화 출력(tool_use)을 반환하지 않았습니다.");
  }

  const parsed = input.schema.safeParse(toolUse.input);
  if (!parsed.success) {
    throw new LLMOutputError("LLM 출력이 스키마와 일치하지 않습니다.", parsed.error);
  }
  return parsed.data;
}

/** 구조화 출력(JSON schema)을 강제한 LLM 호출. 1회 재시도 후에도 실패하면 던진다. */
export async function callStructured<T>(input: StructuredCallInput<T>): Promise<T> {
  try {
    return await callOnce(input);
  } catch {
    try {
      return await callOnce(input);
    } catch (retryErr) {
      throw new LLMOutputError("LLM 호출이 반복적으로 실패했습니다.", retryErr);
    }
  }
}

const promptCache = new Map<string, string>();

function getPrompt(fileName: string): string {
  const cached = promptCache.get(fileName);
  if (cached) return cached;
  const text = readFileSync(join(process.cwd(), "prompts", fileName), "utf-8");
  promptCache.set(fileName, text);
  return text;
}

/**
 * F1: 사용자 발화 + 대화 맥락에서 장소/이동경로/시간/물건속성/확신수준/증거등급을
 * 구조화 추출한다 (prompts/extract.md).
 */
export async function extractCaseUpdate(
  conversationContext: string,
  userMessage: string,
): Promise<ExtractionResultLLM> {
  return callStructured({
    system: getPrompt("extract.md"),
    userMessage: `지금까지 대화 맥락:\n${conversationContext || "(없음, 첫 발화)"}\n\n사용자의 새 발화:\n${userMessage}`,
    schema: ExtractionResultSchema,
    toolName: "extract_case_state",
    toolDescription:
      "사용자 발화에서 장소/이동경로/시간/물건속성/확신수준/증거등급을 구조화 추출한다.",
  });
}

function describePlacesForPrompt(state: CaseState): string {
  if (state.places.length === 0) return "(아직 장소 가설 없음)";
  return state.places
    .map((p) => `- id=${p.id}, 이름=${p.label}, 종류=${p.kind}, 현재확률=${p.weight.toFixed(3)}`)
    .join("\n");
}

/**
 * F3: 현재 장소 가설을 입력으로 후보 질문 3~5개(+답변 우도)를 생성한다
 * (prompts/questions.md). 어떤 질문을 실제로 던질지는 lib/core/question.ts의
 * selectQuestion()이 결정론적으로 선택한다 - 여기서는 재료만 만든다.
 */
export async function generateCandidateQuestions(
  state: CaseState,
): Promise<CandidateQuestionsLLM> {
  const askedList =
    state.asked.length > 0 ? state.asked.map((q) => `- ${q.text}`).join("\n") : "(없음)";

  return callStructured({
    system: getPrompt("questions.md"),
    userMessage: `현재 장소 가설:\n${describePlacesForPrompt(state)}\n\n이미 물어본 질문:\n${askedList}`,
    schema: CandidateQuestionsSchema,
    toolName: "propose_questions",
    toolDescription: "현재 장소 가설을 가장 잘 구분할 후보 질문 3~5개와 답변별 장소 우도를 생성한다.",
  });
}

/**
 * F3: 아직 말하지 않은 "그 다음 이동"을 끌어내는 경로 추적 질문 한 개를 직전
 * 답변 문맥에 맞춰 생성한다 (prompts/route.md).
 *
 * generateCandidateQuestions()와 역할이 다르다. 저쪽은 "이미 아는 장소들 중
 * 어디인가"를 가르는 질문이라 정보이득으로 고르는데, 새 장소를 발굴하는 질문은
 * 그 장소가 아직 가설 목록에 없어 정보이득이 0이다. 그래서 저 경로로는 경로
 * 추적 질문이 절대 선택되지 않아 따로 둔다.
 */
export async function generateRouteQuestion(state: CaseState): Promise<RouteQuestionLLM> {
  const route =
    state.route.length > 0
      ? state.route.map((id) => state.places.find((p) => p.id === id)?.label ?? id).join(" → ")
      : "(이동 순서가 아직 파악되지 않음)";
  const askedList =
    state.asked.length > 0 ? state.asked.map((q) => `- ${q.text}`).join("\n") : "(없음)";

  return callStructured({
    system: getPrompt("route.md"),
    userMessage: `지금까지 파악된 이동 경로:\n${route}\n\n장소 가설:\n${describePlacesForPrompt(state)}\n\n잃어버린 물건:\n${describeItemForPrompt(state.item)}\n\n이미 물어본 질문:\n${askedList}`,
    schema: RouteQuestionSchema,
    toolName: "ask_route_question",
    toolDescription:
      "경로의 마지막 지점 다음에 무엇을 했는지 끌어내는 질문 한 개를 문맥에 맞춰 생성한다.",
  });
}

function describeItemForPrompt(item: ItemAttributes): string {
  const parts = [
    item.category && `분류: ${item.category}`,
    item.color && `색상: ${item.color}`,
    item.brand && `브랜드: ${item.brand}`,
    item.features?.length && `특징: ${item.features.join(", ")}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : "(사용자가 물건 속성을 거의 말하지 않음)";
}

export interface CandidateForScoring {
  sourceId: string;
  name: string;
  category?: string;
  color?: string;
  description?: string;
}

/**
 * F6: 사용자가 설명한 물건과 후보 목록의 속성 일치도를 배치로 평가한다
 * (prompts/rank.md). 시간/장소 점수와 최종 합산은 lib/core/rank.ts가 담당한다.
 */
export async function scoreCandidateAttributes(
  item: ItemAttributes,
  candidates: CandidateForScoring[],
): Promise<AttrScoresLLM> {
  if (candidates.length === 0) return { scores: [] };

  const candidateList = candidates
    .map((c) => {
      const bits = [c.name, c.category, c.color ? `색상 ${c.color}` : undefined, c.description]
        .filter(Boolean)
        .join(" / ");
      return `- sourceId=${c.sourceId}: ${bits}`;
    })
    .join("\n");

  return callStructured({
    system: getPrompt("rank.md"),
    userMessage: `사용자가 설명한 물건:\n${describeItemForPrompt(item)}\n\n후보 목록:\n${candidateList}`,
    schema: AttrScoresSchema,
    toolName: "score_candidates",
    toolDescription: "사용자가 설명한 물건과 각 후보의 속성 일치도(0~1)와 근거를 배치로 평가한다.",
    // 후보 수에 비례해 잡는다. 고정값(2048)으로 두면 후보가 많을 때 출력이
    // 중간에서 잘려 JSON이 깨지고, 스키마 검증 실패 -> 재시도 -> 또 실패로
    // 이어진다(후보 30건을 채점하면서 대량 실패로 드러났다).
    // 1건당 sourceId + 점수 + 근거(최대 200자)로 대략 150토큰을 잡는다.
    maxTokens: Math.min(8192, 512 + candidates.length * 150),
  });
}

export interface ManualGuidePlace {
  label: string;
  guideTarget: string;
}

/**
 * F7: 직접 문의가 필요한 장소별 전화/방문 스크립트와 체크리스트를 생성한다
 * (prompts/guide.md). 사용자 입력에 없는 사실을 채우지 않는다.
 */
export async function generateGuideScripts(
  state: CaseState,
  manualPlaces: ManualGuidePlace[],
): Promise<GuideResultLLM> {
  if (manualPlaces.length === 0) return { scripts: [] };

  const placesDesc = manualPlaces.map((p) => `- ${p.label} (문의 대상: ${p.guideTarget})`).join("\n");
  const lostDateDesc = state.lostDate
    ? `${state.lostDate.from ?? "?"} ~ ${state.lostDate.to ?? "?"}${state.lostDate.fuzzy ? " (불확실)" : ""}`
    : "(사용자가 시간을 말하지 않음)";

  return callStructured({
    system: getPrompt("guide.md"),
    userMessage: `사용자가 설명한 물건:\n${describeItemForPrompt(state.item)}\n\n분실 추정 시간: ${lostDateDesc}\n\n직접 문의가 필요한 장소:\n${placesDesc}`,
    schema: GuideResultSchema,
    toolName: "generate_guides",
    toolDescription: "장소별 전화/방문 문의 스크립트와 체크리스트를 생성한다. 입력에 없는 사실은 포함하지 않는다.",
    maxTokens: 2048,
  });
}

export interface InquiryPlaceInput {
  label: string;
  kind: string;
  /** PlaceKind에서 뽑은 기관 유형 1차 추정값. LLM이 진술을 보고 바꿀 수 있다. */
  typeHint: InstitutionType;
}

/**
 * F9: 장소별 문의 카드를 생성한다 (prompts/inquiry.md). 기관 유형을 분류하고
 * 전화 스크립트·문자/이메일 초안·재문의 문구를 만든다.
 *
 * generateGuideScripts()를 대체한다. 기존 함수는 전화 스크립트 하나만 만들었고
 * 기관 유형 구분·채널별 문구·재문의 문구가 없었다.
 *
 * 연락처와 운영시간은 여기서 받지 않는다 - 출처가 검증된 data/contacts.json과
 * config/institutions.ts에서만 오고, 화면에서 코드가 붙인다. LLM이 번호를
 * 지어내면 사용자가 엉뚱한 곳에 전화를 걸게 된다.
 */
export async function generateInquiryCards(
  state: CaseState,
  places: InquiryPlaceInput[],
): Promise<InquiryCardsLLM> {
  if (places.length === 0) return { cards: [] };

  const placesDesc = places
    .map(
      (p) =>
        `- 라벨="${p.label}" / 장소종류=${p.kind} / 기관유형 1차추정=${p.typeHint}(${INSTITUTION_TYPE_LABEL[p.typeHint]})`,
    )
    .join("\n");
  const lostDateDesc = state.lostDate
    ? `${state.lostDate.from ?? "?"} ~ ${state.lostDate.to ?? "?"}${state.lostDate.fuzzy ? " (불확실)" : ""}`
    : "(사용자가 시간을 말하지 않음)";
  const routeDesc =
    state.route.length > 0
      ? state.route.map((id) => state.places.find((p) => p.id === id)?.label ?? id).join(" → ")
      : "(이동 순서가 파악되지 않음)";

  return callStructured({
    system: getPrompt("inquiry.md"),
    userMessage: `사용자가 설명한 물건:\n${describeItemForPrompt(state.item)}\n\n분실 추정 시간: ${lostDateDesc}\n\n그날의 이동 경로: ${routeDesc}\n\n문의 카드를 만들 장소 (${places.length}곳, 각각 하나씩):\n${placesDesc}`,
    schema: InquiryCardsSchema,
    toolName: "generate_inquiry_cards",
    toolDescription:
      "장소별로 문의 대상 기관 유형을 분류하고 전화 스크립트·문자/이메일 초안·재문의 문구를 생성한다. 전화번호·URL·구체적 운영시간은 포함하지 않는다.",
    // 카드 1건당 스크립트+문자본문+재문의 문구로 대략 700토큰. 고정값으로 두면
    // 장소가 많을 때 출력이 잘려 스키마 검증이 실패한다(scoreCandidateAttributes
    // 에서 실제로 겪은 문제 - lib/llm.ts의 maxTokens 주석 참고).
    maxTokens: Math.min(8192, 1024 + places.length * 700),
  });
}
