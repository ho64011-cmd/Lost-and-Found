import { describe, expect, it } from "vitest";
import type { CaseState, Place } from "@/lib/types";
import { planRouting } from "@/lib/core/routing";
import { allowsManualGuide } from "@/config/routing";
import { PLACE_KINDS } from "@/lib/schema";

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

  it("본인 집(private_place)은 직접 문의 목록에 넣지 않는다 (회귀 방지)", () => {
    // 예전에는 카페·매장과 같은 규칙에 묶여 있어 "해당 매장에 문의하세요"라는
    // 안내가 자기 집에 대해 생성됐다. 분실물을 보관해 주는 제3자가 없다.
    const state = makeState([makePlace("home", "private_place", 0.6)]);
    const plan = planRouting(state);
    expect(plan.manual).toHaveLength(0);
    // 자동 검색은 남긴다 - 집 앞에 떨어뜨려 경찰에 접수되는 경우가 있다.
    expect(plan.auto).toHaveLength(1);
    expect(plan.auto[0]!.isPrimary).toBe(false);
  });

  it("집과 카페가 섞여 있으면 카페만 직접 문의 목록에 올라간다", () => {
    const state = makeState([
      makePlace("home", "private_place", 0.5),
      makePlace("cafe1", "cafe", 0.5),
    ]);
    const plan = planRouting(state);
    expect(plan.manual).toHaveLength(1);
    expect(plan.manual[0]!.place.id).toBe("cafe1");
  });
});

describe("allowsManualGuide", () => {
  it("본인 집·본인 차는 직접 문의 안내 대상이 아니다", () => {
    expect(allowsManualGuide("private_place")).toBe(false);
  });

  it("매장은 직접 문의 안내 대상이다", () => {
    expect(allowsManualGuide("cafe")).toBe(true);
    expect(allowsManualGuide("store")).toBe(true);
    expect(allowsManualGuide("restaurant")).toBe(true);
  });

  it("모든 PlaceKind가 규칙표에 들어 있다 (kind 추가 시 조용히 누락되는 것을 막는다)", () => {
    // planRouting은 규칙이 없는 kind를 조용히 스킵하므로, 새 kind를 추가하고
    // 규칙표를 깜빡하면 그 장소가 계획에서 통째로 사라진다.
    const missing = PLACE_KINDS.filter((kind) => {
      const plan = planRouting(makeState([makePlace("x", kind, 1)]));
      return plan.auto.length === 0 && plan.manual.length === 0;
    });
    expect(missing).toEqual([]);
  });
});
