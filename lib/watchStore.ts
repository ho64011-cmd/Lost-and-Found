// F8: 재탐색 알림 구독 저장소 (Upstash Redis). 검색 조건과 이메일 주소만
// 저장하고, 대화 내용은 저장하지 않는다 (F11). 14일 TTL로 자동 삭제된다.
import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { SearchQuery } from "@/lib/sources/types";

const TTL_SECONDS = 14 * 24 * 60 * 60; // §4 F8: 보존 기간 14일
const CONFIRMED_SET_KEY = "watch:confirmed-ids";
const MAX_SENDS_PER_DAY = 3;

export interface WatchSubscription {
  id: string;
  email: string;
  query: SearchQuery;
  confirmed: boolean;
  createdAt: string;
  notifiedRecordIds: string[];
  /** 최근 발송 이력(ISO 타임스탬프). 하루 3회 발송 제한 계산에 쓰인다. */
  sendTimestamps: string[];
}

let cachedClient: Redis | null = null;

function getClient(): Redis {
  if (cachedClient) return cachedClient;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error(
      "Upstash Redis 환경변수가 설정되지 않았습니다 (KV_REST_API_URL/TOKEN 또는 UPSTASH_REDIS_REST_URL/TOKEN).",
    );
  }
  cachedClient = new Redis({ url, token });
  return cachedClient;
}

function key(id: string): string {
  return `watch:${id}`;
}

export async function createSubscription(
  email: string,
  query: SearchQuery,
): Promise<WatchSubscription> {
  const sub: WatchSubscription = {
    id: randomUUID(),
    email,
    query,
    confirmed: false,
    createdAt: new Date().toISOString(),
    notifiedRecordIds: [],
    sendTimestamps: [],
  };
  await getClient().set(key(sub.id), sub, { ex: TTL_SECONDS });
  return sub;
}

export async function getSubscription(id: string): Promise<WatchSubscription | null> {
  const data = await getClient().get<WatchSubscription>(key(id));
  return data ?? null;
}

export async function confirmSubscription(id: string): Promise<WatchSubscription | null> {
  const sub = await getSubscription(id);
  if (!sub) return null;
  sub.confirmed = true;
  await getClient().set(key(id), sub, { ex: TTL_SECONDS });
  await getClient().sadd(CONFIRMED_SET_KEY, id);
  return sub;
}

export async function deleteSubscription(id: string): Promise<void> {
  await getClient().del(key(id));
  await getClient().srem(CONFIRMED_SET_KEY, id);
}

/** 확인된(옵트인) 구독 id 목록. 만료된 구독은 조회 시 자동으로 정리한다. */
export async function listConfirmedSubscriptionIds(): Promise<string[]> {
  const ids = await getClient().smembers(CONFIRMED_SET_KEY);
  const alive: string[] = [];
  for (const id of ids) {
    const sub = await getSubscription(id);
    if (sub) {
      alive.push(id);
    } else {
      await getClient().srem(CONFIRMED_SET_KEY, id); // TTL로 이미 삭제된 항목 정리
    }
  }
  return alive;
}

export function sendsInLast24h(sub: WatchSubscription): number {
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  return sub.sendTimestamps.filter((t) => new Date(t).getTime() >= dayAgo).length;
}

export function canSendMore(sub: WatchSubscription): boolean {
  return sendsInLast24h(sub) < MAX_SENDS_PER_DAY;
}

/** 새로 알린 후보 ID를 기록하고 발송 시각을 추가한다. 기존 TTL은 유지한다. */
export async function recordNotification(id: string, newRecordIds: string[]): Promise<void> {
  const sub = await getSubscription(id);
  if (!sub) return;
  sub.notifiedRecordIds = Array.from(new Set([...sub.notifiedRecordIds, ...newRecordIds]));
  sub.sendTimestamps = [...sub.sendTimestamps, new Date().toISOString()];
  await getClient().set(key(id), sub, { keepTtl: true });
}
