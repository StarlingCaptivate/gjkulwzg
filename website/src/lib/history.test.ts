import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHistory, serializeHistory, validateHistory } from "./history";
import {
  CHAT_LIMITS,
  CHAT_MEDIA,
  GREETING,
  MAX_IMAGE_BYTES,
  getImageDescription,
  validateChatImage,
  type ChatMessage,
} from "./chat";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=";

const hello: ChatMessage = {
  id: "hello",
  role: "assistant",
  content: GREETING,
  timestamp: 1000,
};
test("history preserves complete alternating conversation and curated media", () => {
  const messages: ChatMessage[] = [
    hello,
    { id: "user", role: "user", content: "Покажи храм", timestamp: 2000 },
    {
      id: "reply",
      role: "assistant",
      content: "Взгляни",
      timestamp: 3000,
      image: { src: "/images/shrine.svg", alt: "Храм" },
    },
  ];
  assert.deepEqual(parseHistory(serializeHistory(messages)), messages);
});
test("history rejects malformed, incomplete, duplicated and invalid date records", () => {
  for (const value of [
    null,
    "{",
    "[]",
    "{}",
    JSON.stringify([{ ...hello, role: "system" }]),
    JSON.stringify([{ ...hello, timestamp: 1e30 }]),
    JSON.stringify([{ ...hello, content: "" }]),
    JSON.stringify([hello, hello]),
    JSON.stringify([{ ...hello, role: "user" }]),
  ])
    assert.equal(parseHistory(value), null);
});
test("history excludes unsafe and generated media without dropping text", () => {
  const generated = {
    ...hello,
    image: { src: "data:image/png;base64,example", alt: "Генерация" },
  };
  assert.deepEqual(parseHistory(serializeHistory([generated])), [hello]);
  assert.deepEqual(
    parseHistory(
      JSON.stringify([
        {
          ...hello,
          image: { src: "https://external.invalid/image", alt: "remote" },
        },
      ]),
    ),
    [hello],
  );
});

test("history accepts the shared message limit plus greeting without truncation", () => {
  const messages: ChatMessage[] = Array.from(
    { length: CHAT_LIMITS.messages + 1 },
    (_, index) => ({
      id: String(index),
      role: index % 2 === 0 ? "assistant" : "user",
      content:
        index === 200
          ? "я".repeat(CHAT_LIMITS.messageCharacters)
          : `Message ${index}`,
      timestamp: index,
    }),
  );
  assert.deepEqual(parseHistory(serializeHistory(messages)), messages);
  assert.equal(
    parseHistory(
      serializeHistory([
        ...messages,
        { ...hello, id: "extra-user", role: "user" },
        { ...hello, id: "extra-reply" },
      ]),
    ),
    null,
  );
  assert.equal(
    parseHistory(
      serializeHistory([
        { ...hello, content: "x".repeat(CHAT_LIMITS.messageCharacters + 1) },
      ]),
    ),
    null,
  );
});

test("assistant image-only history accepts every trusted gallery image and generated PNG", () => {
  for (const image of Object.values(CHAT_MEDIA)) {
    const messages = [{ ...hello, content: "", image }];
    assert.deepEqual(parseHistory(serializeHistory(messages)), messages);
    assert.deepEqual(validateChatImage(image), image);
  }
  const messages = [
    { ...hello, content: "", image: { src: png, alt: "Портрет" } },
  ];
  assert.deepEqual(validateHistory(messages, true), messages);
  assert.equal(validateHistory(messages), null);
  const restored = parseHistory(serializeHistory(messages));
  assert.deepEqual(restored, [
    { ...hello, content: "", imageDescription: "Портрет" },
  ]);
  assert.equal(getImageDescription(restored![0]), "Портрет");
});

