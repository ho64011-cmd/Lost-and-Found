// POST /api/chat (§9). [1 Extract] -> [2 Update] -> [3 Decide] -> [4 Ask] 전체를
// 수행한다. 서버는 CaseState를 저장하지 않는다 - 매 요청에 클라이언트가 보낸
// state를 받아 갱신된 state를 돌려준다 (F11).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CaseStateSchema } from "@/lib/apiSchemas";
import type { CaseState, PlaceKind } from "@/lib/types";
import { extractCaseUpdate, generateCandidateQuestions, LLMOutputError } from "@/lib/llm";
import { applyExtraction, summarizeStateForPrompt } from "@/lib/core/state";
import { hasMinimalItemInfo, locationDetailGap, shouldStopAsking } from "@/lib/core/decide";
import { isAlreadyAsked, selectQuestion } from "@/lib/core/question";
import { checkRateLimit, clientIp, describeRetryAfter } from "@/lib/rateLimit";

// 호출마다 LLM 비용이 나가므로 상한을 둔다. 한 번의 분실물 대화가 최대 6턴
// (§4 F3)이라, 10분에 40회면 정상 사용자가 여러 번 처음부터 다시 해도 걸리지
// 않으면서 자동화된 남용은 막는 수준이다.
const CHAT_PER_IP = { limit: 40, windowSeconds: 10 * 60 };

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

// 장소는 말했지만 "어디인지"를 좁힐 단서가 없으면, 검색은 그 장소와 무관하게
// 전국 아무 지구대 결과를 섞어 보여주게 된다(§4 F6 "지역 반영"의 전제 조건).
// lib/core/decide.ts의 locationDetailGap과 결합해 검색으로 넘어가기 전에 한 번
// 물어본다. 대중교통은 탑승·하차 구간을, 그 외 장소는 어느 동네인지를 묻는다.
const LOCATION_FALLBACK_QUESTIONS = {
  bus: {
    text: "그 버스는 어디서 타서 어디로 가는 길이었나요? (예: 버스 번호, 탄 곳과 내린 곳)",
    reason: "탑승·하차 위치를 알아야 그 노선이 지나간 구간 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  subway: {
    text: "그 지하철은 몇 호선이고, 어느 역에서 타서 어느 역으로 가는 길이었나요?",
    reason: "노선과 구간을 알아야 역 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  taxi: {
    text: "택시는 어디서 타서 어디로 가는 길이었나요? (출발지·도착지 동네만 알아도 괜찮아요)",
    reason: "탑승·하차 지역을 알아야 그 근처로 탐색 범위를 좁힐 수 있어서 여쭤봐요.",
  },
  venue: {
    text: "그곳은 어느 동네에 있나요? 그날 어디서 출발해 어떻게 갔는지도 기억나는 대로 알려 주세요. (예: 가까운 역 이름, 구·동 이름)",
    reason: "같은 이름의 장소가 전국에 여러 곳이라, 어느 동네인지 알아야 그 근처 보관처만 찾아볼 수 있어서 여쭤봐요.",
  },
} as const;

type LocationQuestionGroup = keyof typeof LOCATION_FALLBACK_QUESTIONS;

function transitQuestionGroup(kind: PlaceKind): LocationQuestionGroup | undefined {
  if (kind === "bus") return "bus";
  if (kind === "subway_car" || kind === "subway_station") return "subway";
  if (kind === "taxi") return "taxi";
  return undefined;
}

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
      return askFixedQuestion(updatedState, ITEM_FALLBACK_QUESTION);
    }

    const gap = locationDetailGap(updatedState);
    if (gap) {
      const group =
        gap === "transit"
          ? [...updatedState.places]
              .sort((a, b) => b.weight - a.weight)
              .map((p) => transitQuestionGroup(p.kind))
              .find((g): g is LocationQuestionGroup => Boolean(g))
          : "venue";

      // 어느 쪽 문구로든 이미 한 번 물어봤다면 다시 묻지 않는다(답을 못 들었어도
      // 같은 질문을 반복하지 않고 남은 장소 질문/검색으로 넘어간다).
      const alreadyAsked = Object.values(LOCATION_FALLBACK_QUESTIONS).some((q) =>
        isAlreadyAsked(updatedState, { ...q, answerOptions: [] }),
      );

      if (group && !alreadyAsked) {
        return askFixedQuestion(updatedState, LOCATION_FALLBACK_QUESTIONS[group]);
      }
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
