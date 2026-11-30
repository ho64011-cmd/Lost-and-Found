// F3 step 4의 "고정 질문" 부분. 정보 이득으로 고르는 LLM 후보 질문(question.ts)
// 앞에 오는, 검색에 꼭 필요한 슬롯을 채우기 위한 결정론적 질문들이다.
//
// 이 파일로 따로 뺀 이유: 예전에는 이 로직이 app/api/chat/route.ts 안에만
// 있어서, 평가 하네스(eval/run.ts)가 대화 루프를 따로 구현하면서 이 질문들을
// 빠뜨렸다. 그래서 평가에서는 에이전트가 지역을 끝까지 묻지 않았고, 정작
// 측정하려던 "대화로 지역을 알아내는 능력"이 평가에서 빠져 있었다.
import type { CaseState, PlaceKind } from "@/lib/types";
import { hasMinimalItemInfo, locationDetailGap, type LocationSignals } from "@/lib/core/decide";
import { isAlreadyAsked } from "@/lib/core/question";

export interface FixedQuestion {
  text: string;
  reason: string;
}

/** 물건 종류를 모르면 검색 조건 자체를 만들 수 없다. */
export const ITEM_FALLBACK_QUESTION: FixedQuestion = {
  text: "잃어버린 물건은 어떤 종류인가요? (예: 지갑, 휴대폰, 이어폰, 우산 등)",
  reason: "물건 종류를 알아야 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
};

/** 오타·축약으로 물건 이름을 알아듣지 못했을 때. */
export const CLARIFY_ITEM_QUESTION: FixedQuestion = {
  text: "말씀하신 물건 이름을 정확히 알아듣지 못했어요. 다시 한 번 말씀해 주시겠어요?",
  reason: "물건 종류를 정확히 알아야 엉뚱한 후보를 추천하지 않을 수 있어서 다시 여쭤봐요.",
};

/**
 * 경로 추적 질문의 LLM 생성이 실패했을 때만 쓰는 폴백. 평소에는
 * generateRouteQuestion()이 직전 답변 문맥에 맞는 질문을 만든다 - 매번 같은
 * 문장을 반복하면 "함께 동선을 되짚는다"는 서비스의 의미가 사라지기 때문이다.
 */
export const ROUTE_FOLLOWUP_FALLBACK: FixedQuestion = {
  text: "그 뒤로 어디를 더 다녀오셨나요? 카페, 편의점, 대중교통 등 기억나는 대로 알려 주세요.",
  reason: "이동 경로를 함께 되짚어야 가장 확률 높은 분실 위치를 추릴 수 있어서 여쭤봐요.",
};

/**
 * 장소는 말했지만 "어디인지"를 좁힐 단서가 없을 때. 대중교통은 탑승·하차
 * 구간을, 그 외 장소는 어느 동네인지를 묻는다.
 */
export const LOCATION_FALLBACK_QUESTIONS: Record<
  "bus" | "subway" | "taxi" | "venue",
  FixedQuestion
> = {
  bus: {
    text: "그 버스는 어디서 타서 어디로 가는 길이었나요? (예: 버스 번호, 탄 곳과 내린 곳)",
    reason:
      "탑승·하차 위치를 알아야 그 노선이 지나간 구간 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  subway: {
    text: "그 지하철은 몇 호선이고, 어느 역에서 타서 어느 역으로 가는 길이었나요?",
    reason: "노선과 구간을 알아야 역 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  taxi: {
    text: "택시는 어디서 타서 어디로 가는 길이었나요? (출발지·도착지 동네만 알아도 괜찮아요)",
    reason: "탑승·하차 지역을 알아야 그 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  venue: {
    text: "그곳은 어느 동네에 있나요? 그날 어디서 출발해 어떻게 갔는지도 기억나는 대로 알려 주세요. (예: 가까운 역 이름, 구·동 이름)",
    reason:
      "같은 이름의 장소가 전국에 여러 곳이라, 어느 동네인지 알아야 그 근처 보관처만 찾아볼 수 있어서 여쭤봐요.",
  },
};

function transitGroup(kind: PlaceKind): "bus" | "subway" | "taxi" | undefined {
  if (kind === "bus") return "bus";
  if (kind === "subway_car" || kind === "subway_station") return "subway";
  if (kind === "taxi") return "taxi";
  return undefined;
}

function asked(state: CaseState, q: FixedQuestion): boolean {
  return isAlreadyAsked(state, { ...q, answerOptions: [] });
}

/**
 * 지금 경로 추적 질문을 던져야 하는지. 던져야 하면 호출자가
 * generateRouteQuestion()으로 문맥에 맞는 질문을 만든다(실패 시
 * ROUTE_FOLLOWUP_FALLBACK).
 *
 * 순수 함수로 둔 이유: nextFixedQuestion과 마찬가지로 이 판단이 route와 평가
 * 하네스에서 갈리면 평가가 측정하려던 능력이 평가에서 빠진다.
 *
 * 조건: 물건을 알고(검색 조건 구성 가능), 장소가 하나라도 있고, 지역 질문이
 * 먼저 필요한 상태가 아니며, 사용자가 아직 "경로를 다 말했다"고 하지 않았을 때.
 * shouldStopAsking도 routeComplete=false면 종료하지 않으므로 항상 쌍을 이룬다.
 */
export function needsRouteQuestion(
  state: CaseState,
  signals: LocationSignals = {},
): boolean {
  if (state.routeComplete) return false;
  if (!hasMinimalItemInfo(state)) return false;
  if (state.places.length === 0) return false;
  // 어디인지 모르는 장소가 있으면 지역 확인(transit/venue)이 먼저다.
  if (locationDetailGap(state, signals)) return false;
  return true;
}

/**
 * 다음에 던질 고정 질문. 없으면 null(= 정보 이득 기반 질문 단계로 넘어간다).
 *
 * 순서가 중요하다. 물건 종류를 장소 질문보다 먼저 묻는다 - 장소 가설이 여러
 * 개면 정보 이득이 계속 남아 장소 질문만 반복되고, 물건을 물을 기회가 영영
 * 오지 않기 때문이다.
 */
export function nextFixedQuestion(
  state: CaseState,
  signals: LocationSignals = {},
): FixedQuestion | null {
  if (!hasMinimalItemInfo(state) && !asked(state, ITEM_FALLBACK_QUESTION)) {
    return ITEM_FALLBACK_QUESTION;
  }

  const gap = locationDetailGap(state, signals);
  if (!gap) return null;

  // 어느 문구로든 이미 물었다면 반복하지 않는다.
  if (Object.values(LOCATION_FALLBACK_QUESTIONS).some((q) => asked(state, q))) return null;

  if (gap === "venue") return LOCATION_FALLBACK_QUESTIONS.venue;

  const group = [...state.places]
    .sort((a, b) => b.weight - a.weight)
    .map((p) => transitGroup(p.kind))
    .find((g): g is "bus" | "subway" | "taxi" => Boolean(g));
  return group ? LOCATION_FALLBACK_QUESTIONS[group] : null;
}
