// F6: 검색 실행과 후보 랭킹. attr(속성 일치)는 LLM이 배치로 산출한 값을 입력으로
// 받고, time/place 점수와 최종 합산은 전부 결정론적으로 계산한다 (PRD §4 F6, §5).
import type { LostItemRecord, Place, RankedCandidate, TimeWindow } from "@/lib/types";
import { RANK_WEIGHTS, TIME_SCORE_HALF_LIFE_DAYS } from "@/config/weights";

function parseDate(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

function midpoint(window: TimeWindow | undefined): number | undefined {
  if (!window) return undefined;
  const from = parseDate(window.from);
  const to = parseDate(window.to);
  if (from !== undefined && to !== undefined) return (from + to) / 2;
  return from ?? to;
}

/**
 * 분실 추정 시간과 습득 일시의 근접도 (0~1). 반감기(기본 7일)마다 점수가 절반이
 * 된다. 둘 중 하나라도 모르면(시간 정보 없음) 넓게 조회한다는 원칙에 따라
 * 중립값 0.5를 반환한다.
 */
export function computeTimeScore(
  lostDate: TimeWindow | undefined,
  foundDate: string | undefined,
  halfLifeDays: number = TIME_SCORE_HALF_LIFE_DAYS,
): number {
  const lostMid = midpoint(lostDate);
  const foundMs = parseDate(foundDate);
  if (lostMid === undefined || foundMs === undefined) return 0.5;
  const diffDays = Math.abs(foundMs - lostMid) / (1000 * 60 * 60 * 24);
  return Math.pow(0.5, diffDays / halfLifeDays);
}

function normalizeText(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

/** 가설 장소 라벨과 후보의 습득/보관 장소 텍스트가 서로 포함 관계면 일치(1), 아니면 0. */
function placeMatchDegree(placeLabel: string, candidateText: string | undefined): number {
  if (!candidateText) return 0;
  const a = normalizeText(placeLabel);
  const b = normalizeText(candidateText);
  if (a.length === 0 || b.length === 0) return 0;
  return a.includes(b) || b.includes(a) ? 1 : 0;
}

/**
 * 후보의 습득/보관 장소와 가설 장소의 일치도 × 해당 가설 확률. 여러 가설 장소 중
 * 가장 높은 점수를 취한다.
 */
export function computePlaceScore(record: LostItemRecord, places: Place[]): number {
  const candidateText = record.foundPlace ?? record.storagePlace;
  let best = 0;
  for (const place of places) {
    const score = placeMatchDegree(place.label, candidateText) * place.weight;
    if (score > best) best = score;
  }
  return best;
}

export interface RankInput {
  record: LostItemRecord;
  /** LLM이 배치 호출로 산출한 속성 일치 점수 (0~1). */
  attrScore: number;
  /** LLM 생성 근거 문장. 사실 필드를 새로 만들면 안 된다 (AC2). */
  rationale: string;
}

export type RankWeights = { attr: number; time: number; place: number };

/**
 * score = wA·attr + wT·time + wP·place. attrScore만 LLM 입력값이고 나머지는
 * 결정론적이다 (AC1). 내림차순으로 정렬된 전체 목록을 반환한다 (상위 N건 선택은
 * 호출부 책임).
 */
export function rankCandidates(
  inputs: RankInput[],
  places: Place[],
  lostDate: TimeWindow | undefined,
  weights: RankWeights = RANK_WEIGHTS,
): RankedCandidate[] {
  const ranked = inputs.map(({ record, attrScore, rationale }) => {
    const time = computeTimeScore(lostDate, record.foundDate);
    const place = computePlaceScore(record, places);
    const score = weights.attr * attrScore + weights.time * time + weights.place * place;
    return { record, score, parts: { attr: attrScore, time, place }, rationale };
  });
  return ranked.sort((a, b) => b.score - a.score);
}
