// DELETE /api/watch/:id?token=... (§9, F8). 수신거부와 동일한 토큰으로 구독을
// 삭제한다.
import { NextResponse, type NextRequest } from "next/server";
import { deleteSubscription } from "@/lib/watchStore";
import { verifyWatchToken } from "@/lib/watchToken";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = req.nextUrl.searchParams.get("token") ?? "";

  if (!verifyWatchToken(id, "unsubscribe", token)) {
    return NextResponse.json({ error: "유효하지 않은 토큰입니다." }, { status: 403 });
  }

  await deleteSubscription(id);
  return new NextResponse(null, { status: 204 });
}
