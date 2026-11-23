import { describe, expect, it } from "vitest";
import type { LostItemRecord, Place } from "@/lib/types";
import {
  computePlaceScore,
  computeTimeScore,
  rankCandidates,
  type RankInput,
} from "@/lib/core/rank";

function makeRecord(overrides: Partial<LostItemRecord> = {}): LostItemRecord {
  return {
    sourceId: "1",
    channel: "police_found_item",
    name: "이어폰",
    raw: {},
    ...overrides,
  };
}

function makePlace(id: string, label: string, weight: number): Place {
  return { id, kind: "subway_car", label, weight, confidence: "medium" };
}

describe("computeTimeScore", () => {
  it("분실일과 습득일이 같으면 1.0이다", () => {
    const score = computeTimeScore(
      { from: "2026-11-20", to: "2026-11-20", fuzzy: false },
      "2026-11-20",
    );
    expect(score).toBeCloseTo(1, 6);
  });

  it("반감기만큼 차이나면 정확히 0.5다", () => {
    const score = computeTimeScore(
      { from: "2026-11-01", to: "2026-11-01", fuzzy: false },
      "2026-11-08", // 7일 차이 (기본 반감기)
    );
    expect(score).toBeCloseTo(0.5, 6);
  });

  it("시간 정보가 없으면 중립값 0.5다", () => {
    expect(computeTimeScore(undefined, "2026-11-20")).toBe(0.5);
    expect(computeTimeScore({ fuzzy: true }, undefined)).toBe(0.5);
  });

  it("멀수록 점수가 낮아진다", () => {
    const near = computeTimeScore({ from: "2026-11-20", fuzzy: false }, "2026-11-21");
    const far = computeTimeScore({ from: "2026-11-20", fuzzy: false }, "2026-12-20");
    expect(near).toBeGreaterThan(far);
  });
});

describe("computePlaceScore", () => {
  it("장소 라벨과 습득 장소 텍스트가 일치하면 해당 가설 확률을 반환한다", () => {
    const record = makeRecord({ foundPlace: "2호선 열차 내부" });
    const places = [makePlace("a", "2호선 열차 내부", 0.7), makePlace("b", "카페", 0.3)];
    expect(computePlaceScore(record, places)).toBeCloseTo(0.7, 9);
  });

  it("일치하는 장소가 없으면 0이다", () => {
    const record = makeRecord({ foundPlace: "공항" });
    const places = [makePlace("a", "카페", 0.5)];
    expect(computePlaceScore(record, places)).toBe(0);
  });

  it("여러 가설 중 가장 높은 점수를 취한다", () => {
    const record = makeRecord({ foundPlace: "카페" });
    const places = [makePlace("a", "카페", 0.2), makePlace("b", "카페", 0.6)];
    expect(computePlaceScore(record, places)).toBeCloseTo(0.6, 9);
  });

  it("습득 장소 정보가 없으면 0이다", () => {
    const record = makeRecord();
    const places = [makePlace("a", "카페", 0.9)];
    expect(computePlaceScore(record, places)).toBe(0);
  });
});

describe("rankCandidates", () => {
  const places = [makePlace("a", "2호선 열차 내부", 1)];
  const lostDate = { from: "2026-11-20", to: "2026-11-20", fuzzy: false };

  it("AC1: attrScore는 입력값, 나머지는 결정론적이다 - 같은 입력에 같은 출력", () => {
    const inputs: RankInput[] = [
      { record: makeRecord({ sourceId: "1", foundDate: "2026-11-20", foundPlace: "2호선 열차 내부" }), attrScore: 0.9, rationale: "색상 일치" },
    ];
    const r1 = rankCandidates(inputs, places, lostDate);
    const r2 = rankCandidates(inputs, places, lostDate);
    expect(r1).toEqual(r2);
  });

  it("점수 내림차순으로 정렬한다", () => {
    const inputs: RankInput[] = [
      { record: makeRecord({ sourceId: "low" }), attrScore: 0.1, rationale: "낮음" },
      { record: makeRecord({ sourceId: "high", foundDate: "2026-11-20", foundPlace: "2호선 열차 내부" }), attrScore: 0.9, rationale: "높음" },
    ];
    const result = rankCandidates(inputs, places, lostDate);
    expect(result[0]!.record.sourceId).toBe("high");
    expect(result[1]!.record.sourceId).toBe("low");
  });

  it("attr=1, time=1, place=1(가중치 1)이면 총점은 1이다 (가중치 합 1.0)", () => {
    const inputs: RankInput[] = [
      { record: makeRecord({ foundDate: "2026-11-20", foundPlace: "2호선 열차 내부" }), attrScore: 1, rationale: "완전 일치" },
    ];
    const result = rankCandidates(inputs, places, lostDate);
    expect(result[0]!.score).toBeCloseTo(1, 9);
    expect(result[0]!.parts).toEqual({ attr: 1, time: 1, place: 1 });
  });

  it("rationale과 record는 그대로 보존된다 (AC2: 사실은 API 응답에서만)", () => {
    const record = makeRecord({ sourceId: "x", foundDate: "2026-11-20" });
    const inputs: RankInput[] = [{ record, attrScore: 0.5, rationale: "근거" }];
    const result = rankCandidates(inputs, places, lostDate);
    expect(result[0]!.record).toBe(record);
    expect(result[0]!.rationale).toBe("근거");
  });
});
