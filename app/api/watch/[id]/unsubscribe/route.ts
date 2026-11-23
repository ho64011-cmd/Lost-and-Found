// GET /api/watch/:id/unsubscribe?token=... (§9, F8 AC2). 열면 구독이 즉시
// 삭제된다.
import { NextResponse, type NextRequest } from "next/server";
import { deleteSubscription, getSubscription } from "@/lib/watchStore";
import { verifyWatchToken } from "@/lib/watchToken";
import { watchHtmlPage } from "@/lib/watchPages";

function htmlResponse(status: number, title: string, message: string): NextResponse {
  return new NextResponse(watchHtmlPage(title, message), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = req.nextUrl.searchParams.get("token") ?? "";

  if (!verifyWatchToken(id, "unsubscribe", token)) {
    return htmlResponse(400, "처리할 수 없어요", "유효하지 않거나 만료된 링크입니다.");
  }

  const sub = await getSubscription(id);
  if (!sub) {
    return htmlResponse(200, "이미 처리됐어요", "구독이 이미 삭제되었거나 만료되었습니다.");
  }

  await deleteSubscription(id);
  return htmlResponse(200, "수신거부 완료", "알림을 더 이상 보내지 않을게요.");
}
