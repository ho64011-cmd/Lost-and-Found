// POST /api/watch/[id]/followup (F9). 재문의 안내를 N일 뒤로 예약한다.
// DELETE로 취소한다.
//
// 기존 알림 구독에 묶는다 - 이메일 옵트인(확인 메일)과 14일 TTL을 그대로
// 공유하므로, 문의 상태 정보가 보관기간을 넘기지 않는다. 확인되지 않은
// 구독에는 예약을 받지 않는다(옵트인 없이 메일을 보내지 않는다).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  DEFAULT_FOLLOW_UP_DAYS,
  cancelFollowUp,
  getSubscription,
  scheduleFollowUp,
} from "@/lib/watchStore";
import { INSTITUTION_TYPES } from "@/config/institutions";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

const FOLLOWUP_PER_IP = { limit: 30, windowSeconds: 10 * 60 };

const RequestSchema = z.object({
  placeLabel: z.string().min(1).max(100),
  institutionType: z.enum(INSTITUTION_TYPES),
  // 요구사항 기본값 2일. 너무 멀면 습득물 보관기간을 놓칠 수 있어 상한을 둔다.
  days: z.number().int().min(1).max(14).default(DEFAULT_FOLLOW_UP_DAYS),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  const limited = await checkRateLimit(
    `followup:ip:${clientIp(req)}`,
    FOLLOWUP_PER_IP.limit,
    FOLLOWUP_PER_IP.windowSeconds,
  );
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "요청이 너무 많아요.", detail: describeRetryAfter(limited.resetSeconds) },
      { status: 429 },
    );
  }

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

  try {
    const sub = await getSubscription(id);
    if (!sub) {
      return NextResponse.json({ error: "알림 등록을 찾을 수 없어요." }, { status: 404 });
    }
    // 확인 전에는 알림을 보내지 않는다는 기존 정책과 같다(AC3).
    if (!sub.confirmed) {
      return NextResponse.json(
        {
          error: "먼저 메일함에서 알림 구독을 확인해 주세요.",
          detail: "확인 링크를 누르면 재문의 안내도 함께 받을 수 있어요.",
        },
        { status: 409 },
      );
    }

    const reminder = await scheduleFollowUp(
      id,
      parsed.data.placeLabel,
      parsed.data.institutionType,
      parsed.data.days,
    );
    if (!reminder) {
      return NextResponse.json(
        { error: "예약할 수 있는 재문의 안내 수를 넘었어요." },
        { status: 409 },
      );
    }

    return NextResponse.json({ dueAt: reminder.dueAt, days: parsed.data.days });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "재문의 안내 예약에 실패했어요." },
      { status: 500 },
    );
  }
}

const DeleteSchema = z.object({ placeLabel: z.string().min(1).max(100) });

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 본문이 올바른 JSON이 아닙니다." }, { status: 400 });
  }

  const parsed = DeleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  try {
    await cancelFollowUp(id, parsed.data.placeLabel);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "재문의 안내 취소에 실패했어요." }, { status: 500 });
  }
}
