import { z } from "zod";
import { personaSchema, type CoachingPersona } from "./personas";

export const providerSchema = z.enum(["ANTHROPIC", "OPENAI", "DEEPSEEK"]);
export type CoachingProvider = z.infer<typeof providerSchema>;
export const PROVIDERS = {
  ANTHROPIC: { label: "Anthropic (Claude)", model: "claude-haiku-4-5", key: "ANTHROPIC_API_KEY" },
  OPENAI: { label: "OpenAI (GPT)", model: "gpt-5.4-mini", key: "OPENAI_API_KEY" },
  DEEPSEEK: { label: "DeepSeek", model: "deepseek-flash", key: "DEEPSEEK_API_KEY" },
} as const;
export const COACHING_MODELS = {
  ANTHROPIC: [
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
    { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
    { id: "claude-opus-4-6", label: "Claude Opus 4.6" },
  ],
  OPENAI: [
    { id: "gpt-6-astra", label: "GPT-6 Astra" },
    { id: "gpt-6.1-sol", label: "GPT-6.1 Sol" },
    { id: "gpt-6-sol", label: "GPT-6 Sol" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
    { id: "gpt-5.4-mini", label: "GPT-5.4 mini" },
    { id: "gpt-5.4-nano", label: "GPT-5.4 nano" },
    { id: "gpt-5.4", label: "GPT-5.4" },
  ],
  DEEPSEEK: [
    { id: "deepseek-flash", label: "DeepSeek Flash" },
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  ],
} as const;

export function resolveCoachingModel(provider: CoachingProvider, model?: string | null): string {
  providerSchema.parse(provider);
  const selected = model ?? PROVIDERS[provider].model;
  if (!COACHING_MODELS[provider].some(option => option.id === selected)) {
    throw new Error("Choose a supported model for the selected provider.");
  }
  return selected;
}

export const coachingSelectionSchema = z.object({ provider: providerSchema, model: z.string().optional(), persona: personaSchema.optional(), enabled: z.boolean().optional() }).strict()
  .superRefine(({ provider, model }, ctx) => {
    if (model !== undefined && !COACHING_MODELS[provider].some(option => option.id === model)) {
      ctx.addIssue({ code: "custom", path: ["model"], message: "Choose a supported model for the selected provider." });
    }
  }).transform(({ provider, model, persona, enabled }) => ({ provider, model: resolveCoachingModel(provider, model), ...(persona ? { persona } : {}), ...(enabled === undefined ? {} : { enabled }) }));
/** What a request for a turned-off AI feature is answered with. */
export const COACHING_DISABLED_MESSAGE = "AI coaching is turned off in Settings.";
export interface CoachingSelection {
  /** False when the user turned AI coaching off: reviews use the engine alone and no provider is called. */
  enabled: boolean;
  provider: CoachingProvider;
  model: string;
  persona: CoachingPersona;
}
export const DEFAULT_PROVIDER: CoachingProvider = "ANTHROPIC";
export const COACHING_LEASE_MS = 300_000;
export const PROVIDER_TIMEOUT_MS = 120_000;
export const COACHING_DEADLINE_MS = 150_000;
export const PROVIDER_MAX_RETRIES = 0;
export type PersonalKeys = Partial<Record<CoachingProvider, { lastFour: string; readable: boolean }>>;
export interface CoachingSettings extends CoachingSelection {
  /** True when the user's own key or the shared server key can be used. */
  available: Record<CoachingProvider, boolean>;
  /** The signed-in user's own keys; null when the server has no API_KEY_ENCRYPTION_SECRET to store them with. */
  personalKeys: PersonalKeys | null;
}
