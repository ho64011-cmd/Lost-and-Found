import { describe, expect, it } from "vitest";
import { createMockSource, mockPoliceSource, mockPortalSource } from "@/lib/sources/mock";

describe("mockPoliceSource / mockPortalSource (fixtures 기반)", () => {
  it("채널에 맞는 레코드만 반환한다", async () => {
    const result = await mockPoliceSource.search({});
    expect(result.status).toBe("ok");
    expect(result.records.every((r) => r.channel === "police_found_item")).toBe(true);
    expect(result.records.length).toBeGreaterThan(0);
  });

  it("다른 채널은 다른 레코드를 반환한다", async () => {
    const result = await mockPortalSource.search({});
    expect(result.records.every((r) => r.channel === "portal_lostfund")).toBe(true);
  });

  it("category 조건으로 좁혀진다", async () => {
    const result = await mockPoliceSource.search({ category: "지갑" });
    expect(result.records.every((r) => r.category === "지갑")).toBe(true);
    expect(result.records.length).toBeGreaterThan(0);
  });

  it("조건에 맞는 레코드가 없으면 status: empty를 반환한다", async () => {
    const result = await mockPoliceSource.search({ category: "존재하지않는분류" });
    expect(result.status).toBe("empty");
    expect(result.records).toHaveLength(0);
  });

  it("날짜 범위로 필터링된다", async () => {
    const result = await mockPoliceSource.search({ dateFrom: "2026-11-20", dateTo: "2026-11-20" });
    expect(result.records.every((r) => r.foundDate === "2026-11-20")).toBe(true);
  });

  it("createMockSource로 커스텀 fixtures를 주입할 수 있다", async () => {
    const custom = createMockSource("test_channel", [
      {
        sourceId: "x",
        channel: "test_channel",
        name: "테스트",
        raw: {},
      },
    ]);
    const result = await custom.search({});
    expect(result.records).toHaveLength(1);
    expect(result.channel).toBe("test_channel");
  });
});
