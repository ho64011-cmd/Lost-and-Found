import { describe, expect, it } from "vitest";
import { buildLocationCandidates, buildRegionCandidates } from "@/lib/sources/police";

describe("buildRegionCandidates", () => {
  it("빈 문자열이면 후보가 없다", () => {
    expect(buildRegionCandidates("")).toEqual([]);
    expect(buildRegionCandidates("   ")).toEqual([]);
  });

  it("접미사가 없는 한 단어면 원문을 먼저 쓰고, 알려진 지역이면 관할을 덧붙인다", () => {
    expect(buildRegionCandidates("신당")).toEqual(["신당", "서울중부"]);
    // 표에 없는 이름은 원문 하나만 시도한다.
    expect(buildRegionCandidates("없는동네")).toEqual(["없는동네"]);
  });

  it("역 접미사를 뗀 핵심 키워드를 두 번째 후보로 제공한다", () => {
    expect(buildRegionCandidates("강남역")).toEqual(["강남역", "강남"]);
  });

  it("이름이 경찰서와 겹치지 않는 역은 관할 자치구 키워드를 마지막에 덧붙인다", () => {
    // "건대입구"로는 아무 경찰서도 못 찾지만 관할은 서울광진경찰서다.
    expect(buildRegionCandidates("건대입구역")).toEqual(["건대입구역", "건대입구", "서울광진"]);
    expect(buildRegionCandidates("홍대입구역")).toEqual(["홍대입구역", "홍대입구", "서울마포"]);
  });

  it("앞 후보가 관할 키워드를 품고 있으면(부분일치로 이미 커버됨) 덧붙이지 않는다", () => {
    // "강남"으로 조회하면 "서울강남경찰서"도 어차피 걸리므로 한 번 더 조회할
    // 이유가 없다.
    expect(buildRegionCandidates("강남역")).toEqual(["강남역", "강남"]);
  });

  it("여러 단어면 지역 토큰과 그 핵심 키워드를 차례로 시도한다 (예: '서울 강남구')", () => {
    expect(buildRegionCandidates("서울 강남구")).toEqual(["강남구", "강남", "서울 강남구"]);
  });

  it("지역이 앞에 오는 표현도 잡아낸다 (예: '역삼동 회사' -> '역삼동' -> '역삼')", () => {
    expect(buildRegionCandidates("역삼동 회사")).toEqual([
      "역삼동",
      "역삼",
      "서울강남",
      "역삼동 회사",
    ]);
  });

  it("서술형 지역은 쓸모 있는 키워드를 먼저 시도한다 (회귀 방지)", () => {
    // LLM이 region을 "서울 중구 신당동 일대(신당역)"처럼 길게 적는 경우가 있다.
    // 보관처는 "신당지구대" 같은 한 덩어리 이름이라 그 긴 문자열은 절대 안
    // 걸리는데, 그걸 먼저 조회하면 느린 공공 API에서 조회 예산만 까먹고
    // 정작 "신당"까지 못 가 0건이 됐다.
    const c = buildRegionCandidates("서울 중구 신당동 일대(신당역)");
    expect(c[0]).toBe("신당동");
    expect(c[1]).toBe("신당");
    expect(c[c.length - 1]).toBe("서울 중구 신당동 일대(신당역)");
  });

  it("접미사가 없어도 여러 단어면 마지막 단어를 두 번째 후보로 시도한다", () => {
    expect(buildRegionCandidates("서울 홍대")).toEqual(["홍대", "서울 홍대"]);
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

  it("'지하철역'처럼 접미사로 끝나는 일반 명사는 지역으로 오인하지 않는다 (회귀 방지)", () => {
    // "역"으로 끝난다고 지역으로 치면, 못 찾았을 때 전국으로 넓히지도 못해
    // 0건이 된다. 평가 중 실제로 발생했던 문제.
    const result = buildLocationCandidates({ placeLabels: ["지하철역", "버스정류장"] });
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
    // 상한(4)에 걸려 뒤쪽의 "카페"는 잘린다 - 보관처 이름에 "카페"가 들어갈 일은
    // 없으니 잘려도 손해가 없고, 구체적인 후보가 앞에 오는 게 중요하다.
    expect(result.candidates).toEqual(["신당역", "신당", "서울중부", "서울"]);
    expect(result.hasSpecificLocation).toBe(true);
  });

  it("regionCode와 placeLabels의 후보를 합치고 중복을 제거한다 (둘 다 구체적이면 regionCode가 먼저)", () => {
    const result = buildLocationCandidates({ regionCode: "강남역", placeLabels: ["강남역"] });
    expect(result.candidates).toEqual(["강남역", "강남"]);
  });
});
