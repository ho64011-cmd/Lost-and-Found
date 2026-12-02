// F9 재문의 안내 신청. "문의함"/"회신 대기" 상태가 된 카드에만 나타난다.
//
// 알림은 이메일만 쓴다(푸시·SMS 없음). 기존 알림 구독에 묶이므로, 구독이
// 없으면 먼저 아래 알림 카드에서 이메일을 등록하라고 안내한다.
"use client";

import { useState } from "react";

const DEFAULT_DAYS = 2;

interface FollowUpToggleProps {
  /** 알림 구독 id. 없으면 먼저 이메일을 등록해야 한다. */
  subscriptionId: string | null;
  placeLabel: string;
  institutionType: string;
}

export function FollowUpToggle({
  subscriptionId,
  placeLabel,
  institutionType,
}: FollowUpToggleProps) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  if (!subscriptionId) {
    return (
      <p className="mt-2 text-[11px] text-gray-500">
        아래에서 이메일 알림을 켜 두시면, {DEFAULT_DAYS}일 뒤 다시 문의할 때를 메일로
        알려 드릴 수 있어요.
      </p>
    );
  }

  if (state === "done") {
    return (
      <p className="mt-2 rounded-2xl bg-violet-50 px-3 py-2 text-[11px] text-violet-700">
        {message}
      </p>
    );
  }

  async function schedule() {
    setState("sending");
    setMessage(null);
    try {
      const res = await fetch(`/api/watch/${subscriptionId}/followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placeLabel, institutionType, days: DEFAULT_DAYS }),
      });
      const data = (await res.json()) as { error?: string; detail?: string; dueAt?: string };
      if (!res.ok) {
        setState("error");
        setMessage([data.error, data.detail].filter(Boolean).join(" "));
        return;
      }
      setState("done");
      const due = data.dueAt ? new Date(data.dueAt) : null;
      setMessage(
        due
          ? `${due.getMonth() + 1}월 ${due.getDate()}일에 다시 문의할 때를 알려 드릴게요.`
          : "재문의 안내를 예약했어요.",
      );
    } catch {
      setState("error");
      setMessage("네트워크 오류가 발생했어요.");
    }
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => void schedule()}
        disabled={state === "sending"}
        className="rounded-full border border-violet-200 px-3 py-1 text-xs text-violet-600 transition hover:bg-violet-50 disabled:opacity-40"
      >
        {DEFAULT_DAYS}일 뒤 재문의 알림 받기
      </button>
      {state === "error" && message && (
        <p className="mt-1 text-[11px] text-red-600">{message}</p>
      )}
    </div>
  );
}
