// 공개 엔드포인트 남용 방어. 배포 URL이 공개돼 있어 다음 두 가지가 실제
// 위험이다:
//   - /api/watch: 아무 주소로나 확인 메일을 무제한 보낼 수 있다(메일 폭탄에
//     이용되면 메일 서비스 계정이 정지된다).
//   - /api/chat: 호출 한 번마다 LLM 비용이 나간다.
//
// 이미 쓰고 있는 Upstash Redis로 고정 윈도우 카운터만 둔다. 별도 패키지를
// 추가하지 않는 이유는, 필요한 게 INCR + EXPIRE 두 개뿐이기 때문이다.
import { Redis } from "@upstash/redis";

export interface RateLimitResult {
  allowed: boolean;
  /** 남은 허용 횟수. 제한을 넘었으면 0. */
  remaining: number;
  /** 창이 초기화되기까지 남은 초. 429 안내에 쓴다. */
  resetSeconds: number;
}

let cachedClient: Redis | null | undefined;

/** Redis가 설정돼 있지 않으면 null (로컬 개발 등). */
function getClient(): Redis | null {
  if (cachedClient !== undefined) return cachedClient;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  cachedClient = url && token ? new Redis({ url, token }) : null;
  return cachedClient;
}

/**
 * 고정 윈도우 카운터. bucket마다 windowSeconds 동안 limit회까지 허용한다.
 *
 * Redis를 못 쓰는 상황에서는 **열어 준다**(allowed: true). 리미터가 서비스
 * 전체를 멈추게 하는 편이 남용보다 더 큰 사고이기 때문이다. /api/watch는
 * 어차피 Redis 없이는 구독 저장 자체가 실패하므로 이 선택으로 생기는 구멍이
 * 없다.
 */
export async function checkRateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const redis = getClient();
  if (!redis) return { allowed: true, remaining: limit, resetSeconds: 0 };

  const windowIndex = Math.floor(Date.now() / 1000 / windowSeconds);
  const key = `rl:${bucket}:${windowIndex}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      // 첫 호출에만 TTL을 건다. 매번 걸면 창이 계속 뒤로 밀린다.
      await redis.expire(key, windowSeconds);
    }
    const elapsed = Math.floor(Date.now() / 1000) % windowSeconds;
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: windowSeconds - elapsed,
    };
  } catch (err) {
    console.error(`[rateLimit] 카운터 조회 실패 (허용으로 처리) bucket=${bucket}:`, err);
    return { allowed: true, remaining: limit, resetSeconds: 0 };
  }
}

/**
 * 재시도까지 남은 시간을 사람이 읽는 말로. 분 단위로만 쓰면 하루짜리 창에서
 * "약 1330분 뒤"처럼 읽기 어려운 문구가 나온다.
 */
export function describeRetryAfter(resetSeconds: number): string {
  if (resetSeconds >= 3600) {
    const hours = Math.ceil(resetSeconds / 3600);
    return `약 ${hours}시간 뒤 다시 시도할 수 있어요.`;
  }
  const minutes = Math.max(1, Math.ceil(resetSeconds / 60));
  return `약 ${minutes}분 뒤 다시 시도할 수 있어요.`;
}

/**
 * 요청자 IP. Vercel 등 프록시 뒤에서는 x-forwarded-for의 첫 값이 원 클라이언트다.
 * 알아낼 수 없으면 "unknown"으로 묶는다(최소한 익명 트래픽 전체에는 상한이 걸린다).
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
