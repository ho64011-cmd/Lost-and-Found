import { describe, expect, it } from "vitest";
import { regionFromStoragePlace } from "./region";

describe("regionFromStoragePlace", () => {
  it("보관처 접미사를 떼어 동네 이름을 만든다", () => {
    expect(regionFromStoragePlace("신당지구대")).toBe("신당");
    expect(regionFromStoragePlace("서울광진경찰서")).toBe("서울광진");
    expect(regionFromStoragePlace("문래파출소")).toBe("문래");
  });

  it("접미사 뒤에 말이 더 붙어 있어도 앞부분만 쓴다", () => {
    expect(regionFromStoragePlace("광진경찰서민원봉사실")).toBe("광진");
  });

  it("값이 없으면 빈 문자열", () => {
    expect(regionFromStoragePlace(undefined)).toBe("");
  });
});
