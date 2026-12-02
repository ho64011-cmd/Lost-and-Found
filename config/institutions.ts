// F9 기관별 문의 에이전트: 문의 대상 기관 유형 정의와 유형별 문의 메타데이터.
//
// config/routing.ts(어떤 채널로 "자동 조회"할지)와 역할이 다르다. 이 파일은
// 자동 조회로 못 찾는 장소에 대해 "사용자가 누구에게 어떻게 문의하면 되는지"를
// 정의한다.
//
// 연락처는 이 파일에 두지 않는다. 전화번호·URL은 검증 없이 적으면 사용자를
// 엉뚱한 곳에 전화 걸게 만들므로, 출처를 함께 기록하는 data/contacts.json에만
// 두고(lib/contacts.ts) 데이터가 없으면 안내 문구로 대체한다.
import type { PlaceKind } from "@/lib/types";

export const INSTITUTION_TYPES = [
  "subway_rail",
  "bus",
  "taxi",
  "shop",
  "large_facility",
  "other",
] as const;

export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

/** 문의 채널. 발송은 사용자가 직접 한다(에이전트는 초안까지만). */
export const INQUIRY_CHANNELS = ["phone", "visit", "online", "sms"] as const;

export type InquiryChannel = (typeof INQUIRY_CHANNELS)[number];

export const INSTITUTION_TYPE_LABEL: Record<InstitutionType, string> = {
  subway_rail: "지하철·철도",
  bus: "버스",
  taxi: "택시",
  shop: "상가·카페·음식점",
  large_facility: "대형시설",
  other: "기타",
};

export const INQUIRY_CHANNEL_LABEL: Record<InquiryChannel, string> = {
  phone: "전화",
  visit: "방문",
  online: "온라인",
  sms: "문자",
};

export interface InstitutionProfile {
  /** 문의할 상대를 사람 말로 설명한 것. 연락처가 없을 때도 이것만으로 찾아갈 수 있어야 한다. */
  target: string;
  /** 추천 채널(우선순위 순). */
  channels: InquiryChannel[];
  /**
   * 운영시간 안내. 기관마다 다르므로 단정하지 않고 일반적인 경향만 적는다
   * (확정 시간을 적으면 틀린 정보가 된다).
   */
  hours: string;
  /** 문의 전에 알아두면 빨라지는 것. 유형별로 결정적인 식별자가 다르다. */
  prepare: string[];
}

/**
 * 유형별 문의 메타데이터. LLM이 아니라 여기에 두는 이유: 매번 생성하면 같은
 * 유형에 대해 호출마다 다른 안내가 나오고, "버스는 차량번호가 필요하다" 같은
 * 사실이 환각으로 흔들릴 수 있다. 사실은 고정하고 LLM은 문구만 쓴다
 * (lib/core/posterior.ts에서 숫자를 코드가 맡는 것과 같은 분리).
 */
export const INSTITUTION_PROFILES: Record<InstitutionType, InstitutionProfile> = {
  subway_rail: {
    target: "해당 노선 운영기관의 유실물센터 (역 고객안전실)",
    channels: ["phone", "visit", "online"],
    hours: "유실물센터는 보통 평일 낮에만 운영해요. 역 고객안전실은 운행시간 중에는 열려 있어요.",
    prepare: [
      "몇 호선인지와 탄 역·내린 역",
      "탑승한 시간대 (몇 시쯤인지만으로도 괜찮아요)",
      "탔던 칸 번호나 출입문 위치 (기억나면 큰 도움이 돼요)",
      "하차한 역에 먼저 물어보고, 없으면 종착역 유실물센터로 이어서 문의",
    ],
  },
  bus: {
    target: "해당 버스 운수회사 (노선 번호로 회사를 찾을 수 있어요)",
    channels: ["phone", "visit"],
    hours: "운수회사 사무실은 보통 평일 낮에 운영해요. 차고지는 더 늦게까지 열려 있는 경우도 있어요.",
    prepare: [
      "버스 번호와 탄 정류장·내린 정류장",
      "탑승한 시간대 — 이걸로 차량을 특정해요",
      "차량번호를 안다면 가장 빠릅니다 (몰라도 시간대로 찾을 수 있어요)",
      "앉았던 자리 (앞문/뒷문, 창가/통로)",
    ],
  },
  taxi: {
    target: "택시 운송회사 또는 지자체 택시 민원 창구 (개인택시는 호출 앱 고객센터)",
    channels: ["phone", "online"],
    hours: "회사·민원 창구는 평일 낮, 호출 앱 고객센터는 더 긴 시간 운영하는 편이에요.",
    prepare: [
      "차량번호 또는 영수증·카드 결제 내역 (가장 결정적인 단서예요)",
      "호출 앱으로 탔다면 앱의 이용 기록 — 여기서 차량을 바로 확인할 수 있어요",
      "탄 곳과 내린 곳, 탑승 시간대",
    ],
  },
  shop: {
    target: "해당 매장 (지점에 직접)",
    channels: ["phone", "visit"],
    hours: "영업시간 중 언제든 가능하지만, 점심·저녁 바쁜 시간은 피하는 게 좋아요.",
    prepare: [
      "방문한 날짜와 시간대",
      "앉았던 자리나 이용한 좌석 위치",
      "결제 내역 (카드 전표가 있으면 방문 시각이 분명해져요)",
    ],
  },
  large_facility: {
    target: "해당 시설의 분실물 보관 창구 (안내데스크·총무과·경비실)",
    channels: ["phone", "visit"],
    hours: "안내데스크는 운영시간 중, 경비실은 더 긴 시간 상주하는 경우가 많아요.",
    prepare: [
      "방문한 날짜와 시간대",
      "건물 안에서 머문 곳 (층·구역)",
      "시설이 넓으면 구역별로 보관 창구가 다를 수 있어요 — 안내데스크에 먼저 확인",
    ],
  },
  other: {
    target: "해당 장소의 관리 주체 (관리사무소·안내데스크) 또는 관할 경찰서",
    channels: ["phone", "visit"],
    hours: "기관마다 달라요. 전화로 운영시간을 먼저 확인하는 게 빠릅니다.",
    prepare: [
      "방문한 날짜와 시간대",
      "그 장소에서 머문 위치",
      "관리 주체를 모르면 관할 경찰서에 먼저 문의해도 괜찮아요",
    ],
  },
};

/**
 * 장소 종류로부터 기관 유형의 1차 추정값(prior). 최종 분류는 LLM이 사용자
 * 진술("2호선", "272번 버스")까지 읽고 결정하지만, 아무 단서가 없을 때
 * 돌아갈 기본값이 있어야 LLM 호출 실패 시에도 카드를 만들 수 있다.
 *
 * private_place(본인 집·차)는 문의할 상대가 없어 애초에 카드를 만들지 않는다
 * (config/routing.ts의 manualGuideTarget=null과 같은 이유).
 */
const KIND_TO_TYPE: Partial<Record<PlaceKind, InstitutionType>> = {
  subway_station: "subway_rail",
  subway_car: "subway_rail",
  bus: "bus",
  taxi: "taxi",
  cafe: "shop",
  store: "shop",
  restaurant: "shop",
  airport: "large_facility",
  public_facility: "large_facility",
  street: "other",
  other: "other",
};

export function institutionTypeFromKind(kind: PlaceKind): InstitutionType {
  return KIND_TO_TYPE[kind] ?? "other";
}
