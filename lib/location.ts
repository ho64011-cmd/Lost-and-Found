// 장소/지역 문자열 처리 공통 유틸. lib/sources/police.ts(검색 쿼리 후보 생성)와
// lib/core/decide.ts(대중교통 경로 질문 필요 여부 판단)가 함께 쓴다.

// 지역명 뒤에 흔히 붙는 행정구역/역 접미사. "강남역" -> "강남", "서울 강남구"의
// 마지막 토큰 "강남구" -> "강남" 처럼, 공식 경찰서/지구대 명칭에 더 가까운
// 핵심 키워드를 뽑아내기 위해 사용한다.
export const REGION_SUFFIXES = ["역", "구", "시", "읍", "면", "동", "리", "로"];

function lastTokenOf(value: string): string {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  return tokens[tokens.length - 1] ?? value.trim();
}

/**
 * "강남역"/"신당동"처럼 행정구역·역 접미사로 끝나 구체적인 지역명으로 보이는지
 * 판단한다. "카페"/"버스"/"지하철" 같은 일반 장소 종류 단어는 이 접미사로
 * 끝나지 않으므로 false가 된다.
 *
 * 접미사를 뗀 나머지(핵심 키워드)가 최소 2글자는 되어야 지역명으로 친다
 * ("강남역" -> "강남"은 인정, "택시"는 "시"로 끝나지만 나머지가 "택" 1글자뿐이라
 * 제외 — 그렇지 않으면 "택시"를 지역명으로 오인한다).
 */
export function looksLikeSpecificLocation(value: string): boolean {
  const token = lastTokenOf(value);
  return REGION_SUFFIXES.some((suf) => token.length - suf.length >= 2 && token.endsWith(suf));
}

/**
 * 사용자가 말한 지역 문자열에서 DEP_PLACE로 시도해볼 후보를 순서대로
 * 만든다: ① 원문 그대로, ② (여러 단어면) 마지막 단어에서 흔한 접미사를 뗀
 * 핵심 키워드.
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
