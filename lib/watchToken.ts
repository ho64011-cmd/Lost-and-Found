// F8: 구독 확인/수신거부 링크용 서명 토큰 (HMAC-SHA256). WATCH_TOKEN_SECRET이
// 없으면 토큰을 위조하기 쉬우므로 반드시 .env.local/Vercel에 설정해야 한다.
import { createHmac, timingSafeEqual } from "node:crypto";

export type WatchTokenAction = "confirm" | "unsubscribe";

function getSecret(): string {
  const secret = process.env.WATCH_TOKEN_SECRET;
  if (!secret) {
    throw new Error("WATCH_TOKEN_SECRET이 설정되지 않았습니다.");
  }
  return secret;
}

export function signWatchToken(id: string, action: WatchTokenAction): string {
  return createHmac("sha256", getSecret()).update(`${id}:${action}`).digest("hex");
}

export function verifyWatchToken(id: string, action: WatchTokenAction, token: string): boolean {
  let expected: Buffer;
  let actual: Buffer;
  try {
    expected = Buffer.from(signWatchToken(id, action), "hex");
    actual = Buffer.from(token, "hex");
  } catch {
    return false;
  }
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}
