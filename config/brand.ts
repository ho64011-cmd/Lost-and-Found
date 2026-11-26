// 서비스 이름을 한곳에서만 정의한다. 예전에 UI만 "Retrace"로 바꾸고 메일
// 제목·확인 페이지는 옛 이름으로 남아, 사용자가 받는 메일에만 다른 브랜드가
// 찍히는 일이 있었다.
export const BRAND_NAME = "Retrace";
export const BRAND_TAGLINE = "기억을 되짚어 찾는 분실물 에이전트";

/** 메일 제목 접두사: "[Retrace] ..." */
export const BRAND_SUBJECT_PREFIX = `[${BRAND_NAME}]`;
