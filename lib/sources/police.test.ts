import { describe, expect, it } from "vitest";
import { buildLocationCandidates, buildRegionCandidates } from "@/lib/sources/police";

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

describe("buildLocationCandidates", () => {
  it("regionCode도 placeLabels도 없으면 후보가 없다", () => {
    expect(buildLocationCandidates({})).toEqual({ candidates: [], hasSpecificLocation: false });
  });

  it("regionCode는 항상 '구체적 지역'으로 취급한다 (실패해도 전국으로 넓히지 않음)", () => {
    const result = buildLocationCandidates({ regionCode: "강남역" });
    expect(result.candidates).toEqual(["강남역", "강남"]);
    expect(result.hasSpecificLocation).toBe(true);
  });

  it("'카페'/'지하철' 같은 일반 장소 라벨만 있으면 구체적 지역이 아니다 (못 찾으면 전국으로 넓힘)", () => {
    const result = buildLocationCandidates({ placeLabels: ["카페", "지하철"] });
    expect(result.candidates).toEqual(["카페", "지하철"]);
    expect(result.hasSpecificLocation).toBe(false);
  });

  it("'강남역'처럼 역/구/동 접미사로 끝나는 장소 라벨은 구체적 지역으로 취급한다", () => {
    const result = buildLocationCandidates({ placeLabels: ["강남역", "카페"] });
    expect(result.candidates).toEqual(["강남역", "강남", "카페"]);
    expect(result.hasSpecificLocation).toBe(true);
  });

  it("regionCode와 placeLabels의 후보를 합치고 중복을 제거한다", () => {
    const result = buildLocationCandidates({ regionCode: "강남", placeLabels: ["강남역"] });
    expect(result.candidates).toEqual(["강남", "강남역"]);
  });
});
