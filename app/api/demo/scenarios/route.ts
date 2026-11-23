// GET /api/demo/scenarios (§9, F9). 데모 시나리오 목록(발화 스크립트 포함)을 반환한다.
import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export async function GET() {
  const text = readFileSync(join(process.cwd(), "demo", "scenarios.json"), "utf-8");
  const scenarios = JSON.parse(text) as Array<{ id: string; title: string; script: string[] }>;
  return NextResponse.json({
    scenarios: scenarios.map((s) => ({ id: s.id, title: s.title, script: s.script })),
  });
}
