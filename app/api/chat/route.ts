// POST /api/chat (§9). [1 Extract] -> [2 Update] -> [3 Decide] -> [4 Ask] 전체를
// 수행한다. 서버는 CaseState를 저장하지 않는다 - 매 요청에 클라이언트가 보낸
// state를 받아 갱신된 state를 돌려준다 (F11).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CONFIDENCE_LEVELS, PLACE_KINDS } from "@/lib/schema";
import type { CaseState } from "@/lib/types";
import { extractCaseUpdate, generateCandidateQuestions, LLMOutputError } from "@/lib/llm";
import { applyExtraction, summarizeStateForPrompt } from "@/lib/core/state";
import { shouldStopAsking } from "@/lib/core/decide";
import { selectQuestion } from "@/lib/core/question";

const TimeWindowSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  fuzzy: z.boolean(),
});

const PlaceSchema = z.object({
  id: z.string(),
  kind: z.enum(PLACE_KINDS),
  label: z.string(),
  timeWindow: TimeWindowSchema.optional(),
  weight: z.number(),
  confidence: z.enum(CONFIDENCE_LEVELS),
});

const CaseStateSchema = z.object({
  places: z.array(PlaceSchema),
  route: z.array(z.string()),
  item: z.object({
    category: z.string().optional(),
    color: z.string().optional(),
    brand: z.string().optional(),
    features: z.array(z.string()).optional(),
    confidenceNote: z.string().optional(),
  }),
  lostDate: TimeWindowSchema.optional(),
  region: z.string().optional(),
  asked: z.array(
    z.object({ id: z.string(), text: z.string(), reason: z.string(), answer: z.string().optional() }),
  ),
  turn: z.number(),
  status: z.enum(["collecting", "planning", "done"]),
});

const RequestSchema = z.object({
  state: CaseStateSchema,
  message: z.string().min(1),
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
  const { message } = parsed.data;

  try {
    const extraction = await extractCaseUpdate(summarizeStateForPrompt(state), message);
    const updatedState = applyExtraction(state, extraction);

    const stop = shouldStopAsking(updatedState, extraction.userWantsSearchNow);
    if (stop) {
      return NextResponse.json({
        state: { ...updatedState, status: "planning" },
        reply: "말씀해주신 내용을 바탕으로 탐색 계획을 준비할게요.",
        done: true,
      });
    }

    const candidateQuestions = await generateCandidateQuestions(updatedState);
    const selection = selectQuestion(updatedState, candidateQuestions.questions);

    if (!selection) {
      return NextResponse.json({
        state: { ...updatedState, status: "planning" },
        reply: "더 구분해볼 질문이 없네요. 지금까지의 내용으로 탐색 계획을 준비할게요.",
        done: true,
      });
    }

    const nextState: CaseState = {
      ...updatedState,
      asked: [
        ...updatedState.asked,
        {
          id: `q${updatedState.turn}`,
          text: selection.question.text,
          reason: selection.question.reason,
        },
      ],
    };

    return NextResponse.json({
      state: nextState,
      reply: selection.question.text,
      question: { text: selection.question.text, reason: selection.question.reason },
      done: false,
    });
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
