// 포털기관 분실물 서비스 (LosfundInfoInqireService) 어댑터. 경찰 외 지하철·공항·
// 쇼핑몰 등 포털기관 보관 정보를 통합 조회한다고 알려져 있다 (§6.1).
//
// TODO: verify with guide — police.ts와 동일한 이유로 미구현. 추가로 다음도 확인:
//   - 실제로 포함된 기관 목록 (지하철 운영사별 포함 여부)
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";

const CHANNEL = "portal_lostfund";

export const portalSource: LostItemSource = {
  channel: CHANNEL,
  async search(_query: SearchQuery): Promise<SourceResult> {
    const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!serviceKey) {
      return {
        channel: CHANNEL,
        status: "failed",
        records: [],
        error: "DATA_GO_KR_SERVICE_KEY 미설정 (활용신청 승인 대기 중 - §16 질문 1)",
      };
    }
    // TODO: verify with guide - 엔드포인트/파라미터/응답 필드 확정 후 구현
    return {
      channel: CHANNEL,
      status: "failed",
      records: [],
      error: "NOT_IMPLEMENTED: 활용가이드 필드 명세 확인 전까지 미구현",
    };
  },
};
