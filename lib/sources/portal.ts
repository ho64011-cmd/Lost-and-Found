// "포털기관 분실물 서비스" 어댑터 자리.
//
// 활용가이드(NIA-IFT-OpenAPI활용가이드 02.경찰청-습득물/분실물정보조회서비스)를
// 확인한 결과, PRD가 가정했던 "지하철/공항/쇼핑몰 등 포털기관을 통합 조회하는
// 별도 서비스"는 이 두 문서에 존재하지 않았다. 두 문서 모두 경찰청
// (LosfundInfoInqireService=습득물, LostGoodsInfoInqireService=분실물) 단일
// 기관 서비스였다. 즉 지하철역 등에서의 습득물도 경찰청 습득물 서비스
// (police.ts)에 포함되어 있을 가능성이 높고(§3 경찰청이 신고받아 보관), 별도의
// 포털 채널은 현재 근거가 없다.
//
// TODO: verify with guide - 공공데이터포털에 지하철 운영사(서울교통공사 등)나
// 공항공사가 별도로 제공하는 습득물 API가 있는지는 추가 확인이 필요하다. 그
// 전까지는 호출하지 않고 "미구현"을 반환한다 (라우팅 규칙표의 보조 채널로만
// 남겨둔다).
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";

const CHANNEL = "portal_lostfund";

export const portalSource: LostItemSource = {
  channel: CHANNEL,
  async search(_query: SearchQuery): Promise<SourceResult> {
    // failed가 아니라 skipped다. 장애가 아니라 "아직 구현하지 않아 호출하지
    // 않음"이므로, UI에 조회 실패로 표시되면 안 된다 (lib/sources/types.ts 참고).
    return {
      channel: CHANNEL,
      status: "skipped",
      records: [],
      error: "NOT_IMPLEMENTED: 포털기관 통합 서비스 근거 미확인 (portal.ts 주석 참고)",
    };
  },
};
