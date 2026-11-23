// F10 §11.1: 경찰청 습득물 API에서 레코드 풀을 수집해 eval/fixtures/records.json에
// 저장한다. 여러 분류로 넓게 조회해 방해 후보 풀(distractor pool)을 함께 만든다.
// 실행: npm run eval:collect
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { policeSource } from "@/lib/sources/police";
import type { LostItemRecord } from "@/lib/types";

const CATEGORIES = ["지갑", "이어폰", "우산", "가방", "휴대폰", "시계", "안경", "모자", "장갑", "목도리"];

async function main() {
  const bySourceId = new Map<string, LostItemRecord>();

  const PER_CATEGORY_CAP = 8;

  for (const category of CATEGORIES) {
    const result = await policeSource.search({ category });
    if (result.status === "ok") {
      for (const record of result.records.slice(0, PER_CATEGORY_CAP)) {
        bySourceId.set(record.sourceId, record);
      }
    } else {
      console.warn(`[${category}] 조회 실패: ${result.error}`);
    }
  }

  const records = Array.from(bySourceId.values());
  const outPath = join(process.cwd(), "eval", "fixtures", "records.json");
  writeFileSync(outPath, JSON.stringify(records, null, 2));
  console.log(`${records.length}건 저장됨 -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
