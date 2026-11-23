// F10 §11.4: LLM 응답 캐시. 같은 입력에 대해 재실행 시 동일 결과를 재사용해
// 재현성을 확보하고 비용을 줄인다. eval/cache/는 .gitignore 대상(§17.2).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CACHE_DIR = join(process.cwd(), "eval", "cache");

function cacheFile(name: string, input: unknown): string {
  const hash = createHash("sha256").update(`${name}:${JSON.stringify(input)}`).digest("hex");
  return join(CACHE_DIR, `${name}-${hash}.json`);
}

export async function cached<T>(name: string, input: unknown, fn: () => Promise<T>): Promise<T> {
  if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
  const file = cacheFile(name, input);
  if (existsSync(file)) {
    return JSON.parse(readFileSync(file, "utf-8")) as T;
  }
  const result = await fn();
  writeFileSync(file, JSON.stringify(result));
  return result;
}
