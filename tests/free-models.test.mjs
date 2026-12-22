// Checks the free models and their backups. Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { FreeModels } from "../js/free-models.js";
import { LlmClient } from "../runtime/llm.js";
import { OpenRouterConnect } from "../runtime/openrouter-connect.js";

const [FIRST, SECOND, THIRD] = FreeModels.MODELS;

test("every model in the list is free, so a backup never costs the visitor money", () => {
  assert.equal(FreeModels.MODELS.length, 3);
  assert.ok(FreeModels.MODELS.every((model) => model.endsWith(":free")));
});

test("a free choice comes first and gets backups; a paid choice is left alone", () => {
  assert.deepEqual(FreeModels.listFor(FIRST), [FIRST, SECOND, THIRD]);
  assert.deepEqual(FreeModels.listFor(THIRD), [THIRD, FIRST, SECOND]);
  assert.deepEqual(FreeModels.listFor("prime-intellect/intellect-4:free"), ["prime-intellect/intellect-4:free", FIRST, SECOND]);
  const paid = JSON.stringify({model: "qwen/qwen3.8-flash", messages: []});
  assert.equal(FreeModels.addBackups(paid), paid);
  assert.equal(FreeModels.addBackups("not json"), "not json");
  assert.equal(FreeModels.addBackups("null"), "null");
});

test("the runtime's own requests carry the list to OpenRouter, and nothing changes elsewhere", async () => {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({url, headers: init.headers, body: JSON.parse(init.body)});
    return new Response('data: {"model":"m","choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {headers: {"content-type": "text/event-stream"}});
  };
  try {
    FreeModels.install(OpenRouterConnect);
    assert.equal(OpenRouterConnect.MODEL, FIRST);
    const messages = [{role: "user", content: "hi"}];
    const tools = [{type: "function", function: {name: "t", parameters: {type: "object"}}}];
    for (const [baseUrl, model] of [[OpenRouterConnect.ROUTER, THIRD], ["https://api.otari.ai/api/v1", "alibaba/qwen3.8-flash"]]) {
      const reply = await new LlmClient({baseUrl, apiKey: "sk-or-not-real"}).chat({model, messages, tools});
      assert.equal(reply.content, "ok");
    }
    assert.deepEqual(sent[0].body.models, [THIRD, FIRST, SECOND]);
    assert.equal(sent[0].body.model, undefined);
    assert.deepEqual(sent[0].body.messages, messages);
    assert.deepEqual(sent[0].body.tools, tools);
    assert.equal(sent[0].body.stream, true);
    assert.equal(sent[1].body.model, "alibaba/qwen3.8-flash");
    assert.equal(sent[1].body.models, undefined);
  } finally {
    globalThis.fetch = original;
  }
});
