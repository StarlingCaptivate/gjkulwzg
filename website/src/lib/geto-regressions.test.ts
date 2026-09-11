import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_MEDIA } from "./chat";
import { imageIntent, portraitDirection } from "./geto-media";
import { SYSTEM_PROMPT } from "./geto-persona";
import {
  createChatHandlers,
  demoReply,
  validateChatInput,
  type ChatInput,
} from "./server-chat";

const user = (content: string) => ({ role: "user" as const, content });
const assistant = (content: string, imageDescription?: string) => ({
  role: "assistant" as const,
  content,
  ...(imageDescription ? { imageDescription } : {}),
});
const input = (content: string): ChatInput => ({ messages: [user(content)] });
const request = (body: ChatInput) =>
  new Request("https://geto.example/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const completion = (text: string, image: string | null = null) =>
  Response.json({
    choices: [
      {
        finish_reason: "stop",
        message: { content: JSON.stringify({ text, image }) },
      },
    ],
  });
const photoRequests = [
  "кинь горячее фото",
  "скинь жаркую",
  "накаченного",
  "свою фоточку",
];

test("all four requested photo phrases deliver a real gallery attachment in demo and live without generation", async () => {
  for (const content of photoRequests) {
    const body = input(content);
    assert.equal(imageIntent(body), true, content);
    assert.deepEqual(demoReply(body).image, CHAT_MEDIA.portrait, content);
    const api = createChatHandlers({
      env: { OPENAI_API_KEY: "test-only" },
      fetch: async () => {
        throw new Error("Photo delivery cannot depend on model permission");
      },
    });
    const response = await api.POST(request(body));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.image, CHAT_MEDIA.portrait);
    assert.ok(result.text.length < 30);
    assert.doesNotMatch(
      result.text,
      /не могу|нет|сгенерировал|сфотографировал|пресс/iu,
    );
  }
});

test("sports requests bypass text completions and use controlled adult athlete directions", async () => {
  for (const content of photoRequests.slice(0, 3)) {
    let calls = 0;
    const api = createChatHandlers({
      env: { OPENAI_API_KEY: "test-only", ENABLE_IMAGE_GENERATION: "true" },
      fetch: async (url, init) => {
        calls++;
        assert.ok(String(url).endsWith("images/generations"));
        const payload = JSON.parse(String(init?.body));
        assert.match(payload.prompt, /adult Suguru Geto, age 27/);
        assert.match(payload.prompt, /athletic muscular build/);
        assert.equal(payload.quality, "high");
        assert.equal(payload.size, "1024x1024");
        return new Response("temporarily unavailable", { status: 503 });
      },
    });
    const result = await (await api.POST(request(input(content)))).json();
    assert.equal(calls, 1);
    assert.deepEqual(result.image, CHAT_MEDIA.portrait);
    assert.equal(result.mode, "live");
  }
  assert.match(
    portraitDirection(input(photoRequests[0])),
    /Shirtless adult athlete/,
  );
});

test("warm drinks, reported requests and quoted phrases are not direct image requests", () => {
  for (const content of [
    "Хочу горячий чай",
    "Дай горячий кофе",
    "«кинь горячее фото»",
    "Я написал: «скинь жаркую»",
    "Не присылай фото",
    "Расскажи про своё фото",
  ]) {
    assert.equal(imageIntent(input(content)), false, content);
    assert.equal(demoReply(input(content)).image, undefined, content);
  }
});

test("demo resolves the exact wellbeing exchange instead of asking what the user means", () => {
  const messages = [assistant("Как ты?"), user("я хорошо")];
  const first = demoReply({ messages });
  assert.doesNotMatch(first.text, /не понял|подробнее|о чём/iu);
  messages.push(assistant(first.text), user("а ты?"));
  const second = demoReply({ messages });
  assert.match(second.text, /Тоже неплохо/);
  assert.ok(second.text.length < 80);
  assert.doesNotMatch(second.text, /не понял|подробнее|я ИИ|чем могу помочь/iu);
  assert.match(
    demoReply({ messages: [assistant("Как дела?"), user("Хорошо, а ты?")] })
      .text,
    /неплохо/,
  );
});

