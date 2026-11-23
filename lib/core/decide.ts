// F3 step 5: 종료 조건 판단 ([3 Decide] in §5 아키텍처). 순수 함수.
import type { CaseState } from "@/lib/types";

/** 최상위 가설 확률이 이 값 이상이면 종료한다. */
export const TOP_HYPOTHESIS_THRESHOLD = 0.6;

/** 질문 턴 수가 이 값에 도달하면 종료한다. */
export const MAX_TURNS = 6;

/**
 * 종료 조건(하나라도 만족): 최상위 가설 확률 >= 0.6 / 질문 6턴 도달 /
 * 사용자가 "그냥 찾아줘" 의사 표시.
 */
export function shouldStopAsking(state: CaseState, userWantsSearchNow: boolean): boolean {
  if (userWantsSearchNow) return true;
  if (state.turn >= MAX_TURNS) return true;
  const top = state.places.reduce((max, p) => Math.max(max, p.weight), 0);
  if (top >= TOP_HYPOTHESIS_THRESHOLD) return true;
  return false;
}
