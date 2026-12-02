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
  it("연락처 데이터를 에러 없이 읽는다", () => {
    expect(() => loadContacts()).not.toThrow();
    expect(Array.isArray(loadContacts())).toBe(true);
  });

  it("모든 항목에 출처와 확인일자가 있다 (근거 없는 번호 노출 방지)", () => {
    for (const c of loadContacts()) {
      expect(c.source.length).toBeGreaterThan(0);
      expect(c.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // 연락 수단이 하나도 없는 항목은 화면에 보여줄 게 없다.
      expect(Boolean(c.phone || c.url)).toBe(true);
    }
  });

  it("매칭되지 않는 기관은 대체 안내로 떨어진다 (완료기준 5)", () => {
    // 데이터에 없는 유형·장소. 연락처를 지어내지 않고 안내 문구로 대체한다.
    const found = findContact("shop", "이름 모를 동네 카페");
    expect(hasDisplayableContact(found)).toBe(false);
    expect(CONTACT_FALLBACK_NOTE).toContain("114");
  });
});

describe("findContact", () => {
  it("호선 번호로 서울교통공사를 찾는다", () => {
    const c = findContact("subway_rail", "6호선 신당역");
    expect(c?.phone).toBe("1577-1234");
    expect(c?.name).toContain("서울교통공사");
  });

  it("더 긴 토큰이 이긴다 — '인천1호선'이 '1호선'보다 구체적 (회귀 방지)", () => {
    // 공백제거 후 비교하므로 "인천1호선"은 "1호선"도 포함한다. 같은 기관유형
    // 안에서 둘 다 걸리면 더 구체적인 쪽이 이겨야 한다.
    const c = findContact("subway_rail", "인천1호선");
    expect(c?.name).toContain("인천교통공사");
  });

  it("KTX·코레일 진술로 철도고객센터를 찾고 보조 번호도 함께 준다", () => {
    const c = findContact("subway_rail", "KTX");
    expect(c?.phone).toBe("1544-7788");
    expect(c?.altPhone).toBe("1588-7788");
  });

  it("장소 라벨에 없어도 맥락(지역)으로 매칭된다", () => {
    // 택시·버스는 장소 이름으로는 기관이 안 갈려서 지역으로만 판단된다.
    expect(findContact("taxi", "택시", "서울 마포구")?.phone).toBe("02-2133-2133");
    expect(findContact("bus", "버스", "서울 중구")?.phone).toBe("120");
    expect(findContact("taxi", "택시", "경기 성남시")?.phone).toBe("031-120");
  });

  it("지역을 모르면 지역 기반 기관은 매칭하지 않는다", () => {
    // 서울인지 모르는 상태에서 서울 번호를 보여주면 틀린 안내가 된다.
    expect(findContact("taxi", "택시")).toBeUndefined();
    expect(findContact("bus", "버스")).toBeUndefined();
  });

  it("기관 유형이 다르면 매칭하지 않는다", () => {
    // 같은 "서울" 토큰이라도 유형이 맞아야 한다.
    expect(findContact("subway_rail", "지하철", "서울 중구")?.phone).not.toBe("120");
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
