// F2: 가설 모델과 갱신. LLM은 증거 등급(열거형)만 반환하고, 확률 계산은 전부 여기서
// 결정론적으로 수행한다 (PRD §4 F2, §5 역할 분리 원칙).
import type { Confidence, Evidence, Place } from "@/lib/types";

export const EVIDENCE_MULTIPLIER: Record<Evidence, number> = {
  strong_for: 3.0,
  weak_for: 1.5,
  neutral: 1.0,
  weak_against: 0.6,
  strong_against: 0.25,
};

export const CONFIDENCE_PRIOR: Record<Confidence, number> = {
  high: 0.6,
  medium: 0.3,
  low: 0.1,
};

/** 음수가 없는 원시 가중치 배열을 합이 1이 되도록 정규화한다. 합이 0이면 균등분배. */
export function normalizeRaw(raw: number[]): number[] {
  const sum = raw.reduce((s, w) => s + w, 0);
  if (raw.length === 0) return [];
  if (sum <= 0) {
    const even = 1 / raw.length;
    return raw.map(() => even);
  }
  return raw.map((w) => w / sum);
}

/** 사용자 발화의 확신 수준으로부터 초기 prior 가중치를 만든다 (정규화됨). */
export function initializeWeights(confidences: Confidence[]): number[] {
  return normalizeRaw(confidences.map((c) => CONFIDENCE_PRIOR[c]));
}

/** places 배열의 weight 필드를 합 1로 정규화한 새 배열을 반환한다. */
export function normalizePlaces(places: Place[]): Place[] {
  const normalized = normalizeRaw(places.map((p) => p.weight));
  return places.map((p, i) => ({ ...p, weight: normalized[i] ?? 0 }));
}

/**
 * 증거 등급을 받아 가중치에 고정 배수를 곱하고 재정규화한다.
 * evidence에 없는 place는 neutral(배수 1.0)로 취급한다.
 * 결정론적: 같은 입력 -> 같은 출력. 합은 항상 1 (오차 1e-9 이내).
 */
export function updatePosterior(
  places: Place[],
  evidence: Partial<Record<string, Evidence>>,
): Place[] {
  const updated = places.map((p) => {
    const grade = evidence[p.id];
    const multiplier = grade ? EVIDENCE_MULTIPLIER[grade] : 1.0;
    return { ...p, weight: p.weight * multiplier };
  });
  return normalizePlaces(updated);
}

/** 섀넌 엔트로피 (log2). 확률 분포의 불확실성을 측정한다. 0 확률 항은 0으로 취급. */
export function entropy(weights: number[]): number {
  return -weights.reduce((sum, w) => {
    if (w <= 0) return sum;
    return sum + w * Math.log2(w);
  }, 0);
}
