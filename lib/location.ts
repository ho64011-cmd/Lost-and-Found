// 장소/지역 문자열 처리 공통 유틸. lib/sources/police.ts(검색 쿼리 후보 생성)와
// lib/core/decide.ts(지역 후속 질문 필요 여부 판단)가 함께 쓴다.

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
function isSpecificToken(token: string): boolean {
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
 * 사용자가 말한 장소/지역 문자열에서 DEP_PLACE로 시도해볼 후보를 좁은 순서로
 * 만든다: ① 원문 그대로, ② 지역을 가리키는 토큰("역삼동 회사" -> "역삼동"),
 * ③ 그 토큰에서 접미사를 뗀 핵심 키워드("역삼동" -> "역삼").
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

  const candidates = [trimmed];
  for (const candidate of [anchor, core]) {
    if (candidate && !candidates.includes(candidate)) candidates.push(candidate);
  }
  return candidates;
}
