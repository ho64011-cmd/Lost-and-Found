// F8 AC1: 알림 등록 → 확인 메일 → 확인 → (모의 새 후보 주입) → 알림 메일 수신까지
// 로컬에서 재현한다. RESEND_API_KEY가 없으면 실제 발송 대신 콘솔 미리보기로
// 동작한다(lib/notify.ts). Upstash Redis 환경변수는 실제로 필요하다(구독 저장).
import {
  confirmSubscription,
  createSubscription,
  getSubscription,
  recordNotification,
} from "@/lib/watchStore";
import { signWatchToken, verifyWatchToken } from "@/lib/watchToken";
import { buildConfirmationEmail, buildNewCandidatesEmail, maskEmail, sendEmail } from "@/lib/notify";

const SITE_URL = "http://localhost:3000";
// 실제 받을 수 있는 주소로 테스트하려면: npm run notify:demo -- your@email.com
const TEST_EMAIL = process.argv[2] ?? "demo@example.com";

function checkEnv(): boolean {
  const hasRedis =
    (process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL) &&
    (process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN);
  const hasSecret = Boolean(process.env.WATCH_TOKEN_SECRET);

  if (!hasSecret) {
    console.error("WATCH_TOKEN_SECRET이 .env.local에 없습니다. 아무 임의 문자열이나 넣어주세요.");
  }
  if (!hasRedis) {
    console.error(
      "Upstash Redis 환경변수가 없습니다 (KV_REST_API_URL/TOKEN 또는 UPSTASH_REDIS_REST_URL/TOKEN).",
    );
  }
  return hasSecret && Boolean(hasRedis);
}

async function main() {
  if (!checkEnv()) {
    console.error("\n환경변수를 채운 뒤 다시 실행해 주세요.");
    process.exitCode = 1;
    return;
  }

  console.log("1) 알림 등록 (POST /api/watch 상당)");
  const sub = await createSubscription(TEST_EMAIL, { category: "지갑" });
  console.log(`   id=${sub.id} email=${maskEmail(sub.email)} confirmed=${sub.confirmed}`);

  console.log("\n2) 확인 메일 발송");
  const confirmToken = signWatchToken(sub.id, "confirm");
  const confirmUrl = `${SITE_URL}/api/watch/${sub.id}/confirm?token=${confirmToken}`;
  const confirmSendResult = await sendEmail({ to: sub.email, ...buildConfirmationEmail(confirmUrl) });
  console.log(`   발송 결과: ${JSON.stringify(confirmSendResult)}`);

  console.log("\n3) 사용자가 확인 링크를 클릭했다고 가정");
  console.log(`   토큰 검증 결과: ${verifyWatchToken(sub.id, "confirm", confirmToken)}`);
  await confirmSubscription(sub.id);
  const confirmed = await getSubscription(sub.id);
  console.log(`   confirmed=${confirmed?.confirmed}`);

  console.log("\n4) 모의 새 후보 주입 + 알림 메일 발송");
  const unsubscribeToken = signWatchToken(sub.id, "unsubscribe");
  const unsubscribeUrl = `${SITE_URL}/api/watch/${sub.id}/unsubscribe?token=${unsubscribeToken}`;
  const notifyEmail = buildNewCandidatesEmail(
    [
      {
        name: "검은색 지갑 (데모용 모의 후보)",
        foundDate: "2026-11-23",
        storagePlace: "모의경찰서",
        score: 0.9,
        rationale: "데모 스크립트가 주입한 가상의 후보입니다.",
      },
    ],
    SITE_URL,
    unsubscribeUrl,
  );
  const sendResult = await sendEmail({ to: confirmed!.email, ...notifyEmail });
  console.log(`   발송 결과: ${JSON.stringify(sendResult)}`);
  await recordNotification(sub.id, ["mock-candidate-1"]);

  console.log("\n5) 수신거부 토큰 검증");
  console.log(`   토큰 검증 결과: ${verifyWatchToken(sub.id, "unsubscribe", unsubscribeToken)}`);

  console.log("\n데모 완료.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
