import { describe, expect, it } from "vitest";
import type { InquiryStatus, Place } from "@/lib/types";
import { INQUIRY_STATUSES } from "@/lib/types";
import {
  INQUIRY_STATUS_EVIDENCE,
  INQUIRY_STATUS_LABEL,
  affectsProbability,
  allRuledOut,
  applyInquiryStatuses,
  nextPlaceToContact,
} from "@/lib/core/inquiry";

function place(id: string, weight: number, label = id): Place {
  return { id, kind: "cafe", label, weight, confidence: "medium" };
}

/** 확률 합이 1인지 (정규화 보장). */
function sum(places: Place[]): number {
  return places.reduce((s, p) => s + p.weight, 0);
}

describe("INQUIRY_STATUS_EVIDENCE", () => {
  it("모든 상태에 증거 등급이 있다 (상태 추가 시 누락 방지)", () => {
    for (const status of INQUIRY_STATUSES) {
      expect(INQUIRY_STATUS_EVIDENCE[status]).toBeDefined();
      expect(INQUIRY_STATUS_LABEL[status].length).toBeGreaterThan(0);
    }
  });

  it("'없음'은 강한 반대 증거, '찾음'은 강한 지지 증거", () => {
    expect(INQUIRY_STATUS_EVIDENCE.not_found).toBe("strong_against");
    expect(INQUIRY_STATUS_EVIDENCE.found).toBe("strong_for");
  });

  it("'문의함'·'회신 대기'는 결과를 모르므로 확률을 건드리지 않는다", () => {
    // "물어봤다"는 사실 자체는 그 장소에 있었는지에 대한 증거가 아니다.
    expect(affectsProbability("contacted")).toBe(false);
    expect(affectsProbability("awaiting_reply")).toBe(false);
    expect(affectsProbability("not_contacted")).toBe(false);
    expect(affectsProbability("not_found")).toBe(true);
    expect(affectsProbability("found")).toBe(true);
  });
});

describe("applyInquiryStatuses", () => {
  const base = [place("a", 0.5), place("b", 0.3), place("c", 0.2)];

  it("상태가 없으면 원본을 그대로 돌려준다", () => {
    expect(applyInquiryStatuses(base, {})).toEqual(base);
  });

  it("'없음'인 장소의 확률이 내려가고 나머지가 올라간다 (합은 1)", () => {
    const result = applyInquiryStatuses(base, { a: "not_found" });
    const a = result.find((p) => p.id === "a")!;
    const b = result.find((p) => p.id === "b")!;
    expect(a.weight).toBeLessThan(0.5);
    expect(b.weight).toBeGreaterThan(0.3);
    expect(sum(result)).toBeCloseTo(1, 9);
  });

  it("'찾음'인 장소가 1위로 올라온다", () => {
    const result = applyInquiryStatuses(base, { c: "found" });
    const sorted = [...result].sort((x, y) => y.weight - x.weight);
    expect(sorted[0]!.id).toBe("c");
    expect(sum(result)).toBeCloseTo(1, 9);
  });

  it("'문의함'만으로는 확률이 바뀌지 않는다", () => {
    expect(applyInquiryStatuses(base, { a: "contacted", b: "awaiting_reply" })).toEqual(base);
  });

  it("상태를 되돌리면 확률도 원래대로 돌아온다 (누적 금지 - 회귀 방지)", () => {
    // 현재 가중치에 배수를 또 곱하는 방식이면 되돌릴 수 없다. 매번 원래
    // 가중치에서 다시 계산해야 "없음 → 미문의" 취소가 동작한다.
    const ruledOut = applyInquiryStatuses(base, { a: "not_found" });
    expect(ruledOut.find((p) => p.id === "a")!.weight).toBeLessThan(0.5);

    const restored = applyInquiryStatuses(base, {});
    expect(restored.find((p) => p.id === "a")!.weight).toBeCloseTo(0.5, 9);
  });

  it("같은 상태를 두 번 적용해도 결과가 같다 (멱등)", () => {
    const once = applyInquiryStatuses(base, { a: "not_found" });
    const twice = applyInquiryStatuses(base, { a: "not_found" });
    expect(once).toEqual(twice);
  });

  it("모든 장소가 '없음'이어도 합이 1로 유지된다 (0으로 나누지 않음)", () => {
    const result = applyInquiryStatuses(base, {
      a: "not_found",
      b: "not_found",
      c: "not_found",
    });
    expect(sum(result)).toBeCloseTo(1, 9);
  });
});

describe("nextPlaceToContact", () => {
  const base = [place("a", 0.5, "카페"), place("b", 0.3, "지하철"), place("c", 0.2, "버스")];

  it("아무 상태도 없으면 확률이 가장 높은 곳", () => {
    expect(nextPlaceToContact(base, {})?.id).toBe("a");
  });

  it("1위가 '없음'이면 다음 후보를 추천한다 (완료기준 4)", () => {
    const statuses: Partial<Record<string, InquiryStatus>> = { a: "not_found" };
    const updated = applyInquiryStatuses(base, statuses);
    expect(nextPlaceToContact(updated, statuses)?.id).toBe("b");
  });

  it("1·2위가 모두 '없음'이면 3위를 추천한다", () => {
    const statuses: Partial<Record<string, InquiryStatus>> = { a: "not_found", b: "not_found" };
    const updated = applyInquiryStatuses(base, statuses);
    expect(nextPlaceToContact(updated, statuses)?.id).toBe("c");
  });

  it("이미 문의한 곳은 건너뛰고 미문의 중에서 고른다", () => {
    expect(nextPlaceToContact(base, { a: "contacted" })?.id).toBe("b");
  });

  it("미문의가 없으면 회신 대기 중인 곳이라도 알려 준다", () => {
    const statuses: Partial<Record<string, InquiryStatus>> = {
      a: "awaiting_reply",
      b: "contacted",
      c: "contacted",
    };
    expect(nextPlaceToContact(base, statuses)).toBeDefined();
  });

  it("'찾음'이 있으면 더 추천하지 않는다", () => {
    expect(nextPlaceToContact(base, { b: "found" })).toBeUndefined();
  });

  it("장소가 없으면 undefined", () => {
    expect(nextPlaceToContact([], {})).toBeUndefined();
  });
});

describe("allRuledOut", () => {
  const base = [place("a", 0.6), place("b", 0.4)];

  it("전부 '없음'이면 true", () => {
    expect(allRuledOut(base, { a: "not_found", b: "not_found" })).toBe(true);
  });

  it("하나라도 남아 있으면 false", () => {
    expect(allRuledOut(base, { a: "not_found" })).toBe(false);
  });

  it("장소가 없으면 false (안내할 대상이 없는 것과 다르다)", () => {
    expect(allRuledOut([], {})).toBe(false);
  });
});
