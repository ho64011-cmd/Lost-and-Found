// F5 탐색 라우터 규칙표 (PRD §4 F5). 어떤 장소 kind를 자동 검색/직접 문의로
// 보낼지 정의한다.
//
// TODO: verify with guide — 포털기관 분실물 서비스(LosfundInfoInqireService)에
// 실제로 어떤 운영기관(지하철/공항/쇼핑몰 등)이 포함되는지, 경찰청 서비스
// (LostGoodsInfoInqireService)의 보관 범위가 무엇인지는 공공데이터포털 활용가이드로
// 확인 전까지 가정이다. 확인되면 이 파일의 kinds/autoChannels를 갱신한다.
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
    kinds: ["subway_station", "subway_car", "bus", "airport"],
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
