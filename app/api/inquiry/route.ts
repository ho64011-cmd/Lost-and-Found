// POST /api/inquiry (F9). 자동 조회로 못 찾는 장소마다 "기관별 문의 카드"를
// 만든다. /api/guide를 대체한다.
//
// 역할 분리: LLM은 기관 유형 분류와 문구만 쓰고(prompts/inquiry.md), 연락처·
// 운영시간·준비물 같은 사실은 코드가 붙인다. 전자는 사용자 진술을 읽어야 하고
// 후자는 호출마다 흔들리면 안 되는 정보다(전화번호를 지어내면 사용자가 엉뚱한
// 곳에 전화를 걸게 된다).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema } from "@/lib/apiSchemas";
import type { CaseState, Place } from "@/lib/types";
import { generateInquiryCards, LLMOutputError, type InquiryPlaceInput } from "@/lib/llm";
import {
  INSTITUTION_PROFILES,
  INSTITUTION_TYPE_LABEL,
  institutionTypeFromKind,
  type InstitutionType,
} from "@/config/institutions";
import { ROUTING_THRESHOLD, allowsManualGuide } from "@/config/routing";
import { CONTACT_FALLBACK_NOTE, findContact, hasDisplayableContact } from "@/lib/contacts";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

// 카드 생성은 LLM 호출이라 비용이 나간다. 한 번의 분실 대화에서 한두 번
// 호출되는 것이 정상이므로, 10분에 20회면 정상 사용자를 막지 않는다.
const INQUIRY_PER_IP = { limit: 20, windowSeconds: 10 * 60 };

/**
 * 한 번에 만들 카드 수 상한. 장소가 많으면 LLM 출력이 길어져 잘릴 위험이 있고,
 * 사용자도 확률 낮은 곳까지 다 전화하지는 않는다. 확률 높은 순으로 자른다.
 */
const MAX_CARDS = 6;

const RequestSchema = z.object({ state: CaseStateSchema });

/**
 * 카드를 만들 장소를 고른다.
 *
 * plan.manual이 아니라 state.places 전체에서 고르는 것이 중요하다. planRouting은
 * 지하철·버스를 "자동 조회가 주 경로"(autoIsPrimary)로 분류해 manual에 넣지
 * 않는데, 그렇다고 그곳에 문의할 필요가 없는 것은 아니다. 오히려 습득물은 역
 * 고객센터·운수회사에 며칠 보관됐다가 경찰로 넘어가는 경우가 많아, 경찰청
 * 조회에서 안 나올 때 가장 먼저 전화해야 하는 곳이다(ResultsScreen의
 * NoResultsGuide도 같은 안내를 한다). 경찰청 조회는 그곳에 문의하는 일의
 * 대체물이 아니다.
 *
 * 제외 대상은 본인 집·본인 차뿐이다 - 분실물을 보관해 주는 제3자가 없다.
 */
function pickInquiryTargets(places: Place[]): Place[] {
  return [...places]
    .filter((p) => p.weight >= ROUTING_THRESHOLD && allowsManualGuide(p.kind))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_CARDS);
}

/** 화면에 그대로 쓰이는 카드. LLM 출력 + 검증된 사실을 합친 결과다. */
export interface InquiryCardResponse {
  placeId: string;
  placeLabel: string;
  institutionType: InstitutionType;
  institutionLabel: string;
  /** 문의 대상 설명. 연락처가 없어도 이것만으로 찾아갈 수 있어야 한다. */
  target: string;
  channels: string[];
  hours: string;
  prepare: string[];
  prepareNote: string;
  needsConfirmation: boolean;
  confirmQuestion: string;
  phoneScript: string;
  messageSubject: string;
  messageBody: string;
  followUpMessage: string;
  /** 출처가 검증된 연락처가 있을 때만 채워진다. 없으면 contactNote를 쓴다. */
  contact?: {
    name: string;
    phone?: string;
    altPhone?: string;
    url?: string;
    source: string;
    verifiedAt: string;
    /** 그 기관만의 문의 요령 (예: ARS 단계). */
    tip?: string;
  };
  /** 연락처가 없을 때 보여줄 대체 안내. */
  contactNote?: string;
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 본문이 올바른 JSON이 아닙니다." }, { status: 400 });
  }

  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  const limited = await checkRateLimit(
    `inquiry:ip:${clientIp(req)}`,
    INQUIRY_PER_IP.limit,
    INQUIRY_PER_IP.windowSeconds,
  );
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "요청이 너무 많아요.", detail: describeRetryAfter(limited.resetSeconds) },
      { status: 429 },
    );
  }

  const state = parsed.data.state as CaseState;

  const targets = pickInquiryTargets(state.places);
  if (targets.length === 0) {
    return NextResponse.json({ cards: [] });
  }

  const llmInput: InquiryPlaceInput[] = targets.map((p) => ({
    label: p.label,
    kind: p.kind,
    typeHint: institutionTypeFromKind(p.kind),
  }));

  try {
    const generated = await generateInquiryCards(state, llmInput);

    const cards: InquiryCardResponse[] = targets.map((target, index) => {
      const label = target.label;
      // LLM이 라벨을 그대로 쓰도록 지시했지만, 어긋나도 순서로 맞출 수 있게
      // 라벨 일치를 먼저 시도하고 없으면 인덱스로 돌아간다.
      const card =
        generated.cards.find((c) => c.placeLabel === label) ?? generated.cards[index];

      const type: InstitutionType = card?.institutionType ?? institutionTypeFromKind(target.kind);
      const profile = INSTITUTION_PROFILES[type];
      // 맥락에 다른 장소 라벨과 지역을 함께 넣는다. 라벨만 보면 "6호선 신당역"은
      // "6호선" 토큰에 걸리지만, 택시·버스처럼 지역으로만 기관이 갈리는 경우
      // ("서울" -> 다산콜) region이 없으면 매칭이 안 된다.
      const contact = findContact(
        type,
        label,
        [...state.places.map((p) => p.label), state.region ?? ""].join(" "),
      );

      return {
        placeId: target.id,
        placeLabel: label,
        institutionType: type,
        institutionLabel: INSTITUTION_TYPE_LABEL[type],
        target: profile.target,
        channels: profile.channels,
        hours: contact?.hours ?? profile.hours,
        prepare: profile.prepare,
        prepareNote: card?.prepareNote ?? "",
        needsConfirmation: card?.needsConfirmation ?? false,
        confirmQuestion: card?.confirmQuestion ?? "",
        phoneScript: card?.phoneScript ?? "",
        messageSubject: card?.messageSubject ?? "",
        messageBody: card?.messageBody ?? "",
        followUpMessage: card?.followUpMessage ?? "",
        ...(hasDisplayableContact(contact) && contact
          ? {
              contact: {
                name: contact.name,
                phone: contact.phone,
                altPhone: contact.altPhone,
                url: contact.url,
                source: contact.source,
                verifiedAt: contact.verifiedAt,
                tip: contact.tip,
              },
            }
          : { contactNote: CONTACT_FALLBACK_NOTE }),
      };
    });

    return NextResponse.json({ cards });
  } catch (err) {
    if (err instanceof LLMOutputError) {
      return NextResponse.json(
        { error: "문의 안내를 만들지 못했어요. 다시 시도해 주세요." },
        { status: 502 },
      );
    }
    return NextResponse.json({ error: "알 수 없는 오류가 발생했어요." }, { status: 500 });
  }
}
