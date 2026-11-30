import { describe, expect, it } from "vitest";
import type { CaseState, Place } from "@/lib/types";
import { needsRouteQuestion, nextFixedQuestion, ROUTE_FOLLOWUP_FALLBACK } from "@/lib/core/ask";

function place(overrides: Partial<Place> = {}): Place {
  return { id: "p1", kind: "cafe", label: "신촌 카페", weight: 1, confidence: "high", ...overrides };
}

function state(overrides: Partial<CaseState> = {}): CaseState {
  return {
    places: [],
    route: [],
    item: {},
    asked: [],
    turn: 1,
    status: "collecting",
    routeComplete: false,
    ...overrides,
  };
}

describe("needsRouteQuestion", () => {
  it("물건 + 구체적 장소를 알고 경로가 미완이면 true", () => {
    const s = state({ places: [place()], item: { category: "지갑" }, region: "신촌" });
    expect(needsRouteQuestion(s)).toBe(true);
  });

  it("장소가 여러 개여도 경로가 미완이면 계속 true — 한 번으로 멈추지 않는다 (회귀 방지)", () => {
    // "카페 갔어요" 다음에 "편의점도요"라고 해도 그 뒤 이동이 더 있을 수 있다.
    const s = state({
      places: [
        place({ id: "p1", label: "신촌 카페", weight: 0.6 }),
        place({ id: "p2", kind: "store", label: "홍대 편의점", weight: 0.4 }),
      ],
      item: { category: "지갑" },
      region: "신촌",
    });
    expect(needsRouteQuestion(s)).toBe(true);
  });

  it("routeComplete=true면 false — 사용자가 경로를 다 말했다", () => {
    const s = state({
      places: [place()],
      item: { category: "지갑" },
      region: "신촌",
      routeComplete: true,
    });
    expect(needsRouteQuestion(s)).toBe(false);
  });

  it("물건을 모르면 false — 물건 질문이 먼저다", () => {
    const s = state({ places: [place()], item: {}, region: "신촌" });
    expect(needsRouteQuestion(s)).toBe(false);
  });

  it("장소가 없으면 false", () => {
    expect(needsRouteQuestion(state({ item: { category: "지갑" }, region: "신촌" }))).toBe(false);
  });

  it("어디인지 모르는 장소가 있으면 false — 지역 확인이 먼저다", () => {
    // "카페에서 잃어버렸어요"만 있고 동네를 모르는 상태. 경로를 더 묻기 전에
    // 그 카페가 어느 동네인지 확인해야 검색 자체가 가능하다.
    const s = state({ places: [place({ label: "카페" })], item: { category: "지갑" } });
    expect(needsRouteQuestion(s)).toBe(false);
    expect(nextFixedQuestion(s)?.text).toContain("어느 동네");
  });

  it("LLM이 모호하다고 본 장소면 false — 지역 확인이 먼저다", () => {
    const s = state({
      places: [place({ kind: "private_place", label: "내 차 안" })],
      item: { category: "지갑" },
    });
    expect(needsRouteQuestion(s, { llmSaysVague: true })).toBe(false);
  });
});

describe("nextFixedQuestion", () => {
  it("경로 추적 질문은 고정 질문으로 반환하지 않는다 — LLM이 문맥에 맞춰 만든다", () => {
    // 고정 문구를 반복하면 "함께 동선을 되짚는다"는 의미가 사라져,
    // 이 경로는 needsRouteQuestion + generateRouteQuestion으로 분리했다.
    const s = state({ places: [place()], item: { category: "지갑" }, region: "신촌" });
    expect(nextFixedQuestion(s)).toBeNull();
    expect(needsRouteQuestion(s)).toBe(true);
  });

  it("폴백 문구는 압박 표현을 쓰지 않는다", () => {
    expect(ROUTE_FOLLOWUP_FALLBACK.text).not.toMatch(/정확히|반드시|정확한 시각/);
  });
});
