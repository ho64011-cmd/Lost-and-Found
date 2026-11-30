// F5 탐색 라우터 규칙표 (PRD §4 F5). 어떤 장소 kind를 자동 검색/직접 문의로
// 보낼지 정의한다.
//
// 활용가이드 확인 결과(lib/sources/police.ts, portal.ts 주석 참고):
// "police_found_item" = 경찰청 습득물정보조회서비스(LosfundInfoInqireService),
// 실제 구현됨. PRD가 가정했던 별도 "포털기관 통합 서비스"는 가이드에서 확인되지
// 않아 "portal_lostfund"는 아직 미구현 상태로 남아 있다(호출 시 항상 실패 반환,
// Promise.allSettled로 다른 채널을 막지 않음). 지하철/공항 습득물도 결국
// 경찰청으로 인계되는 경우가 많아 police_found_item이 실질적인 주 채널이다.
// TODO: verify with guide — 지하철 운영사 등 자체 포털 API 존재 여부 추가 확인.
import type { PlaceKind } from "@/lib/types";

export type SearchChannel = "portal_lostfund" | "police_found_item";

export interface RoutingRule {
  kinds: PlaceKind[];
  /** 이 kind에 대해 호출할 자동 검색 채널 (우선순위 순, 비어 있으면 자동 검색 없음). */
  autoChannels: SearchChannel[];
  /**
   * 직접 문의 안내 시 보여줄 대상 설명. null이면 **문의할 상대가 없는 곳**이라
   * 직접 문의 안내를 만들지 않는다(본인 집·본인 차 등). 분실물을 보관해 주는
   * 제3자가 없으므로 전화 스크립트가 성립하지 않는다.
   */
  manualGuideTarget: string | null;
  /** true면 자동 검색이 주 경로, false면 직접 문의(F7)가 주 경로. */
  autoIsPrimary: boolean;
}

export const ROUTING_RULES: RoutingRule[] = [
  {
    kinds: ["subway_station", "subway_car", "bus", "taxi", "airport"],
    autoChannels: ["portal_lostfund", "police_found_item"], // TODO: verify with guide
    manualGuideTarget: "해당 운영기관 분실물센터",
    autoIsPrimary: true,
  },
  {
    kinds: ["street", "public_facility", "other"],
    autoChannels: ["police_found_item"], // TODO: verify with guide
    manualGuideTarget: "관할 경찰서",
    autoIsPrimary: true,
  },
  {
    kinds: ["cafe", "store", "restaurant"],
    // API에 없을 가능성이 높음. 경찰청 검색만 낮은 우선순위로 병행한다.
    autoChannels: ["police_found_item"], // TODO: verify with guide
    manualGuideTarget: "해당 매장",
    autoIsPrimary: false, // 직접 문의 안내(F7)가 주 경로
  },
  {
    // 본인 집·본인 차처럼 사적인 공간. 분실물을 보관해 주는 제3자가 없으므로
    // "해당 매장에 문의하세요" 같은 안내가 성립하지 않는다(매장 규칙에 묶여
    // 있던 탓에 실제로 자기 집에 전화하라는 안내가 나왔다).
    // 자동 검색은 남겨 둔다 - 차 안이라고 기억했지만 실제로는 그 근처에
    // 떨어뜨려 경찰에 접수되는 경우가 있어, 빈손으로 끝내지 않기 위함이다.
    kinds: ["private_place"],
    autoChannels: ["police_found_item"],
    manualGuideTarget: null,
    autoIsPrimary: false,
  },
];

/** 이 확률(가중치) 이상인 장소만 탐색 계획에 포함한다 (PRD §4 F5). */
export const ROUTING_THRESHOLD = 0.1;

/**
 * 이 장소 종류에 대해 직접 문의 안내를 만들어도 되는지. 규칙표의
 * manualGuideTarget이 단일 출처이므로 정책이 갈리지 않는다.
 *
 * planRouting이 이미 걸러내지만, /api/guide는 클라이언트가 보낸 목록을 받기
 * 때문에 서버에서도 확인한다(배포 후 캐시된 구버전 클라이언트 대비).
 */
export function allowsManualGuide(kind: PlaceKind): boolean {
  const rule = ROUTING_RULES.find((r) => r.kinds.includes(kind));
  return Boolean(rule?.manualGuideTarget);
}
