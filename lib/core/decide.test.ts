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
  // 아래 물건/확률 조건 테스트들은 지역 정보가 이미 있는 상태를 전제로 한다
  // (지역을 모르면 locationDetailGap이 먼저 종료를 막기 때문에, 그 가드와
  // 분리해서 검증하기 위함).
  it("장소가 1개뿐이고(정규화상 확률 1.0) 물건 정보가 없으면 종료하지 않는다 (회귀 방지)", () => {
    const s = state({ places: [place({ weight: 1 })], item: {}, region: "강남구" });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("장소가 1개뿐이면 물건 분류를 알아도 종료하지 않는다 — 경로 미파악 (회귀 방지)", () => {
    // "강남역에서 확인했어요" 1개 장소는 마지막 확인 장소일 뿐 분실 장소가 아닐 수 있다.
    // 그 뒤 이동 경로를 더 물어야 한다.
    const s = state({
      places: [place({ weight: 1 })],
      item: { category: "지갑" },
      region: "강남구",
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("장소가 2개이고 최상위 확률이 0.6 이상이면 종료한다 (경로 파악 완료)", () => {
    const s = state({
      places: [place({ id: "p1", weight: 0.7 }), place({ id: "p2", weight: 0.3 })],
      item: { category: "지갑" },
      region: "강남구",
    });
    expect(shouldStopAsking(s, false)).toBe(true);
  });

  it("최상위 가설 확률이 0.6 미만이면 물건 정보가 있어도 종료하지 않는다", () => {
    const s = state({
      places: [place({ id: "p1", weight: 0.5 }), place({ id: "p2", weight: 0.5 })],
      item: { category: "지갑" },
      region: "강남구",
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

  it("버스 안에서만 잃어버렸다고 하고 구체적 지역 정보가 없으면(물건 정보가 있어도) 종료하지 않는다", () => {
    const s = state({
      places: [place({ kind: "bus", label: "버스", weight: 1 })],
      item: { category: "우산" },
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("버스 + 구체적 지역(역)이 있으면 종료한다", () => {
    const s = state({
      places: [place({ kind: "bus", label: "버스", weight: 1 })],
      item: { category: "우산" },
      region: "강남역",
    });
    expect(shouldStopAsking(s, true)).toBe(true);
  });

  it("'학교'처럼 어디인지 모르는 장소뿐이면(물건 정보가 있어도) 종료하지 않는다 (회귀 방지)", () => {
    const s = state({
      places: [place({ kind: "other", label: "학교", weight: 1 })],
      item: { category: "지갑" },
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("'학교' + 동네를 알아도 장소 1개뿐이면 종료하지 않는다 — 그 뒤 경로가 없다", () => {
    // "서울 광진구 학교에서 지갑 잃어버렸어요" → 거기서 끝나지 않고
    // "그 뒤로 어디 더 다녀오셨나요?"를 물어야 한다.
    const s = state({
      places: [place({ kind: "other", label: "학교", weight: 1 })],
      item: { category: "지갑" },
      region: "서울 광진구",
    });
    expect(shouldStopAsking(s, false)).toBe(false);
  });

  it("'학교' + 동네 + 카페(2번째 장소)가 추가되어 확률 수렴하면 종료한다", () => {
    const s = state({
      places: [
        place({ id: "p1", kind: "other", label: "학교", weight: 0.7 }),
        place({ id: "p2", kind: "cafe", label: "카페", weight: 0.3 }),
      ],
      item: { category: "지갑" },
      region: "서울 광진구",
    });
    expect(shouldStopAsking(s, false)).toBe(true);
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
