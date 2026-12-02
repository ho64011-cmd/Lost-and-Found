// PRD §7 데이터 모델. LLM 출력은 schema.ts(zod)로 검증한 뒤 이 타입으로 다룬다.

export type Confidence = "high" | "medium" | "low";

export type PlaceKind =
  | "cafe"
  | "store"
  | "restaurant"
  | "private_place"
  | "subway_station"
  | "subway_car"
  | "bus"
  | "taxi"
  | "airport"
  | "street"
  | "public_facility"
  | "other";

export type Evidence =
  | "strong_for"
  | "weak_for"
  | "neutral"
  | "weak_against"
  | "strong_against";

export interface TimeWindow {
  from?: string;
  to?: string;
  fuzzy: boolean;
}

export interface Place {
  id: string;
  kind: PlaceKind;
  label: string; // 예: "카페", "2호선 열차 내부"
  timeWindow?: TimeWindow;
  weight: number; // 정규화된 확률 (코드만 수정)
  confidence: Confidence; // 사용자 발화 기반 초기 확신
}

export interface ItemAttributes {
  category?: string;
  color?: string;
  brand?: string;
  features?: string[]; // 특징 (스티커, 흠집 등)
  confidenceNote?: string;
}

export interface QuestionRecord {
  id: string;
  text: string;
  reason: string;
  answer?: string;
}

export interface CaseState {
  places: Place[];
  route: string[]; // Place.id 순서 (확신 낮으면 일부만)
  item: ItemAttributes;
  lostDate?: TimeWindow;
  region?: string; // 시/도·구 수준
  asked: QuestionRecord[];
  turn: number;
  status: "collecting" | "planning" | "done";
  /** 사용자가 이동 경로를 모두 말했음을 나타냈을 때 true. 한번 true가 되면 유지된다. */
  routeComplete?: boolean;
}

// LLM 출력 스키마 (F1 추출)
export interface ExtractedPlace {
  kind: PlaceKind;
  label: string;
  timeWindow?: TimeWindow;
  confidence: Confidence;
  evidence?: Evidence;
}

export interface ExtractionResult {
  places: ExtractedPlace[];
  route: string[]; // label 기준 순서, 코드가 id로 매핑
  item: ItemAttributes;
  lostDate?: TimeWindow;
  region?: string;
  userWantsSearchNow: boolean;
  corrections: string[]; // 정정 내용
  routeComplete: boolean; // 경로를 다 말했음을 나타낼 때 true
}

export interface AnswerOption {
  label: string;
  likelihood: Record<string /* placeId */, number>;
}

export interface CandidateQuestion {
  text: string;
  reason: string;
  answerOptions: AnswerOption[];
}

// F9: 기관별 문의 에이전트. 유형·채널 정의는 config/institutions.ts에 있다.

/**
 * 문의 진행 상태. 사용자가 직접 바꾸고, 변경되면 그 장소의 가설 확률에
 * 반영된다(lib/core/inquiry.ts). 서버에 저장하지 않고 localStorage에만 둔다.
 */
export const INQUIRY_STATUSES = [
  "not_contacted",
  "contacted",
  "not_found",
  "awaiting_reply",
  "found",
] as const;

export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

/** 기관 유형별로 생성된 문의 문구 3종. 발송은 사용자가 직접 한다. */
export interface InquiryDrafts {
  /** 전화 통화용 스크립트 (인사 → 상황 → 특징 → 요청 → 연락처 → 확인할 것). */
  phoneScript: string;
  /** 문자/이메일 제목. */
  messageSubject: string;
  /** 문자/이메일 본문. */
  messageBody: string;
  /** N일 뒤 다시 문의할 때 쓸 문구. */
  followUpMessage: string;
}

export interface LostItemRecord {
  // 필드명은 API 명세 확인 후 확정 (§6.1)
  sourceId: string;
  channel: string;
  name: string;
  category?: string;
  color?: string;
  foundDate?: string;
  foundPlace?: string;
  storagePlace?: string;
  contact?: string;
  description?: string;
  raw: unknown;
}

export interface RankedCandidate {
  record: LostItemRecord;
  score: number;
  parts: { attr: number; time: number; place: number };
  rationale: string; // LLM 생성, 사실 필드 인용 금지
}
