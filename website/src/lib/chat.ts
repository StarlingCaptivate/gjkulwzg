export const CHAT_STYLES = ["natural", "banter", "flirt", "roleplay"] as const;
export type ChatStyle = (typeof CHAT_STYLES)[number];

export const CHAT_LIMITS = {
  messages: 4_000,
  messageCharacters: 6_000,
  totalCharacters: 400_000,
} as const;

export type ChatImage = { src: string; alt: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  image?: ChatImage;
  imageDescription?: string;
};

export const GREETING = "Привет. Ты хотел что-то?";

export const greeting = GREETING;

export const CHAT_MEDIA = {
  portrait: {
    src: "/images/geto.webp",
    alt: "Сугуру Гето: портрет персонажа",
  },
  shrine: {
    src: "/images/shrine.svg",
    alt: "Тихий храм в сумерках",
  },
  spirit: {
    src: "/images/spirit.svg",
    alt: "Силуэт проклятого духа в вихре энергии",
  },
} satisfies Record<string, ChatImage>;

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_DESCRIPTION_CHARACTERS = 800;
const mediaPaths = new Set(Object.values(CHAT_MEDIA).map((image) => image.src));

function isGeneratedPng(src: string): boolean {
  const prefix = "data:image/png;base64,";
  if (!src.startsWith(prefix)) return false;
  const data = src.slice(prefix.length);
  if (
    !data.length ||
    data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
    data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    return false;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  if ((data.length / 4) * 3 - padding > MAX_IMAGE_BYTES) return false;
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const last = alphabet.indexOf(data[data.length - padding - 1]);
  if ((padding === 2 && last % 16 !== 0) || (padding === 1 && last % 4 !== 0))
    return false;
  return atob(data.slice(0, 12)).startsWith("\x89PNG\r\n\x1a\n");
}

export function validateChatImage(
  value: unknown,
  allowGeneratedImages = false,
): ChatImage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const image = value as Partial<ChatImage>;
  return typeof image.src === "string" &&
    typeof image.alt === "string" &&
    image.alt.length <= 1000 &&
    (mediaPaths.has(image.src) ||
      (allowGeneratedImages && isGeneratedPng(image.src)))
    ? { src: image.src, alt: image.alt }
    : undefined;
}

export function validateImageDescription(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length <= MAX_IMAGE_DESCRIPTION_CHARACTERS &&
    value.trim()
    ? value
    : undefined;
}

export function getImageDescription(message: ChatMessage): string | undefined {
  if (message.role !== "assistant") return undefined;
  return message.image
    ? (message.image.alt.trim() || "Изображение от Гето").slice(
        0,
        MAX_IMAGE_DESCRIPTION_CHARACTERS,
      )
    : validateImageDescription(message.imageDescription);
}
