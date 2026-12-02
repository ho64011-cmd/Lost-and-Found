// F9: 문의 상태 ↔ 가설 확률 연결. 순수 함수.
//
// 문의 결과는 지금까지 쓰던 어떤 증거보다도 강한 증거다. 대화에서 얻는
// 증거("카페였던 것 같아요")는 사용자의 기억이지만, "그 카페에 전화했는데
// 없다고 한다"는 사실 확인이다. 그래서 상태 변경을 기존 증거 등급 체계
// (lib/core/posterior.ts)에 그대로 물려 확률을 다시 계산한다.
import type { CaseState, Evidence, InquiryStatus, Place } from "@/lib/types";
import { updatePosterior } from "@/lib/core/posterior";

export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = {
  not_contacted: "미문의",
  contacted: "문의함",
  not_found: "없음",
  awaiting_reply: "회신 대기",
  found: "찾음",
};

/**
 * 상태를 증거 등급으로 바꾼다.
 *
 * - not_found("없다고 한다") → strong_against(×0.25). 지우지 않고 낮추는
 *   이유: 기관이 아직 등록하지 않았거나 다른 창구에 있을 수 있어, 확정적
 *   배제가 아니다. 다른 후보가 올라오면서 자연히 뒤로 밀린다.
 * - found → strong_for(×3.0). 끝난 상태지만 화면 정렬을 위해 올려 둔다.
 * - contacted / awaiting_reply → 아직 결과를 모르므로 neutral. 확률을
 *   건드리지 않는다("물어봤다"는 사실 자체는 장소에 대한 증거가 아니다).
 * - not_contacted → neutral.
 */
export const INQUIRY_STATUS_EVIDENCE: Record<InquiryStatus, Evidence> = {
  not_contacted: "neutral",
  contacted: "neutral",
  not_found: "strong_against",
  awaiting_reply: "neutral",
  found: "strong_for",
};

/** 상태 변경이 확률에 영향을 주는지. UI에서 "확률이 조정됐다"고 알릴 때 쓴다. */
export function affectsProbability(status: InquiryStatus): boolean {
  return INQUIRY_STATUS_EVIDENCE[status] !== "neutral";
}

/**
 * 장소별 문의 상태를 모두 반영해 확률을 다시 계산한다.
 *
 * 누적이 아니라 매번 원래 가중치에서 다시 계산한다(basePlaces 인자). 상태를
 * "없음 → 미문의"로 되돌렸을 때 확률도 같이 돌아와야 하는데, 현재 가중치에
 * 배수를 또 곱하면 되돌릴 방법이 없기 때문이다.
 */
export function applyInquiryStatuses(
  basePlaces: Place[],
  statuses: Partial<Record<string, InquiryStatus>>,
): Place[] {
  const evidence: Partial<Record<string, Evidence>> = {};
  for (const place of basePlaces) {
    const status = statuses[place.id];
    if (!status) continue;
    const grade = INQUIRY_STATUS_EVIDENCE[status];
    if (grade !== "neutral") evidence[place.id] = grade;
  }
  if (Object.keys(evidence).length === 0) return basePlaces;
  return updatePosterior(basePlaces, evidence);
}

/**
 * 다음에 문의해 볼 장소. "없음"으로 배제되지 않은 후보 중 확률이 가장 높은
 * 곳을 고른다. 이미 찾았으면 추천할 것이 없다.
 *
 * 완료기준 4: "없음" 선택 시 다음 후보가 우선 추천되는 것이 이 함수다.
 */
export function nextPlaceToContact(
  places: Place[],
  statuses: Partial<Record<string, InquiryStatus>>,
): Place | undefined {
  if (places.some((p) => statuses[p.id] === "found")) return undefined;

  const open = places.filter((p) => {
    const status = statuses[p.id] ?? "not_contacted";
    return status === "not_contacted";
  });
  // 미문의가 없으면 회신을 기다리는 곳이라도 알려 준다(문의함 포함).
  const pool = open.length > 0 ? open : places.filter((p) => statuses[p.id] !== "not_found");
  return [...pool].sort((a, b) => b.weight - a.weight)[0];
}

/** 모든 후보를 "없음"으로 확인한 상태. 화면에서 다음 행동을 안내해야 한다. */
export function allRuledOut(
  places: Place[],
  statuses: Partial<Record<string, InquiryStatus>>,
): boolean {
  if (places.length === 0) return false;
  return places.every((p) => statuses[p.id] === "not_found");
}

/**
 * 상태 변경을 반영한 CaseState. 알림 재등록 등 state를 다시 쓰는 곳에서
 * 갱신된 확률을 쓰도록 한다.
 */
export function stateWithInquiryStatuses(
  state: CaseState,
  basePlaces: Place[],
  statuses: Partial<Record<string, InquiryStatus>>,
): CaseState {
  return { ...state, places: applyInquiryStatuses(basePlaces, statuses) };
}
