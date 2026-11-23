// LLM 구조화 출력 검증 스키마 (zod v4). lib/llm.ts가 모든 LLM 응답을 이 스키마로
// 검증한 뒤에만 사용한다. 검증 실패 시 1회 재시도 후 안전한 오류를 보인다 (§16 원칙 3).
import { z } from "zod";

export const PLACE_KINDS = [
  "cafe",
  "store",
  "restaurant",
  "private_place",
  "subway_station",
  "subway_car",
  "bus",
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
  route: z.array(z.string()),
  item: ItemAttributesSchema,
  lostDate: TimeWindowSchema.optional(),
  region: z.string().optional(),
  userWantsSearchNow: z.boolean(),
  corrections: z.array(z.string()),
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
