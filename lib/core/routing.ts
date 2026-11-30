// F5: 탐색 라우터. 확률 임계값 이상인 장소마다 자동 검색 채널과 직접 문의 필요
// 여부를 config/routing.ts 규칙표로 결정한다. 순수 함수.
import type { CaseState, Place, PlaceKind } from "@/lib/types";
import {
  ROUTING_RULES,
  ROUTING_THRESHOLD,
  type RoutingRule,
  type SearchChannel,
} from "@/config/routing";

export interface ChannelPlan {
  place: Place;
  channels: SearchChannel[];
  isPrimary: boolean;
}

export interface ManualPlan {
  place: Place;
  guideTarget: string;
}

export interface SearchPlan {
  auto: ChannelPlan[];
  manual: ManualPlan[];
}

function findRule(kind: PlaceKind): RoutingRule | undefined {
  return ROUTING_RULES.find((r) => r.kinds.includes(kind));
}

/**
 * state.places 중 weight가 threshold 이상인 장소에 대해 자동 검색/직접 문의 계획을
 * 만든다. 자동 검색이 주 경로인 장소는 auto에만, 아닌 장소(카페 등)는 manual에
 * 포함되고, 낮은 우선순위 보조 채널이 있으면 auto에도 함께 올라간다 (PRD 표 참고).
 */
export function planRouting(
  state: CaseState,
  threshold: number = ROUTING_THRESHOLD,
): SearchPlan {
  const relevant = state.places.filter((p) => p.weight >= threshold);
  const auto: ChannelPlan[] = [];
  const manual: ManualPlan[] = [];

  for (const place of relevant) {
    const rule = findRule(place.kind);
    if (!rule) continue; // 규칙표에 없는 kind는 안전하게 스킵 (전 kind 커버되어야 함)

    if (rule.autoChannels.length > 0) {
      auto.push({ place, channels: rule.autoChannels, isPrimary: rule.autoIsPrimary });
    }
    // manualGuideTarget이 null이면 문의할 상대가 없는 곳(본인 집·본인 차)이라
    // 직접 문의 안내를 만들지 않는다.
    if (!rule.autoIsPrimary && rule.manualGuideTarget) {
      manual.push({ place, guideTarget: rule.manualGuideTarget });
    }
  }

  return { auto, manual };
}
