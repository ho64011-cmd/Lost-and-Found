// F4: 재구성 타임라인. 장소 가설을 확률 막대와 함께 보여주고, route가 있으면
// 이동 순서 화살표를 표시한다. 확신 낮은 노드는 점선 테두리 (PRD §4 F4).
"use client";

import type { Place } from "@/lib/types";

const KIND_ICON: Record<string, string> = {
  cafe: "☕",
  store: "🏬",
  restaurant: "🍽️",
  private_place: "🏠",
  subway_station: "🚉",
  subway_car: "🚇",
  bus: "🚌",
  airport: "✈️",
  street: "🛣️",
  public_facility: "🏛️",
  other: "📍",
};

export function Timeline({ places, route }: { places: Place[]; route: string[] }) {
  if (places.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        대화를 시작하면 장소 가설이 여기에 표시돼요.
      </p>
    );
  }

  const sorted = [...places].sort((a, b) => b.weight - a.weight);
  const routePlaces = route
    .map((id) => places.find((p) => p.id === id))
    .filter((p): p is Place => Boolean(p));

  return (
    <div className="space-y-4">
      {routePlaces.length >= 2 && (
        <div className="flex flex-wrap items-center gap-1 text-sm text-gray-600">
          {routePlaces.map((p, i) => (
            <span key={p.id} className="flex items-center gap-1">
              <span>
                {KIND_ICON[p.kind] ?? "📍"} {p.label}
              </span>
              {i < routePlaces.length - 1 && <span className="text-gray-300">→</span>}
            </span>
          ))}
        </div>
      )}
      <ul className="space-y-2">
        {sorted.map((p) => (
          <li
            key={p.id}
            className={`rounded-lg border p-3 ${
              p.confidence === "low" ? "border-dashed border-gray-300" : "border-gray-200"
            }`}
          >
            <div className="flex items-center justify-between text-sm">
              <span>
                {KIND_ICON[p.kind] ?? "📍"} {p.label}
              </span>
              <span className="text-gray-500">{Math.round(p.weight * 100)}%</span>
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                style={{ width: `${Math.round(p.weight * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
