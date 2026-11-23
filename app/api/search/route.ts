// POST /api/search (§9). [6 Search] + [7 Rank]: 채널별 병렬 조회 후 랭킹.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema, SearchPlanSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import type { ChannelPlan } from "@/lib/core/routing";
import { executeSearch } from "@/lib/core/search";
import { LLMOutputError } from "@/lib/llm";

const RequestSchema = z.object({
  state: CaseStateSchema,
  plan: SearchPlanSchema,
});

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

  const state = parsed.data.state as CaseState;
  const auto = parsed.data.plan.auto as ChannelPlan[];

  try {
    const result = await executeSearch(state, auto);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof LLMOutputError) {
      return NextResponse.json(
        { error: "AI 응답을 처리하지 못했어요. 다시 시도해 주세요." },
        { status: 502 },
      );
    }
    return NextResponse.json({ error: "알 수 없는 오류가 발생했어요." }, { status: 500 });
  }
}
