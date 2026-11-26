// F5/F6/F7 결과 화면. 탭 2개: 자동 탐색 결과 / 직접 문의 필요. 빈 상태·오류
// 상태를 항상 보여준다 (PRD §10, F5 AC2).
"use client";

import { useState, type FormEvent } from "react";
import type { ChannelStatus, SearchQuery } from "@/lib/sources/types";

export interface CandidateView {
  record: {
    sourceId: string;
    name: string;
    category?: string;
    color?: string;
    foundDate?: string;
    storagePlace?: string;
    contact?: string;
  };
  score: number;
  rationale: string;
}

export interface GuideScriptView {
  placeLabel: string;
  script: string;
  checklist: string[];
}

interface ResultsScreenProps {
  candidates: CandidateView[];
  channelStatus: Record<string, ChannelStatus>;
  manualPlaceCount: number;
  guideScripts: GuideScriptView[];
  autoError: string | null;
  manualError: string | null;
  watchQuery: SearchQuery;
}

const CHANNEL_LABEL: Record<string, string> = {
  police_found_item: "경찰청 습득물",
  portal_lostfund: "포털기관 분실물",
};

const CHANNEL_STATUS_LABEL: Record<string, string> = {
  ok: "정상",
  empty: "0건",
  failed: "조회 실패",
  // skipped는 화면에 노출하지 않지만(아래 visibleChannelStatus에서 걸러짐),
  // 라벨이 비어 상태값이 그대로 찍히는 일이 없도록 함께 둔다.
  skipped: "미사용",
};

function copyToClipboard(text: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
}

function CopyButton({ text }: { text: string }) {
  return (
    <button
      className="mt-2 rounded-full border border-violet-200 px-3 py-1 text-xs text-violet-600 transition hover:bg-violet-50"
      onClick={() => copyToClipboard(text)}
    >
      복사
    </button>
  );
}

function NotifyCard({ watchQuery }: { watchQuery: SearchQuery }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || status === "sending") return;
    setStatus("sending");
    setMessage(null);
    try {
      const res = await fetch("/api/watch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queryJson: watchQuery, email: trimmed }),
      });
      const data = (await res.json()) as {
        error?: string;
        detail?: string;
        confirmationSent?: boolean;
      };
      if (!res.ok) {
        setStatus("error");
        setMessage(
          [data.error ?? "알림 등록에 실패했어요.", data.detail].filter(Boolean).join(" "),
        );
        return;
      }
      setStatus("done");
      setMessage(
        data.confirmationSent
          ? "확인 메일을 보냈어요. 메일함에서 확인 링크를 눌러야 알림이 시작돼요."
          : "등록은 됐지만 메일 발송이 설정되지 않아 확인 메일이 나가지 않았어요. 관리자에게 알려 주세요.",
      );
    } catch {
      setStatus("error");
      setMessage("네트워크 오류가 발생했어요.");
    }
  }

  return (
    <div className="mt-5 rounded-3xl bg-white p-5 shadow-card">
      <p className="font-medium text-gray-900">새 습득물이 올라오면 알려 드릴까요?</p>
      <p className="mt-1 text-xs text-gray-500">
        이메일 주소와 검색 조건만 14일간 저장되며, 대화 내용은 저장되지 않습니다.
      </p>
      {status === "done" ? (
        <p className="mt-3 rounded-2xl bg-violet-50 p-3 text-sm text-violet-700">{message}</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <input
            type="email"
            required
            placeholder="이메일 주소"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="flex-1 rounded-full border border-violet-100 px-4 py-2 text-sm focus:border-violet-300 focus:outline-none"
          />
          <button
            type="submit"
            disabled={status === "sending"}
            className="rounded-full bg-violet-600 px-4 py-2 text-sm font-medium text-white shadow-soft transition hover:bg-violet-700 disabled:opacity-40"
          >
            알림 받기
          </button>
        </form>
      )}
      {status === "error" && message && <p className="mt-2 text-xs text-red-600">{message}</p>}
    </div>
  );
}

