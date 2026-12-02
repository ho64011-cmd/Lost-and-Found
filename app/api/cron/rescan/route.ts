// GET /api/cron/rescan (§9, F8). 확인된 구독마다 같은 조건으로 재조회하고, 새
// 후보가 있으면 이메일로 알린다. 비용 통제를 위해 LLM 속성 채점은 하지 않고
// (구독은 CaseState 전체가 아니라 검색 조건만 저장하므로) API 응답 필드만으로
// 새 후보 여부를 판단한다.
import { NextResponse, type NextRequest } from "next/server";
import {
  canSendMore,
  dueFollowUps,
  getSubscription,
  listConfirmedSubscriptionIds,
  markFollowUpsSent,
  recordNotification,
} from "@/lib/watchStore";
import { policeSource } from "@/lib/sources/police";
import { portalSource } from "@/lib/sources/portal";
import {
  buildFollowUpEmail,
  buildNewCandidatesEmail,
  describeSendFailure,
  maskEmail,
  sendEmail,
} from "@/lib/notify";
import { INSTITUTION_TYPE_LABEL, type InstitutionType } from "@/config/institutions";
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

  // F9 재문의 안내. 별도 크론을 쓰지 않고 여기에 붙인다 - Vercel Hobby 플랜은
  // 크론을 하루 1개만 허용해서, 두 번째 스케줄을 등록하면 거부된다. 덕분에
  // 발송 시각이 재탐색과 같은 하루 1회로 고정되는데, 재문의는 "며칠 뒤"
  // 단위라 하루 안의 시각 차이는 문제가 되지 않는다.
  const followUp = await processFollowUps(ids, baseUrl);

  return NextResponse.json({
    checked: ids.length,
    sent,
    failed,
    skipped,
    followUp,
  });
}

/**
 * 예정일이 된 재문의 안내를 보낸다.
 *
 * 한 구독의 여러 예약을 한 통에 묶는다. 장소마다 따로 보내면 하루 3통 제한에
 * 금방 걸리고, 사용자에게도 메일 폭탄이 된다.
 */
async function processFollowUps(
  ids: string[],
  baseUrl: string,
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;

  for (const id of ids) {
    const sub = await getSubscription(id);
    if (!sub || !sub.confirmed) continue;
    if (!canSendMore(sub)) continue;

    const due = dueFollowUps(sub);
    if (due.length === 0) continue;

    const unsubscribeUrl = `${baseUrl}/api/watch/${id}/unsubscribe?token=${signWatchToken(id, "unsubscribe")}`;
    const email = buildFollowUpEmail(
      due.map((f) => ({
        placeLabel: f.placeLabel,
        institutionLabel:
          INSTITUTION_TYPE_LABEL[f.institutionType as InstitutionType] ?? f.institutionType,
      })),
      baseUrl,
      unsubscribeUrl,
    );
    const result = await sendEmail({ to: sub.email, ...email });
    if (result.ok) {
      await markFollowUpsSent(
        id,
        due.map((f) => f.placeLabel),
      );
      sent++;
    } else {
      console.error(
        `[cron/rescan] 재문의 안내 발송 실패 to=${maskEmail(sub.email)}: ${describeSendFailure(result.status)} (${result.error})`,
      );
      failed++;
    }
  }

  return { sent, failed };
}
