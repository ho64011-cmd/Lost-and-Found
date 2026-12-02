"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CaseState, InquiryStatus, Place } from "@/lib/types";
// 채널 상태 정의는 어댑터 쪽 단일 출처를 쓴다 (여기서 따로 선언하면
// "skipped" 같은 값이 추가될 때 조용히 어긋난다).
import { buildSearchQuery, type ChannelStatus, type SearchQuery } from "@/lib/sources/types";
import { ChatPanel, type ChatMessage } from "@/components/ChatPanel";
import { Timeline } from "@/components/Timeline";
import { ResultsScreen, type CandidateView } from "@/components/ResultsScreen";
import type { InquiryCardView } from "@/components/InquiryCard";
import { FollowUpToggle } from "@/components/FollowUpToggle";
import { applyInquiryStatuses } from "@/lib/core/inquiry";
import { loadInquiryStatuses, saveInquiryStatuses, clearInquiryStatuses } from "@/lib/inquiryStatus";
import { Logo } from "@/components/Logo";
import { BRAND_NAME } from "@/config/brand";

interface ManualPlanView {
  place: Place;
  guideTarget: string;
}

interface ChatApiResponse {
  state: CaseState;
  reply: string;
  question?: { text: string; reason: string };
  done: boolean;
  error?: string;
  /** 오류 원인 한 줄 (예: 요청 제한까지 남은 시간). */
  detail?: string;
}

interface PlanApiResponse {
  plan: {
    auto: Array<{ place: Place; channels: string[]; isPrimary: boolean }>;
    manual: ManualPlanView[];
  };
  error?: string;
}

interface SearchApiResponse {
  candidates: CandidateView[];
  channelStatus: Record<string, ChannelStatus>;
  error?: string;
}

interface InquiryApiResponse {
  cards: InquiryCardView[];
  error?: string;
}

interface DemoScenario {
  id: string;
  title: string;
  script: string[];
}

function emptyState(): CaseState {
  return { places: [], route: [], item: {}, asked: [], turn: 0, status: "collecting", routeComplete: false };
}

const GREETING: ChatMessage = {
  role: "assistant",
  text: "오늘 하루 어디를 다녀오셨나요? 잃어버린 물건을 마지막으로 확인한 곳부터 경로를 말씀해 주세요.",
  reason:
    "예: 강남역에서 확인하고, 신촌 카페랑 홍대 편의점 들렸는데 집에 오니 없어졌어.",
};

type Phase = "collecting" | "loading" | "results";

