// POST /api/plan (§9). [5 Plan]: 라우팅 규칙표로 장소별 채널을 결정한다.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import { planRouting } from "@/lib/core/routing";

const RequestSchema = z.object({ state: CaseStateSchema });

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

  const plan = planRouting(parsed.data.state as CaseState);
  return NextResponse.json({ plan });
}