export function ResultsScreen({
  candidates,
  channelStatus,
  manualPlaceCount,
  guideScripts,
  autoError,
  manualError,
  watchQuery,
}: ResultsScreenProps) {
  const [tab, setTab] = useState<"auto" | "manual">("auto");
  const visibleChannelStatus = Object.entries(channelStatus).filter(
    ([, status]) => status !== "skipped",
  );

  return (
    <div>
      <div className="flex gap-1 rounded-full bg-white p-1 shadow-card">
        <button
          className={`flex-1 rounded-full py-2.5 text-sm font-medium transition ${
            tab === "auto" ? "bg-violet-600 text-white shadow-soft" : "text-gray-500 hover:text-violet-600"
          }`}
          onClick={() => setTab("auto")}
        >
          자동 탐색 결과 ({candidates.length})
        </button>
        <button
          className={`flex-1 rounded-full py-2.5 text-sm font-medium transition ${
            tab === "manual" ? "bg-violet-600 text-white shadow-soft" : "text-gray-500 hover:text-violet-600"
          }`}
          onClick={() => setTab("manual")}
        >
          직접 문의 필요 ({manualPlaceCount})
        </button>
      </div>

      {tab === "auto" && (
        <div className="mt-4 space-y-3">
          {/* 미구현 채널(skipped)은 배지를 만들지 않는다 - 사용자에게는 존재하지
              않는 채널이므로 상태를 보여줄 이유가 없다. */}
          {visibleChannelStatus.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {visibleChannelStatus.map(([channel, status]) => (
                <span
                  key={channel}
                  className={`rounded-full px-2.5 py-1 ${
                    status === "ok"
                      ? "bg-emerald-50 text-emerald-700"
                      : status === "empty"
                        ? "bg-gray-100 text-gray-500"
                        : "bg-red-50 text-red-600"
                  }`}
                >
                  {CHANNEL_LABEL[channel] ?? channel}: {CHANNEL_STATUS_LABEL[status] ?? status}
                </span>
              ))}
            </div>
          )}

          {autoError && (
            <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-600 shadow-sm">{autoError}</p>
          )}

          {candidates.length === 0 && !autoError && (
            <p className="rounded-2xl bg-white p-4 text-sm text-gray-500 shadow-card">
              조건에 맞는 후보를 찾지 못했어요. &quot;직접 문의 필요&quot; 탭에서 안내를 확인해
              주세요.
            </p>
          )}

          {candidates.map((c) => (
            <div key={c.record.sourceId} className="rounded-3xl bg-white p-4 shadow-card">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-gray-900">{c.record.name}</p>
                  <p className="text-xs text-gray-500">
                    {c.record.category}
                    {c.record.color && ` · ${c.record.color}`}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700">
                  {Math.round(c.score * 100)}점
                </span>
              </div>
              <p className="mt-2 text-sm text-gray-700">{c.rationale}</p>
              <p className="mt-2 text-xs text-gray-500">
                {c.record.foundDate && `습득일 ${c.record.foundDate}`}
                {c.record.storagePlace && ` · 보관처 ${c.record.storagePlace}`}
              </p>
              <CopyButton
                text={`${c.record.name} / ${c.record.storagePlace ?? ""} / 습득일 ${c.record.foundDate ?? ""}`}
              />
            </div>
          ))}
        </div>
      )}

      {tab === "manual" && (
        <div className="mt-4 space-y-3">
          {manualError && (
            <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-600 shadow-sm">{manualError}</p>
          )}
          {guideScripts.length === 0 && !manualError && (
            <p className="rounded-2xl bg-white p-4 text-sm text-gray-500 shadow-card">
              직접 문의가 필요한 장소가 없어요.
            </p>
          )}
          {guideScripts.map((g) => (
            <div key={g.placeLabel} className="rounded-3xl bg-white p-4 shadow-card">
              <p className="font-medium text-gray-900">{g.placeLabel}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{g.script}</p>
              <ul className="mt-2 list-inside list-disc text-xs text-gray-500">
                {g.checklist.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              <CopyButton text={g.script} />
            </div>
          ))}
        </div>
      )}

      <NotifyCard watchQuery={watchQuery} />
    </div>
  );
}
