// F9 기관별 문의 카드. 기존 "직접 문의 멘트"를 대체한다.
//
// 한 카드에 ① 문의 대상 기관과 채널 ② 운영시간·준비물 ③ 연락처(출처가
// 검증된 것만) ④ 전화/문자 문구와 복사 버튼 ⑤ 진행 상태 선택이 들어간다.
"use client";

import { useState } from "react";
import { INQUIRY_STATUSES, type InquiryStatus } from "@/lib/types";
import { INQUIRY_STATUS_LABEL, affectsProbability } from "@/lib/core/inquiry";
import { INQUIRY_CHANNEL_LABEL, type InquiryChannel } from "@/config/institutions";

export interface InquiryCardView {
  placeId: string;
  placeLabel: string;
  institutionType: string;
  institutionLabel: string;
  target: string;
  channels: string[];
  hours: string;
  prepare: string[];
  prepareNote: string;
  needsConfirmation: boolean;
  confirmQuestion: string;
  phoneScript: string;
  messageSubject: string;
  messageBody: string;
  followUpMessage: string;
  contact?: {
    name: string;
    phone?: string;
    altPhone?: string;
    url?: string;
    source: string;
    verifiedAt: string;
    tip?: string;
  };
  contactNote?: string;
}

const STATUS_STYLE: Record<InquiryStatus, string> = {
  not_contacted: "bg-gray-100 text-gray-600",
  contacted: "bg-violet-100 text-violet-700",
  not_found: "bg-red-50 text-red-600",
  awaiting_reply: "bg-amber-50 text-amber-700",
  found: "bg-emerald-50 text-emerald-700",
};

function copyToClipboard(text: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
}

