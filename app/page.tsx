"use client";

import { useEffect, useRef, useState } from "react";
import type { CaseState, Place } from "@/lib/types";
import { buildSearchQuery, type SearchQuery } from "@/lib/sources/types";
import { ChatPanel, type ChatMessage } from "@/components/ChatPanel";
import { Timeline } from "@/components/Timeline";
import { ResultsScreen, type CandidateView, type GuideScriptView } from "@/components/ResultsScreen";

type ChannelStatus = "ok" | "failed" | "empty";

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

interface GuideApiResponse {
  scripts: GuideScriptView[];
  error?: string;
}

interface DemoScenario {
  id: string;
  title: string;
  script: string[];
}

function emptyState(): CaseState {
  return { places: [], route: [], item: {}, asked: [], turn: 0, status: "collecting" };
}

const GREETING: ChatMessage = {
  role: "assistant",
  text: "마지막으로 물건을 확인한 장소가 어디인가요?",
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
  const [guideScripts, setGuideScripts] = useState<GuideScriptView[]>([]);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);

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
        setChatError(data.error ?? "오류가 발생했어요. 다시 시도해 주세요.");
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
    setGuideScripts([]);
    setAutoError(null);
    setManualError(null);
    setManualPlaceCount(0);
    setWatchQuery({});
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

    setManualPlaceCount(plan.manual.length);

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

    if (plan.manual.length > 0) {
      try {
        const guideRes = await fetch("/api/guide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ state, places: plan.manual }),
        });
        const guideData = (await guideRes.json()) as GuideApiResponse;
        if (!guideRes.ok) {
          setManualError(guideData.error ?? "문의 안내를 만들지 못했어요.");
        } else {
          setGuideScripts(guideData.scripts);
        }
      } catch {
        setManualError("문의 안내 생성 중 네트워크 오류가 발생했어요.");
      }
    }

    setPhase("results");
  }

  return (
    <main className="flex min-h-screen flex-col bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-2 text-xs text-gray-500">
        <span>
          <span className="font-medium text-gray-700">되짚어 찾기</span> — 대화 내용은 저장되지
          않으며, 알림을 켠 경우 검색 조건과 이메일 주소만 14일간 보관됩니다.
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={resetAll}
            disabled={demoRunning || sending || phase === "loading"}
            className="rounded-full border border-gray-300 px-2 py-1 font-medium text-gray-700 disabled:opacity-40"
          >
            처음으로
          </button>
          {scenarios.length > 0 && (
            <>
              <span className="text-gray-400">데모 시나리오:</span>
              {scenarios.map((s) => (
                <button
                  key={s.id}
                  onClick={() => void handleRunScenario(s)}
                  disabled={demoRunning || sending}
                  className="rounded-full border border-gray-300 px-2 py-1 text-gray-600 disabled:opacity-40"
                >
                  {s.title}
                </button>
              ))}
            </>
          )}
        </div>
      </header>

      {phase === "collecting" && (
        <div className="flex flex-1 flex-col md:flex-row">
          <section className="flex min-h-[60vh] flex-1 flex-col border-b border-gray-200 md:border-b-0 md:border-r">
            <ChatPanel
              messages={messages}
              onSend={(m) => void handleSend(m)}
              disabled={sending || demoRunning}
              error={chatError}
            />
          </section>
          <details className="md:hidden" open={false}>
            <summary className="cursor-pointer px-4 py-2 text-sm text-gray-500">
              타임라인 보기
            </summary>
            <div className="p-4">
              <Timeline places={caseState.places} route={caseState.route} />
            </div>
          </details>
          <aside className="hidden w-80 shrink-0 p-4 md:block">
            <Timeline places={caseState.places} route={caseState.route} />
          </aside>
        </div>
      )}

      {phase === "loading" && (
        <div className="flex flex-1 items-center justify-center p-8">
          <p className="text-sm text-gray-500">탐색 계획을 준비하고 있어요...</p>
        </div>
      )}

      {phase === "results" && (
        <ResultsScreen
          candidates={candidates}
          channelStatus={channelStatus}
          manualPlaceCount={manualPlaceCount}
          guideScripts={guideScripts}
          autoError={autoError}
          manualError={manualError}
          watchQuery={watchQuery}
        />
      )}
    </main>
  );
}
