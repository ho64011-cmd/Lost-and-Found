// fixtures 기반 mock 어댑터. 공공데이터포털 인증키 발급 전까지 이 어댑터로
// 파이프라인 전체를 개발/검증한다 (§6.1, §14 P0 DoD).
import type { LostItemRecord } from "@/lib/types";
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";
import sampleRecords from "@/lib/sources/fixtures/sample-records.json";

function matchesQuery(record: LostItemRecord, query: SearchQuery): boolean {
  if (query.category && record.category && record.category !== query.category) {
    return false;
  }
  if (query.color && record.color && record.color !== query.color) {
    return false;
  }
  if (query.dateFrom && record.foundDate && record.foundDate < query.dateFrom) {
    return false;
  }
  if (query.dateTo && record.foundDate && record.foundDate > query.dateTo) {
    return false;
  }
  return true;
}

export function createMockSource(
  channel: string,
  records: LostItemRecord[] = sampleRecords as LostItemRecord[],
): LostItemSource {
  return {
    channel,
    async search(query: SearchQuery): Promise<SourceResult> {
      const matched = records.filter(
        (r) => r.channel === channel && matchesQuery(r, query),
      );
      return {
        channel,
        status: matched.length > 0 ? "ok" : "empty",
        records: matched,
      };
    },
  };
}

export const mockPoliceSource = createMockSource("police_found_item");
export const mockPortalSource = createMockSource("portal_lostfund");
