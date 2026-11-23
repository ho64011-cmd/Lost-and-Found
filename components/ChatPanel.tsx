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
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : "text-left"}>
            <div
              className={`inline-block max-w-[85%] rounded-2xl px-4 py-2 text-sm ${
                m.role === "user" ? "bg-blue-500 text-white" : "bg-gray-100 text-gray-900"
              }`}
            >
              {m.text}
            </div>
            {m.reason && <p className="mt-1 text-xs text-gray-400">{m.reason}</p>}
          </div>
        ))}
        {disabled && (
          <div className="text-left">
            <div className="inline-block rounded-2xl bg-gray-100 px-4 py-2 text-sm text-gray-400">
              생각하고 있어요...
            </div>
          </div>
        )}
      </div>
      {error && (
        <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-600">{error}</p>
      )}
      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-gray-200 p-3">
        <input
          className="flex-1 rounded-full border border-gray-300 px-4 py-2 text-sm focus:border-blue-400 focus:outline-none"
          placeholder="메시지를 입력하세요"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={disabled}
        />
        <button
          type="submit"
          disabled={disabled || !input.trim()}
          className="rounded-full bg-blue-500 px-4 py-2 text-sm text-white disabled:opacity-40"
        >
          보내기
        </button>
        <button
          type="button"
          onClick={() => onSend("그냥 찾아줘")}
          disabled={disabled}
          className="rounded-full border border-gray-300 px-3 py-2 text-xs text-gray-600 disabled:opacity-40"
        >
          그냥 찾아줘
        </button>
      </form>
    </div>
  );
}
