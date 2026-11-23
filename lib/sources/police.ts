// 경찰청 "습득물정보 조회 서비스" (LosfundInfoInqireService) 어댑터.
//
// 활용가이드(NIA-IFT-OpenAPI활용가이드-02.경찰청-습득물정보조회서비스_v4.0)로
// 확인된 내용:
//   - 서비스는 경찰청 산하기관이 "보관 중인 습득물"을 조회한다. PRD가 가정했던
//     "포털기관(지하철/공항 등) 통합 서비스"는 아니다 — 경찰청 단일 기관 서비스다.
//     (별도 포털 서비스는 확인되지 않았음 - portal.ts 참고)
//   - Base URL: http://apis.data.go.kr/1320000/LosfundInfoInqireService
//   - 오퍼레이션 getLosfundInfoAccTpNmCstdyPlace(물품명/보관장소별 조회)를 사용한다.
//     PRDT_NM(물품명), DEP_PLACE(보관장소)가 자유 텍스트라 CaseState의 자유 서술
//     속성과 바로 맞는다. 날짜 범위 파라미터는 이 오퍼레이션에 없다(시간 점수는
//     rank.ts가 반환된 fdYmd로 계산).
//   - 다른 오퍼레이션(getLosfundInfoAccToClAreaPd 등)은 PRDT_CL_CD_01/02,
//     FD_COL_CD, N_FD_LCT_CD 같은 코드값을 요구하는데 코드표가 가이드에 없어
//     사용하지 않는다 (TODO: verify with guide - 코드표 확보 시 정밀 검색으로 확장).
//   - 목록 응답에는 습득 "장소"(fdPlace)가 없고 보관 경찰서명(depPlace)만 있다.
//     실제 습득 장소는 상세조회(getLosfundDetailInfo)에서만 제공되므로, 장소
//     일치 점수(rank.ts computePlaceScore)는 1차로는 보관 경찰서명 기준이 된다.
//   - 응답은 XML이다. resultCode "00"이 성공.
import { XMLParser } from "fast-xml-parser";
import type { LostItemRecord } from "@/lib/types";
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";

const CHANNEL = "police_found_item";
const BASE_URL = "http://apis.data.go.kr/1320000/LosfundInfoInqireService";
const REQUEST_TIMEOUT_MS = 8000;

interface LosfundItem {
  atcId: string;
  clrNm?: string;
  depPlace?: string;
  fdFilePathImg?: string;
  fdPrdtNm?: string;
  fdSbjt?: string;
  fdSn?: string | number;
  fdYmd?: string;
  prdtClNm?: string;
  rnum?: string | number;
}

interface LosfundResponse {
  response?: {
    header?: { resultCode?: string; resultMsg?: string };
    body?: { items?: { item?: LosfundItem | LosfundItem[] } };
  };
}

const parser = new XMLParser({ ignoreAttributes: true });

function toRecord(item: LosfundItem): LostItemRecord {
  return {
    sourceId: String(item.atcId),
    channel: CHANNEL,
    name: item.fdPrdtNm ?? "",
    category: item.prdtClNm,
    color: item.clrNm,
    foundDate: item.fdYmd,
    // TODO: verify with guide - 실제 습득 장소는 getLosfundDetailInfo(fdPlace)에만
    // 있다. 목록 조회에서는 보관장소(경찰서명)로 대신한다.
    foundPlace: item.depPlace,
    storagePlace: item.depPlace,
    contact: undefined,
    description: item.fdSbjt,
    raw: item,
  };
}

export const policeSource: LostItemSource = {
  channel: CHANNEL,
  async search(query: SearchQuery): Promise<SourceResult> {
    const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!serviceKey) {
      return {
        channel: CHANNEL,
        status: "failed",
        records: [],
        error: "DATA_GO_KR_SERVICE_KEY 미설정",
      };
    }

    const params = new URLSearchParams({
      serviceKey,
      numOfRows: "20",
      pageNo: "1",
    });
    if (query.category) params.set("PRDT_NM", query.category);

    const url = `${BASE_URL}/getLosfundInfoAccTpNmCstdyPlace?${params.toString()}`;

    let text: string;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) {
        return { channel: CHANNEL, status: "failed", records: [], error: `HTTP ${res.status}` };
      }
      text = await res.text();
    } catch (err) {
      return {
        channel: CHANNEL,
        status: "failed",
        records: [],
        error: err instanceof Error ? err.message : "네트워크 오류",
      };
    }

    let parsed: LosfundResponse;
    try {
      parsed = parser.parse(text) as LosfundResponse;
    } catch {
      return { channel: CHANNEL, status: "failed", records: [], error: "응답 XML 파싱 실패" };
    }

    const header = parsed.response?.header;
    if (header?.resultCode !== "00") {
      return {
        channel: CHANNEL,
        status: "failed",
        records: [],
        error: header?.resultMsg ?? "알 수 없는 응답 코드",
      };
    }

    const rawItems = parsed.response?.body?.items?.item;
    const items = rawItems ? (Array.isArray(rawItems) ? rawItems : [rawItems]) : [];
    const records = items.map(toRecord);

    return { channel: CHANNEL, status: records.length > 0 ? "ok" : "empty", records };
  },
};
