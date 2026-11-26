// §6.1 공통 어댑터 인터페이스. 채널별 구현은 이 인터페이스를 따른다.
// 응답 필드는 활용가이드 확인 전까지 추측하지 않는다.
import type { CaseState, LostItemRecord } from "@/lib/types";

export interface SearchQuery {
  dateFrom?: string;
  dateTo?: string;
  category?: string;
  color?: string;
  regionCode?: string;
  // 사용자가 언급한 장소 라벨(예: "강남역", "신당지구대"). 지역명이 대화에서
  // region이 아니라 장소 가설로만 추출되는 경우가 많아, 어댑터가 지역 필터
  // 후보를 만들 때 regionCode와 함께 참고한다. 확률(weight) 내림차순.
  placeLabels?: string[];
  // TODO: verify with guide - 실제 요청 파라미터명(START_YMD, END_YMD, COL_CD,
  // FD_LCT_CD 등)은 §6.1에서 확인 중. 확정 전까지는 이 추상 필드만 사용한다.
}

/**
 * "skipped"는 아직 구현되지 않아 호출 자체를 하지 않은 채널이다. 장애를 뜻하는
 * "failed"와 구분해야 한다 - 미구현 채널을 failed로 보고하면 모든 검색 결과에
 * 빨간 "조회 실패" 배지가 떠서 멀쩡한 서비스가 고장난 것처럼 보인다.
 */
export type ChannelStatus = "ok" | "failed" | "empty" | "skipped";

export interface SourceResult {
  channel: string;
  status: ChannelStatus;
  records: LostItemRecord[];
  error?: string;
}

export interface LostItemSource {
  channel: string;
  search(query: SearchQuery): Promise<SourceResult>;
}

/**
 * CaseState로부터 검색 조건을 만든다. 모르는 값은 비워 둔다(§4 F6: "모를 때는
 * 조건을 비워 넓게 조회한다").
 */
export function buildSearchQuery(state: CaseState): SearchQuery {
  const placeLabels = [...state.places].sort((a, b) => b.weight - a.weight).map((p) => p.label);
  return {
    dateFrom: state.lostDate?.from,
    dateTo: state.lostDate?.to,
    category: state.item.category,
    color: state.item.color,
    regionCode: state.region,
    placeLabels,
  };
}
