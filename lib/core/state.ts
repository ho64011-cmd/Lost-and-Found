// F1->F2 연결: LLM의 ExtractionResult를 CaseState에 반영한다 ([1 Extract] -> [2
// Update] in §5 아키텍처). 장소 매칭/생성/정규화는 결정론적이다.
import type { CaseState, Evidence, ExtractionResult, Place } from "@/lib/types";
import { initializeWeights, normalizePlaces, updatePosterior } from "@/lib/core/posterior";

function normalizeLabel(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

function findMatchingPlace(places: Place[], label: string): Place | undefined {
  const target = normalizeLabel(label);
  return places.find((p) => normalizeLabel(p.label) === target);
}

function makePlaceId(label: string, existing: Place[]): string {
  const base = label.replace(/\s+/g, "-").toLowerCase() || "place";
  let id = base;
  let i = 1;
  while (existing.some((p) => p.id === id)) {
    id = `${base}-${i++}`;
  }
  return id;
}

/**
 * 추출된 장소들을 state.places에 반영한다: 이미 있는 장소는 정정/증거만 갱신,
 * 새 장소는 confidence prior로 추가한 뒤 전체를 재정규화한다.
 */
export function applyExtraction(state: CaseState, extraction: ExtractionResult): CaseState {
  let places = [...state.places];
  const evidence: Partial<Record<string, Evidence>> = {};
  const newPlaceIds: string[] = [];

  for (const ext of extraction.places) {
    const match = findMatchingPlace(places, ext.label);
    if (match) {
      if (ext.evidence) evidence[match.id] = ext.evidence;
      places = places.map((p) =>
        p.id === match.id
          ? {
              ...p,
              kind: ext.kind,
              timeWindow: ext.timeWindow ?? p.timeWindow,
              confidence: ext.confidence,
            }
          : p,
      );
    } else {
      const id = makePlaceId(ext.label, places);
      const newPlace: Place = {
        id,
        kind: ext.kind,
        label: ext.label,
        timeWindow: ext.timeWindow,
        weight: 0, // initializeWeights로 아래에서 채움
        confidence: ext.confidence,
      };
      places = [...places, newPlace];
      newPlaceIds.push(id);
      if (ext.evidence) evidence[id] = ext.evidence;
    }
  }

  if (newPlaceIds.length > 0) {
    const newPlaces = places.filter((p) => newPlaceIds.includes(p.id));
    const newWeights = initializeWeights(newPlaces.map((p) => p.confidence));
    places = places.map((p) => {
      const idx = newPlaceIds.indexOf(p.id);
      return idx >= 0 ? { ...p, weight: newWeights[idx] ?? 0 } : p;
    });
    places = normalizePlaces(places);
  }

  const updatedPlaces =
    Object.keys(evidence).length > 0 ? updatePosterior(places, evidence) : places;

  const route = extraction.route
    .map((label) => findMatchingPlace(updatedPlaces, label)?.id)
    .filter((id): id is string => Boolean(id));

  const item = { ...state.item };
  if (extraction.item.category) item.category = extraction.item.category;
  if (extraction.item.color) item.color = extraction.item.color;
  if (extraction.item.brand) item.brand = extraction.item.brand;
  if (extraction.item.features) item.features = extraction.item.features;
  if (extraction.item.confidenceNote) item.confidenceNote = extraction.item.confidenceNote;

  return {
    ...state,
    places: updatedPlaces,
    route: route.length > 0 ? route : state.route,
    item,
    lostDate: extraction.lostDate ?? state.lostDate,
    region: extraction.region ?? state.region,
    // 한 번 true가 되면 유지된다(사용자가 경로를 다 말했다는 신호는 되돌리지 않는다).
    routeComplete: extraction.routeComplete || state.routeComplete || false,
    turn: state.turn + 1,
  };
}

/**
 * LLM에 넘길 현재 상태 요약. 서버는 사용자 발화 원문을 저장하지 않으므로(F11),
 * 매 요청마다 클라이언트가 보낸 구조화 상태만으로 맥락을 재구성한다.
 */
export function summarizeStateForPrompt(state: CaseState): string {
  const places =
    state.places.length > 0
      ? state.places
          .map((p) => `${p.label}(${p.kind}, 확률 ${p.weight.toFixed(2)})`)
          .join(", ")
      : "없음";
  const route =
    state.route.length > 0
      ? state.route
          .map((id) => state.places.find((p) => p.id === id)?.label ?? id)
          .join(" -> ")
      : "없음";
  const item =
    [state.item.category, state.item.color, state.item.brand].filter(Boolean).join("/") ||
    "없음";
  return `장소 가설: ${places}\n이동 순서: ${route}\n물건 정보: ${item}`;
}
