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

  it("여러 단어면 지역 토큰과 그 핵심 키워드를 차례로 시도한다 (예: '서울 강남구')", () => {
    expect(buildRegionCandidates("서울 강남구")).toEqual(["서울 강남구", "강남구", "강남"]);
  });

  it("지역이 앞에 오는 표현도 잡아낸다 (예: '역삼동 회사' -> '역삼동' -> '역삼')", () => {
    expect(buildRegionCandidates("역삼동 회사")).toEqual(["역삼동 회사", "역삼동", "역삼"]);
  });

  it("접미사가 없어도 여러 단어면 마지막 단어를 두 번째 후보로 시도한다", () => {
    expect(buildRegionCandidates("서울 홍대")).toEqual(["서울 홍대", "홍대"]);
  });
});

describe("buildLocationCandidates", () => {
  it("regionCode도 placeLabels도 없으면 후보가 없다", () => {
    expect(buildLocationCandidates({})).toEqual({ candidates: [], hasSpecificLocation: false });
  });

  it("regionCode가 구체적인 지역명으로 보이면(실패해도 전국으로 넓히지 않음)", () => {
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

  it("구체적인 장소 라벨을 광역 regionCode보다 먼저 시도한다 (회귀 방지)", () => {
    // 실사용 중 발견: region에 "서울"처럼 너무 넓은 값만 채워지고, 더 구체적인
    // 역 이름은 placeLabels에만 있는 경우가 있다. region을 무조건 먼저
    // 시도하면 "서울"이 들어간 아무 경찰서(예: 서울송파경찰서)가 먼저
    // 걸려버려 더 정확한 역 후보를 아예 시도하지 못한다.
    const result = buildLocationCandidates({
      regionCode: "서울",
      placeLabels: ["카페", "신당역"],
    });
    // 상한(3)에 걸려 뒤쪽의 "카페"는 잘린다 - 보관처 이름에 "카페"가 들어갈 일은
    // 없으니 잘려도 손해가 없고, 구체적인 후보가 앞에 오는 게 중요하다.
    expect(result.candidates).toEqual(["신당역", "신당", "서울"]);
    expect(result.hasSpecificLocation).toBe(true);
  });

  it("regionCode와 placeLabels의 후보를 합치고 중복을 제거한다 (둘 다 구체적이면 regionCode가 먼저)", () => {
    const result = buildLocationCandidates({ regionCode: "강남역", placeLabels: ["강남역"] });
    expect(result.candidates).toEqual(["강남역", "강남"]);
  });
});
