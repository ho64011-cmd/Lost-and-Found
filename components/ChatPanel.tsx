// F3: 대화형 질문 UI. 질문 말풍선 아래에 이유 한 줄을 노출하고, 입력창 옆에
// "그냥 찾아줘" 종료 버튼을 둔다 (PRD §10).
"use client";

import { useState, type FormEvent } from "react";

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  reason?: string;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  onSend: (message: string) => void;
  disabled: boolean;
  error: string | null;
}

function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M2.5 10L17.5 2.5L12.5 17.5L9.5 11L2.5 10Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        fill="none"
      />
      <path d="M9.5 11L13 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ChatPanel({ messages, onSend, disabled, error }: ChatPanelProps) {
  const [input, setInput] = useState("");

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setInput("");
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : "text-left"}>
            <div
              className={`inline-block max-w-[85%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                m.role === "user"
                  ? "bg-gradient-to-br from-violet-500 to-violet-700 text-white"
                  : "bg-violet-50/80 text-gray-800"
              }`}
            >
              {m.text}
            </div>
            {m.reason && <p className="mt-1 text-xs text-gray-400">{m.reason}</p>}
          </div>
        ))}
        {disabled && (
          <div className="text-left">
            <div className="inline-flex items-center gap-1 rounded-2xl bg-violet-50/80 px-4 py-2.5 text-sm text-gray-400">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300 [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300 [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300" />
            </div>
          </div>
        )}
      </div>
      {error && (
        <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-600">{error}</p>
      )}
      <form onSubmit={handleSubmit} className="p-4">
        <div className="flex items-center gap-2 rounded-2xl border border-violet-100 bg-white p-2 shadow-soft">
          <input
            className="flex-1 rounded-xl px-3 py-2 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none"
            placeholder="메시지를 입력하세요"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={disabled}
          />
          <button
            type="button"
            onClick={() => onSend("그냥 찾아줘")}
            disabled={disabled}
            className="shrink-0 rounded-full border border-violet-200 px-3 py-2 text-xs font-medium text-violet-600 transition hover:bg-violet-50 disabled:opacity-40"
          >
            그냥 찾아줘
          </button>
          <button
            type="submit"
            disabled={disabled || !input.trim()}
            aria-label="보내기"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white shadow-soft transition hover:bg-violet-700 disabled:opacity-40"
          >
            <SendIcon />
          </button>
        </div>
      </form>
    </div>
  );
}
