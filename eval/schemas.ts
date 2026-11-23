// F10 평가 하네스 전용 zod 스키마 (true story 합성, 사용자 시뮬레이터).
// 프로덕션 lib/schema.ts와 분리해 평가 전용 관심사를 섞지 않는다.
import { z } from "zod";
import { PLACE_KINDS } from "@/lib/schema";

export const TrueStorySchema = z.object({
  route: z.array(z.object({ kind: z.enum(PLACE_KINDS), label: z.string() })).min(1).max(3),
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
