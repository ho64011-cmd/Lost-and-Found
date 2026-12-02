// F8: 이메일 발송 추상화. Resend API 사용. RESEND_API_KEY/EMAIL_FROM이 없으면
// 실제 발송 대신 콘솔에 미리보기를 출력한다 (AC1 로컬 재현용).
// 로그에는 이메일 주소를 평문으로 남기지 않는다 (F11).
import { BRAND_NAME, BRAND_SUBJECT_PREFIX } from "@/config/brand";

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
  /** 메일 서비스가 돌려준 HTTP 상태. 원인 구분용 (401 키 / 403 발신도메인 등). */
  status?: number;
}

/**
 * 메일 서비스 응답 코드를 운영자가 바로 조치할 수 있는 한 줄로 바꾼다.
 * 설정 실수가 대부분이라, 그냥 "실패"라고만 하면 어디를 고쳐야 할지 알 수 없다
 * (실제로 배포본에서 메일이 안 나가는 원인을 찾는 데 한참 걸렸다).
 */
export function describeSendFailure(status: number | undefined): string {
  if (status === 401) return "메일 서비스 API 키가 올바르지 않습니다 (RESEND_API_KEY 확인).";
  if (status === 403) {
    // 403은 두 경우에 모두 나온다: ① EMAIL_FROM의 도메인이 미인증, ②
    // 도메인 인증 전이라 계정 소유자 외의 주소로는 보낼 수 없음. 둘 다
    // 해결책은 도메인 인증이라 한 문장으로 안내한다.
    return "도메인 인증이 필요합니다. 인증 전에는 발신 주소가 onboarding@resend.dev여야 하고, 받는 사람도 메일 서비스 계정 소유자 본인만 가능합니다.";
  }
  if (status === 422) return "받는 주소를 메일 서비스가 거절했습니다.";
  if (status === 429) return "메일 발송 한도를 넘었습니다. 잠시 후 다시 시도해 주세요.";
  return status ? `메일 서비스 오류 (HTTP ${status}).` : "메일 서비스에 연결하지 못했습니다.";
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
      return {
        ok: false,
        mode: "sent",
        status: res.status,
        error: `Resend API ${res.status}: ${body}`,
      };
    }
    return { ok: true, mode: "sent" };
  } catch (err) {
    return { ok: false, mode: "sent", error: err instanceof Error ? err.message : String(err) };
  }
}

export function buildConfirmationEmail(confirmUrl: string): Omit<EmailMessage, "to"> {
  const text = `${BRAND_NAME} 알림 구독을 신청해 주셨어요.\n\n아래 링크를 눌러 구독을 확인해 주세요:\n${confirmUrl}\n\n본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.`;
  return {
    subject: `${BRAND_SUBJECT_PREFIX} 알림 구독 확인`,
    text,
    html: `<p>${BRAND_NAME} 알림 구독을 신청해 주셨어요.</p><p><a href="${confirmUrl}">여기를 눌러 구독을 확인해 주세요</a></p><p>본인이 신청하지 않았다면 이 메일을 무시하셔도 됩니다.</p>`,
  };
}

export interface FollowUpSummary {
  placeLabel: string;
  /** "지하철·철도" 같은 사람이 읽는 라벨. */
  institutionLabel: string;
}

/**
 * F9 재문의 안내 메일. "며칠 전 문의한 곳에 다시 물어볼 때가 됐다"고 알린다.
 *
 * 재문의 문구 본문은 담지 않는다. 그 문구는 사용자 진술에서 파생된 내용이라
 * 서버에 저장하지 않기로 했고(F11), 메일에는 어느 기관 차례인지와 서비스
 * 링크만 있으면 충분하다 - 문구는 화면의 문의 카드가 보여준다.
 */
export function buildFollowUpEmail(
  items: FollowUpSummary[],
  serviceUrl: string,
  unsubscribeUrl: string,
): Omit<EmailMessage, "to"> {
  const lines = items.map((i) => `- ${i.placeLabel} (${i.institutionLabel})`);
  const text = `며칠 전 문의하신 곳에 다시 한번 확인해 보실 때가 됐어요.\n\n${lines.join("\n")}\n\n습득물은 접수와 등록 사이에 며칠 걸리는 경우가 많아, 처음 문의 때 없다고 했어도 지금은 들어와 있을 수 있어요.\n\n재문의용 문구는 아래에서 확인하실 수 있어요: ${serviceUrl}\n\n알림을 그만 받고 싶으시면: ${unsubscribeUrl}`;
  const htmlList = items
    .map((i) => `<li>${i.placeLabel} <small>(${i.institutionLabel})</small></li>`)
    .join("");
  return {
    subject: `${BRAND_SUBJECT_PREFIX} 다시 문의해 보실 때가 됐어요 (${items.length}곳)`,
    text,
    html: `<p>며칠 전 문의하신 곳에 다시 한번 확인해 보실 때가 됐어요.</p><ul>${htmlList}</ul><p>습득물은 접수와 등록 사이에 며칠 걸리는 경우가 많아, 처음 문의 때 없다고 했어도 지금은 들어와 있을 수 있어요.</p><p><a href="${serviceUrl}">재문의용 문구 확인하기</a></p><p><small><a href="${unsubscribeUrl}">알림 수신거부</a></small></p>`,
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
    subject: `${BRAND_SUBJECT_PREFIX} 새 습득물 ${candidates.length}건을 발견했어요`,
    text,
    html: `<p>등록하신 조건과 일치할 수 있는 새 습득물이 올라왔어요.</p><ul>${htmlList}</ul><p><a href="${serviceUrl}">자세히 보기</a></p><p><small><a href="${unsubscribeUrl}">알림 수신거부</a></small></p>`,
  };
}
