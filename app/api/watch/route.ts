// POST /api/watch (§9, F8). 검색 조건과 이메일 주소만 저장하고 확인 메일을
// 보낸다. 확인 전에는 알림이 발송되지 않는다 (AC3).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSubscription } from "@/lib/watchStore";
import { signWatchToken } from "@/lib/watchToken";
import { buildConfirmationEmail, describeSendFailure, maskEmail, sendEmail } from "@/lib/notify";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

// 한 IP가 짧은 시간에 여러 주소로 확인 메일을 뿌리는 것을 막는다.
const WATCH_PER_IP = { limit: 5, windowSeconds: 10 * 60 };
// 같은 주소를 표적으로 여러 IP에서 반복 등록하는 것(메일 폭탄)을 막는다.
// 확인 메일이 스팸함으로 갔을 때 사용자가 몇 번 다시 시도하는 건 정상이라,
// 너무 조이면 정상 사용자가 하루 묶인다.
const WATCH_PER_EMAIL = { limit: 5, windowSeconds: 24 * 60 * 60 };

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

  // 메일을 실제로 보내기 전에 막아야 의미가 있다. 주소는 소문자로 정규화해
  // 대소문자만 바꿔 우회하는 것을 막는다.
  const targetEmail = parsed.data.email.trim().toLowerCase();
  const [byIp, byEmail] = await Promise.all([
    checkRateLimit(`watch:ip:${clientIp(req)}`, WATCH_PER_IP.limit, WATCH_PER_IP.windowSeconds),
    checkRateLimit(`watch:email:${targetEmail}`, WATCH_PER_EMAIL.limit, WATCH_PER_EMAIL.windowSeconds),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    const blocked = byIp.allowed ? byEmail : byIp;
    return NextResponse.json(
      {
        error: "알림 등록 요청이 너무 많아요.",
        detail: describeRetryAfter(blocked.resetSeconds),
      },
      { status: 429 },
    );
  }

  try {
    const sub = await createSubscription(targetEmail, parsed.data.queryJson);
    const token = signWatchToken(sub.id, "confirm");
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin;
    const confirmUrl = `${baseUrl}/api/watch/${sub.id}/confirm?token=${token}`;

    const email = buildConfirmationEmail(confirmUrl);
    const sent = await sendEmail({ to: sub.email, ...email });

    // 발송 결과를 그대로 전달한다. 예전에는 결과를 버려서, 메일 서비스가
    // 거절했거나(API 오류) 환경변수가 없어 콘솔 프리뷰로만 찍힌 경우에도
    // UI가 "확인 메일을 보냈어요"라고 표시했다 - 사용자는 오지 않는 메일을
    // 계속 기다리게 된다.
    if (!sent.ok) {
      // 로그에 이메일 주소를 평문으로 남기지 않는다 (F11).
      console.error(`[watch] 확인 메일 발송 실패 to=${maskEmail(sub.email)}: ${sent.error}`);
      return NextResponse.json(
        {
          error: "확인 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
          // 원인 한 줄. 배포 로그를 못 보는 상황에서도 어디를 고쳐야 할지
          // 바로 알 수 있도록 응답에 담는다(비밀값은 포함하지 않는다).
          detail: describeSendFailure(sent.status),
        },
        { status: 502 },
      );
    }

    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    return NextResponse.json({
      id: sub.id,
      expiresAt,
      // preview 모드 = RESEND_API_KEY/EMAIL_FROM 미설정. 실제로는 아무 메일도
      // 나가지 않았으므로 보냈다고 하지 않는다.
      confirmationSent: sent.mode === "sent",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "알림 등록에 실패했어요." },
      { status: 500 },
    );
  }
}
