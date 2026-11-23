// F8: 이메일 발송 추상화. Resend API 사용. RESEND_API_KEY/EMAIL_FROM이 없으면
// 실제 발송 대신 콘솔에 미리보기를 출력한다 (AC1 로컬 재현용).
// 로그에는 이메일 주소를 평문으로 남기지 않는다 (F11).

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  ok: boolean;
  mode: "sent" | "preview";
  error?: string;
}

/** user@example.com -> us***@example.com (F11: 로그에 이메일 평문 금지) */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export async function sendEmail(message: EmailMessage): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    console.log(
      `[notify:preview] to=${maskEmail(message.to)} subject="${message.subject}"\n${message.text}`,
    );
    return { ok: true, mode: "preview" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      return { ok: false, mode: "sent", error: `Resend API ${res.status}: ${body}` };
    }
    return { ok: true, mode: "sent" };
  } catch (err) {
    return { ok: false, mode: "sent", error: err instanceof Error ? err.message : String(err) };
  }
}

export function buildConfirmationEmail(confirmUrl: string): Omit<EmailMessage, "to"> {
  const text = `되짚어 찾기 알림 구독을 신청해 주셨어요.\n\n아래 링크를 눌러 구독을 확인해 주세요:\n${confirmUrl}\n\n본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.`;
  return {
    subject: "[되짚어 찾기] 알림 구독 확인",
    text,
    html: `<p>되짚어 찾기 알림 구독을 신청해 주셨어요.</p><p><a href="${confirmUrl}">여기를 눌러 구독을 확인해 주세요</a></p><p>본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.</p>`,
  };
}

export interface CandidateSummary {
  name: string;
  foundDate?: string;
  storagePlace?: string;
  score: number;
  rationale: string;
}

export function buildNewCandidatesEmail(
  candidates: CandidateSummary[],
  serviceUrl: string,
  unsubscribeUrl: string,
): Omit<EmailMessage, "to"> {
  const lines = candidates.map(
    (c) =>
      `- ${c.name} (${Math.round(c.score * 100)}점) / 습득일 ${c.foundDate ?? "?"} / 보관처 ${c.storagePlace ?? "?"}\n  ${c.rationale}`,
  );
  const text = `등록하신 조건과 일치할 수 있는 새 습득물이 올라왔어요.\n\n${lines.join("\n")}\n\n자세히 보기: ${serviceUrl}\n\n알림을 그만 받고 싶으시면: ${unsubscribeUrl}`;
  const htmlList = candidates
    .map(
      (c) =>
        `<li>${c.name} (${Math.round(c.score * 100)}점) — 습득일 ${c.foundDate ?? "?"}, 보관처 ${c.storagePlace ?? "?"}<br/><small>${c.rationale}</small></li>`,
    )
    .join("");
  return {
    subject: `[되짚어 찾기] 새 습득물 ${candidates.length}건을 발견했어요`,
    text,
    html: `<p>등록하신 조건과 일치할 수 있는 새 습득물이 올라왔어요.</p><ul>${htmlList}</ul><p><a href="${serviceUrl}">자세히 보기</a></p><p><small><a href="${unsubscribeUrl}">알림 수신거부</a></small></p>`,
  };
}
