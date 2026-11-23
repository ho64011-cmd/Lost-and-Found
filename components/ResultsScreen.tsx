// F5/F6/F7 결과 화면. 탭 2개: 자동 탐색 결과 / 직접 문의 필요. 빈 상태·오류
// 상태를 항상 보여준다 (PRD §10, F5 AC2).
"use client";

import { useState } from "react";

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
  channelStatus: Record<string, "ok" | "failed" | "empty">;
  manualPlaceCount: number;
  guideScripts: GuideScriptView[];
  autoError: string | null;
  manualError: string | null;
}

const CHANNEL_LABEL: Record<string, string> = {
  police_found_item: "경찰청 습득물",
  portal_lostfund: "포털기관 분실물",
};

const CHANNEL_STATUS_LABEL: Record<string, string> = {
  ok: "정상",
  empty: "0건",
  failed: "조회 실패",
};

function copyToClipboard(text: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
}

export function ResultsScreen({
  candidates,
  channelStatus,
  manualPlaceCount,
  guideScripts,
  autoError,
  manualError,
}: ResultsScreenProps) {
  const [tab, setTab] = useState<"auto" | "manual">("auto");

  return (
    <div>
      <div className="flex border-b border-gray-200">
        <button
          className={`flex-1 py-3 text-sm font-medium ${
            tab === "auto" ? "border-b-2 border-blue-500 text-blue-600" : "text-gray-500"
          }`}
          onClick={() => setTab("auto")}
        >
          자동 탐색 결과 ({candidates.length})
        </button>
        <button
          className={`flex-1 py-3 text-sm font-medium ${
            tab === "manual" ? "border-b-2 border-blue-500 text-blue-600" : "text-gray-500"
          }`}
          onClick={() => setTab("manual")}
        >
          직접 문의 필요 ({manualPlaceCount})
        </button>
      </div>

      {tab === "auto" && (
        <div className="space-y-3 p-4">
          {Object.keys(channelStatus).length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(channelStatus).map(([channel, status]) => (
                <span
                  key={channel}
                  className={`rounded-full px-2 py-1 ${
                    status === "ok"
                      ? "bg-green-50 text-green-700"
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

          {autoError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{autoError}</p>}

          {candidates.length === 0 && !autoError && (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">
              조건에 맞는 후보를 찾지 못했어요. &quot;직접 문의 필요&quot; 탭에서 안내를 확인해
              주세요.
            </p>
          )}

          {candidates.map((c) => (
            <div key={c.record.sourceId} className="rounded-xl border border-gray-200 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{c.record.name}</p>
                  <p className="text-xs text-gray-500">
                    {c.record.category}
                    {c.record.color && ` · ${c.record.color}`}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-600">
                  {Math.round(c.score * 100)}점
                </span>
              </div>
              <p className="mt-2 text-sm text-gray-700">{c.rationale}</p>
              <p className="mt-2 text-xs text-gray-500">
                {c.record.foundDate && `습득일 ${c.record.foundDate}`}
                {c.record.storagePlace && ` · 보관처 ${c.record.storagePlace}`}
              </p>
              <button
                className="mt-2 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600"
                onClick={() =>
                  copyToClipboard(
                    `${c.record.name} / ${c.record.storagePlace ?? ""} / 습득일 ${c.record.foundDate ?? ""}`,
                  )
                }
              >
                복사
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === "manual" && (
        <div className="space-y-3 p-4">
          {manualError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{manualError}</p>}
          {guideScripts.length === 0 && !manualError && (
            <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-500">
              직접 문의가 필요한 장소가 없어요.
            </p>
          )}
          {guideScripts.map((g) => (
            <div key={g.placeLabel} className="rounded-xl border border-gray-200 p-4">
              <p className="font-medium">{g.placeLabel}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{g.script}</p>
              <ul className="mt-2 list-inside list-disc text-xs text-gray-500">
                {g.checklist.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              <button
                className="mt-2 rounded-full border border-gray-300 px-3 py-1 text-xs text-gray-600"
                onClick={() => copyToClipboard(g.script)}
              >
                복사
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
