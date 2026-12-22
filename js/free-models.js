/**
 * Free AI models for visitors who connect with OpenRouter, with backups.
 *
 * Free models are often busy (HTTP 429). OpenRouter takes a list of models in one request and
 * moves down it when one fails: https://openrouter.ai/docs/guides/routing/model-fallbacks
 * The challenge's runtime sends one model, so this adds the list on the way out.
 */
export class FreeModels {
  /**
   * In the order to try. All can use tools. On 22 December 2026 OpenRouter listed none of them
   * as training on messages: check that before adding one, since people type their medicines.
   * GLM keeps no messages, Flint keeps them, and Gemma keeps them for 55 days.
   */
  static MODELS = ["z-ai/glm-5.3:free", "recursive/flint-v1.1:free", "google/gemma-4-31b-it:free"];

  /** The models to send for a visitor's choice. A paid choice gets no backups. */
  static listFor(model) {
    if (!String(model).endsWith(":free")) {
      return [model];
    }
    return [...new Set([model, ...FreeModels.MODELS])].slice(0, FreeModels.MODELS.length);
  }

  /** Swap the one model in a request's JSON body for the list. Anything else is unchanged. */
  static addBackups(body) {
    let request;
    try {
      request = JSON.parse(body);
    } catch {
      return body;
    }
    const models = FreeModels.listFor(request?.model);
    if (models.length < 2) {
      return body;
    }
    const {model, ...rest} = request;
    return JSON.stringify({models, ...rest});
  }

  /**
   * Make the first model the default for "Connect with OpenRouter", and add backups to chat
   * requests that go to OpenRouter. Call it before the runtime's panel loads.
   *
   * @param {{MODEL: string, ROUTER: string}} connect The runtime's OpenRouterConnect.
   * @param {{fetch: typeof fetch}} scope Where fetch lives: the window, or a stand-in in tests.
   */
  static install(connect, scope = globalThis) {
    connect.MODEL = FreeModels.MODELS[0];
    const chat = `${connect.ROUTER}/chat/completions`;
    const send = scope.fetch.bind(scope);
    scope.fetch = (input, init) => {
      if (input === chat && typeof init?.body === "string") {
        return send(input, {...init, body: FreeModels.addBackups(init.body)});
      }
      return send(input, init);
    };
  }
}
