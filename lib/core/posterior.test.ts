import { describe, expect, it } from "vitest";
import type { Place } from "@/lib/types";
import {
  CONFIDENCE_PRIOR,
  entropy,
  initializeWeights,
  normalizeRaw,
  updatePosterior,
} from "@/lib/core/posterior";

function sum(ws: number[]): number {
  return ws.reduce((a, b) => a + b, 0);
}

function makePlace(id: string, weight: number): Place {
  return { id, kind: "cafe", label: id, weight, confidence: "medium" };
}

describe("normalizeRaw", () => {
  it("합이 1이 되도록 정규화한다", () => {
    const result = normalizeRaw([1, 1, 2]);
    expect(sum(result)).toBeCloseTo(1, 9);
    expect(result).toEqual([0.25, 0.25, 0.5]);
  });

  it("합이 0이면 균등분배한다", () => {
    const result = normalizeRaw([0, 0, 0]);
    expect(sum(result)).toBeCloseTo(1, 9);
    expect(result).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });

  it("빈 배열은 빈 배열을 반환한다", () => {
    expect(normalizeRaw([])).toEqual([]);
  });
});

describe("initializeWeights", () => {
  it("확신 수준 high=0.6/medium=0.3/low=0.1 가중 후 정규화한다", () => {
    const result = initializeWeights(["high", "low"]);
    const rawSum = CONFIDENCE_PRIOR.high + CONFIDENCE_PRIOR.low;
    expect(result[0]).toBeCloseTo(CONFIDENCE_PRIOR.high / rawSum, 9);
    expect(result[1]).toBeCloseTo(CONFIDENCE_PRIOR.low / rawSum, 9);
    expect(sum(result)).toBeCloseTo(1, 9);
  });

  it("같은 확신 수준 2개는 동일 가중치를 받는다 (카페 vs 지하철, AC1)", () => {
    const result = initializeWeights(["low", "low"]);
    expect(result[0]).toBeCloseTo(0.5, 9);
    expect(result[1]).toBeCloseTo(0.5, 9);
  });
});

describe("updatePosterior", () => {
  it("결정론적이다: 같은 입력에 같은 출력", () => {
    const places = [makePlace("a", 0.5), makePlace("b", 0.5)];
    const evidence = { a: "strong_for" as const, b: "weak_against" as const };
    const r1 = updatePosterior(places, evidence);
    const r2 = updatePosterior(places, evidence);
    expect(r1).toEqual(r2);
  });

  it("합은 항상 1이다 (오차 1e-9)", () => {
    const places = [
      makePlace("a", 0.2),
      makePlace("b", 0.3),
      makePlace("c", 0.5),
    ];
    const result = updatePosterior(places, { a: "strong_for" });
    expect(sum(result.map((p) => p.weight))).toBeCloseTo(1, 9);
  });

  it("strong_for 증거를 받은 장소의 확률이 올라간다", () => {
    const places = [makePlace("a", 0.5), makePlace("b", 0.5)];
    const result = updatePosterior(places, { a: "strong_for" });
    const a = result.find((p) => p.id === "a")!;
    const b = result.find((p) => p.id === "b")!;
    expect(a.weight).toBeGreaterThan(b.weight);
  });

  it("strong_against 증거를 받은 장소의 확률이 내려간다", () => {
    const places = [makePlace("a", 0.5), makePlace("b", 0.5)];
    const result = updatePosterior(places, { b: "strong_against" });
    const a = result.find((p) => p.id === "a")!;
    const b = result.find((p) => p.id === "b")!;
    expect(a.weight).toBeGreaterThan(b.weight);
  });

  it("증거가 없는 장소는 neutral(배수 1.0)로 취급해 비율이 유지된다", () => {
    const places = [makePlace("a", 0.2), makePlace("b", 0.8)];
    const result = updatePosterior(places, {});
    const a = result.find((p) => p.id === "a")!;
    const b = result.find((p) => p.id === "b")!;
    expect(a.weight).toBeCloseTo(0.2, 9);
    expect(b.weight).toBeCloseTo(0.8, 9);
  });

  it("id, kind, label 등 weight 외 필드는 변경되지 않는다", () => {
    const places = [makePlace("a", 0.5)];
    const result = updatePosterior(places, { a: "weak_for" });
    const [a] = result;
    expect(a!.id).toBe("a");
    expect(a!.kind).toBe("cafe");
    expect(a!.label).toBe("a");
    expect(a!.confidence).toBe("medium");
  });
});

describe("entropy", () => {
  it("완전히 균등한 분포에서 최대값을 갖는다 (2개: log2(2)=1)", () => {
    expect(entropy([0.5, 0.5])).toBeCloseTo(1, 9);
  });

  it("확률 1이 하나면 엔트로피는 0이다", () => {
    expect(entropy([1, 0, 0])).toBeCloseTo(0, 9);
  });

  it("음수 아닌 값이다", () => {
    expect(entropy([0.1, 0.2, 0.7])).toBeGreaterThanOrEqual(0);
  });
});
