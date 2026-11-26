import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

describe("describeRetryAfter", () => {
  it("한 시간이 넘으면 시간 단위로 말한다 (하루짜리 창에서 '1330분 뒤'는 읽기 어렵다)", () => {
    expect(describeRetryAfter(22 * 3600)).toBe("약 22시간 뒤 다시 시도할 수 있어요.");
  });

  it("한 시간 미만이면 분 단위로 말한다", () => {
    expect(describeRetryAfter(300)).toBe("약 5분 뒤 다시 시도할 수 있어요.");
  });

  it("1분 미만이어도 최소 1분으로 안내한다 ('약 0분 뒤'는 말이 안 된다)", () => {
    expect(describeRetryAfter(3)).toBe("약 1분 뒤 다시 시도할 수 있어요.");
  });
});

function req(headers: Record<string, string>): Request {
  return new Request("https://example.test/api/x", { headers });
}

describe("clientIp", () => {
  it("x-forwarded-for의 첫 값을 쓴다 (프록시 체인에서 원 클라이언트)", () => {
    expect(clientIp(req({ "x-forwarded-for": "203.0.113.7, 70.41.3.18" }))).toBe("203.0.113.7");
  });

  it("공백이 섞여 있어도 잘라낸다", () => {
    expect(clientIp(req({ "x-forwarded-for": "  203.0.113.7 " }))).toBe("203.0.113.7");
  });

  it("x-forwarded-for가 없으면 x-real-ip를 쓴다", () => {
    expect(clientIp(req({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
  });

  it("아무 정보도 없으면 unknown으로 묶는다", () => {
    expect(clientIp(req({}))).toBe("unknown");
  });
});

describe("checkRateLimit", () => {
  const saved = { ...process.env };

  beforeEach(() => {
    // Redis 미설정 상태를 만든다.
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it("Redis를 쓸 수 없으면 열어 준다 (리미터가 서비스를 멈추게 하면 안 된다)", async () => {
    const result = await checkRateLimit("test:bucket", 1, 60);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(1);
  });
});
