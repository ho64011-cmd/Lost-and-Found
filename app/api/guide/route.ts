// POST /api/guide (§9). [8 Guide]: 직접 문의가 필요한 장소별 스크립트/체크리스트 생성.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema, ManualPlanSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import { generateGuideScripts, LLMOutputError } from "@/lib/llm";
import { allowsManualGuide } from "@/config/routing";

const RequestSchema = z.object({
  state: CaseStateSchema,
  places: z.array(ManualPlanSchema),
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
  // 본인 집·본인 차처럼 문의할 상대가 없는 곳은 안내를 만들지 않는다
  // (자기 집에 전화하라는 안내가 나오던 문제). 판단은 config/routing.ts 단일 출처.
  const manualPlaces = parsed.data.places
    .filter((p) => allowsManualGuide(p.place.kind))
    .map((p) => ({
      label: p.place.label,
      guideTarget: p.guideTarget,
    }));

  try {
    const result = await generateGuideScripts(state, manualPlaces);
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
