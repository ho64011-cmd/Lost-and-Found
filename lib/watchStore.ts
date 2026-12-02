// F8: 재탐색 알림 구독 저장소 (Upstash Redis). 검색 조건과 이메일 주소만
// 저장하고, 대화 내용은 저장하지 않는다 (F11). 14일 TTL로 자동 삭제된다.
import { randomUUID } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { SearchQuery } from "@/lib/sources/types";

const TTL_SECONDS = 14 * 24 * 60 * 60; // §4 F8: 보존 기간 14일
const CONFIRMED_SET_KEY = "watch:confirmed-ids";
const MAX_SENDS_PER_DAY = 3;

/**
 * F9 재문의 안내 예약. "문의함"/"회신 대기" 상태가 된 기관에 대해 N일 뒤
 * 다시 물어보라고 알려 준다.
 *
 * 최소 정보만 담는다. 재문의 문구 본문은 저장하지 않는다 - 그것은 사용자
 * 진술에서 파생된 내용이라 서버 무저장 정책(F11)에 어긋나고, 메일에는 어느
 * 기관에 다시 문의할 차례인지와 서비스 링크만 있으면 충분하다. 문구는 화면의
 * 문의 카드가 보여준다.
 */
export interface FollowUpReminder {
  /** 어느 장소에 대한 재문의인지 (사용자가 알아볼 수 있는 라벨). */
  placeLabel: string;
  /** 기관 유형 코드. 메일에서 "지하철·철도" 같은 라벨로 바꿔 쓴다. */
  institutionType: string;
  /** 이 시각 이후에 보낸다 (ISO). */
  dueAt: string;
  /** 발송 완료 시각. 있으면 다시 보내지 않는다. */
  sentAt?: string;
}

export interface WatchSubscription {
  id: string;
  email: string;
  query: SearchQuery;
  confirmed: boolean;
  createdAt: string;
  notifiedRecordIds: string[];
  /** 최근 발송 이력(ISO 타임스탬프). 하루 3회 발송 제한 계산에 쓰인다. */
  sendTimestamps: string[];
  /**
   * 재문의 안내 예약 목록. 구독과 같은 레코드에 두어 이메일 옵트인과 14일
   * TTL을 공유한다(제약: "문의 상태 정보도 같은 보관기간을 넘기지 않는다").
   * 예전 레코드에는 이 필드가 없으므로 읽는 쪽에서 기본값을 채운다.
   */
  followUps?: FollowUpReminder[];
}

/** 재문의 안내를 기본 며칠 뒤에 보낼지 (요구사항 기본값 2일). */
export const DEFAULT_FOLLOW_UP_DAYS = 2;

/** 한 구독에 쌓을 수 있는 재문의 예약 수. 메일 폭탄을 막는다. */
export const MAX_FOLLOW_UPS = 10;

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

/**
 * 재문의 안내를 예약한다. 같은 장소에 대한 미발송 예약이 이미 있으면 날짜만
 * 갱신한다(사용자가 상태를 여러 번 바꿔도 메일이 중복되지 않는다).
 *
 * TTL은 건드리지 않는다. 구독이 14일 뒤 사라지면 예약도 함께 사라져, 문의
 * 상태 정보가 보관기간을 넘기지 않는다.
 */
export async function scheduleFollowUp(
  id: string,
  placeLabel: string,
  institutionType: string,
  days: number = DEFAULT_FOLLOW_UP_DAYS,
): Promise<FollowUpReminder | null> {
  const sub = await getSubscription(id);
  if (!sub) return null;

  const existing = sub.followUps ?? [];
  const dueAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const pendingIndex = existing.findIndex((f) => f.placeLabel === placeLabel && !f.sentAt);

  let reminder: FollowUpReminder;
  if (pendingIndex >= 0) {
    reminder = { ...existing[pendingIndex]!, institutionType, dueAt };
    existing[pendingIndex] = reminder;
  } else {
    if (existing.length >= MAX_FOLLOW_UPS) return null;
    reminder = { placeLabel, institutionType, dueAt };
    existing.push(reminder);
  }

  sub.followUps = existing;
  await getClient().set(key(id), sub, { keepTtl: true });
  return reminder;
}

/** 예약을 취소한다 (사용자가 상태를 "없음"/"찾음"으로 바꾼 경우). */
export async function cancelFollowUp(id: string, placeLabel: string): Promise<void> {
  const sub = await getSubscription(id);
  if (!sub?.followUps) return;
  sub.followUps = sub.followUps.filter((f) => f.placeLabel !== placeLabel || Boolean(f.sentAt));
  await getClient().set(key(id), sub, { keepTtl: true });
}

/** 지금 보낼 차례가 된 재문의 예약. */
export function dueFollowUps(sub: WatchSubscription, now: number = Date.now()): FollowUpReminder[] {
  return (sub.followUps ?? []).filter((f) => !f.sentAt && new Date(f.dueAt).getTime() <= now);
}

/** 재문의 안내를 보냈다고 표시한다. 같은 예약을 다시 보내지 않는다. */
export async function markFollowUpsSent(id: string, placeLabels: string[]): Promise<void> {
  const sub = await getSubscription(id);
  if (!sub?.followUps) return;
  const now = new Date().toISOString();
  sub.followUps = sub.followUps.map((f) =>
    !f.sentAt && placeLabels.includes(f.placeLabel) ? { ...f, sentAt: now } : f,
  );
  sub.sendTimestamps = [...sub.sendTimestamps, now];
  await getClient().set(key(id), sub, { keepTtl: true });
}
