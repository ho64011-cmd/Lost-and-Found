import { describe, expect, it } from "vitest";
import type { CaseState, Place } from "@/lib/types";
import { MAX_TURNS, hasMinimalItemInfo, locationDetailGap, shouldStopAsking } from "@/lib/core/decide";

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
    routeComplete: false,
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
  it("물건 정보가 없으면 종료하지 않는다", () => {
    const s = state({ places: [place({ weight: 1 })], item: {}, region: "강남구", routeComplete: true });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("routeComplete=false이면 물건·장소를 알아도 종료하지 않는다 — 경로 추적 계속", () => {
    // 카페에 갔다고 말해도 그 뒤 이동이 더 있을 수 있다.
    const s = state({
      places: [place({ id: "p1", weight: 0.6 }), place({ id: "p2", weight: 0.4 })],
      item: { category: "지갑" },
      region: "강남구",
      routeComplete: false,
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("routeComplete=true + 최상위 확률 0.6 이상이면 종료한다", () => {
    const s = state({
      places: [place({ id: "p1", weight: 0.7 }), place({ id: "p2", weight: 0.3 })],
      item: { category: "지갑" },
      region: "강남구",
      routeComplete: true,
    });
    expect(shouldStopAsking(s, false)).toBe(true);
  });

  it("routeComplete=true여도 최상위 확률이 0.6 미만이면 종료하지 않는다", () => {
    const s = state({
      places: [place({ id: "p1", weight: 0.5 }), place({ id: "p2", weight: 0.5 })],
      item: { category: "지갑" },
      region: "강남구",
      routeComplete: true,
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("userWantsSearchNow=true면 routeComplete·물건 정보와 무관하게 즉시 종료한다", () => {
    const s = state({ places: [place({ weight: 1 })], item: {} });
    expect(shouldStopAsking(s, true)).toBe(true);
  });

  it("질문 턴 수가 MAX_TURNS에 도달하면 즉시 종료한다", () => {
    const s = state({ places: [place({ weight: 1 })], item: {}, turn: MAX_TURNS });
    expect(shouldStopAsking(s, false)).toBe(true);
  });

  it("버스만 있고 지역 정보가 없으면 종료하지 않는다 (locationDetailGap 가드)", () => {
    const s = state({
      places: [place({ kind: "bus", label: "버스", weight: 1 })],
      item: { category: "우산" },
      routeComplete: true,
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("userWantsSearchNow=true면 버스+지역 없어도 즉시 종료한다", () => {
    const s = state({
      places: [place({ kind: "bus", label: "버스", weight: 1 })],
      item: { category: "우산" },
      region: "강남역",
    });
    expect(shouldStopAsking(s, true)).toBe(true);
  });

  it("'학교'처럼 어디인지 모르는 장소뿐이면 종료하지 않는다 (회귀 방지)", () => {
    const s = state({
      places: [place({ kind: "other", label: "학교", weight: 1 })],
      item: { category: "지갑" },
      routeComplete: true,
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });
});

describe("locationDetailGap", () => {
  it("장소가 없으면 undefined", () => {
    expect(locationDetailGap(state({ places: [] }))).toBeUndefined();
  });

  it("버스/지하철/택시만 있고 구체적 지역 정보가 전혀 없으면 transit", () => {
    expect(locationDetailGap(state({ places: [place({ kind: "bus", label: "버스" })] }))).toBe(
      "transit",
    );
    expect(
      locationDetailGap(state({ places: [place({ kind: "subway_car", label: "지하철" })] })),
    ).toBe("transit");
    expect(locationDetailGap(state({ places: [place({ kind: "taxi", label: "택시" })] }))).toBe(
      "transit",
    );
  });

  it("'학교'/'회사'처럼 어디인지 모르는 일반 장소면 venue (회귀 방지)", () => {
    // 실사용 중 발견: LLM이 학교/회사/독서실을 kind="other"로 뽑는데, 예전엔
    // 대중교통만 확인해서 이 경우 지역 정보 없이 바로 전국 검색으로 넘어갔다.
    expect(locationDetailGap(state({ places: [place({ kind: "other", label: "학교" })] }))).toBe(
      "venue",
    );
    expect(locationDetailGap(state({ places: [place({ kind: "other", label: "회사" })] }))).toBe(
      "venue",
    );
    expect(
      locationDetailGap(state({ places: [place({ kind: "public_facility", label: "도서관" })] })),
    ).toBe("venue");
    expect(locationDetailGap(state({ places: [place({ kind: "cafe", label: "카페" })] }))).toBe(
      "venue",
    );
  });

  it("집(private_place)은 경찰청 검색 대상이 아니라 묻지 않는다", () => {
    const s = state({ places: [place({ kind: "private_place", label: "집" })] });
    expect(locationDetailGap(s)).toBeUndefined();
  });

  it("대중교통과 일반 장소가 섞여 있으면 transit을 우선한다", () => {
    const s = state({
      places: [place({ id: "p1", kind: "cafe", label: "카페" }), place({ id: "p2", kind: "subway_car", label: "지하철" })],
    });
    expect(locationDetailGap(s)).toBe("transit");
  });

  it("region이 있으면 undefined", () => {
    expect(
      locationDetailGap(state({ places: [place({ kind: "bus", label: "버스" })], region: "강남역" })),
    ).toBeUndefined();
    expect(
      locationDetailGap(state({ places: [place({ kind: "other", label: "학교" })], region: "강남구" })),
    ).toBeUndefined();
  });

  it("종류 목록에 없는 장소라도 LLM이 '어디인지 모르겠다'고 하면 venue로 묻는다", () => {
    // "내 차 안"은 private_place로 잡혀 종류 목록에 걸리지 않는다. 그래도
    // 어느 동네인지 모르면 검색할 수 없으므로 물어야 한다.
    const s = state({ places: [place({ kind: "private_place", label: "내 차 안" })] });
    expect(locationDetailGap(s)).toBeUndefined();
    expect(locationDetailGap(s, { llmSaysVague: true })).toBe("venue");
  });

  it("LLM 신호가 있어도 이미 구체적 지역을 알면 묻지 않는다", () => {
    const s = state({
      places: [place({ kind: "private_place", label: "내 차 안" })],
      region: "성수동",
    });
    expect(locationDetailGap(s, { llmSaysVague: true })).toBeUndefined();
  });

  it("장소를 아예 말하지 않았으면 LLM 신호가 있어도 묻지 않는다", () => {
    expect(locationDetailGap(state({ places: [] }), { llmSaysVague: true })).toBeUndefined();
  });

  it("대중교통이면 LLM 신호와 무관하게 transit 질문이 우선한다", () => {
    const s = state({ places: [place({ kind: "bus", label: "버스" })] });
    expect(locationDetailGap(s, { llmSaysVague: true })).toBe("transit");
  });

  it("장소 라벨 자체가 구체적인 지역명(역/동 등)으로 보이면 undefined", () => {
    expect(
      locationDetailGap(state({ places: [place({ kind: "subway_station", label: "강남역" })] })),
    ).toBeUndefined();
    expect(
      locationDetailGap(state({ places: [place({ kind: "other", label: "역삼동 회사" })] })),
    ).toBeUndefined();
  });
});
