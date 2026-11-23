// F3: 능동 질문 정책 (정보 이득 기반). LLM은 후보 질문 3~5개와 답변별 장소 우도만
// 생성하고, 어떤 질문을 던질지는 전부 여기서 결정론적으로 계산한다 (PRD §4 F3, §5).
import type { AnswerOption, CandidateQuestion, CaseState, Place } from "@/lib/types";
import { entropy } from "@/lib/core/posterior";

/** 기대 정보 이득이 이보다 작으면 "더 물어볼 가치가 없다"고 판단한다 (bits). */
export const MIN_INFO_GAIN = 0.01;

/** 사용자가 정확히 답하기 어려운 질문 유형에 대한 감점 배수. */
export const HARD_QUESTION_PENALTY = 0.5;

/** 기억이 흐린 사용자를 압박하는 질문을 탐지하는 키워드 (§8 프롬프트 규칙과 일관). */
export const HARD_QUESTION_KEYWORDS = [
  "정확히",
  "정확한 시각",
  "정확한 시간",
  "몇 시 몇 분",
  "몇분",
  "반드시",
];

export interface QuestionSelection {
  question: CandidateQuestion;
  informationGain: number;
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, "").toLowerCase();
}

/** 이미 state.asked에 같은(또는 거의 같은) 질문이 있는지 확인한다. */
export function isAlreadyAsked(state: CaseState, candidate: CandidateQuestion): boolean {
  const target = normalizeText(candidate.text);
  return state.asked.some((q) => normalizeText(q.text) === target);
}

export function isHardToAnswer(candidate: CandidateQuestion): boolean {
  return HARD_QUESTION_KEYWORDS.some((kw) => candidate.text.includes(kw));
}

/** 특정 답변 옵션을 선택했을 때의 사후 분포 가중치를 계산한다 (베이즈 갱신). */
function posteriorGivenOption(places: Place[], option: AnswerOption): {
  weights: number[];
  pOption: number;
} {
  const likelihoods = places.map((p) => option.likelihood[p.id] ?? 0);
  const pOption = places.reduce((sum, p, i) => sum + p.weight * likelihoods[i]!, 0);
  if (pOption <= 0) {
    return { weights: places.map(() => 0), pOption: 0 };
  }
  const weights = places.map((p, i) => (p.weight * likelihoods[i]!) / pOption);
  return { weights, pOption };
}

/** E[H] = Σ_option P(option) · H(posterior | option) */
export function expectedPosteriorEntropy(
  places: Place[],
  answerOptions: AnswerOption[],
): number {
  let total = 0;
  for (const option of answerOptions) {
    const { weights, pOption } = posteriorGivenOption(places, option);
    if (pOption <= 0) continue;
    total += pOption * entropy(weights);
  }
  return total;
}

/** 정보 이득 = 현재 엔트로피 - 기대 사후 엔트로피. 0 미만은 0으로 자른다. */
export function informationGain(places: Place[], candidate: CandidateQuestion): number {
  const currentEntropy = entropy(places.map((p) => p.weight));
  const expected = expectedPosteriorEntropy(places, candidate.answerOptions);
  return Math.max(0, currentEntropy - expected);
}

/**
 * 후보 질문 중 하나를 선택한다. 이미 물어본 질문은 제외하고, 답하기 어려운 질문은
 * 감점한다. 최고 점수의 기대 정보 이득이 MIN_INFO_GAIN보다 작으면 null을 반환한다
 * (더 물어볼 가치가 없음 - 가설이 이미 수렴했거나 후보들이 전부 무의미함, AC3).
 */
export function selectQuestion(
  state: CaseState,
  candidates: CandidateQuestion[],
): QuestionSelection | null {
  const fresh = candidates.filter((c) => !isAlreadyAsked(state, c));
  if (fresh.length === 0) return null;

  const scored = fresh
    .map((candidate) => {
      const gain = informationGain(state.places, candidate);
      const penalty = isHardToAnswer(candidate) ? HARD_QUESTION_PENALTY : 1;
      return { candidate, gain, score: gain * penalty };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || best.gain < MIN_INFO_GAIN) return null;

  return { question: best.candidate, informationGain: best.gain };
}
