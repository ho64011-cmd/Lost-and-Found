// F10 평가 하네스 전용 zod 스키마 (true story 합성, 사용자 시뮬레이터).
// 프로덕션 lib/schema.ts와 분리해 평가 전용 관심사를 섞지 않는다.
import { z } from "zod";
import { PLACE_KINDS } from "@/lib/schema";

export const TrueStorySchema = z.object({
  route: z.array(z.object({ kind: z.enum(PLACE_KINDS), label: z.string() })).min(1).max(3),
  /**
   * 사건이 일어난 동네(예: "신당동", "강남역 근처"). 보관 경찰서에서 역산해
   * 만든다 - 실제로 그 물건이 보관된 관할과 이야기가 어긋나면, 지역을 제대로
   * 알아낸 쪽이 오히려 손해를 보는 잘못된 평가가 된다.
   */
  region: z.string(),
  lostDate: z.object({ from: z.string(), to: z.string() }),
  item: z.object({
    category: z.string(),
    color: z.string().optional(),
    brand: z.string().optional(),
    features: z.array(z.string()).optional(),
  }),
});

export type TrueStory = z.infer<typeof TrueStorySchema>;

export const UserReplySchema = z.object({
  message: z.string(),
});

export type UserReply = z.infer<typeof UserReplySchema>;