function CopyButton({ text, label = "복사" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  if (!text) return null;
  return (
    <button
      type="button"
      onClick={() => {
        copyToClipboard(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
      className="shrink-0 rounded-full border border-violet-200 px-3 py-1 text-xs text-violet-600 transition hover:bg-violet-50"
    >
      {copied ? "복사됐어요" : label}
    </button>
  );
}

/** 접었다 펼 수 있는 문구 블록. 카드 3개 이상이면 전부 펼치면 너무 길어진다. */
function DraftBlock({
  title,
  body,
  copyText,
  defaultOpen = false,
}: {
  title: string;
  body: string;
  copyText: string;
  defaultOpen?: boolean;
}) {
  if (!body) return null;
  return (
    <details open={defaultOpen} className="rounded-2xl bg-violet-50/50 p-3">
      <summary className="cursor-pointer text-sm font-medium text-violet-700">{title}</summary>
      <div className="mt-2">
        <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-gray-700">
          {body}
        </pre>
        <div className="mt-2 flex justify-end">
          <CopyButton text={copyText} />
        </div>
      </div>
    </details>
  );
}

interface InquiryCardProps {
  card: InquiryCardView;
  status: InquiryStatus;
  onStatusChange: (placeId: string, status: InquiryStatus) => void;
  /** 다음에 문의할 곳으로 추천된 카드인지. */
  isRecommended: boolean;
  /** 이 장소의 현재 확률(0~1). 상태 변경 결과가 눈에 보이도록 표시한다. */
  weight: number;
  /** 팔로업 알림 신청 UI. 상태가 문의함/회신대기일 때만 보인다. */
  followUpSlot?: React.ReactNode;
}

export function InquiryCard({
  card,
  status,
  onStatusChange,
  isRecommended,
  weight,
  followUpSlot,
}: InquiryCardProps) {
  const dimmed = status === "not_found";

  return (
    <div
      className={`rounded-3xl bg-white p-4 shadow-card transition ${
        dimmed ? "opacity-60" : ""
      } ${isRecommended ? "ring-2 ring-violet-300" : ""}`}
    >
      {/* 헤더: 장소 + 확률 + 추천 배지 */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-gray-900">{card.placeLabel}</p>
            {isRecommended && (
              <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[11px] font-medium text-white">
                여기부터
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-gray-500">
            {card.institutionLabel} · {card.target}
          </p>
        </div>
        <span className="shrink-0 text-sm font-medium text-violet-600">
          {Math.round(weight * 100)}%
        </span>
      </div>

      {/* 기관 유형이 불확실할 때의 확인 질문 */}
      {card.needsConfirmation && card.confirmQuestion && (
        <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          <span className="font-medium">확인이 필요해요. </span>
          {card.confirmQuestion}
        </p>
      )}

      {/* 추천 채널 */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {card.channels.map((ch) => (
          <span
            key={ch}
            className="rounded-full border border-violet-100 bg-white px-2.5 py-0.5 text-xs text-gray-600"
          >
            {INQUIRY_CHANNEL_LABEL[ch as InquiryChannel] ?? ch}
          </span>
        ))}
      </div>

      {/* 연락처: 출처가 검증된 것만 보여주고, 없으면 대체 안내 */}
      <div className="mt-3 rounded-2xl bg-gray-50 p-3 text-sm">
        {card.contact ? (
          <>
            <p className="font-medium text-gray-800">{card.contact.name}</p>
            {card.contact.phone && (
              <p className="mt-1">
                <a
                  href={`tel:${card.contact.phone.replace(/[^0-9+]/g, "")}`}
                  className="text-violet-600 underline underline-offset-2"
                >
                  {card.contact.phone}
                </a>
              </p>
            )}
            {card.contact.altPhone && (
              <p className="mt-0.5 text-xs text-gray-500">
                또는{" "}
                <a
                  href={`tel:${card.contact.altPhone.replace(/[^0-9+]/g, "")}`}
                  className="text-violet-600 underline underline-offset-2"
                >
                  {card.contact.altPhone}
                </a>
              </p>
            )}
            {card.contact.url && (
              <p className="mt-1">
                <a
                  href={card.contact.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="break-all text-xs text-violet-600 underline underline-offset-2"
                >
                  공식 유실물 안내 페이지
                </a>
              </p>
            )}
            {card.contact.tip && (
              <p className="mt-1.5 text-xs text-gray-600">{card.contact.tip}</p>
            )}
            {/* 출처를 솔직하게 보여준다. URL이면 링크, 아니면 문구 그대로
                ("사용자 제공" 등). 공식 페이지에서 확인하지 않은 번호를
                "출처 확인"이라고 적으면 신뢰도를 과장하게 된다. */}
            <p className="mt-1.5 text-[11px] text-gray-400">
              {card.contact.source.startsWith("http") ? (
                <>
                  <a
                    href={card.contact.source}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline underline-offset-2 hover:text-violet-500"
                  >
                    출처
                  </a>{" "}
                  · {card.contact.verifiedAt} 확인
                </>
              ) : (
                <>
                  출처: {card.contact.source} · {card.contact.verifiedAt} 확인
                </>
              )}{" "}
              · 바뀌었을 수 있으니 통화 전 확인해 주세요
            </p>
          </>
        ) : (
          <p className="text-gray-600">{card.contactNote}</p>
        )}
      </div>

      {/* 운영시간 + 준비물 */}
      <p className="mt-3 text-xs text-gray-500">{card.hours}</p>
      <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs text-gray-500">
        {card.prepare.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
      {card.prepareNote && (
        <p className="mt-2 rounded-2xl bg-violet-50/70 px-3 py-2 text-xs text-violet-700">
          {card.prepareNote}
        </p>
      )}

      {/* 문구 3종 */}
      <div className="mt-4 space-y-2">
        <DraftBlock
          title="전화할 때 읽을 말"
          body={card.phoneScript}
          copyText={card.phoneScript}
          defaultOpen={isRecommended}
        />
        <DraftBlock
          title="문자·이메일 초안"
          body={`제목: ${card.messageSubject}\n\n${card.messageBody}`}
          copyText={`${card.messageSubject}\n\n${card.messageBody}`}
        />
        <DraftBlock
          title="며칠 뒤 다시 문의할 때"
          body={card.followUpMessage}
          copyText={card.followUpMessage}
        />
      </div>
      <p className="mt-2 text-[11px] text-gray-400">
        {"{이름}"}과 {"{연락처}"}는 직접 채워서 보내 주세요. 발송은 대신 하지 않아요.
      </p>

      {/* 진행 상태 */}
      <div className="mt-4 border-t border-violet-50 pt-3">
        <p className="text-xs font-medium uppercase tracking-wide text-violet-400">문의 진행</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {INQUIRY_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onStatusChange(card.placeId, s)}
              aria-pressed={status === s}
              className={`rounded-full px-3 py-1 text-xs transition ${
                status === s
                  ? STATUS_STYLE[s]
                  : "bg-white text-gray-500 ring-1 ring-inset ring-violet-100 hover:bg-violet-50"
              }`}
            >
              {INQUIRY_STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        {affectsProbability(status) && (
          <p className="mt-2 text-[11px] text-gray-500">
            {status === "not_found"
              ? "이 장소의 가능성을 낮추고 다음 후보를 먼저 추천했어요."
              : "찾으셨다니 다행이에요. 이 장소를 1순위로 올렸어요."}
          </p>
        )}
        {followUpSlot}
      </div>
    </div>
  );
}
