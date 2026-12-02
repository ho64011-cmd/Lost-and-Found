// LLM 구조화 출력 검증 스키마 (zod v4). lib/llm.ts가 모든 LLM 응답을 이 스키마로
// 검증한 뒤에만 사용한다. 검증 실패 시 1회 재시도 후 안전한 오류를 보인다 (§16 원칙 3).
import { z } from "zod";
import { INSTITUTION_TYPES } from "@/config/institutions";

export const PLACE_KINDS = [
  "cafe",
  "store",
  "restaurant",
  "private_place",
  "subway_station",
  "subway_car",
  "bus",
  "taxi",
  "airport",
  "street",
  "public_facility",
  "other",
] as const;

export const EVIDENCE_GRADES = [
  "strong_for",
  "weak_for",
  "neutral",
  "weak_against",
  "strong_against",
] as const;

export const CONFIDENCE_LEVELS = ["high", "medium", "low"] as const;

const TimeWindowSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  fuzzy: z.boolean(),
});

const ItemAttributesSchema = z.object({
  category: z.string().optional(),
  color: z.string().optional(),
  brand: z.string().optional(),
  features: z.array(z.string()).optional(),
  confidenceNote: z.string().optional(),
});

// F1: 대화형 상황 재구성 추출 결과
export const ExtractedPlaceSchema = z.object({
  kind: z.enum(PLACE_KINDS),
  label: z.string(),
  timeWindow: TimeWindowSchema.optional(),
  confidence: z.enum(CONFIDENCE_LEVELS),
  evidence: z.enum(EVIDENCE_GRADES).optional(),
});

export const ExtractionResultSchema = z.object({
  places: z.array(ExtractedPlaceSchema),
  // route/userWantsSearchNow/corrections는 LLM이 간헉적으로 빠뜨려도(예: 해당
  // 발화에 이동경로나 정정이 없는 경우) 전체 검증이 실패하지 않도록 기본값을
  // 둔다. 기본값은 "정보 없음/false"로, 없는 사실을 만들어내지 않는다.
  route: z.array(z.string()).default([]),
  item: ItemAttributesSchema,
  lostDate: TimeWindowSchema.optional(),
  region: z.string().optional(),
  userWantsSearchNow: z.boolean().default(false),
  corrections: z.array(z.string()).default([]),
  // 물건 종류를 말하려 한 것은 분명하지만 오타·축약·알아보기 힘든 단어라
  // category를 신뢰할 수 없을 때 true. 이 경우 category는 비워 두고(짐작 금지)
  // 코드가 사용자에게 다시 말해 달라고 요청한다(막 추천 방지).
  itemUnclear: z.boolean().default(false),
  // 장소를 말하긴 했는데 그 표현만으로는 "어느 동네인지" 알 수 없을 때 true
  // ("우리 집 앞", "내 차 안", "회사 근처"). 장소 종류(kind)만으로 판단하면
  // 같은 뜻도 때에 따라 street/private_place/other로 갈려 놓치는 경우가 생겨,
  // 이 판단은 문맥을 읽을 수 있는 LLM에 맡긴다.
  locationUnclear: z.boolean().default(false),
  // 사용자가 이동 경로를 모두 말했음을 나타냈을 때 true (규칙 10).
  // 한 번 true가 되면 state에서도 유지되므로 이후 경로 추가 질문을 하지 않는다.
  routeComplete: z.boolean().default(false),
});

export type ExtractionResultLLM = z.infer<typeof ExtractionResultSchema>;

// F3: 능동 질문 정책 - 후보 질문 생성
export const AnswerOptionSchema = z.object({
  label: z.string(),
  likelihood: z.record(z.string(), z.number().min(0).max(1)),
});

export const CandidateQuestionSchema = z.object({
  text: z.string(),
  reason: z.string(),
  answerOptions: z.array(AnswerOptionSchema).min(2),
});

export const CandidateQuestionsSchema = z.object({
  questions: z.array(CandidateQuestionSchema).min(1).max(5),
});

export type CandidateQuestionsLLM = z.infer<typeof CandidateQuestionsSchema>;

// F3: 경로 추적 질문 (prompts/route.md). CandidateQuestionSchema와 달리
// answerOptions가 없다 - 아직 모르는 장소를 발굴하는 질문이라 기존 가설에 대한
// 우도를 정의할 수 없고, 정보이득으로 고르지도 않는다(항상 이 질문을 던진다).
export const RouteQuestionSchema = z.object({
  text: z.string(),
  reason: z.string(),
});

export type RouteQuestionLLM = z.infer<typeof RouteQuestionSchema>;

// F6: 후보 속성 일치 배치 채점 (사실 필드는 포함하지 않음 - rationale은 근거 문장만)
export const AttrScoreSchema = z.object({
  sourceId: z.string(),
  attrScore: z.number().min(0).max(1),
  rationale: z.string().max(200),
});

export const AttrScoresSchema = z.object({
  scores: z.array(AttrScoreSchema),
});

export type AttrScoresLLM = z.infer<typeof AttrScoresSchema>;

// F7: 직접 문의 안내 생성
export const GuideScriptSchema = z.object({
  placeLabel: z.string(),
  script: z.string(),
  checklist: z.array(z.string()),
});

export const GuideResultSchema = z.object({
  scripts: z.array(GuideScriptSchema),
});

export type GuideResultLLM = z.infer<typeof GuideResultSchema>;

// F9: 기관별 문의 카드 (prompts/inquiry.md). 기관 유형 분류 + 문구 3종.
// 연락처·운영시간은 여기에 없다 - 출처가 검증된 data/contacts.json과
// config/institutions.ts에서만 오고, 코드가 화면에 붙인다.
export const InquiryCardSchema = z.object({
  /** 입력으로 준 장소 라벨 그대로. 코드가 이 값으로 Place와 다시 맞춘다. */
  placeLabel: z.string(),
  institutionType: z.enum(INSTITUTION_TYPES),
  /** 분류 확신이 낮아 사용자 확인이 필요한지. true면 institutionType은 other다. */
  needsConfirmation: z.boolean().default(false),
  /** needsConfirmation일 때 사용자에게 던질 확인 질문 한 문장. */
  confirmQuestion: z.string().default(""),
  phoneScript: z.string(),
  messageSubject: z.string(),
  messageBody: z.string(),
  followUpMessage: z.string(),
  /** 이 사용자 상황에서 특히 도움이 될 준비 팁 한 문장. */
  prepareNote: z.string().default(""),
});

export const InquiryCardsSchema = z.object({
  cards: z.array(InquiryCardSchema),
});

export type InquiryCardLLM = z.infer<typeof InquiryCardSchema>;
export type InquiryCardsLLM = z.infer<typeof InquiryCardsSchema>;
