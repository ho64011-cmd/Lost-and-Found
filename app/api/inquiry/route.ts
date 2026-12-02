// POST /api/inquiry (F9). 자동 조회로 못 찾는 장소마다 "기관별 문의 카드"를
// 만든다. /api/guide를 대체한다.
//
// 역할 분리: LLM은 기관 유형 분류와 문구만 쓰고(prompts/inquiry.md), 연락처·
// 운영시간·준비물 같은 사실은 코드가 붙인다. 전자는 사용자 진술을 읽어야 하고
// 후자는 호출마다 흔들리면 안 되는 정보다(전화번호를 지어내면 사용자가 엉뚱한
// 곳에 전화를 걸게 된다).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema, ManualPlanSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import { generateInquiryCards, LLMOutputError, type InquiryPlaceInput } from "@/lib/llm";
import {
  INSTITUTION_PROFILES,
  INSTITUTION_TYPE_LABEL,
  institutionTypeFromKind,
  type InstitutionType,
} from "@/config/institutions";
import { allowsManualGuide } from "@/config/routing";
import { CONTACT_FALLBACK_NOTE, findContact, hasDisplayableContact } from "@/lib/contacts";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

// 카드 생성은 LLM 호출이라 비용이 나간다. 한 번의 분실 대화에서 한두 번
// 호출되는 것이 정상이므로, 10분에 20회면 정상 사용자를 막지 않는다.
const INQUIRY_PER_IP = { limit: 20, windowSeconds: 10 * 60 };

const RequestSchema = z.object({
  state: CaseStateSchema,
  places: z.array(ManualPlanSchema),
});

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
    url?: string;
    source: string;
    verifiedAt: string;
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

  // 본인 집·본인 차는 문의할 상대가 없어 카드를 만들지 않는다
  // (config/routing.ts의 manualGuideTarget=null과 같은 판단).
  const targets = parsed.data.places.filter((p) => allowsManualGuide(p.place.kind));
  if (targets.length === 0) {
    return NextResponse.json({ cards: [] });
  }

  const llmInput: InquiryPlaceInput[] = targets.map((p) => ({
    label: p.place.label,
    kind: p.place.kind,
    typeHint: institutionTypeFromKind(p.place.kind),
  }));

  try {
    const generated = await generateInquiryCards(state, llmInput);

    const cards: InquiryCardResponse[] = targets.map((target) => {
      const label = target.place.label;
      // LLM이 라벨을 그대로 쓰도록 지시했지만, 어긋나도 순서로 맞출 수 있게
      // 라벨 일치를 먼저 시도하고 없으면 인덱스로 돌아간다.
      const card =
        generated.cards.find((c) => c.placeLabel === label) ??
        generated.cards[targets.indexOf(target)];

      const type: InstitutionType = card?.institutionType ?? institutionTypeFromKind(target.place.kind);
      const profile = INSTITUTION_PROFILES[type];
      // 사용자 진술 맥락(경로에 등장한 라벨들)까지 넣어 "2호선" 같은 토큰을 잡는다.
      const contact = findContact(type, label, state.places.map((p) => p.label).join(" "));

      return {
        placeId: target.place.id,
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
                url: contact.url,
                source: contact.source,
                verifiedAt: contact.verifiedAt,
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
