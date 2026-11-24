import { describe, expect, it } from "vitest";
import type { CaseState, Place } from "@/lib/types";
import { MAX_TURNS, hasMinimalItemInfo, shouldStopAsking } from "@/lib/core/decide";

function place(overrides: Partial<Place> = {}): Place {
  return { id: "p1", kind: "cafe", label: "카페", weight: 1, confidence: "high", ...overrides };
}

function state(overrides: Partial<CaseState> = {}): CaseState {
  return {
    places: [],
    route: [],
    item: {},
    asked: [],
    turn: 1,
    status: "collecting",
    ...overrides,
  };
}

describe("hasMinimalItemInfo", () => {
  it("물건 분류가 있으면 true", () => {
    expect(hasMinimalItemInfo(state({ item: { category: "지갑" } }))).toBe(true);
  });

  it("물건 분류가 없으면 false (색상/브랜드만으로는 불충분)", () => {
    expect(hasMinimalItemInfo(state({ item: { color: "블랙" } }))).toBe(false);
    expect(hasMinimalItemInfo(state({ item: {} }))).toBe(false);
  });
});

describe("shouldStopAsking", () => {
  it("장소가 1개뿐이고(정규화상 확률 1.0) 물건 정보가 없으면 종료하지 않는다 (회귀 방지)", () => {
    const s = state({ places: [place({ weight: 1 })], item: {} });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("장소가 1개뿐이어도 물건 분류를 알면 종료한다", () => {
    const s = state({ places: [place({ weight: 1 })], item: { category: "지갑" } });
    expect(shouldStopAsking(s, false)).toBe(true);
  });

  it("최상위 가설 확률이 0.6 미만이면 물건 정보가 있어도 종료하지 않는다", () => {
    const s = state({
      places: [place({ id: "p1", weight: 0.5 }), place({ id: "p2", weight: 0.5 })],
      item: { category: "지갑" },
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("사용자가 '그냥 찾아줘' 의사를 밝히면 물건 정보가 없어도 즉시 종료한다", () => {
    const s = state({ places: [place({ weight: 1 })], item: {} });
    expect(shouldStopAsking(s, true)).toBe(true);
  });

  it("질문 턴 수가 MAX_TURNS에 도달하면 물건 정보가 없어도 종료한다", () => {
    const s = state({ places: [place({ weight: 1 })], item: {}, turn: MAX_TURNS });
    expect(shouldStopAsking(s, false)).toBe(true);
  });
});
