// 경찰청 "분실물/습득물 정보 조회 서비스" (LostGoodsInfoInqireService) 어댑터.
//
// TODO: verify with guide — 다음 항목은 공공데이터포털 활용가이드(.hwp/.docx) 확인
// 전까지 미확정이다. 확인되는 즉시 아래 TODO를 채우고 이 주석을 지운다.
//   - 정확한 엔드포인트 URL
//   - 필수/선택 요청 파라미터명 (등록일 범위, 색상코드, 지역코드 등 §6.1 참고)
//   - 응답 XML의 필드명과 네임스페이스, 이미지 URL 제공 여부
//   - 호출 제한량(일일 트래픽)
//
// 확정 전까지는 호출하지 않고 "미구현" 상태를 반환한다. 실제 파이프라인 검증은
// lib/sources/mock.ts(fixtures)로 수행한다.
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";

const CHANNEL = "police_found_item";

export const policeSource: LostItemSource = {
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
