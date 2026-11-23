import { beforeEach, describe, expect, it } from "vitest";
import { signWatchToken, verifyWatchToken } from "@/lib/watchToken";

beforeEach(() => {
  process.env.WATCH_TOKEN_SECRET = "test-secret";
});

describe("signWatchToken / verifyWatchToken", () => {
  it("같은 id/action에는 결정론적으로 같은 토큰을 만든다", () => {
    const a = signWatchToken("sub-1", "confirm");
    const b = signWatchToken("sub-1", "confirm");
    expect(a).toBe(b);
  });

  it("id나 action이 다르면 다른 토큰이다", () => {
    const confirm = signWatchToken("sub-1", "confirm");
    const unsubscribe = signWatchToken("sub-1", "unsubscribe");
    const otherId = signWatchToken("sub-2", "confirm");
    expect(confirm).not.toBe(unsubscribe);
    expect(confirm).not.toBe(otherId);
  });

  it("올바른 토큰은 검증을 통과한다", () => {
    const token = signWatchToken("sub-1", "confirm");
    expect(verifyWatchToken("sub-1", "confirm", token)).toBe(true);
  });

  it("틀린 토큰이나 다른 action/id로는 검증에 실패한다", () => {
    const token = signWatchToken("sub-1", "confirm");
    expect(verifyWatchToken("sub-1", "unsubscribe", token)).toBe(false);
    expect(verifyWatchToken("sub-2", "confirm", token)).toBe(false);
    expect(verifyWatchToken("sub-1", "confirm", "deadbeef")).toBe(false);
  });

  it("형식이 이상한 토큰도 예외 없이 false를 반환한다", () => {
    expect(verifyWatchToken("sub-1", "confirm", "not-hex!!")).toBe(false);
    expect(verifyWatchToken("sub-1", "confirm", "")).toBe(false);
  });
});
