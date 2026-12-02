// F5/F6/F7 결과 화면. 탭 2개: 자동 탐색 결과 / 직접 문의 필요. 빈 상태·오류
// 상태를 항상 보여준다 (PRD §10, F5 AC2).
"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { ChannelStatus, SearchQuery } from "@/lib/sources/types";
import type { InquiryStatus, Place } from "@/lib/types";
import { InquiryCard, type InquiryCardView } from "@/components/InquiryCard";
import { allRuledOut, nextPlaceToContact } from "@/lib/core/inquiry";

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

interface ResultsScreenProps {
  candidates: CandidateView[];
  channelStatus: Record<string, ChannelStatus>;
  manualPlaceCount: number;
  /** F9 기관별 문의 카드. 예전의 guideScripts(전화 스크립트 하나)를 대체한다. */
  inquiryCards: InquiryCardView[];
  /** 문의 상태를 반영해 재계산된 장소 가설. 카드 정렬·확률 표시에 쓴다. */
  places: Place[];
  inquiryStatuses: Record<string, InquiryStatus>;
  onInquiryStatusChange: (placeId: string, status: InquiryStatus) => void;
  /** 카드별 팔로업 알림 UI. page.tsx가 주입한다(상태 저장 위치가 거기라서). */
  renderFollowUp?: (card: InquiryCardView, status: InquiryStatus) => ReactNode;
  autoError: string | null;
  manualError: string | null;
  watchQuery: SearchQuery;
  /** 알림 구독이 만들어지면 호출된다. 재문의 안내 예약이 이 구독에 묶인다. */
  onSubscribed?: (id: string) => void;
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

// 경찰청 유실물 포털. 이 앱이 쓰는 API의 이미지 URL이
// minwon24.police.go.kr/lost112/... 로 내려오는 것으로 확인된 공식 포털이다.
// 내부 상세 경로는 바뀔 수 있어 루트만 링크한다.
const LOST112_URL = "https://www.lost112.go.kr";

/**
 * 자동 탐색 결과가 0건일 때 보여주는 "다음 행동" 안내.
 *
 * 예전에는 "직접 문의 필요 탭을 확인해 주세요"라고만 했는데, 그 탭도 비어
 * 있는 경우가 많아 사용자가 아무것도 할 수 없는 막다른 길이 됐다
 * (PRD §2 "결과가 없어도 사용자가 다음 행동을 얻을 것").
 */
function NoResultsGuide({ region }: { region?: string }) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-card">
      <p className="font-medium text-gray-900">
        {region
          ? `'${region}' 근처 보관처에서는 아직 등록된 습득물이 없어요.`
          : "조건에 맞는 후보를 아직 찾지 못했어요."}
      </p>
      <p className="mt-1 text-xs text-gray-500">
        없다고 끝난 게 아니에요. 습득물은 보통 발견 후 며칠이 지나야 등록돼요.
      </p>

      <p className="mt-4 text-xs font-medium uppercase tracking-wide text-violet-400">
        지금 해볼 수 있는 것
      </p>
      <ol className="mt-2 space-y-2 text-sm text-gray-700">
        <li>
          <span className="font-medium">1. 잃어버린 장소에 먼저 전화해 보세요.</span>
          <br />
          <span className="text-gray-500">
            역 고객센터·매장·버스 회사에 며칠 보관했다가 경찰로 넘기는 경우가 많아, 아직
            그곳에 있을 가능성이 큽니다.
          </span>
        </li>
        <li>
          <span className="font-medium">2. 경찰청 유실물 포털에서 직접 찾아보기</span>
          <br />
          <a
            href={LOST112_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="text-violet-600 underline underline-offset-2 hover:text-violet-700"
          >
            lost112.go.kr 열기
          </a>
          <span className="text-gray-500"> — 이 서비스가 조회하는 원본 데이터입니다.</span>
        </li>
        <li>
          <span className="font-medium">3. 아래에서 알림을 켜 두세요.</span>
          <br />
          <span className="text-gray-500">
            새로 등록되는 습득물을 매일 다시 확인해, 조건에 맞는 게 올라오면 메일로 알려
            드려요.
          </span>
        </li>
      </ol>
    </div>
  );
}

