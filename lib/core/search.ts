// F6: 검색 실행 오케스트레이션. 채널별 API 호출은 병렬(Promise.allSettled)로
// 수행해 한 채널 실패가 전체를 막지 않는다 (PRD §4 F6).
import type { CaseState, LostItemRecord, RankedCandidate } from "@/lib/types";
import type { ChannelPlan } from "@/lib/core/routing";
import type { SearchChannel } from "@/config/routing";
import type { ChannelStatus, LostItemSource } from "@/lib/sources/types";
import { buildSearchQuery } from "@/lib/sources/types";
import { policeSource } from "@/lib/sources/police";
import { portalSource } from "@/lib/sources/portal";
import { rankCandidates, type RankInput } from "@/lib/core/rank";
import { scoreCandidateAttributes } from "@/lib/llm";

const SOURCES: Record<SearchChannel, LostItemSource> = {
  police_found_item: policeSource,
  portal_lostfund: portalSource,
};

/**
 * LLM 배치 채점 비용/지연을 제한하기 위한 후보 상한. 평가 하네스도 같은 값을
 * 써야 실제 동작과 같은 조건이 된다(eval/run.ts).
 */
export const MAX_CANDIDATES_FOR_SCORING = 30;

export interface SearchExecutionResult {
  candidates: RankedCandidate[];
  channelStatus: Record<string, ChannelStatus>;
}

/**
 * 자동 탐색 계획(plan.auto)에 포함된 채널마다 한 번씩 병렬로 조회하고, 전체
 * 후보를 LLM 속성 점수 + 결정론적 time/place 점수로 랭킹해 상위 5건을 반환한다.
 * API/LLM 중 어느 한쪽이 실패해도 빈 화면 대신 가능한 결과를 반환한다 (AC2).
 */
export async function executeSearch(
  state: CaseState,
  autoPlan: ChannelPlan[],
): Promise<SearchExecutionResult> {
  const channels = Array.from(new Set(autoPlan.flatMap((p) => p.channels)));
  const query = buildSearchQuery(state);

  const settled = await Promise.allSettled(channels.map((channel) => SOURCES[channel].search(query)));

  const channelStatus: Record<string, ChannelStatus> = {};
  const allRecords: LostItemRecord[] = [];

  settled.forEach((result, i) => {
    const channel = channels[i];
    if (!channel) return;
    if (result.status === "fulfilled") {
      channelStatus[channel] = result.value.status;
      allRecords.push(...result.value.records);
    } else {
      channelStatus[channel] = "failed";
    }
  });

  if (allRecords.length === 0) {
    return { candidates: [], channelStatus };
  }

  const scoringTargets = allRecords.slice(0, MAX_CANDIDATES_FOR_SCORING);

  let scoreMap = new Map<string, { attrScore: number; rationale: string }>();
  try {
    const attrScores = await scoreCandidateAttributes(
      state.item,
      scoringTargets.map((r) => ({
        sourceId: r.sourceId,
        name: r.name,
        category: r.category,
        color: r.color,
        description: r.description,
      })),
    );
    scoreMap = new Map(attrScores.scores.map((s) => [s.sourceId, s]));
  } catch (err) {
    // LLM 채점 실패 시에도 time/place 점수만으로 결과를 계속 제공한다 (빈 화면 금지).
    // 사용자 발화 원문은 남기지 않고 기술적 오류만 기록한다 (F11).
    console.error("[executeSearch] scoreCandidateAttributes 실패:", err);
  }

  const inputs: RankInput[] = scoringTargets.map((record) => {
    const scored = scoreMap.get(record.sourceId);
    return {
      record,
      attrScore: scored?.attrScore ?? 0,
      rationale: scored?.rationale ?? "",
    };
  });

  const ranked = rankCandidates(inputs, state.places, state.lostDate);
  return { candidates: ranked.slice(0, 5), channelStatus };
}
