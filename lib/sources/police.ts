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
//   - DEP_PLACE는 실제로 서버 쪽 부분일치(LIKE) 필터로 동작함을 확인했다(예:
//     DEP_PLACE=신당 -> "신당지구대"/"신당파출소"만 반환). 단, 정확 일치에
//     가까워서 사용자가 말한 지역명 그대로("강남역", "서울 강남구")는 공식
//     경찰서/지구대 명칭과 글자가 달라 0건이 나오기 쉽다(예: "강남역"은 0건,
//     "강남"은 "서울강남경찰서"로 매칭됨). 그래서 지역 문자열에서 조사/접미사를
//     뗀 "핵심 키워드"까지 순서대로 시도한다.
//   - 지역명이 F1 추출 단계에서 region이 아니라 장소 가설(Place.label)로만
//     잡히는 경우가 실제로 많다(예: "강남역에서 탔었어요"는 place만 잡히고
//     region은 비어 있음). 그래서 regionCode뿐 아니라 placeLabels(확률 높은
//     순)도 함께 DEP_PLACE 후보로 시도한다.
//   - 사용자가 지역/장소를 언급했는데 그 후보들이 전부 0건이면, 지역 조건을
//     버리고 전국 결과로 바꿔치기하지 않는다 — 엉뚱하게 먼 지역 결과가 마치
//     일치하는 것처럼 보이기 때문이다(실사용 중 발견: "강남역"이라고 했는데
//     울산 방어진파출소 결과가 나오는 문제). 언급된 지역/장소가 아예 없을
//     때만 조건 없이 넓게 조회한다(§4 F6 "모를 때는 조건을 비워 넓게
//     조회한다" — 아는 지역은 존중하고, 모를 때만 넓힌다).
import { XMLParser } from "fast-xml-parser";
import type { LostItemRecord } from "@/lib/types";
import type { LostItemSource, SearchQuery, SourceResult } from "@/lib/sources/types";

const CHANNEL = "police_found_item";
const BASE_URL = "http://apis.data.go.kr/1320000/LosfundInfoInqireService";
const REQUEST_TIMEOUT_MS = 8000;

// 지역명 뒤에 흔히 붙는 행정구역/역 접미사. "강남역" -> "강남", "서울 강남구"의
// 마지막 토큰 "강남구" -> "강남" 처럼, 공식 경찰서/지구대 명칭에 더 가까운
// 핵심 키워드를 뽑아내기 위해 사용한다.
const REGION_SUFFIXES = ["역", "구", "시", "읍", "면", "동", "리", "로"];

/**
 * 사용자가 말한 지역 문자열에서 DEP_PLACE로 시도해볼 후보를 순서대로
 * 만든다: ① 원문 그대로, ② (여러 단어면) 마지막 단어에서 흔한 접미사를 뗀
 * 핵심 키워드. 최대 2개까지만 만들어 API 호출 횟수를 제한한다.
 */
export function buildRegionCandidates(region: string): string[] {
  const trimmed = region.trim();
  if (!trimmed) return [];

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const lastToken = tokens[tokens.length - 1] ?? trimmed;

  let core = lastToken;
  for (const suf of REGION_SUFFIXES) {
    if (lastToken.length > suf.length && lastToken.endsWith(suf)) {
      core = lastToken.slice(0, -suf.length);
      break;
    }
  }

  const candidates = [trimmed];
  if (core && core !== trimmed) candidates.push(core);
  return candidates;
}

/** API 호출 횟수를 제한하기 위한 지역/장소 후보 상한. */
const MAX_LOCATION_ATTEMPTS = 5;

function lastTokenOf(value: string): string {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  return tokens[tokens.length - 1] ?? value.trim();
}

/**
 * "강남역"/"신당동"처럼 행정구역·역 접미사로 끝나 구체적인 지역명으로 보이는지
 * 판단한다. "카페"/"버스"/"지하철" 같은 일반 장소 종류 단어는 이 접미사로
 * 끝나지 않으므로 false가 된다 — 이 구분이 중요한 이유는 아래 search()에서
 * "진짜 지역을 말했는데 못 찾음(좁은 결과 유지)"과 "그냥 일반 장소라 지역
 * 정보가 없음(넓게 조회)"을 가르는 데 쓰이기 때문이다.
 */
function looksLikeSpecificLocation(value: string): boolean {
  const token = lastTokenOf(value);
  return REGION_SUFFIXES.some((suf) => token.length > suf.length && token.endsWith(suf));
}

