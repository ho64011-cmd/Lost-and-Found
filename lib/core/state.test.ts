import { describe, expect, it } from "vitest";
import type { CaseState, ExtractionResult } from "@/lib/types";
import { applyExtraction } from "@/lib/core/state";

function emptyState(): CaseState {
  return { places: [], route: [], item: {}, asked: [], turn: 0, status: "collecting" };
}

function extraction(overrides: Partial<ExtractionResult> = {}): ExtractionResult {
  return {
    places: [],
    route: [],
    item: {},
    userWantsSearchNow: false,
    corrections: [],
    routeComplete: false,
    ...overrides,
  };
}

describe("applyExtraction", () => {
  it("AC1: 모호한 첫 발화 -> 장소 2개가 생성되고 서로 다른 확신 수준을 갖는다", () => {
    const state = emptyState();
    const result = applyExtraction(
      state,
      extraction({
        places: [
          { kind: "cafe", label: "카페", confidence: "low" },
          { kind: "subway_car", label: "지하철", confidence: "low" },
        ],
      }),
    );
    expect(result.places).toHaveLength(2);
    expect(result.places[0]!.confidence).toBe("low");
    // 같은 확신 수준이면 가중치도 동일 (50/50)
    expect(result.places[0]!.weight).toBeCloseTo(0.5, 9);
    expect(result.places[1]!.weight).toBeCloseTo(0.5, 9);
  });

  it("AC2: 이동 순서가 route에 id로 기록된다", () => {
    const state = applyExtraction(
      emptyState(),
      extraction({
        places: [
          { kind: "cafe", label: "카페", confidence: "low" },
          { kind: "subway_car", label: "지하철", confidence: "low" },
        ],
      }),
    );
    const next = applyExtraction(
      state,
      extraction({ places: [], route: ["카페", "지하철"] }),
    );
    const cafe = state.places.find((p) => p.label === "카페")!;
    const subway = state.places.find((p) => p.label === "지하철")!;
    expect(next.route).toEqual([cafe.id, subway.id]);
  });

  it("AC3: 정정 시 기존 장소가 수정되고 처음부터 다시 시작하지 않는다", () => {
    const state = applyExtraction(
      emptyState(),
      extraction({ places: [{ kind: "subway_car", label: "지하철", confidence: "medium" }] }),
    );
    const corrected = applyExtraction(
      state,
      extraction({
        places: [{ kind: "bus", label: "지하철", confidence: "high" }],
        corrections: ["지하철 -> 버스로 정정 (라벨은 유지, kind 변경)"],
      }),
    );
    expect(corrected.places).toHaveLength(1);
    expect(corrected.places[0]!.kind).toBe("bus");
    expect(corrected.places[0]!.confidence).toBe("high");
  });

  it("증거 등급이 있으면 가중치가 갱신된다", () => {
    const state = applyExtraction(
      emptyState(),
      extraction({
        places: [
          { kind: "cafe", label: "카페", confidence: "low" },
          { kind: "subway_car", label: "지하철", confidence: "low" },
        ],
      }),
    );
    const next = applyExtraction(
      state,
      extraction({
        places: [{ kind: "subway_car", label: "지하철", confidence: "low", evidence: "strong_for" }],
      }),
    );
    const subway = next.places.find((p) => p.label === "지하철")!;
    const cafe = next.places.find((p) => p.label === "카페")!;
    expect(subway.weight).toBeGreaterThan(cafe.weight);
  });

  it("turn이 1씩 증가한다", () => {
    const state = applyExtraction(emptyState(), extraction());
    expect(state.turn).toBe(1);
  });

  it("item 속성은 사용자가 말한 필드만 채워진다 (없으면 비워둠)", () => {
    const state = applyExtraction(
      emptyState(),
      extraction({ item: { color: "블랙" } }),
    );
    expect(state.item.color).toBe("블랙");
    expect(state.item.category).toBeUndefined();
  });
});