function NotifyCard({
  watchQuery,
  onSubscribed,
}: {
  watchQuery: SearchQuery;
  /** 구독 id를 위로 올린다. 재문의 안내 예약이 이 구독에 묶인다(F9). */
  onSubscribed?: (id: string) => void;
}) {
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
        id?: string;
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
      if (data.id) onSubscribed?.(data.id);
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
  inquiryCards,
  places,
  inquiryStatuses,
  onInquiryStatusChange,
  renderFollowUp,
  autoError,
  manualError,
  watchQuery,
  onSubscribed,
}: ResultsScreenProps) {
  const [tab, setTab] = useState<"auto" | "manual">("auto");
  const visibleChannelStatus = Object.entries(channelStatus).filter(
    ([, status]) => status !== "skipped",
  );

  const weightOf = (placeId: string) => places.find((p) => p.id === placeId)?.weight ?? 0;
  // "없음"으로 배제된 카드는 아래로 내리고, 나머지는 확률 높은 순으로 보여준다.
  // 상태를 바꾸면 순서가 즉시 바뀌어 다음 후보가 위로 올라온다(완료기준 4).
  const sortedCards = [...inquiryCards].sort((a, b) => weightOf(b.placeId) - weightOf(a.placeId));
  const recommended = nextPlaceToContact(places, inquiryStatuses);
  const everythingRuledOut = allRuledOut(
    places.filter((p) => inquiryCards.some((c) => c.placeId === p.id)),
    inquiryStatuses,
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
            <NoResultsGuide region={watchQuery.regionCode} />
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
          {inquiryCards.length === 0 && !manualError && (
            <div className="rounded-2xl bg-white p-4 text-sm shadow-card">
              <p className="text-gray-700">
                따로 문의 안내를 만들 장소가 없어요. 말씀하신 곳은 모두 자동 탐색으로
                확인했습니다.
              </p>
              <p className="mt-1 text-xs text-gray-500">
                찾는 물건이 안 보이면 &quot;자동 탐색 결과&quot; 탭의 안내를 따라 잃어버린
                장소에 직접 연락해 보세요.
              </p>
            </div>
          )}

          {inquiryCards.length > 0 && (
            <p className="rounded-2xl bg-violet-50/70 px-4 py-2.5 text-xs text-violet-700">
              확률이 높은 곳부터 문의해 보세요. 결과를 &quot;없음&quot;으로 남기면 다음
              후보를 다시 추천해 드려요.
            </p>
          )}

          {/* 모든 후보를 확인했는데도 못 찾은 경우 - 막다른 길로 끝내지 않는다. */}
          {everythingRuledOut && (
            <div className="rounded-2xl bg-white p-4 shadow-card">
              <p className="text-sm font-medium text-gray-900">
                말씀하신 곳은 모두 확인하셨네요.
              </p>
              <p className="mt-1 text-xs text-gray-500">
                습득물은 보통 며칠 뒤에 등록되거나 경찰로 인계돼요. 아래에서 알림을 켜
                두시면 새로 올라오는 것을 매일 다시 확인해 알려 드려요. 혹시 떠오르지
                않았던 장소가 있다면 &quot;처음으로&quot;에서 다시 되짚어 볼 수도 있어요.
              </p>
            </div>
          )}

          {sortedCards.map((card) => {
            const status = inquiryStatuses[card.placeId] ?? "not_contacted";
            return (
              <InquiryCard
                key={card.placeId}
                card={card}
                status={status}
                onStatusChange={onInquiryStatusChange}
                isRecommended={recommended?.id === card.placeId}
                weight={weightOf(card.placeId)}
                followUpSlot={renderFollowUp?.(card, status)}
              />
            );
          })}
        </div>
      )}

      <NotifyCard watchQuery={watchQuery} onSubscribed={onSubscribed} />
    </div>
  );
}
