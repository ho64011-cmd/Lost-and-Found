// POST /api/watch (§9, F8). 검색 조건과 이메일 주소만 저장하고 확인 메일을
// 보낸다. 확인 전에는 알림이 발송되지 않는다 (AC3).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSubscription } from "@/lib/watchStore";
import { signWatchToken } from "@/lib/watchToken";
import { buildConfirmationEmail, sendEmail } from "@/lib/notify";

const QueryJsonSchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  category: z.string().optional(),
  color: z.string().optional(),
  regionCode: z.string().optional(),
});

const RequestSchema = z.object({
  queryJson: QueryJsonSchema,
  email: z.string().email(),
});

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

  try {
    const sub = await createSubscription(parsed.data.email, parsed.data.queryJson);
    const token = signWatchToken(sub.id, "confirm");
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin;
    const confirmUrl = `${baseUrl}/api/watch/${sub.id}/confirm?token=${token}`;

    const email = buildConfirmationEmail(confirmUrl);
    await sendEmail({ to: sub.email, ...email });

    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    return NextResponse.json({ id: sub.id, expiresAt, confirmationSent: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "알림 등록에 실패했어요." },
      { status: 500 },
    );
  }
}
