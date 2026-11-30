// F3 step 5: 종료 조건 판단 ([3 Decide] in §5 아키텍처). 순수 함수.
import type { CaseState, PlaceKind } from "@/lib/types";
import { looksLikeSpecificLocation } from "@/lib/location";

/** 최상위 가설 확률이 이 값 이상이면 종료한다. */
export const TOP_HYPOTHESIS_THRESHOLD = 0.6;

/** 질문 턴 수가 이 값에 도달하면 종료한다. */
export const MAX_TURNS = 6;

/** 검색 조건을 구성할 최소한의 물건 정보(분류)가 있는지 확인한다. */
export function hasMinimalItemInfo(state: CaseState): boolean {
  return Boolean(state.item.category);
}

/** 탑승 위치(구간)를 모르면 검색 범위를 좁힐 수 없는 대중교통 종류. */
const TRANSIT_KINDS: PlaceKind[] = ["bus", "subway_car", "subway_station", "taxi"];

/**
 * "학교"/"회사"/"카페"처럼 같은 이름의 장소가 전국에 수없이 많아, 어느
 * 동네인지 모르면 검색 범위를 좁힐 수 없는 장소 종류. private_place(집 등)는
 * 애초에 경찰청 습득물 검색 대상이 아니라 제외한다.
 */
const VENUE_KINDS: PlaceKind[] = [
  "cafe",
  "store",
  "restaurant",
  "public_facility",
  "airport",
  "street",
  "other",
];

/** 지역 정보가 없을 때 어떤 종류의 후속 질문이 필요한지. */
export type LocationGap = "transit" | "venue";

export interface LocationSignals {
  /**
   * LLM이 "장소를 말하긴 했는데 어느 동네인지는 알 수 없다"고 본 경우
   * (ExtractionResult.locationUnclear). 장소 종류만으로는 "내 차 안"이
   * private_place로 잡혀 질문을 건너뛰는 등 구멍이 생겨서, 문맥 판단은
   * LLM 쪽 신호를 함께 본다.
   */
  llmSaysVague?: boolean;
}

/**
 * 장소는 말했지만 "어디인지"를 좁힐 단서가 전혀 없을 때, 어떤 후속 질문이
 * 필요한지 돌려준다. 단서가 충분하면 undefined.
 *
 * 이 상태로 그냥 검색하면 전국 아무 지구대의 습득물이 섞여 나온다(실사용 중
 * 발견: "버스에서 우산을 잃어버렸다", "학교에서 지갑을 잃어버렸다"만으로 바로
 * 검색됨). 대중교통은 탑승·하차 구간을, 그 외 장소는 그 장소가 어느 동네인지를
 * 먼저 확인해야 한다.
 *
 * 대중교통이 하나라도 섞여 있으면 transit을 우선한다 - 경로 질문이 출발지와
 * 도착지를 한 번에 받아내 더 많은 단서를 주기 때문이다.
 *
 * 장소 종류(kind)만으로 판단하면 구멍이 남는다. 같은 뜻의 말도 LLM이 그때그때
 * street/private_place/other로 다르게 분류하기 때문이다("내 차 안"이
 * private_place로 잡히면 질문을 건너뛰었다). 그래서 종류로 못 걸러낸 경우에도
 * LLM이 "어느 동네인지 알 수 없다"고 보면(signals.llmSaysVague) 묻는다.
 */
export function locationDetailGap(
  state: CaseState,
  signals: LocationSignals = {},
): LocationGap | undefined {
  if (state.region) return undefined;
  if (state.places.some((p) => looksLikeSpecificLocation(p.label))) return undefined;

  if (state.places.some((p) => TRANSIT_KINDS.includes(p.kind))) return "transit";
  if (state.places.some((p) => VENUE_KINDS.includes(p.kind))) return "venue";
  // 종류 목록에 없는 장소(집·차 등)라도 어디인지 모르면 물어야 한다.
  if (signals.llmSaysVague && state.places.length > 0) return "venue";
  return undefined;
}

/**
 * 종료 조건(하나라도 만족): 최상위 가설 확률 >= 0.6 / 질문 6턴 도달 /
 * 사용자가 "그냥 찾아줘" 의사 표시.
 *
 * 장소 가설이 1개뿐이면 정규화 특성상 확률이 항상 1.0이 되어 이 조건이
 * 트리비얼하게 즉시 충족된다. 물건 정보가 전혀 없는 상태에서 이 수렴 조건만
 * 으로 종료하면 장소만 말하고 물건은 묻지 않은 채 바로 검색으로 넘어가 버리
 * 므로, 최상위 가설 확률 조건은 물건 분류를 최소 1개 이상 알고 있을 때만 적용한다.
 * (턴 수 초과/사용자의 명시적 요청은 이 조건과 무관하게 즉시 종료한다.)
 */
export function shouldStopAsking(
  state: CaseState,
  userWantsSearchNow: boolean,
  signals: LocationSignals = {},
): boolean {
  if (userWantsSearchNow) return true;
  if (state.turn >= MAX_TURNS) return true;
  if (!hasMinimalItemInfo(state)) return false;
  if (locationDetailGap(state, signals)) return false;
  // 단일 가설(place 1개)은 정규화상 항상 1.0이므로 확률 수렴이 아니다.
  // "마지막 확인 장소 1곳"만 알고 있는 상태이므로 그 이후 경로를 더 물어야 한다.
  if (state.places.length < 2) return false;
  const top = state.places.reduce((max, p) => Math.max(max, p.weight), 0);
  if (top >= TOP_HYPOTHESIS_THRESHOLD) return true;
  return false;
}
