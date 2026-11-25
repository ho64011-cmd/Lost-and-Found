// F9 AC: npm run demo:verify — 데모 시나리오 3건의 정답 레코드가 실제 API 기준
// 상위 5건에 포함되는지 검증한다. 시연 직전에 반드시 재실행할 것 (데이터가 날마다
// 갱신되므로 과거에 통과했어도 당일 다시 확인해야 한다).
import scenariosData from "./scenarios.json" with { type: "json" };
import { policeSource } from "@/lib/sources/police";
import { scoreCandidateAttributes } from "@/lib/llm";
import { rankCandidates, type RankInput } from "@/lib/core/rank";
import type { ItemAttributes, LostItemRecord } from "@/lib/types";

interface Scenario {
  id: string;
  title: string;
  script: string[];
  expectedItem: ItemAttributes;
  /**
   * 대화를 마쳤을 때 CaseState에 남는 장소 라벨. 실제 앱은 이 값으로 검색
   * 범위를 좁히므로(lib/sources/types.ts buildSearchQuery), 검증도 같은
   * 조건으로 해야 의미가 있다. 분류만으로 전국 조회하면 새 습득물이 쌓일
   * 때마다 타겟이 상위 20건 밖으로 밀려 매일 실패한다.
   */
  expectedPlaceLabels: string[];
  targetSourceId: string;
  verifiedAt: string;
  snapshot: LostItemRecord;
}

const scenarios = scenariosData as Scenario[];

async function verifyScenario(scenario: Scenario): Promise<{ ok: boolean; detail: string }> {
  const result = await policeSource.search({
    category: scenario.expectedItem.category,
    placeLabels: scenario.expectedPlaceLabels,
  });
  if (result.status === "failed") {
    return { ok: false, detail: `API 조회 실패: ${result.error} (스냅샷 폴백 필요)` };
  }
  if (result.records.length === 0) {
    return { ok: false, detail: "API 응답은 성공했지만 후보가 0건입니다." };
  }

  const attrScores = await scoreCandidateAttributes(
    scenario.expectedItem,
    result.records.map((r) => ({
      sourceId: r.sourceId,
      name: r.name,
      category: r.category,
      color: r.color,
      description: r.description,
    })),
  );
  const scoreMap = new Map(attrScores.scores.map((s) => [s.sourceId, s]));

  const inputs: RankInput[] = result.records.map((record) => {
    const scored = scoreMap.get(record.sourceId);
    return { record, attrScore: scored?.attrScore ?? 0, rationale: scored?.rationale ?? "" };
  });

  const top5 = rankCandidates(inputs, [], undefined).slice(0, 5);
  const found = top5.some((c) => c.record.sourceId === scenario.targetSourceId);

  if (found) {
    const rank = top5.findIndex((c) => c.record.sourceId === scenario.targetSourceId) + 1;
    return { ok: true, detail: `상위 5건 중 ${rank}위로 포함됨 (전체 후보 ${result.records.length}건)` };
  }
  return {
    ok: false,
    detail: `상위 5건에 없음 (전체 후보 ${result.records.length}건) - 스냅샷으로 교체 필요`,
  };
}

async function main() {
  console.log(`데모 시나리오 검증 (${scenarios.length}건)\n`);
  let allPassed = true;

  for (const scenario of scenarios) {
    process.stdout.write(`- ${scenario.title} (${scenario.id}) ... `);
    try {
      const { ok, detail } = await verifyScenario(scenario);
      console.log(ok ? `통과 — ${detail}` : `실패 — ${detail}`);
      if (!ok) allPassed = false;
    } catch (err) {
      console.log(`오류 — ${err instanceof Error ? err.message : String(err)}`);
      allPassed = false;
    }
  }

  console.log();
  if (allPassed) {
    console.log("모든 시나리오 통과. 시연 준비 완료.");
  } else {
    console.log("일부 시나리오 실패. 시연 전 demo/scenarios.json을 갱신하세요.");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
