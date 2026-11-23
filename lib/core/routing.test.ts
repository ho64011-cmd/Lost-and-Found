import { describe, expect, it } from "vitest";
import type { CaseState, Place } from "@/lib/types";
import { planRouting } from "@/lib/core/routing";

function makePlace(id: string, kind: Place["kind"], weight: number): Place {
  return { id, kind, label: id, weight, confidence: "medium" };
}

function makeState(places: Place[]): CaseState {
  return { places, route: [], item: {}, asked: [], turn: 1, status: "planning" };
}

describe("planRouting", () => {
  it("지하철은 자동 탐색 주 경로로만 분류된다 (직접 문의 목록에 없음)", () => {
    const state = makeState([makePlace("sub", "subway_car", 0.6)]);
    const plan = planRouting(state);
    expect(plan.auto).toHaveLength(1);
    expect(plan.auto[0]!.isPrimary).toBe(true);
    expect(plan.manual).toHaveLength(0);
  });

  it("카페는 직접 문의가 주 경로이며, 낮은 우선순위 보조 채널로 자동 탐색에도 포함된다", () => {
    const state = makeState([makePlace("cafe1", "cafe", 0.6)]);
    const plan = planRouting(state);
    expect(plan.manual).toHaveLength(1);
    expect(plan.manual[0]!.guideTarget).toBe("해당 매장");
    expect(plan.auto).toHaveLength(1);
    expect(plan.auto[0]!.isPrimary).toBe(false);
  });

  it("임계값 미달 장소는 계획에서 제외된다 (AC: 기본 0.10)", () => {
    const state = makeState([
      makePlace("sub", "subway_car", 0.6),
      makePlace("weak", "street", 0.05),
    ]);
    const plan = planRouting(state);
    const allPlaces = [...plan.auto.map((c) => c.place.id), ...plan.manual.map((m) => m.place.id)];
    expect(allPlaces).not.toContain("weak");
  });

  it("임계값을 인자로 바꿀 수 있다", () => {
    const state = makeState([makePlace("weak", "street", 0.05)]);
    expect(planRouting(state, 0.1).auto).toHaveLength(0);
    expect(planRouting(state, 0.01).auto).toHaveLength(1);
  });

  it("AC1: 자동 탐색 N곳 / 직접 문의 필요 M곳으로 분리해 셀 수 있다", () => {
    const state = makeState([
      makePlace("sub", "subway_car", 0.5),
      makePlace("cafe1", "cafe", 0.3),
      makePlace("police-area", "street", 0.2),
    ]);
    const plan = planRouting(state);
    // 자동: 지하철(주경로) + 카페(보조채널) + 거리(주경로) = 3
    expect(plan.auto).toHaveLength(3);
    // 직접문의: 카페만 = 1
    expect(plan.manual).toHaveLength(1);
  });

  it("빈 장소 목록은 빈 계획을 반환한다", () => {
    const plan = planRouting(makeState([]));
    expect(plan.auto).toHaveLength(0);
    expect(plan.manual).toHaveLength(0);
  });
});
