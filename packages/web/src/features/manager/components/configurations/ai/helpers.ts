import { AI } from "@razzoozle/common/constants"
import type { AIProviderPublic } from "@razzoozle/common/types/ai"

export const clampQuizCount = (value: number) =>
  Math.min(AI.QUIZ_MAX_QUESTIONS, Math.max(AI.QUIZ_MIN_QUESTIONS, value))

// Keep in sync with is_local_base_url in rust/server/src/socket/ai_utils.rs.
export const isLocalTextProvider = ({ kind, baseUrl }: AIProviderPublic) => {
  if (kind !== "openai-compatible" || !baseUrl) return false
  try {
    return ["localhost", "127.0.0.1", "host.docker.internal"].includes(new URL(baseUrl).hostname)
  } catch {
    return false
  }
}

// Privacy copy for known providers, with a generic fallback for external URLs.
const PROVIDER_PRIVACY: Record<
  string,
  { key: string; defaultValue: string; external: boolean }
> = {
  local: {
    key: "manager:ai.privacy.local",
    defaultValue:
      "Lokales Modell auf deinem Server. Deine Eingaben verlassen den Server nicht.",
    external: false,
  },
  claude: {
    key: "manager:ai.privacy.claude",
    defaultValue:
      "Sendet deine Themen und Fragetexte an Anthropic (Claude). Siehe deren Datenschutzerklärung: https://www.anthropic.com/legal/privacy",
    external: true,
  },
  openai: {
    key: "manager:ai.privacy.openai",
    defaultValue:
      "Sendet deine Themen und Fragetexte an OpenAI. Siehe deren Datenschutzerklärung: https://openai.com/policies/privacy-policy",
    external: true,
  },
  openrouter: {
    key: "manager:ai.privacy.openrouter",
    defaultValue:
      "Sendet deine Themen und Fragetexte an OpenRouter und das gewählte Modell. Siehe deren Datenschutzerklärung: https://openrouter.ai/privacy",
    external: true,
  },
}

export const providerPrivacy = (provider: AIProviderPublic) => {
  if (isLocalTextProvider(provider)) return PROVIDER_PRIVACY.local
  return (provider.id === "local" ? undefined : PROVIDER_PRIVACY[provider.id]) ?? {
    key: "manager:ai.privacy.external",
    defaultValue:
      "Sendet deine Themen und Fragetexte an einen externen Dienst. Prüfe dessen Datenschutzbestimmungen.",
    external: true,
  }
}
