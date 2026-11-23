// GET /api/watch/:id/confirm?token=... (§9, F8 AC3). 서명된 토큰을 검증한 뒤에만
// 구독을 활성화한다.
import { NextResponse, type NextRequest } from "next/server";
import { confirmSubscription, getSubscription } from "@/lib/watchStore";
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

  if (!verifyWatchToken(id, "confirm", token)) {
    return htmlResponse(400, "확인할 수 없어요", "유효하지 않거나 만료된 링크입니다.");
  }

  const sub = await getSubscription(id);
  if (!sub) {
    return htmlResponse(404, "구독을 찾을 수 없어요", "이미 삭제되었거나 만료된 구독입니다.");
  }

  await confirmSubscription(id);
  return htmlResponse(
    200,
    "구독이 확인됐어요",
    "새 습득물이 올라오면 이메일로 알려드릴게요. 14일 뒤 자동으로 삭제됩니다.",
  );
}
