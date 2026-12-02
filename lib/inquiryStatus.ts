// F9: 문의 상태의 클라이언트 영속화.
//
// 서버에 저장하지 않는다(F11 - 대화 내용 무저장 정책). 문의 상태는 "어느
// 장소에 전화해 봤는지"라는 사용자의 행동 기록이라 대화 내용과 같은 성격이고,
// 새로고침으로 날아가면 쓸모가 없어 localStorage에 둔다.
//
// 보관기간은 알림 설정과 같은 14일로 맞춘다(제약: "문의 상태 정보도 같은
// 보관기간을 넘기지 않는다"). 서버 TTL과 달리 여기서는 읽을 때 만료를
// 확인해 버린다.
import { INQUIRY_STATUSES, type InquiryStatus } from "@/lib/types";

const STORAGE_KEY = "retrace:inquiry-status:v1";
const TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface StoredPayload {
  savedAt: string;
  /** placeId -> 상태. 장소 라벨이나 물건 정보는 저장하지 않는다. */
  statuses: Record<string, InquiryStatus>;
}

function isStatus(value: unknown): value is InquiryStatus {
  return typeof value === "string" && (INQUIRY_STATUSES as readonly string[]).includes(value);
}

/**
 * 저장된 상태를 읽는다. 없거나 만료됐거나 형식이 깨졌으면 빈 객체.
 * localStorage는 사생활 보호 모드 등에서 접근 자체가 던질 수 있어 전부 감싼다.
 */
export function loadInquiryStatuses(): Record<string, InquiryStatus> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredPayload;
    const savedAt = Date.parse(parsed.savedAt);
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > TTL_MS) {
      window.localStorage.removeItem(STORAGE_KEY);
      return {};
    }
    const clean: Record<string, InquiryStatus> = {};
    for (const [id, status] of Object.entries(parsed.statuses ?? {})) {
      if (isStatus(status)) clean[id] = status;
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveInquiryStatuses(statuses: Record<string, InquiryStatus>): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredPayload = { savedAt: new Date().toISOString(), statuses };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 용량 초과·접근 거부. 상태 저장 실패가 화면을 멈추게 하지는 않는다.
  }
}

export function clearInquiryStatuses(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 무시
  }
}
