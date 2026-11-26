// F10 §11.1: 경찰청 습득물 API에서 레코드 풀을 수집해 eval/fixtures/records.json에
// 저장한다. 실행: npm run eval:collect
//
// 풀이 작으면 평가가 의미를 잃는다. 분류별 8건만 모았을 때는 방해 후보가 너무
// 적어서 baseline도 전부 상위 5건 안에 target을 넣었고, Hit@5가 양쪽 100%로
// 천장에 붙어 두 방식의 차이가 보이지 않았다.
//
// 그래서 두 축으로 넓게 모은다:
//   ① 분류별 전국 조회 - 전국 각지의 보관처가 섞인다.
//   ② 분류 × 주요 자치구 조회 - 같은 지역 안의 동종 물건을 두텁게 쌓는다.
//      지역으로 좁혔을 때도 "그 지역 안에서 고르는" 난이도가 유지되어야,
//      지역을 알아낸 것만으로 거저 맞히는 평가가 되지 않는다.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { policeSource } from "@/lib/sources/police";
import type { LostItemRecord } from "@/lib/types";

const CATEGORIES = ["지갑", "이어폰", "우산", "가방", "휴대폰", "시계", "안경", "모자", "장갑", "목도리"];

/** 같은 분류의 후보가 지역별로 쌓이도록 하는 조회 축. */
const REGIONS = ["서울강남", "서울마포", "서울송파", "서울영등포", "신당"];

async function collect(
  bySourceId: Map<string, LostItemRecord>,
  label: string,
  query: { category: string; regionCode?: string },
): Promise<void> {
  const result = await policeSource.search(query);
  if (result.status === "ok") {
    for (const record of result.records) bySourceId.set(record.sourceId, record);
    console.log(`  ${label}: ${result.records.length}건 (누적 ${bySourceId.size})`);
  } else {
    console.warn(`  ${label}: ${result.status} ${result.error ?? ""}`);
  }
}

async function main() {
  const bySourceId = new Map<string, LostItemRecord>();

  console.log("① 분류별 전국 조회");
  for (const category of CATEGORIES) {
    await collect(bySourceId, category, { category });
  }

  console.log("② 분류 × 지역 조회");
  for (const category of CATEGORIES) {
    for (const regionCode of REGIONS) {
      await collect(bySourceId, `${category}/${regionCode}`, { category, regionCode });
    }
  }

  const records = Array.from(bySourceId.values());
  const outPath = join(process.cwd(), "eval", "fixtures", "records.json");
  writeFileSync(outPath, JSON.stringify(records, null, 2));

  const places = new Set(records.map((r) => r.storagePlace).filter(Boolean));
  console.log(`\n${records.length}건 저장됨 (보관처 ${places.size}곳) -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
