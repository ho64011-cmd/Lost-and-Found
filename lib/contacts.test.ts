import { describe, expect, it } from "vitest";
import {
  CONTACT_FALLBACK_NOTE,
  findContact,
  hasDisplayableContact,
  loadContacts,
} from "@/lib/contacts";
import { INSTITUTION_PROFILES, INSTITUTION_TYPES, institutionTypeFromKind } from "@/config/institutions";
import { PLACE_KINDS } from "@/lib/schema";

describe("loadContacts", () => {
  it("연락처 데이터가 비어 있어도 에러 없이 빈 배열을 돌려준다 (완료기준 5)", () => {
    // data/contacts.json은 검증된 항목만 넣는 정책이라 비어 있는 것이 정상이다.
    // 이게 예외를 던지면 문의 카드 전체가 실패한다.
    expect(() => loadContacts()).not.toThrow();
    expect(Array.isArray(loadContacts())).toBe(true);
  });

  it("데이터가 없으면 매칭 결과도 없고, 표시 가능 여부는 false", () => {
    const found = findContact("subway_rail", "2호선 지하철");
    expect(hasDisplayableContact(found)).toBe(false);
  });

  it("대체 안내 문구가 있어 연락처 자리가 비지 않는다", () => {
    expect(CONTACT_FALLBACK_NOTE).toContain("114");
  });
});

describe("hasDisplayableContact", () => {
  const base = {
    institutionType: "bus" as const,
    name: "○○운수",
    match: ["999번"],
    source: "https://example.go.kr",
    verifiedAt: "2026-12-02",
  };

  it("전화번호나 URL이 하나라도 있으면 표시 가능", () => {
    expect(hasDisplayableContact({ ...base, phone: "02-0000-0000" })).toBe(true);
    expect(hasDisplayableContact({ ...base, url: "https://example.go.kr/lost" })).toBe(true);
  });

  it("이름과 출처만 있고 연락 수단이 없으면 표시하지 않는다", () => {
    expect(hasDisplayableContact(base)).toBe(false);
  });

  it("undefined면 false", () => {
    expect(hasDisplayableContact(undefined)).toBe(false);
  });
});

describe("institutionTypeFromKind", () => {
  it("교통수단은 각 유형으로 매핑된다", () => {
    expect(institutionTypeFromKind("subway_car")).toBe("subway_rail");
    expect(institutionTypeFromKind("subway_station")).toBe("subway_rail");
    expect(institutionTypeFromKind("bus")).toBe("bus");
    expect(institutionTypeFromKind("taxi")).toBe("taxi");
  });

  it("매장류는 shop, 대형시설은 large_facility", () => {
    expect(institutionTypeFromKind("cafe")).toBe("shop");
    expect(institutionTypeFromKind("restaurant")).toBe("shop");
    expect(institutionTypeFromKind("airport")).toBe("large_facility");
    expect(institutionTypeFromKind("public_facility")).toBe("large_facility");
  });

  it("본인 집·차는 기타로 떨어진다 (카드 자체를 만들지 않으므로 값만 안전하면 된다)", () => {
    expect(institutionTypeFromKind("private_place")).toBe("other");
  });

  it("모든 PlaceKind가 유효한 기관 유형을 돌려준다", () => {
    for (const kind of PLACE_KINDS) {
      expect(INSTITUTION_TYPES).toContain(institutionTypeFromKind(kind));
    }
  });
});

describe("INSTITUTION_PROFILES", () => {
  it("모든 기관 유형에 프로필이 있다 (유형 추가 시 누락 방지)", () => {
    for (const type of INSTITUTION_TYPES) {
      const profile = INSTITUTION_PROFILES[type];
      expect(profile.target.length).toBeGreaterThan(0);
      expect(profile.channels.length).toBeGreaterThan(0);
      expect(profile.prepare.length).toBeGreaterThan(0);
    }
  });

  it("프로필에 전화번호·URL을 적지 않는다 (연락처는 출처가 있는 contacts.json에만)", () => {
    // 여기에 번호를 적으면 출처·확인일자 없이 화면에 노출된다.
    const phonePattern = /\d{2,4}-\d{3,4}-\d{4}|\b1\d{3}-\d{4}\b/;
    for (const type of INSTITUTION_TYPES) {
      const profile = INSTITUTION_PROFILES[type];
      const text = [profile.target, profile.hours, ...profile.prepare].join(" ");
      expect(text).not.toMatch(phonePattern);
      expect(text).not.toMatch(/https?:\/\//);
    }
  });

  it("버스는 차량번호·시간대를, 택시는 차량번호·결제내역을 준비물로 안내한다", () => {
    expect(INSTITUTION_PROFILES.bus.prepare.join(" ")).toContain("차량번호");
    expect(INSTITUTION_PROFILES.taxi.prepare.join(" ")).toContain("결제");
  });
});
