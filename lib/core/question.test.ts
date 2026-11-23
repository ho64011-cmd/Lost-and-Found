import { describe, expect, it } from "vitest";
import type { CandidateQuestion, CaseState, Place } from "@/lib/types";
import {
  informationGain,
  isAlreadyAsked,
  selectQuestion,
} from "@/lib/core/question";

function makePlace(id: string, weight: number): Place {
  return { id, kind: "cafe", label: id, weight, confidence: "medium" };
}

function makeState(places: Place[], asked: CaseState["asked"] = []): CaseState {
  return {
    places,
    route: [],
    item: {},
    asked,
    turn: 1,
    status: "collecting",
  };
}

// 카페(a) vs 지하철(b) 50/50 상황에서 완벽하게 가르는 질문
const PERFECT_DISCRIMINATOR: CandidateQuestion = {
  text: "지하철에서 자리에 앉으셨나요?",
  reason: "열차 내부인지 역사인지 가르기 위한 질문입니다.",
  answerOptions: [
    { label: "네", likelihood: { a: 0, b: 1 } },
    { label: "아니오", likelihood: { a: 1, b: 0 } },
  ],
};

// 두 장소를 전혀 가르지 못하는 질문 (모든 장소에서 답할 확률이 동일)
const USELESS_QUESTION: CandidateQuestion = {
  text: "오늘 날씨가 어땠나요?",
  reason: "무관한 질문",
  answerOptions: [
    { label: "좋았다", likelihood: { a: 0.5, b: 0.5 } },
    { label: "나빴다", likelihood: { a: 0.5, b: 0.5 } },
  ],
};

describe("informationGain", () => {
  it("완벽하게 가르는 질문은 현재 엔트로피만큼 이득을 준다 (50/50 -> 1 bit)", () => {
    const places = [makePlace("a", 0.5), makePlace("b", 0.5)];
    const gain = informationGain(places, PERFECT_DISCRIMINATOR);
    expect(gain).toBeCloseTo(1, 9);
  });

  it("무관한 질문은 이득이 0이다", () => {
    const places = [makePlace("a", 0.5), makePlace("b", 0.5)];
    const gain = informationGain(places, USELESS_QUESTION);
    expect(gain).toBeCloseTo(0, 9);
  });

  it("결정론적이다", () => {
    const places = [makePlace("a", 0.3), makePlace("b", 0.7)];
    const g1 = informationGain(places, PERFECT_DISCRIMINATOR);
    const g2 = informationGain(places, PERFECT_DISCRIMINATOR);
    expect(g1).toBe(g2);
  });
});

describe("isAlreadyAsked", () => {
  it("같은 텍스트(공백 무시)는 중복으로 판단한다", () => {
    const state = makeState([], [{ id: "q1", text: "지하철에서 자리에 앉으셨나요?", reason: "r" }]);
    expect(isAlreadyAsked(state, { ...PERFECT_DISCRIMINATOR, text: "지하철에서  자리에 앉으셨나요?" })).toBe(true);
  });

  it("다른 텍스트는 중복이 아니다", () => {
    const state = makeState([], [{ id: "q1", text: "다른 질문", reason: "r" }]);
    expect(isAlreadyAsked(state, PERFECT_DISCRIMINATOR)).toBe(false);
  });
});

describe("selectQuestion", () => {
  it("AC1: 순수 함수 - 같은 입력에 같은 출력", () => {
    const state = makeState([makePlace("a", 0.5), makePlace("b", 0.5)]);
    const candidates = [USELESS_QUESTION, PERFECT_DISCRIMINATOR];
    const r1 = selectQuestion(state, candidates);
    const r2 = selectQuestion(state, candidates);
    expect(r1).toEqual(r2);
  });

  it("정보 이득이 가장 큰 질문을 선택한다", () => {
    const state = makeState([makePlace("a", 0.5), makePlace("b", 0.5)]);
    const result = selectQuestion(state, [USELESS_QUESTION, PERFECT_DISCRIMINATOR]);
    expect(result?.question.text).toBe(PERFECT_DISCRIMINATOR.text);
  });

  it("AC2: 선택된 질문에 이유 문자열이 포함된다", () => {
    const state = makeState([makePlace("a", 0.5), makePlace("b", 0.5)]);
    const result = selectQuestion(state, [PERFECT_DISCRIMINATOR]);
    expect(result?.question.reason).toBe(PERFECT_DISCRIMINATOR.reason);
  });

  it("이미 물어본 질문은 다시 선택되지 않는다", () => {
    const state = makeState(
      [makePlace("a", 0.5), makePlace("b", 0.5)],
      [{ id: "q1", text: PERFECT_DISCRIMINATOR.text, reason: "r", answer: "네" }],
    );
    const result = selectQuestion(state, [PERFECT_DISCRIMINATOR, USELESS_QUESTION]);
    // 유일하게 남은 후보(USELESS_QUESTION)는 이득이 0이라 null이 되어야 한다
    expect(result).toBeNull();
  });

  it("AC3: 장소 1개로 수렴한 상태에서는 해당 구분 질문이 선택되지 않는다 (null)", () => {
    // a가 거의 100%로 수렴(남은 엔트로피가 MIN_INFO_GAIN 미달) - 완벽한 구분 질문이라도
    // 더 얻을 정보가 거의 없으므로 선택하지 않는다
    const state = makeState([makePlace("a", 0.99999), makePlace("b", 0.00001)]);
    const result = selectQuestion(state, [PERFECT_DISCRIMINATOR]);
    expect(result).toBeNull();
  });

  it("답하기 어려운 질문은 감점되어, 같은 이득이면 쉬운 질문이 우선된다", () => {
    const hardButGood: CandidateQuestion = {
      ...PERFECT_DISCRIMINATOR,
      text: "정확히 몇 시 몇 분에 지하철을 타셨나요?",
    };
    const state = makeState([makePlace("a", 0.5), makePlace("b", 0.5)]);
    const result = selectQuestion(state, [hardButGood, USELESS_QUESTION]);
    // hardButGood의 감점된 점수(0.5)가 useless(0)보다는 여전히 크므로 선택된다
    expect(result?.question.text).toBe(hardButGood.text);
  });

  it("후보가 없으면 null을 반환한다", () => {
    const state = makeState([makePlace("a", 1)]);
    expect(selectQuestion(state, [])).toBeNull();
  });
});
