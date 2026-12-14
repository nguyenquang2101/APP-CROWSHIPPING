import { ChatGoogle } from "@langchain/google";
import { prisma } from "@/lib/prisma";

// Server-only central Google Gemini configuration via LangChain v1 (@langchain/google).
// NEVER read NEXT_PUBLIC_* keys here. All calls enforce <= 10s timeout & graceful fallbacks.

export const GEMINI_FAST_MODEL = process.env.GEMINI_FAST_MODEL?.trim() || "gemini-3.5-flash-lite";

export const GEMINI_REASONING_MODEL =
  process.env.GEMINI_REASONING_MODEL?.trim() || "gemini-4-hydrogen";

export const AI_DEFAULT_TIMEOUT_MS = 10_000;

export class AiTimeoutError extends Error {
  constructor(message = "Kết nối Gemini AI quá thời gian phản hồi (10 giây).") {
    super(message);
    this.name = "AiTimeoutError";
  }
}

export class AiNotConfiguredError extends Error {
  constructor(
    message = "Chưa cấu hình GOOGLE_API_KEY phía máy chủ — chuyển sang luồng thao tác thủ công.",
  ) {
    super(message);
    this.name = "AiNotConfiguredError";
  }
}

export function getGoogleApiKey(): string | null {
  const key = process.env.GOOGLE_API_KEY?.trim();
  return key && key.length >= 10 ? key : null;
}

export function isGeminiConfigured(): boolean {
  return getGoogleApiKey() !== null;
}

let cachedFastModel: ChatGoogle | null = null;
let cachedReasoningModel: ChatGoogle | null = null;
let cachedApiKey: string | null = null;

function resetCacheIfKeyChanged(apiKey: string) {
  if (cachedApiKey !== apiKey) {
    cachedFastModel = null;
    cachedReasoningModel = null;
    cachedApiKey = apiKey;
  }
}

/**
 * Fast low-latency Gemini model (default: gemini-3.5-flash-lite).
 * Note: intentionally omits maxReasoningTokens: 0 (not accepted by gemini-3.5-flash-lite)
 * and omits non-default temperature overrides per Gemini 3+/4+ recommendations.
 */
export function getGeminiFast(): ChatGoogle {
  const apiKey = getGoogleApiKey();
  if (!apiKey) {
    throw new AiNotConfiguredError();
  }
  resetCacheIfKeyChanged(apiKey);
  if (!cachedFastModel) {
    cachedFastModel = new ChatGoogle({
      model: GEMINI_FAST_MODEL,
      apiKey,
      maxRetries: 0,
    });
  }
  return cachedFastModel;
}

/**
 * Deeper reasoning + vision Gemini model (default: gemini-4-hydrogen, reasoningEffort: "medium").
 * Intentionally keeps recommended default temperature (no temperature: 0.7 override).
 */
export function getGeminiReasoning(): ChatGoogle {
  const apiKey = getGoogleApiKey();
  if (!apiKey) {
    throw new AiNotConfiguredError();
  }
  resetCacheIfKeyChanged(apiKey);
  if (!cachedReasoningModel) {
    cachedReasoningModel = new ChatGoogle({
      model: GEMINI_REASONING_MODEL,
      apiKey,
      reasoningEffort: "medium",
      maxRetries: 0,
    });
  }
  return cachedReasoningModel;
}

/**
 * Extracts clean user-facing text from a LangChain v1 AIMessage / BaseMessage,
 * prioritizing `message.text` and strictly stripping any thinking/reasoning blocks.
 */
export function extractCleanAiText(message: unknown): string {
  if (!message) return "";
  if (typeof message === "string") return message.trim();

  const msg = message as {
    text?: unknown;
    content?: unknown;
    contentBlocks?: unknown;
  };

  if (typeof msg.text === "string" && msg.text.trim().length > 0) {
    return msg.text.trim();
  }

  const blocks = Array.isArray(msg.contentBlocks)
    ? msg.contentBlocks
    : Array.isArray(msg.content)
      ? msg.content
      : null;

  if (blocks) {
    const parts: string[] = [];
    for (const block of blocks) {
      if (typeof block === "string") {
        parts.push(block);
      } else if (block && typeof block === "object") {
        const b = block as { type?: string; text?: unknown };
        // Strictly omit reasoning / thinking blocks from end-user copy
        if (b.type === "thinking" || b.type === "reasoning" || b.type === "thought") {
          continue;
        }
        if (b.type === "text" && typeof b.text === "string") {
          parts.push(b.text);
        }
      }
    }
    if (parts.length > 0) return parts.join("\n").trim();
  }

  if (typeof msg.content === "string") {
    return msg.content.trim();
  }

  return "";
}

/**
 * Wraps any AI invocation with a strict maximum wall-clock timeout (default 10s).
 */
export async function withAiTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = AI_DEFAULT_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new AiTimeoutError(`Yêu cầu AI quá thời gian chờ (${Math.round(timeoutMs / 1000)} giây).`),
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type AiAuditFeature =
  | "CHAT_TO_ORDER"
  | "POD_VISION"
  | "SUPPORT_COPILOT"
  | "ADMIN_AUTOMATION";

/**
 * Persists an audit row into AiAuditLog without ever failing the main request.
 */
export async function logAiAudit(params: {
  feature: AiAuditFeature;
  modelUsed: string;
  actorId?: string | null;
  targetId?: string | null;
  outcome: string;
  confidence?: number | null;
  latencyMs: number;
}): Promise<void> {
  try {
    await prisma.aiAuditLog.create({
      data: {
        feature: params.feature,
        modelUsed: params.modelUsed,
        actorId: params.actorId ?? null,
        targetId: params.targetId ?? null,
        outcome: params.outcome.slice(0, 120),
        confidence:
          typeof params.confidence === "number" && Number.isFinite(params.confidence)
            ? Math.max(0, Math.min(1, params.confidence))
            : null,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
      },
    });
  } catch (err) {
    console.error("[ai-audit] failed to record log:", err);
  }
}

export function aiFallbackReason(error: unknown) {
  if (error instanceof AiTimeoutError) return "TIMEOUT";
  if (error instanceof Error && error.name === "ModelRefusalError") return "REFUSAL";
  if (
    error &&
    typeof error === "object" &&
    (("status" in error && error.status === 429) || ("code" in error && Number(error.code) === 429))
  )
    return "RATE_LIMIT";
  return "UNAVAILABLE";
}