test("blank assistant history requires a trusted image or a bounded stored description", () => {
  for (const imageDescription of [
    undefined,
    null,
    42,
    "",
    "  ",
    "x".repeat(801),
  ]) {
    assert.equal(
      validateHistory([{ ...hello, content: "", imageDescription }], true),
      null,
    );
  }
  for (const image of [
    { src: "https://external.invalid/image.png", alt: "Портрет" },
    { src: "data:image/png;base64,YWJjZA==", alt: "Портрет" },
    { src: CHAT_MEDIA.portrait.src, alt: "x".repeat(1001) },
  ]) {
    const messages = [{ ...hello, content: "", image }];
    assert.equal(validateHistory(messages, true), null);
    assert.equal(parseHistory(serializeHistory(messages)), null);
  }
  const stored = [{ ...hello, content: "", imageDescription: "я".repeat(800) }];
  assert.deepEqual(parseHistory(serializeHistory(stored)), stored);
  assert.deepEqual(
    validateHistory([{ ...hello, imageDescription: "x".repeat(801) }]),
    [hello],
  );
  for (const metadata of [
    { image: CHAT_MEDIA.portrait },
    { imageDescription: "Портрет" },
  ]) {
    assert.equal(
      validateHistory(
        [
          hello,
          { ...hello, id: "user", role: "user", content: "", ...metadata },
          { ...hello, id: "reply" },
        ],
        true,
      ),
      null,
    );
  }
});

test("PNG fallback retains bounded descriptions through repeated serialization and next requests", () => {
  for (const alt of ["Портрет", "я".repeat(1000), "", "  "]) {
    const message = { ...hello, content: "", image: { src: png, alt } };
    const expected = (alt.trim() || "Изображение от Гето").slice(0, 800);
    const restored = parseHistory(serializeHistory([message]))!;
    assert.deepEqual(restored, [
      { ...hello, content: "", imageDescription: expected },
    ]);
    assert.equal(getImageDescription(message), expected);
    assert.equal(getImageDescription(restored[0]), expected);
    assert.deepEqual(parseHistory(serializeHistory(restored)), restored);
  }
  assert.equal(
    getImageDescription({ ...hello, role: "user", imageDescription: "ignore" }),
    undefined,
  );
});

test("shared image validator enforces canonical base64, PNG signature and decoded byte cap", () => {
  for (const src of [
    "data:image/png;base64,iVBORw0KGgo=", // Canonical signature-only bytes.
    png,
  ])
    assert.ok(validateChatImage({ src, alt: "Портрет" }, true));
  for (const src of [
    "data:image/png;base64,iVBORw0KGgp=", // Nonzero padding bits.
    "data:image/png;base64,iVBORw0KGgo",
    "data:image/png;base64,iVBORw0KGgo===",
    "data:image/png;base64,iVBORw0KGgo=\n",
    "data:image/png;base64,YWJjZA==",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "/images/unknown.png",
  ])
    assert.equal(validateChatImage({ src, alt: "Портрет" }, true), undefined);
  const bytes = Buffer.alloc(MAX_IMAGE_BYTES + 1);
  bytes.set(Buffer.from("89504e470d0a1a0a", "hex"));
  assert.ok(
    validateChatImage(
      {
        src: `data:image/png;base64,${bytes.subarray(0, MAX_IMAGE_BYTES).toString("base64")}`,
        alt: "Портрет",
      },
      true,
    ),
  );
  assert.equal(
    validateChatImage(
      {
        src: `data:image/png;base64,${bytes.toString("base64")}`,
        alt: "Портрет",
      },
      true,
    ),
    undefined,
  );
});

test("fallback serializes only known fields and strips malformed image metadata", () => {
  const message = {
    ...hello,
    arbitrary: "discard",
    image: { src: "/images/shrine.svg", alt: "Храм", tracking: "discard" },
  };
  assert.deepEqual(JSON.parse(serializeHistory([message])), [
    { ...hello, image: { src: "/images/shrine.svg", alt: "Храм" } },
  ]);
  assert.deepEqual(
    parseHistory(
      JSON.stringify([
        { ...hello, image: { src: "/images/shrine.svg", alt: 42 } },
      ]),
    ),
    [hello],
  );
});
