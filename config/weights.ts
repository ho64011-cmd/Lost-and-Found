// F6 후보 랭킹 가중치 (PRD §4 F6). score = wA·attr + wT·time + wP·place
export const RANK_WEIGHTS = { attr: 0.5, time: 0.2, place: 0.3 } as const;

/** time 점수의 반감기(일). diffDays === 이 값일 때 점수 정확히 0.5가 되도록 감쇠한다. */
export const TIME_SCORE_HALF_LIFE_DAYS = 7;
