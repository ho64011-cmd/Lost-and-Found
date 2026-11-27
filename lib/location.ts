// 장소/지역 문자열 처리 공통 유틸. lib/sources/police.ts(검색 쿼리 후보 생성)와
// lib/core/decide.ts(지역 후속 질문 필요 여부 판단)가 함께 쓴다.
import { findJurisdictionKeyword } from "@/config/jurisdiction";

// 지역명 뒤에 흔히 붙는 행정구역/역 접미사. "강남역" -> "강남", "강남구" ->
// "강남"처럼 공식 경찰서/지구대 명칭에 더 가까운 핵심 키워드를 뽑아내기 위해
// 사용한다.
export const REGION_SUFFIXES = ["역", "구", "시", "읍", "면", "동", "리", "로"];

/**
 * 토큰 하나가 "강남역"/"신당동"처럼 구체적인 지역명으로 보이는지.
 *
 * 접미사를 뗀 나머지(핵심 키워드)가 최소 2글자는 되어야 지역명으로 친다
 * ("강남역" -> "강남"은 인정, "택시"는 "시"로 끝나지만 나머지가 "택" 1글자뿐이라
 * 제외 — 그렇지 않으면 "택시"를 지역명으로 오인한다).
 */
/**
 * 접미사로 끝나지만 지역명이 아닌 일반 장소 단어. 이런 말을 지역으로 오인하면
 * 두 가지가 한꺼번에 망가진다 - 쓸모없는 키워드로 조회하느라 한 번을 낭비하고,
 * "구체적 지역을 말했다"로 판정되어 못 찾았을 때 전국으로 넓히지도 못한다
 * (실제로 "지하철역"이 지역으로 잡혀 0건이 되는 것을 평가 중에 발견했다).
 */
const GENERIC_PLACE_WORDS = new Set([
  "지하철역",
  "전철역",
  "기차역",
  "버스정류장",
  "정류장",
  "고속도로",
  "지하도",
  "지하차도",
  "횡단보도",
  "주차장",
  "교차로",
  "사거리",
  "터미널",
]);

function isSpecificToken(token: string): boolean {
  if (GENERIC_PLACE_WORDS.has(token)) return false;
  return REGION_SUFFIXES.some((suf) => token.length - suf.length >= 2 && token.endsWith(suf));
}

function tokenize(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

/** 접미사를 뗀 핵심 키워드. 뗄 게 없으면 원래 토큰 그대로. */
function stripRegionSuffix(token: string): string {
  for (const suf of REGION_SUFFIXES) {
    if (token.length - suf.length >= 2 && token.endsWith(suf)) {
      return token.slice(0, -suf.length);
    }
  }
  return token;
}

/**
 * "강남역"/"역삼동 회사"처럼 구체적인 지역을 가리키는 말이 섞여 있는지 판단한다.
 * "카페"/"버스"/"학교"처럼 전국 어디에나 있는 일반 장소 단어뿐이면 false다.
 *
 * 토큰 중 "하나라도" 지역명으로 보이면 true다 — 한국어에서는 지역이 앞에 오는
 * 경우가 많아("역삼동 회사", "강남역 근처 카페") 마지막 토큰만 보면 놓친다.
 */
export function looksLikeSpecificLocation(value: string): boolean {
  return tokenize(value).some(isSpecificToken);
}

/**
 * 사용자가 말한 장소/지역 문자열에서 DEP_PLACE로 시도해볼 후보를 만든다:
 * ① 지역을 가리키는 토큰("역삼동 회사" -> "역삼동"), ② 그 토큰에서 접미사를
 * 뗀 핵심 키워드("역삼동" -> "역삼"), ③ 관할 경찰서 키워드("건대입구" ->
 * "서울광진", config/jurisdiction.ts), ④ 원문 그대로.
 *
 * ③이 필요한 이유: 보관처는 경찰서 이름이라, 역·동 이름과 글자가 겹치지 않으면
 * ①②가 전부 0건이 된다("건대입구역"의 관할은 서울광진경찰서). 이름이 직접 맞는
 * 경우(신당동 -> 신당지구대)의 더 가까운 결과를 밀어내지 않도록 뒤에 둔다.
 *
 * 원문을 맨 뒤로 보내는 이유: 보관처는 "신당지구대" 같은 한 덩어리 이름이라,
 * 여러 단어로 된 서술형 지역("서울 중구 신당동 일대(신당역)")은 어차피 걸리지
 * 않는다. 그런 문자열을 먼저 조회하면 느린 공공 API에서 조회 예산만 까먹고
 * 정작 쓸모 있는 "신당"까지 도달하지 못한다(실제로 그래서 0건이 나왔다).
 *
 * 지역으로 보이는 토큰이 없으면 마지막 토큰을 기준으로 삼는다("서울 홍대" ->
 * "홍대").
 */
export function buildRegionCandidates(region: string): string[] {
  const trimmed = region.trim();
  if (!trimmed) return [];

  const tokens = tokenize(trimmed);
  const anchor = tokens.find(isSpecificToken) ?? tokens[tokens.length - 1] ?? trimmed;
  const core = stripRegionSuffix(anchor);

  const candidates: string[] = [];
  const push = (value: string | undefined) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };

  push(anchor);
  push(core);

  // DEP_PLACE는 부분일치라, 이미 넣은 더 짧은 후보가 관할 키워드를 품고 있으면
  // ("강남" vs "서울강남") 관할 조회는 아무것도 더 찾아주지 못한다. 그런
  // 경우엔 넣지 않아 한 번의 조회를 아낀다.
  const jurisdiction = findJurisdictionKeyword(core) ?? findJurisdictionKeyword(anchor);
  if (jurisdiction && !candidates.some((c) => jurisdiction.includes(c))) {
    push(jurisdiction);
  }

  // 원문은 마지막. 한 단어면 위에서 이미 들어가 중복 제거된다.
  push(trimmed);
  return candidates;
}