export default function Home() {
  const caseStateRef = useRef<CaseState>(emptyState());
  const [caseState, setCaseStateView] = useState<CaseState>(emptyState());
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("collecting");
  const [demoRunning, setDemoRunning] = useState(false);
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);

  const [manualPlaceCount, setManualPlaceCount] = useState(0);
  const [watchQuery, setWatchQuery] = useState<SearchQuery>({});
  const [candidates, setCandidates] = useState<CandidateView[]>([]);
  const [channelStatus, setChannelStatus] = useState<Record<string, ChannelStatus>>({});
  const [inquiryCards, setInquiryCards] = useState<InquiryCardView[]>([]);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);

  // F9 문의 상태. 서버에 저장하지 않고 localStorage에만 둔다(F11).
  const [inquiryStatuses, setInquiryStatuses] = useState<Record<string, InquiryStatus>>({});
  // 상태 변경 전의 원본 확률. 매번 여기서 다시 계산해야 "없음"을 취소했을 때
  // 확률이 원래대로 돌아온다(누적 적용이면 되돌릴 수 없다).
  const [basePlaces, setBasePlaces] = useState<Place[]>([]);
  // 알림 구독 id. 재문의 안내 예약이 이 구독에 묶인다(이메일 옵트인·14일 TTL 공유).
  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);

  /** 문의 결과를 반영한 장소 가설. 카드 정렬·확률 표시·알림 조건에 모두 쓴다. */
  const places = useMemo(
    () => applyInquiryStatuses(basePlaces, inquiryStatuses),
    [basePlaces, inquiryStatuses],
  );

  function handleInquiryStatusChange(placeId: string, status: InquiryStatus) {
    setInquiryStatuses((prev) => {
      // 같은 버튼을 다시 누르면 미문의로 되돌린다(잘못 누른 것을 취소).
      const next = { ...prev };
      if (prev[placeId] === status) {
        delete next[placeId];
      } else {
        next[placeId] = status;
      }
      saveInquiryStatuses(next);
      return next;
    });
  }

  useEffect(() => {
    fetch("/api/demo/scenarios")
      .then((res) => res.json())
      .then((data: { scenarios: DemoScenario[] }) => setScenarios(data.scenarios))
      .catch(() => setScenarios([]));
  }, []);

  function updateCaseState(next: CaseState) {
    caseStateRef.current = next;
    setCaseStateView(next);
  }

  /** @returns done 여부. 네트워크/LLM 오류가 나면 false를 반환한다. */
  async function handleSend(message: string): Promise<boolean> {
    setChatError(null);
    setMessages((prev) => [...prev, { role: "user", text: message }]);
    setSending(true);
    try {
      const body = JSON.stringify({ state: caseStateRef.current, message });
      let res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      // LLM 구조화 출력이 간헉적으로 스키마를 벗어나는 경우(502)가 있어, 사용자가
      // 다시 입력하지 않도록 클라이언트에서 한 번만 자동 재시도한다. 서버 쪽
      // LLM 호출 자체의 재시도 횟수(1회, §16)는 그대로 유지된다.
      if (res.status === 502) {
        res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
      }
      const data = (await res.json()) as ChatApiResponse;
      if (!res.ok) {
        setChatError(
          [data.error ?? "오류가 발생했어요. 다시 시도해 주세요.", data.detail]
            .filter(Boolean)
            .join(" "),
        );
        return false;
      }
      updateCaseState(data.state);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply, reason: data.question?.reason },
      ]);
      if (data.done) {
        void startPlanning(data.state);
        return true;
      }
      return false;
    } catch {
      setChatError("네트워크 오류가 발생했어요. 다시 시도해 주세요.");
      return false;
    } finally {
      setSending(false);
    }
  }

  function resetAll() {
    updateCaseState(emptyState());
    setMessages([GREETING]);
    setPhase("collecting");
    setChatError(null);
    setCandidates([]);
    setChannelStatus({});
    setInquiryCards([]);
    setAutoError(null);
    setManualError(null);
    setManualPlaceCount(0);
    setWatchQuery({});
    setBasePlaces([]);
    setInquiryStatuses({});
    setSubscriptionId(null);
    clearInquiryStatuses();
  }

  async function handleRunScenario(scenario: DemoScenario) {
    resetAll();
    setDemoRunning(true);

    try {
      for (const line of scenario.script) {
        const done = await handleSend(line);
        if (done) break;
      }
    } finally {
      setDemoRunning(false);
    }
  }

  async function startPlanning(state: CaseState) {
    setPhase("loading");
    setWatchQuery(buildSearchQuery(state));
    // 문의 상태 반영의 기준이 되는 원본 확률.
    setBasePlaces(state.places);
    // 저장된 문의 상태를 결과 화면에 들어오는 이 시점에 읽는다. 마운트 효과로
    // 읽으면 서버 렌더와 어긋나고, 수집 단계에서는 쓰지도 않는 값이다.
    setInquiryStatuses(loadInquiryStatuses());

    let plan: PlanApiResponse["plan"] | null = null;
    try {
      const planRes = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      });
      const planData = (await planRes.json()) as PlanApiResponse;
      if (!planRes.ok) {
        setAutoError(planData.error ?? "탐색 계획을 만들지 못했어요.");
        setManualError(planData.error ?? "탐색 계획을 만들지 못했어요.");
        setPhase("results");
        return;
      }
      plan = planData.plan;
    } catch {
      setAutoError("탐색 계획을 만드는 중 네트워크 오류가 발생했어요.");
      setManualError("탐색 계획을 만드는 중 네트워크 오류가 발생했어요.");
      setPhase("results");
      return;
    }

    try {
      const searchRes = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state, plan }),
      });
      const searchData = (await searchRes.json()) as SearchApiResponse;
      if (!searchRes.ok) {
        setAutoError(searchData.error ?? "자동 탐색에 실패했어요.");
      } else {
        setCandidates(searchData.candidates);
        setChannelStatus(searchData.channelStatus);
      }
    } catch {
      setAutoError("자동 탐색 중 네트워크 오류가 발생했어요.");
    }

    // 문의 카드는 plan.manual이 아니라 장소 가설 전체를 대상으로 만든다.
    // 지하철·버스는 planRouting이 "자동 조회가 주 경로"로 분류하지만, 습득물이
    // 역·운수회사에 며칠 머물다 경찰로 넘어가는 경우가 많아 오히려 먼저 전화해야
    // 하는 곳이다. 대상 선정은 서버(/api/inquiry)가 한다.
    try {
      const inquiryRes = await fetch("/api/inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      });
      const inquiryData = (await inquiryRes.json()) as InquiryApiResponse;
      if (!inquiryRes.ok) {
        setManualError(inquiryData.error ?? "문의 안내를 만들지 못했어요.");
      } else {
        setInquiryCards(inquiryData.cards);
        setManualPlaceCount(inquiryData.cards.length);
      }
    } catch {
      setManualError("문의 안내 생성 중 네트워크 오류가 발생했어요.");
    }

    setPhase("results");
  }

  const navButtonsDisabled = demoRunning || sending || phase === "loading";

  return (
    <main className="flex min-h-screen bg-transparent">
      <nav className="hidden w-60 shrink-0 flex-col gap-1 border-r border-violet-100/70 bg-white/70 p-4 md:flex">
        <div className="mb-4 flex items-center gap-2">
          <Logo size={24} />
          <span className="text-base font-semibold tracking-tight text-gray-900">{BRAND_NAME}</span>
        </div>
        <button
          onClick={resetAll}
          disabled={navButtonsDisabled}
          className="mb-3 w-full rounded-xl bg-violet-600 px-4 py-2.5 text-left text-sm font-medium text-white shadow-soft transition hover:bg-violet-700 disabled:opacity-40"
        >
          처음으로
        </button>
        {scenarios.length > 0 && (
          <>
            <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-gray-400">
              데모 시나리오
            </p>
            <div className="flex flex-col gap-0.5">
              {scenarios.map((s) => (
                <button
                  key={s.id}
                  onClick={() => void handleRunScenario(s)}
                  disabled={navButtonsDisabled}
                  className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-600 transition hover:bg-violet-50 hover:text-violet-700 disabled:opacity-40"
                >
                  {s.title}
                </button>
              ))}
            </div>
          </>
        )}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-violet-100/70 bg-white/70 px-5 py-3 backdrop-blur-sm md:hidden">
          <div className="flex items-center gap-2 md:hidden">
            <Logo size={24} />
            <span className="text-base font-semibold tracking-tight text-gray-900">{BRAND_NAME}</span>
          </div>
          <button
            onClick={resetAll}
            disabled={navButtonsDisabled}
            className="rounded-full bg-violet-600 px-4 py-1.5 text-xs font-medium text-white shadow-soft transition hover:bg-violet-700 disabled:opacity-40 md:hidden"
          >
            처음으로
          </button>
        </header>
        {scenarios.length > 0 && (
          <div className="flex gap-2 overflow-x-auto border-b border-violet-100/70 bg-white/50 px-4 py-2 md:hidden">
            {scenarios.map((s) => (
              <button
                key={s.id}
                onClick={() => void handleRunScenario(s)}
                disabled={navButtonsDisabled}
                className="shrink-0 rounded-full border border-violet-200 bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm transition hover:border-violet-300 hover:text-violet-700 disabled:opacity-40"
              >
                {s.title}
              </button>
            ))}
          </div>
        )}
        <p className="border-b border-violet-100/70 bg-white/50 px-5 py-1.5 text-[11px] text-gray-400">
          대화 내용은 저장되지 않으며, 알림을 켠 경우 검색 조건과 이메일 주소만 14일간 보관됩니다.
        </p>

        {phase === "collecting" && (
          <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 p-4 md:flex-row md:p-6">
            <section className="flex min-h-[60vh] flex-1 flex-col overflow-hidden rounded-3xl bg-white shadow-card">
              <ChatPanel
                messages={messages}
                onSend={(m) => void handleSend(m)}
                disabled={sending || demoRunning}
                error={chatError}
              />
            </section>
            <details className="rounded-2xl bg-white p-2 shadow-card md:hidden" open={false}>
              <summary className="cursor-pointer px-2 py-2 text-sm font-medium text-gray-500">
                타임라인 보기
              </summary>
              <div className="p-2">
                <Timeline places={caseState.places} route={caseState.route} />
              </div>
            </details>
            <aside className="hidden w-80 shrink-0 rounded-3xl bg-white p-4 shadow-card md:block">
              <Timeline places={caseState.places} route={caseState.route} />
            </aside>
          </div>
        )}

        {phase === "loading" && (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="flex items-center gap-3 rounded-full bg-white px-6 py-3 shadow-card">
              <span className="h-2 w-2 animate-pulse rounded-full bg-violet-500" />
              <p className="text-sm text-gray-500">탐색 계획을 준비하고 있어요...</p>
            </div>
          </div>
        )}

        {phase === "results" && (
          <div className="mx-auto w-full max-w-3xl flex-1 p-4 md:p-6">
            <ResultsScreen
              candidates={candidates}
              channelStatus={channelStatus}
              manualPlaceCount={manualPlaceCount}
              inquiryCards={inquiryCards}
              places={places}
              inquiryStatuses={inquiryStatuses}
              onInquiryStatusChange={handleInquiryStatusChange}
              renderFollowUp={(card, status) =>
                // 문의했지만 결과를 아직 모르는 상태에만 재문의 안내를 권한다.
                status === "contacted" || status === "awaiting_reply" ? (
                  <FollowUpToggle
                    subscriptionId={subscriptionId}
                    placeLabel={card.placeLabel}
                    institutionType={card.institutionType}
                  />
                ) : null
              }
              onSubscribed={setSubscriptionId}
              autoError={autoError}
              manualError={manualError}
              watchQuery={watchQuery}
            />
          </div>
        )}
      </div>
    </main>
  );
}
