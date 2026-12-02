// F9: 기관 연락처 조회. data/contacts.json을 읽어 장소/기관 유형에 맞는 항목을
// 찾는다.
//
// 설계 원칙: 연락처는 "있으면 보여주고, 없으면 안내로 대체"한다. 전화번호를
// 지어내면 사용자가 엉뚱한 곳에 전화를 걸게 되므로, 검증된 출처(source)와
// 확인일자(verifiedAt)가 있는 항목만 신뢰한다. 파일이 없거나 비어 있거나
// 깨져 있어도 앱은 정상 동작해야 한다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { InstitutionType } from "@/config/institutions";
import { INSTITUTION_TYPES } from "@/config/institutions";

const ContactSchema = z.object({
  institutionType: z.enum(INSTITUTION_TYPES),
  name: z.string().min(1),
  /** 장소 라벨·사용자 진술에 이 중 하나가 들어 있으면 이 기관으로 본다. */
  match: z.array(z.string().min(1)).default([]),
  phone: z.string().optional(),
  /** 보조 번호. 기관이 대표번호를 둘 이상 안내하는 경우가 있다. */
  altPhone: z.string().optional(),
  url: z.string().optional(),
  hours: z.string().optional(),
  /** 문의 전에 알아두면 좋은 그 기관만의 안내 (예: ARS 단계). */
  tip: z.string().optional(),
  /**
   * 이 연락처의 출처. URL이면 화면에서 링크로 보여주고, 아니면 설명 문구로
   * 그대로 보여준다("사용자 제공" 등). 출처가 없는 항목은 신뢰하지 않는다.
   */
  source: z.string().min(1),
  /** 확인 일자 (YYYY-MM-DD). 오래된 정보임을 화면에 밝히기 위해 쓴다. */
  verifiedAt: z.string().min(1),
});

export type InstitutionContact = z.infer<typeof ContactSchema>;

const FileSchema = z.object({
  contacts: z.array(ContactSchema).default([]),
});

/** 연락처 데이터가 없을 때 화면에 대신 보여줄 안내. 지어낸 번호보다 낫다. */
export const CONTACT_FALLBACK_NOTE =
  "연락처는 확인된 자료가 없어 비워 두었어요. 기관 공식 홈페이지나 114(전화번호 안내)에서 확인해 주세요.";

let cached: InstitutionContact[] | null = null;

function normalize(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/**
 * 연락처 목록을 읽는다. 어떤 이유로든 읽거나 검증하지 못하면 빈 배열을
 * 돌려준다 - 연락처가 없는 것은 정상 상태이고, 이것 때문에 문의 카드 전체가
 * 실패하면 안 된다.
 */
export function loadContacts(): InstitutionContact[] {
  if (cached) return cached;
  try {
    const raw = readFileSync(join(process.cwd(), "data", "contacts.json"), "utf-8");
    const parsed = FileSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      // 한 항목이 깨져도 파일 전체가 무효가 되는 것을 막는다.
      console.error("[contacts] data/contacts.json 형식 오류 - 연락처 없이 진행합니다.");
      cached = [];
      return cached;
    }
    cached = parsed.data.contacts;
  } catch {
    // 파일이 없는 것도 정상(배포본에 포함되지 않은 경우 등).
    cached = [];
  }
  return cached;
}

/** 테스트에서 파일을 바꿔 읽히게 하기 위한 캐시 초기화. */
export function resetContactsCache(): void {
  cached = null;
}

/**
 * 장소 라벨과 사용자 진술에서 기관 연락처를 찾는다.
 *
 * match 토큰이 라벨·진술 어디에든 들어 있으면 매칭한다("2호선 지하철"이라는
 * 라벨은 match:["2호선"] 항목에 걸린다). 같은 유형 안에서 여러 개가 걸리면
 * 더 구체적인 것(긴 토큰이 걸린 것)을 고른다.
 */
export function findContact(
  institutionType: InstitutionType,
  placeLabel: string,
  extraContext = "",
): InstitutionContact | undefined {
  const haystack = normalize(`${placeLabel} ${extraContext}`);
  let best: { contact: InstitutionContact; tokenLength: number } | undefined;

  for (const contact of loadContacts()) {
    if (contact.institutionType !== institutionType) continue;
    for (const token of contact.match) {
      const needle = normalize(token);
      if (!needle || !haystack.includes(needle)) continue;
      if (!best || needle.length > best.tokenLength) {
        best = { contact, tokenLength: needle.length };
      }
    }
  }

  return best?.contact;
}

/** 연락처를 화면에 표시할 수 있는지. 번호도 URL도 없으면 보여줄 게 없다. */
export function hasDisplayableContact(contact: InstitutionContact | undefined): boolean {
  return Boolean(contact && (contact.phone || contact.url));
}
