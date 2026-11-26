// GET /api/cron/rescan (§9, F8). 확인된 구독마다 같은 조건으로 재조회하고, 새
// 후보가 있으면 이메일로 알린다. 비용 통제를 위해 LLM 속성 채점은 하지 않고
// (구독은 CaseState 전체가 아니라 검색 조건만 저장하므로) API 응답 필드만으로
// 새 후보 여부를 판단한다.
import { NextResponse, type NextRequest } from "next/server";
import {
  canSendMore,
  getSubscription,
  listConfirmedSubscriptionIds,
  recordNotification,
} from "@/lib/watchStore";
import { policeSource } from "@/lib/sources/police";
import { portalSource } from "@/lib/sources/portal";
import { buildNewCandidatesEmail, describeSendFailure, maskEmail, sendEmail } from "@/lib/notify";
import { signWatchToken } from "@/lib/watchToken";

// 스케줄러가 부르는 라우트는 캐시되면 안 된다. 캐시된 응답이 돌아가면 함수가
// 실행되지 않고 로그에도 남지 않아, 알림이 조용히 멈춘다(Vercel 크론 문서의
// 알려진 함정).
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "인증되지 않은 요청입니다." }, { status: 401 });
  }

  const ids = await listConfirmedSubscriptionIds();
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const id of ids) {
    const sub = await getSubscription(id);
    if (!sub || !sub.confirmed) continue;
    if (!canSendMore(sub)) {
      skipped++;
      continue;
    }

    const [policeResult, portalResult] = await Promise.allSettled([
      policeSource.search(sub.query),
      portalSource.search(sub.query),
    ]);
    const records = [
      ...(policeResult.status === "fulfilled" ? policeResult.value.records : []),
      ...(portalResult.status === "fulfilled" ? portalResult.value.records : []),
    ];
    const newRecords = records.filter((r) => !sub.notifiedRecordIds.includes(r.sourceId));
    if (newRecords.length === 0) {
      skipped++;
      continue;
    }

    const unsubscribeUrl = `${baseUrl}/api/watch/${id}/unsubscribe?token=${signWatchToken(id, "unsubscribe")}`;
    const email = buildNewCandidatesEmail(
      newRecords.map((r) => ({
        name: r.name,
        foundDate: r.foundDate,
        storagePlace: r.storagePlace,
        score: 1,
        rationale: r.description ?? "",
      })),
      baseUrl,
      unsubscribeUrl,
    );
    const result = await sendEmail({ to: sub.email, ...email });
    if (result.ok) {
      await recordNotification(id, newRecords.map((r) => r.sourceId));
      sent++;
    } else {
      // 실패 건수만 세면 왜 안 갔는지 알 수 없다. 스케줄러는 사람이 보고 있지
      // 않으므로 원인을 로그에 남긴다(주소는 마스킹, F11).
      console.error(
        `[cron/rescan] 알림 발송 실패 to=${maskEmail(sub.email)}: ${describeSendFailure(result.status)} (${result.error})`,
      );
      failed++;
    }
  }

  return NextResponse.json({ checked: ids.length, sent, failed, skipped });
}