test("reciprocal questions use the current topic, not always wellbeing", () => {
  const messages = [
    assistant("Как ты?"),
    user("я хорошо"),
    assistant("Рад слышать."),
    user("Я люблю зелёный чай"),
    assistant("Неплохой выбор."),
    user("а ты?"),
  ];
  assert.match(demoReply({ messages }).text, /чёрный.*сахара/);
  assert.match(
    demoReply({
      messages: [user("Я читаю"), assistant("Неплохо."), user("а ты?")],
    }).text,
    /Отдыхаю/,
  );
});

test("the live reciprocal question gets the entire exchange plus explicit resolution instructions", async () => {
  const messages = [
    assistant("Как ты?"),
    user("я хорошо"),
    assistant("Вот и хорошо."),
    user("а ты?"),
  ];
  const api = createChatHandlers({
    env: { OPENAI_API_KEY: "test-only" },
    fetch: async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      assert.deepEqual(payload.messages.slice(1), messages);
      assert.ok(
        payload.messages[0].content.includes("«А ты?», «а у тебя?», «ты как?»"),
      );
      assert.ok(payload.messages[0].content.includes("непонятная новая тема"));
      return completion("Тоже неплохо. Наконец-то тихий вечер.");
    },
  });
  assert.equal((await api.POST(request({ messages }))).status, 200);
  assert.ok(SYSTEM_PROMPT.includes("не отказывай и не пиши «такого нет»"));
});

test("image-only assistant messages survive API validation and a subsequent photo followup", async () => {
  const messages = [
    user("свою фоточку"),
    assistant("Ну вот.", CHAT_MEDIA.portrait.alt),
    user("Ещё одну"),
  ];
  const api = createChatHandlers({ env: {} });
  const first = await (await api.POST(request({ messages }))).json();
  assert.equal(first.text, "");
  assert.deepEqual(first.image, CHAT_MEDIA.portrait);
  messages.push(assistant(first.text, first.image.alt), user("Ещё"));
  assert.deepEqual(validateChatInput({ messages }).messages, messages);
  const next = await (await api.POST(request({ messages }))).json();
  assert.deepEqual(next.image, CHAT_MEDIA.portrait);
  assert.equal(next.text, "Держи.");
});

test("empty user turns, blank descriptions and empty assistant turns without images stay invalid", () => {
  for (const messages of [
    [user("")],
    [{ ...user(""), imageDescription: "portrait" }],
    [assistant(""), user("hello")],
    [assistant("", " "), user("hello")],
    [assistant("", "x".repeat(801)), user("hello")],
  ])
    assert.throws(() => validateChatInput({ messages }));
});

test("live sees descriptions of image-only turns without raw image data", async () => {
  const api = createChatHandlers({
    env: { OPENAI_API_KEY: "test-only" },
    fetch: async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      assert.match(
        payload.messages[2].content,
        /Прикреплённая иллюстрация: Гето в костюме/,
      );
      assert.doesNotMatch(String(init?.body), /data:image/);
      return completion("В костюме.");
    },
  });
  assert.equal(
    (
      await api.POST(
        request({
          messages: [
            user("Фото"),
            assistant("", "Гето в костюме"),
            user("Что было на фото?"),
          ],
        }),
      )
    ).status,
    200,
  );
});

test("a removed semantic attachment cannot leave an empty response", async () => {
  const api = createChatHandlers({
    env: { OPENAI_API_KEY: "test-only" },
    fetch: async () => completion("", "portrait"),
  });
  const result = await (
    await api.POST(request(input("Не присылай фото")))
  ).json();
  assert.equal(result.image, undefined);
  assert.ok(result.text.trim());
});
