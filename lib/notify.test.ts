import { describe, expect, it, vi } from "vitest";
import {
  buildConfirmationEmail,
  buildNewCandidatesEmail,
  describeSendFailure,
  maskEmail,
  sendEmail,
} from "@/lib/notify";

describe("describeSendFailure", () => {
  it("401은 API 키 문제로 안내한다", () => {
    expect(describeSendFailure(401)).toContain("RESEND_API_KEY");
  });

  it("403은 도메인 인증 문제로 안내한다 (발신 주소/수신자 제한 둘 다 해당)", () => {
    const msg = describeSendFailure(403);
    expect(msg).toContain("도메인 인증");
    // 실제로 둘 다 403으로 오므로 두 원인이 모두 드러나야 한다.
    expect(msg).toContain("onboarding@resend.dev");
    expect(msg).toContain("본인");
  });

  it("알 수 없는 코드는 상태값을 그대로 보여준다", () => {
    expect(describeSendFailure(500)).toContain("500");
  });

  it("상태값이 없으면 연결 실패로 안내한다", () => {
    expect(describeSendFailure(undefined)).toContain("연결");
  });
});

describe("maskEmail", () => {
  it("로컬 파트 앞 2글자만 보여주고 나머지는 마스킹한다", () => {
    expect(maskEmail("user@example.com")).toBe("us***@example.com");
  });

  it("형식이 이상해도 던지지 않는다", () => {
    expect(maskEmail("invalid")).toBe("***");
  });
});

describe("buildConfirmationEmail", () => {
  it("확인 링크를 본문에 포함한다", () => {
    const email = buildConfirmationEmail("https://example.com/confirm?token=abc");
    expect(email.text).toContain("https://example.com/confirm?token=abc");
    expect(email.html).toContain("https://example.com/confirm?token=abc");
  });
});

describe("buildNewCandidatesEmail", () => {
  it("후보 요약과 수신거부 링크를 포함하고 대화 내용은 포함하지 않는다", () => {
    const email = buildNewCandidatesEmail(
      [{ name: "지갑", foundDate: "2026-11-20", storagePlace: "신당지구대", score: 0.8, rationale: "색상 일치" }],
      "https://example.com",
      "https://example.com/unsubscribe?token=xyz",
    );
    expect(email.text).toContain("지갑");
    expect(email.text).toContain("https://example.com/unsubscribe?token=xyz");
    expect(email.text).not.toMatch(/카페|지하철|대화/);
  });
});

describe("sendEmail (preview mode)", () => {
  it("RESEND_API_KEY가 없으면 콘솔에 출력하고 preview 모드를 반환한다", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const result = await sendEmail({
      to: "user@example.com",
      subject: "제목",
      html: "<p>본문</p>",
      text: "본문",
    });
    expect(result).toEqual({ ok: true, mode: "preview" });
    expect(logSpy).toHaveBeenCalled();
    const loggedText = logSpy.mock.calls[0]?.[0] as string;
    expect(loggedText).not.toContain("user@example.com");
    logSpy.mockRestore();
  });
});
