// F10 평가용 검색 시뮬레이터.
//
// 왜 필요한가: 예전 평가는 두 방식(baseline/proposed)에게 **이미 분류로 좁혀진
// 같은 후보 풀**을 주고 순위만 비교했다. 그러면 이 제품이 실제로 개선하는
// 단계 - "대화로 지역을 알아내서 검색 범위를 좁히는 것" - 이 평가에서 아예
// 빠진다. 그래서 Hit@5가 양쪽 100%로 천장에 붙어 아무 차이도 보이지 않았다.
//
// 이 모듈은 고정된 레코드 풀 위에서 실제 어댑터(lib/sources/police.ts)와 같은
// 규칙으로 검색을 재현한다. 네트워크를 쓰지 않아 공짜이고 결정론적이면서,
// 질의 생성과 지역 해석은 **프로덕션 코드 그대로** 쓴다.
import type { LostItemRecord } from "@/lib/types";
import type { SearchQuery } from "@/lib/sources/types";
import { buildLocationCandidates } from "@/lib/sources/police";

export interface RetrievalResult {
  records: LostItemRecord[];
  /** 실제로 적중한 DEP_PLACE 후보. 지역 조건 없이 조회했으면 undefined. */
  usedLocation?: string;
  /** 지역을 말했지만 그 근처에 아무것도 없어 빈 결과가 된 경우 true. */
  narrowedToEmpty: boolean;
}

function norm(s: string | undefined): string {
  return (s ?? "").replace(/\s+/g, "").toLowerCase();
}

/** PRDT_NM은 물품명 부분일치다. 레코드의 물품명/분류 어느 쪽이든 걸리면 통과. */
function matchesCategory(record: LostItemRecord, category: string | undefined): boolean {
  if (!category) return true;
  const q = norm(category);
  if (!q) return true;
  return norm(record.name).includes(q) || norm(record.category).includes(q);
}

/** DEP_PLACE는 보관장소 부분일치다. */
function matchesDepPlace(record: LostItemRecord, depPlace: string): boolean {
  return norm(record.storagePlace).includes(norm(depPlace));
}

/**
 * lib/sources/police.ts의 search()와 같은 순서로 동작한다:
 * 지역 후보를 좁은 것부터 시도해 결과가 나오면 거기서 멈추고, 구체적인 지역을
 * 말했는데 전부 0건이면 전국으로 넓히지 않고 빈 결과를 반환한다.
 */
export function retrieveFromPool(pool: LostItemRecord[], query: SearchQuery): RetrievalResult {
  const byCategory = pool.filter((r) => matchesCategory(r, query.category));
  const { candidates, hasSpecificLocation } = buildLocationCandidates(query);

  for (const candidate of candidates) {
    const narrowed = byCategory.filter((r) => matchesDepPlace(r, candidate));
    if (narrowed.length > 0) {
      return { records: narrowed, usedLocation: candidate, narrowedToEmpty: false };
    }
  }

  if (hasSpecificLocation) {
    // 구체적 지역을 말했는데 그 근처엔 없음 - 먼 지역 결과로 바꿔치기하지 않는다.
    return { records: [], narrowedToEmpty: true };
  }

  // 지역 단서가 없으면 분류만으로 전국 조회 (= 대화 없이 검색했을 때의 상황).
  return { records: byCategory, narrowedToEmpty: false };
}