export interface LocationCandidates {
  /** DEP_PLACE로 순서대로 시도해볼 후보. */
  candidates: string[];
  /**
   * region이거나 장소 라벨이 구체적인 지역명으로 보이는 경우 true. true인데
   * candidates가 전부 0건이면, 전국 결과로 조용히 바꿔치기하지 않고 그 지역
   * 근처에는 없다고 본다(먼 지역 결과 오염 방지). false면(일반 장소 종류뿐이라
   * 지역 신호가 없으면) 평소처럼 조건 없이 넓게 조회한다.
   */
  hasSpecificLocation: boolean;
}

/**
 * query.regionCode와 query.placeLabels(확률 높은 순)를 합쳐 DEP_PLACE로
 * 시도해볼 후보 목록을 만든다. regionCode가 가장 구체적인 신호이므로
 * 먼저 오고, 그다음 장소 라벨 순이다. 중복은 제거한다.
 */
export function buildLocationCandidates(
  query: Pick<SearchQuery, "regionCode" | "placeLabels">,
): LocationCandidates {
  const raw: string[] = [];
  if (query.regionCode) raw.push(query.regionCode);
  if (query.placeLabels) raw.push(...query.placeLabels);

  let hasSpecificLocation = Boolean(query.regionCode);
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (looksLikeSpecificLocation(value)) hasSpecificLocation = true;
    for (const candidate of buildRegionCandidates(value)) {
      if (!seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
    }
  }
  return { candidates: candidates.slice(0, MAX_LOCATION_ATTEMPTS), hasSpecificLocation };
}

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

// parseTagValue: false — 그렇지 않으면 resultCode "00"이 숫자 0으로 파싱되어
// 문자열 비교("00")가 깨진다. atcId 등도 선행 0을 가진 문자열이라 전부 문자열로
// 유지한다.
const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false });

/**
 * 공공데이터포털은 서비스키를 "Encoding"(이미 URL-인코딩됨)과 "Decoding"(원문) 두
 * 형태로 제공한다. 어느 쪽을 .env.local에 붙여넣었든 URLSearchParams가 한 번만
 * 인코딩하도록, 이미 인코딩된 값이면 먼저 복원한다(이중 인코딩 방지). 앞뒤
 * 공백도 제거한다(복붙 시 섞여 들어가는 경우가 있음).
 */
function normalizeServiceKey(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.includes("%")) return trimmed;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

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

async function fetchPage(
  serviceKey: string,
  category: string | undefined,
  depPlace: string | undefined,
): Promise<SourceResult> {
  const params = new URLSearchParams({ serviceKey, numOfRows: "20", pageNo: "1" });
  if (category) params.set("PRDT_NM", category);
  if (depPlace) params.set("DEP_PLACE", depPlace);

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
}

export const policeSource: LostItemSource = {
  channel: CHANNEL,
  async search(query: SearchQuery): Promise<SourceResult> {
    const rawServiceKey = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!rawServiceKey) {
      return {
        channel: CHANNEL,
        status: "failed",
        records: [],
        error: "DATA_GO_KR_SERVICE_KEY 미설정",
      };
    }
    const serviceKey = normalizeServiceKey(rawServiceKey);

    const { candidates, hasSpecificLocation } = buildLocationCandidates(query);
    if (candidates.length === 0) {
      return fetchPage(serviceKey, query.category, undefined);
    }

    let lastResult: SourceResult | undefined;
    for (const candidate of candidates) {
      const result = await fetchPage(serviceKey, query.category, candidate);
      if (result.status === "failed") return result;
      if (result.records.length > 0) return result;
      lastResult = result;
    }

    if (hasSpecificLocation) {
      // 구체적인 지역/역을 말했는데 그 근처에서는 찾지 못한 경우다. 지역
      // 조건을 버리고 전국 결과로 바꿔치기하지 않고, 그대로 반환한다(위 파일
      // 상단 주석 참고 - 멀리 떨어진 결과가 마치 일치하는 것처럼 보이는
      // 문제 방지). UI는 이 빈 결과를 "직접 문의 필요" 탭으로 안내한다.
      return lastResult!;
    }

    // 일반 장소 종류(카페/버스 등)뿐이고 구체적 지역 신호는 없었으므로,
    // 평소처럼 조건 없이 넓게 재조회한다(§4 F6 "모를 때는 비워 넓게 조회").
    return fetchPage(serviceKey, query.category, undefined);
  },
};
