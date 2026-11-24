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
 * 버스/지하철/택시 안에서 잃어버렸다고만 하고 구체적인 지역/역/구간 정보가
 * 전혀 없으면 true. 이 상태로 검색하면 "어디서 탔는지"와 무관하게 전국
 * 아무 지구대의 습득물이 섞여 나오므로, 탑승·하차 위치를 먼저 확인해야
 * 한다(실사용 중 발견: "버스에서 우산을 잃어버렸다"만으로 바로 검색됨).
 */
export function needsRouteDetail(state: CaseState): boolean {
  const hasTransitPlace = state.places.some((p) => TRANSIT_KINDS.includes(p.kind));
  if (!hasTransitPlace) return false;
  if (state.region) return false;
  return !state.places.some((p) => looksLikeSpecificLocation(p.label));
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
export function shouldStopAsking(state: CaseState, userWantsSearchNow: boolean): boolean {
  if (userWantsSearchNow) return true;
  if (state.turn >= MAX_TURNS) return true;
  if (!hasMinimalItemInfo(state)) return false;
  if (needsRouteDetail(state)) return false;
  const top = state.places.reduce((max, p) => Math.max(max, p.weight), 0);
  if (top >= TOP_HYPOTHESIS_THRESHOLD) return true;
  return false;
}
