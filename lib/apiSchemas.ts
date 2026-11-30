// API 라우트 공통 요청 검증 스키마 (§9). 여러 라우트(/api/chat, /api/plan,
// /api/search, /api/guide)가 CaseState 구조를 공유하므로 한 곳에 둔다.
import { z } from "zod";
import { CONFIDENCE_LEVELS, PLACE_KINDS } from "@/lib/schema";

export const TimeWindowSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  fuzzy: z.boolean(),
});

export const PlaceSchema = z.object({
  id: z.string(),
  kind: z.enum(PLACE_KINDS),
  label: z.string(),
  timeWindow: TimeWindowSchema.optional(),
  weight: z.number(),
  confidence: z.enum(CONFIDENCE_LEVELS),
});

export const SearchChannelSchema = z.enum(["portal_lostfund", "police_found_item"]);

export const ChannelPlanSchema = z.object({
  place: PlaceSchema,
  channels: z.array(SearchChannelSchema),
  isPrimary: z.boolean(),
});

export const ManualPlanSchema = z.object({
  place: PlaceSchema,
  guideTarget: z.string(),
});

export const SearchPlanSchema = z.object({
  auto: z.array(ChannelPlanSchema),
  manual: z.array(ManualPlanSchema),
});

export const CaseStateSchema = z.object({
  places: z.array(PlaceSchema),
  route: z.array(z.string()),
  item: z.object({
    category: z.string().optional(),
    color: z.string().optional(),
    brand: z.string().optional(),
    features: z.array(z.string()).optional(),
    confidenceNote: z.string().optional(),
  }),
  lostDate: TimeWindowSchema.optional(),
  region: z.string().optional(),
  asked: z.array(
    z.object({ id: z.string(), text: z.string(), reason: z.string(), answer: z.string().optional() }),
  ),
  turn: z.number(),
  status: z.enum(["collecting", "planning", "done"]),
  routeComplete: z.boolean().default(false),
});
