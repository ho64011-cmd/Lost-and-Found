import { describe, expect, it } from "vitest";
import { buildRegionCandidates } from "@/lib/sources/police";

describe("buildRegionCandidates", () => {
  it("빈 문자열이면 후보가 없다", () => {
    expect(buildRegionCandidates("")).toEqual([]);
    expect(buildRegionCandidates("   ")).toEqual([]);
  });

  it("접미사가 없는 한 단어면 원문 그대로 후보 1개", () => {
    expect(buildRegionCandidates("신당")).toEqual(["신당"]);
  });

  it("역 접미사를 뗀 핵심 키워드를 두 번째 후보로 제공한다", () => {
    expect(buildRegionCandidates("강남역")).toEqual(["강남역", "강남"]);
  });

  it("여러 단어면 마지막 단어에서 접미사를 뗀다 (예: '서울 강남구' -> '강남')", () => {
    expect(buildRegionCandidates("서울 강남구")).toEqual(["서울 강남구", "강남"]);
  });

  it("접미사가 없어도 여러 단어면 마지막 단어를 두 번째 후보로 시도한다", () => {
    expect(buildRegionCandidates("서울 홍대")).toEqual(["서울 홍대", "홍대"]);
  });
});
