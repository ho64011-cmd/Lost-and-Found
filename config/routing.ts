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
  /** 직접 문의 안내 시 보여줄 대상 설명. */
  manualGuideTarget: string;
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
    kinds: ["cafe", "store", "restaurant", "private_place"],
    // API에 없을 가능성이 높음. 경찰청 검색만 낮은 우선순위로 병행한다.
    autoChannels: ["police_found_item"], // TODO: verify with guide
    manualGuideTarget: "해당 매장",
    autoIsPrimary: false, // 직접 문의 안내(F7)가 주 경로
  },
];

/** 이 확률(가중치) 이상인 장소만 탐색 계획에 포함한다 (PRD §4 F5). */
export const ROUTING_THRESHOLD = 0.1;
