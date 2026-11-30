// POST /api/chat (§9). [1 Extract] -> [2 Update] -> [3 Decide] -> [4 Ask] 전체를
// 수행한다. 서버는 CaseState를 저장하지 않는다 - 매 요청에 클라이언트가 보낸
// state를 받아 갱신된 state를 돌려준다 (F11).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import {
  extractCaseUpdate,
  generateCandidateQuestions,
  generateRouteQuestion,
  LLMOutputError,
} from "@/lib/llm";
import { applyExtraction, summarizeStateForPrompt } from "@/lib/core/state";
import { shouldStopAsking } from "@/lib/core/decide";
import { selectQuestion } from "@/lib/core/question";
import {
  CLARIFY_ITEM_QUESTION,
  needsRouteQuestion,
  nextFixedQuestion,
  ROUTE_FOLLOWUP_FALLBACK,
} from "@/lib/core/ask";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

// 호출마다 LLM 비용이 나가므로 상한을 둔다. 한 번의 분실물 대화가 최대 6턴
// (§4 F3)이라, 10분에 40회면 정상 사용자가 여러 번 처음부터 다시 해도 걸리지
// 않으면서 자동화된 남용은 막는 수준이다.
const CHAT_PER_IP = { limit: 40, windowSeconds: 10 * 60 };

const RequestSchema = z.object({
  state: CaseStateSchema,
  message: z.string().min(1),
});

function askFixedQuestion(
  updatedState: CaseState,
  question: { text: string; reason: string },
) {
  const nextState: CaseState = {
    ...updatedState,
    asked: [
      ...updatedState.asked,
      { id: `q${updatedState.turn}`, text: question.text, reason: question.reason },
    ],
  };
  return NextResponse.json({
    state: nextState,
    reply: question.text,
    question,
    done: false,
  });
}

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

  // LLM을 부르기 전에 막는다.
  const limited = await checkRateLimit(
    `chat:ip:${clientIp(req)}`,
    CHAT_PER_IP.limit,
    CHAT_PER_IP.windowSeconds,
  );
  if (!limited.allowed) {
    return NextResponse.json(
      {
        error: "요청이 너무 많아요.",
        detail: describeRetryAfter(limited.resetSeconds),
      },
      { status: 429 },
    );
  }

  const state = parsed.data.state as CaseState;
  const { message } = parsed.data;

  try {
    const extraction = await extractCaseUpdate(summarizeStateForPrompt(state), message);
    const sanitizedExtraction = extraction.itemUnclear
      ? { ...extraction, item: { ...extraction.item, category: undefined } }
      : extraction;
    const updatedState = applyExtraction(state, sanitizedExtraction);

    if (extraction.itemUnclear && !extraction.userWantsSearchNow) {
      return askFixedQuestion(updatedState, CLARIFY_ITEM_QUESTION);
    }

    // "우리 집 앞", "내 차 안"처럼 장소 종류만으로는 걸러지지 않는 모호한
    // 표현을 LLM이 문맥으로 판단해 알려 준다(prompts/extract.md 규칙 9).
    const locationSignals = { llmSaysVague: extraction.locationUnclear };

    const stop = shouldStopAsking(updatedState, extraction.userWantsSearchNow, locationSignals);
    if (stop) {
      return NextResponse.json({
        state: { ...updatedState, status: "planning" },
        reply: "말씀해주신 내용을 바탕으로 탐색 계획을 준비할게요.",
        done: true,
      });
    }

    // 검색에 꼭 필요한 슬롯(물건 종류·지역)을 먼저 채운다. 정책은
    // lib/core/ask.ts에 모아 두어 평가 하네스도 같은 질문을 쓰게 한다.
    const fixed = nextFixedQuestion(updatedState, locationSignals);
    if (fixed) return askFixedQuestion(updatedState, fixed);

    // 경로를 다 말했다는 신호가 오기 전까지는 동선을 계속 되짚는다. 질문 문구는
    // 직전 답변 문맥에 맞춰 LLM이 만든다(고정 문구를 반복하면 "함께 되짚는다"는
    // 서비스의 의미가 사라진다). 생성이 실패하면 폴백 문구로 대화를 잇는다.
    if (needsRouteQuestion(updatedState, locationSignals)) {
      let routeQuestion = ROUTE_FOLLOWUP_FALLBACK;
      try {
        routeQuestion = await generateRouteQuestion(updatedState);
      } catch {
        // 폴백 유지 - 경로 추적 질문 하나 때문에 대화를 끊지 않는다.
      }
      return askFixedQuestion(updatedState, routeQuestion);
    }

    const candidateQuestions = await generateCandidateQuestions(updatedState);
    const selection = selectQuestion(updatedState, candidateQuestions.questions);

    if (!selection) {
      // 이 시점에서는 위의 우선 확인 때문에 물건 정보가 이미 있거나 한 번
      // 물어본 상태다 - 더 가를 질문이 없으면 바로 검색으로 넘어간다.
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
