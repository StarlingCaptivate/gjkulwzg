import {
  CHAT_LIMITS,
  getImageDescription,
  validateChatImage,
  validateImageDescription,
  type ChatMessage,
} from "./chat";

export { MAX_IMAGE_BYTES } from "./chat";
export const STORAGE_KEY = "geto-conversation-v1";

export function validateHistory(
  parsed: unknown,
  allowGeneratedImages = false,
): ChatMessage[] | null {
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    parsed.length > CHAT_LIMITS.messages + 1
  )
    return null;
  const ids = new Set<string>();
  let previousRole: string | undefined;
  const messages: ChatMessage[] = [];
  for (const value of parsed) {
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.id !== "string" ||
      !value.id.trim() ||
      value.id.length > 200 ||
      ids.has(value.id) ||
      (value.role !== "assistant" && value.role !== "user") ||
      value.role === previousRole ||
      typeof value.content !== "string" ||
      value.content.length > CHAT_LIMITS.messageCharacters ||
      typeof value.timestamp !== "number" ||
      !Number.isFinite(value.timestamp) ||
      Math.abs(value.timestamp) > 8.64e15
    )
      return null;
    const image = validateChatImage(value.image, allowGeneratedImages);
    const imageDescription =
      value.role === "assistant"
        ? validateImageDescription(value.imageDescription)
        : undefined;
    if (
      !value.content.trim() &&
      (value.role !== "assistant" || (!image && !imageDescription))
    )
      return null;
    messages.push({
      id: value.id,
      role: value.role,
      content: value.content,
      timestamp: value.timestamp,
      ...(image ? { image } : {}),
      ...(imageDescription ? { imageDescription } : {}),
    });
    previousRole = value.role;
    ids.add(value.id);
  }
  return messages.at(-1)?.role === "assistant" ? messages : null;
}

export function parseHistory(raw: string | null): ChatMessage[] | null {
  try {
    return validateHistory(JSON.parse(raw || "null"));
  } catch {
    return null;
  }
}

export function serializeHistory(messages: ChatMessage[]): string {
  // Keep the synchronous fallback small: generated images live only in IndexedDB.
  return JSON.stringify(
    messages.map((message) => {
      const trustedImage = validateChatImage(message.image, true);
      const image = validateChatImage(trustedImage);
      const imageDescription =
        !image && trustedImage
          ? getImageDescription({ ...message, image: trustedImage })
          : message.role === "assistant"
            ? validateImageDescription(message.imageDescription)
            : undefined;
      return {
        id: message.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp,
        ...(image ? { image } : {}),
        ...(imageDescription ? { imageDescription } : {}),
      };
    }),
  );
}
