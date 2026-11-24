// POST /api/chat (§9). [1 Extract] -> [2 Update] -> [3 Decide] -> [4 Ask] 전체를
// 수행한다. 서버는 CaseState를 저장하지 않는다 - 매 요청에 클라이언트가 보낸
// state를 받아 갱신된 state를 돌려준다 (F11).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema } from "@/lib/apiSchemas";
import type { CaseState } from "@/lib/types";
import { extractCaseUpdate, generateCandidateQuestions, LLMOutputError } from "@/lib/llm";
import { applyExtraction, summarizeStateForPrompt } from "@/lib/core/state";
import { hasMinimalItemInfo, shouldStopAsking } from "@/lib/core/decide";
import { isAlreadyAsked, selectQuestion } from "@/lib/core/question";

const RequestSchema = z.object({
  state: CaseStateSchema,
  message: z.string().min(1),
});

// F3는 장소 가설만 가른다(LLM이 물건 질문을 만들지 않음). 장소 질문으로 더
// 가를 게 없는데 물건 분류를 아직 모르면, 검색으로 넘어가기 전에 이 고정
// 질문 한 번으로 보완한다(§4 F3 종료 조건과 결합해 premature stop 방지).
const ITEM_FALLBACK_QUESTION = {
  text: "잃어버린 물건은 어떤 종류인가요? (예: 지갑, 휴대폰, 이어폰, 우산 등)",
  reason: "물건 종류를 알아야 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
};

// 사용자가 물건 종류를 말하긴 했지만 오타·축약 등으로 알아보기 어려운 경우
// (extraction.itemUnclear) 잘못 짐작해서 엉뚱한 후보를 추천하지 않도록, 그
// 값을 state에 반영하지 않고 다시 말해 달라고 요청한다.
const CLARIFY_ITEM_QUESTION = {
  text: "말씀하신 물건 이름을 정확히 알아듣지 못했어요. 다시 한 번 말씀해 주시겠어요?",
  reason: "물건 종류를 정확히 알아야 엉뚱한 후보를 추천하지 않을 수 있어서 다시 여쭤봐요.",
};

function askItemFallback(updatedState: CaseState) {
  const nextState: CaseState = {
    ...updatedState,
    asked: [
      ...updatedState.asked,
      {
        id: `q${updatedState.turn}`,
        text: ITEM_FALLBACK_QUESTION.text,
        reason: ITEM_FALLBACK_QUESTION.reason,
      },
    ],
  };
  return NextResponse.json({
    state: nextState,
    reply: ITEM_FALLBACK_QUESTION.text,
    question: ITEM_FALLBACK_QUESTION,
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

  const state = parsed.data.state as CaseState;
  const { message } = parsed.data;

  try {
    const extraction = await extractCaseUpdate(summarizeStateForPrompt(state), message);
    const sanitizedExtraction = extraction.itemUnclear
      ? { ...extraction, item: { ...extraction.item, category: undefined } }
      : extraction;
    const updatedState = applyExtraction(state, sanitizedExtraction);

    if (extraction.itemUnclear && !extraction.userWantsSearchNow) {
      const nextState: CaseState = {
        ...updatedState,
        asked: [
          ...updatedState.asked,
          {
            id: `q${updatedState.turn}`,
            text: CLARIFY_ITEM_QUESTION.text,
            reason: CLARIFY_ITEM_QUESTION.reason,
          },
        ],
      };
      return NextResponse.json({
        state: nextState,
        reply: CLARIFY_ITEM_QUESTION.text,
        question: CLARIFY_ITEM_QUESTION,
        done: false,
      });
    }

    const stop = shouldStopAsking(updatedState, extraction.userWantsSearchNow);
    if (stop) {
      return NextResponse.json({
        state: { ...updatedState, status: "planning" },
        reply: "말씀해주신 내용을 바탕으로 탐색 계획을 준비할게요.",
        done: true,
      });
    }

    const itemFallbackAlreadyAsked = isAlreadyAsked(updatedState, {
      ...ITEM_FALLBACK_QUESTION,
      answerOptions: [],
    });

    // 장소 가설이 여러 개면 정보 이득이 계속 남아 있을 수 있어 F3의 장소
    // 질문이 끝없이 이어질 수 있다(§4 F3은 장소만 가른다). 물건 정보를
    // 장소 질문이 소진될 때까지 미루지 않도록, 장소 질문보다 먼저 한 번은
    // 물건 종류를 확인한다.
    if (!hasMinimalItemInfo(updatedState) && !itemFallbackAlreadyAsked) {
      return askItemFallback(updatedState);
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
