// scheduleFollowUp 등은 Redis를 쓰므로 여기서는 순수 함수(dueFollowUps)와
// 메일 본문 생성만 검증한다. Redis 왕복은 단위 테스트 대상이 아니다.
import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOW_UP_DAYS, dueFollowUps, type WatchSubscription } from "@/lib/watchStore";
import { buildFollowUpEmail } from "@/lib/notify";

function sub(followUps: WatchSubscription["followUps"]): WatchSubscription {
  return {
    id: "s1",
    email: "user@example.com",
    query: {},
    confirmed: true,
    createdAt: new Date().toISOString(),
    notifiedRecordIds: [],
    sendTimestamps: [],
    followUps,
  };
}

const NOW = Date.parse("2026-12-10T09:00:00Z");
const iso = (offsetDays: number) =>
  new Date(NOW + offsetDays * 24 * 60 * 60 * 1000).toISOString();

describe("dueFollowUps", () => {
  it("예정일이 지난 미발송 예약만 돌려준다", () => {
    const s = sub([
      { placeLabel: "신촌 카페", institutionType: "shop", dueAt: iso(-1) },
      { placeLabel: "2호선", institutionType: "subway_rail", dueAt: iso(1) },
    ]);
    const due = dueFollowUps(s, NOW);
    expect(due).toHaveLength(1);
    expect(due[0]!.placeLabel).toBe("신촌 카페");
  });

  it("이미 보낸 예약은 다시 보내지 않는다 (중복 발송 방지)", () => {
    const s = sub([
      { placeLabel: "신촌 카페", institutionType: "shop", dueAt: iso(-2), sentAt: iso(-1) },
    ]);
    expect(dueFollowUps(s, NOW)).toHaveLength(0);
  });

  it("예정일이 정확히 지금이면 보낸다 (경계)", () => {
    const s = sub([{ placeLabel: "카페", institutionType: "shop", dueAt: new Date(NOW).toISOString() }]);
    expect(dueFollowUps(s, NOW)).toHaveLength(1);
  });

  it("followUps 필드가 없는 예전 레코드도 안전하게 처리한다", () => {
    expect(dueFollowUps(sub(undefined), NOW)).toEqual([]);
  });

  it("기본 재문의 간격은 2일 (요구사항)", () => {
    expect(DEFAULT_FOLLOW_UP_DAYS).toBe(2);
  });
});

describe("buildFollowUpEmail", () => {
  const items = [
    { placeLabel: "신촌 카페", institutionLabel: "상가·카페·음식점" },
    { placeLabel: "2호선 지하철", institutionLabel: "지하철·철도" },
  ];
  const email = buildFollowUpEmail(items, "https://example.com", "https://example.com/unsub");

  it("제목에 건수가 들어간다", () => {
    expect(email.subject).toContain("2곳");
  });

  it("장소와 기관 유형이 본문에 모두 나온다", () => {
    for (const i of items) {
      expect(email.text).toContain(i.placeLabel);
      expect(email.text).toContain(i.institutionLabel);
      expect(email.html).toContain(i.placeLabel);
    }
  });

  it("수신거부 링크가 있다", () => {
    expect(email.text).toContain("https://example.com/unsub");
    expect(email.html).toContain("https://example.com/unsub");
  });

  it("재문의 문구 본문은 담지 않는다 (서버 무저장 정책)", () => {
    // 문구는 사용자 진술에서 파생된 내용이라 서버에 저장하지 않는다.
    // 메일은 어느 기관 차례인지와 링크만 알려주고, 문구는 화면이 보여준다.
    expect(email.text).toContain("재문의용 문구는 아래에서");
    expect(email.text).not.toContain("{이름}");
    expect(email.text).not.toContain("안녕하세요, 분실물 문의");
  });
});
