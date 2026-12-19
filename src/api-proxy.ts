const UPSTREAM_USER_AGENT = "Mozilla/5.0 (compatible; MyAppsHub/1.0)";

type ApiFormat = "openai" | "gemini" | "anthropic";

function normalizeProvider(raw: unknown): string {
  return String(raw || "").trim().toLowerCase();
}

function resolveApiFormat(provider: string, rawFormat: unknown): ApiFormat {
  const fmt = String(rawFormat || "").trim().toLowerCase();
  if (fmt === "openai" || fmt === "gemini" || fmt === "anthropic") return fmt;
  if (provider === "gemini") return "gemini";
  if (provider === "claude" || provider === "anthropic") return "anthropic";
  return "openai";
}

function parseExtraHeaders(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  let obj: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return out;
    try { obj = JSON.parse(trimmed); } catch { return out; }
  }
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const cleanK = String(k || "").trim();
      if (cleanK && v !== undefined && v !== null) {
        out[cleanK] = String(v);
      }
    }
  }
  return out;
}

function applyCustomAuthHeaders(
  headers: Record<string, string>,
  apiKey: string,
  apiFormat: ApiFormat,
  authHeader: string,
  authPrefix: string,
  extraHeaders: Record<string, string>
) {
  const cleanHeader = authHeader.trim();
  const cleanPrefix = authPrefix.trim();
  if (cleanHeader) {
    headers[cleanHeader] = cleanPrefix ? `${cleanPrefix} ${apiKey}` : apiKey;
  } else if (apiFormat === "openai") {
    headers["Authorization"] = `Bearer ${apiKey}`;
  } else if (apiFormat === "anthropic") {
    headers["x-api-key"] = apiKey;
  } else if (apiFormat === "gemini") {
    headers["x-goog-api-key"] = apiKey;
  }
  if (apiFormat === "anthropic") {
    headers["anthropic-version"] = headers["anthropic-version"] || "2023-06-01";
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers[k] = v;
  }
}

function normalizeCustomBaseUrl(raw: unknown): string {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return s;
  } catch { return ""; }
}

function buildOpenAiEndpoints(cleanBase: string): { chatUrl: string; modelsUrl: string } {
  if (/\/chat\/completions$/i.test(cleanBase)) {
    return { chatUrl: cleanBase, modelsUrl: cleanBase.replace(/\/chat\/completions$/i, "/models") };
  }
  if (/\/v\d+(?:beta\d*)?$/i.test(cleanBase) || /\/openai\/v\d+$/i.test(cleanBase) || /\/api\/v\d+$/i.test(cleanBase)) {
    return { chatUrl: `${cleanBase}/chat/completions`, modelsUrl: `${cleanBase}/models` };
  }
  return { chatUrl: `${cleanBase}/v1/chat/completions`, modelsUrl: `${cleanBase}/v1/models` };
}

function buildAnthropicEndpoints(cleanBase: string): { messagesUrl: string; modelsUrl: string } {
  if (/\/messages$/i.test(cleanBase)) {
    return { messagesUrl: cleanBase, modelsUrl: cleanBase.replace(/\/messages$/i, "/models?limit=1") };
  }
  if (/\/v\d+$/i.test(cleanBase)) {
    return { messagesUrl: `${cleanBase}/messages`, modelsUrl: `${cleanBase}/models?limit=1` };
  }
  return { messagesUrl: `${cleanBase}/v1/messages`, modelsUrl: `${cleanBase}/v1/models?limit=1` };
}

function resolveGeminiBaseUrl(rawBase: string): string {
  const b = String(rawBase || "").trim().replace(/\/+$/, "");
  if (!b) return "";
  if (/^https?:\/\/aiplatform\.googleapis\.com\//i.test(b)) return "";
  return b;
}

function buildGeminiCustomUrl(
  cleanBase: string,
  model: string,
  action: "generateContent" | "streamGenerateContent",
  apiKey: string,
  useHeaderAuth: boolean
): string {
  let base = cleanBase.replace(/:(?:streamGenerateContent|generateContent).*$/i, "");
  if (!base.includes(`/models/${model}`) && !/\/models\/[^/]+$/i.test(base)) {
    base = /\/models$/i.test(base) ? `${base}/${encodeURIComponent(model)}` : `${base}/models/${encodeURIComponent(model)}`;
  }
  const params: string[] = [];
  if (action === "streamGenerateContent") params.push("alt=sse");
  if (!useHeaderAuth) params.push(`key=${encodeURIComponent(apiKey)}`);
  return `${base}:${action}${params.length ? "?" + params.join("&") : ""}`;
}

async function parseErrorMessage(resp: Response, fallbackLabel: string): Promise<{ message: string; isHtmlOrProxyBlock: boolean }> {
  const text = await resp.text().catch(() => "");
  const trimmed = text.trim();
  if (trimmed) {
    try {
      const errData = JSON.parse(trimmed) as { error?: { message?: string } | string; message?: string };
      if (typeof errData?.error === "string") return { message: errData.error, isHtmlOrProxyBlock: false };
      if (errData?.error && typeof errData.error === "object" && errData.error.message) return { message: errData.error.message, isHtmlOrProxyBlock: false };
      if (errData?.message) return { message: errData.message, isHtmlOrProxyBlock: false };
    } catch {
      const looksHtml = /^<!doctype|^<html|cloudflare|attention required|just a moment/i.test(trimmed);
      return { message: looksHtml ? `${fallbackLabel} container network blocked (${resp.status})` : trimmed.slice(0, 220), isHtmlOrProxyBlock: looksHtml };
    }
  }
  return { message: `${fallbackLabel} error (${resp.status})`, isHtmlOrProxyBlock: resp.status >= 500 };
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonResponse(data: unknown, status = 200, extra?: Record<string, string>): Response {
  return Response.json(data, { status, headers: { ...corsHeaders(), ...extra } });
}

async function handleTest(request: Request): Promise<Response> {
  let body: any;
  try { body = await request.json(); } catch { return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400); }

  const provider = normalizeProvider(body?.provider);
  const apiKey = String(body?.apiKey || "").trim();
  const model = String(body?.model || "").trim();
  const rawBaseUrl = String(body?.baseUrl || "").trim();
  const baseUrl = rawBaseUrl ? normalizeCustomBaseUrl(rawBaseUrl) : "";
  const apiFormat = resolveApiFormat(provider, body?.apiFormat);
  const authHeader = String(body?.authHeader || "").trim();
  const authPrefix = String(body?.authPrefix ?? "").trim();
  const extraHeaders = parseExtraHeaders(body?.extraHeaders);

  if (!provider || !apiKey) return jsonResponse({ ok: false, error: "Missing provider or API key." }, 400);
  if (rawBaseUrl && !baseUrl) return jsonResponse({ ok: false, error: "Invalid Base URL (must start with http:// or https://)." }, 400);
  if (provider === "custom" && !baseUrl) return jsonResponse({ ok: false, error: "Custom API requires a valid Base URL." }, 400);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);

  try {
    let resp: Response;
    const isBuiltInDefault = !baseUrl && !authHeader && Object.keys(extraHeaders).length === 0 && provider !== "custom";

    if (isBuiltInDefault && provider === "gemini") {
      const gemModel = model || "gemini-3.6-flash";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gemModel)}:generateContent`;
      resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "ok" }] }], generationConfig: { maxOutputTokens: 1 } }),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        const err = await parseErrorMessage(resp, "Gemini API");
        return jsonResponse({ ok: false, error: err.message, retryDirect: err.isHtmlOrProxyBlock || resp.status >= 500 }, resp.status);
      }
    } else if (isBuiltInDefault && (provider === "openai" || provider === "groq" || provider === "deepseek" || provider === "openrouter")) {
      const modelsEndpoints: Record<string, string> = {
        openai: "https://api.openai.com/v1/models",
        groq: "https://api.groq.com/openai/v1/models",
        deepseek: "https://api.deepseek.com/models",
        openrouter: "https://openrouter.ai/api/v1/auth/key",
      };
      const chatEndpoints: Record<string, string> = {
        openai: "https://api.openai.com/v1/chat/completions",
        groq: "https://api.groq.com/openai/v1/chat/completions",
        deepseek: "https://api.deepseek.com/chat/completions",
        openrouter: "https://openrouter.ai/api/v1/chat/completions",
      };
      const defaultTestModels: Record<string, string> = {
        openai: "gpt-4o-mini",
        groq: "llama-3.1-8b-instant",
        deepseek: "deepseek-chat",
        openrouter: "openrouter/auto",
      };
      const headers: Record<string, string> = { Authorization: "Bearer " + apiKey, Accept: "application/json", "User-Agent": UPSTREAM_USER_AGENT };
      if (provider === "openrouter") headers["X-Title"] = "My Apps Hub";
      resp = await fetch(modelsEndpoints[provider], { method: "GET", headers, signal: ctrl.signal });
      if (resp.status === 404 || resp.status === 405 || (provider === "groq" && resp.status === 403)) {
        resp = await fetch(chatEndpoints[provider], {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ model: model || defaultTestModels[provider], max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
          signal: ctrl.signal,
        });
      }
      if (!resp.ok) {
        const err = await parseErrorMessage(resp, provider.toUpperCase());
        return jsonResponse({ ok: false, error: err.message, retryDirect: err.isHtmlOrProxyBlock || resp.status === 403 || resp.status >= 500 }, resp.status);
      }
    } else if (isBuiltInDefault && provider === "claude") {
      const headers: Record<string, string> = { "x-api-key": apiKey, "anthropic-version": "2023-06-01", Accept: "application/json", "User-Agent": UPSTREAM_USER_AGENT };
      resp = await fetch("https://api.anthropic.com/v1/models?limit=1", { method: "GET", headers, signal: ctrl.signal });
      if (resp.status === 404 || resp.status === 405) {
        resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ model: model || "claude-sonnet-4-20250514", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
          signal: ctrl.signal,
        });
      }
      if (!resp.ok) {
        const err = await parseErrorMessage(resp, "Claude API");
        return jsonResponse({ ok: false, error: err.message, retryDirect: err.isHtmlOrProxyBlock || resp.status >= 500 }, resp.status);
      }
    } else {
      const effectiveBase = (provider === "gemini" ? resolveGeminiBaseUrl(baseUrl) : baseUrl) ||
        (provider === "groq" ? "https://api.groq.com/openai/v1" : provider === "deepseek" ? "https://api.deepseek.com" :
          provider === "openrouter" ? "https://openrouter.ai/api/v1" : provider === "claude" ? "https://api.anthropic.com/v1" :
            provider === "gemini" ? "https://generativelanguage.googleapis.com/v1beta" : "https://api.openai.com/v1");

      const headers: Record<string, string> = { Accept: "application/json", "User-Agent": UPSTREAM_USER_AGENT };
      applyCustomAuthHeaders(headers, apiKey, apiFormat, authHeader, authPrefix, extraHeaders);

      if (apiFormat === "gemini") {
        const testModel = model || "gemini-3.6-flash";
        const url = buildGeminiCustomUrl(effectiveBase, testModel, "generateContent", apiKey, true);
        resp = await fetch(url, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "ok" }] }], generationConfig: { maxOutputTokens: 1 } }),
          signal: ctrl.signal,
        });
      } else if (apiFormat === "anthropic") {
        const { messagesUrl, modelsUrl } = buildAnthropicEndpoints(effectiveBase);
        resp = await fetch(modelsUrl, { method: "GET", headers, signal: ctrl.signal });
        if (resp.status === 404 || resp.status === 405 || resp.status === 501) {
          resp = await fetch(messagesUrl, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ model: model || "claude-sonnet-4-20250514", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
            signal: ctrl.signal,
          });
        }
      } else {
        const { chatUrl, modelsUrl } = buildOpenAiEndpoints(effectiveBase);
        resp = await fetch(modelsUrl, { method: "GET", headers, signal: ctrl.signal });
        if (resp.status === 404 || resp.status === 405 || resp.status === 501 || (provider === "groq" && resp.status === 403)) {
          resp = await fetch(chatUrl, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ model: model || (provider === "groq" ? "llama-3.1-8b-instant" : "gpt-4o-mini"), max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
            signal: ctrl.signal,
          });
        }
      }

      if (!resp.ok) {
        const err = await parseErrorMessage(resp, provider === "custom" ? "Custom API" : provider.toUpperCase());
        return jsonResponse({ ok: false, error: err.message, retryDirect: err.isHtmlOrProxyBlock || resp.status >= 500 }, resp.status);
      }
    }

    return jsonResponse({ ok: true, latencyMs: Math.max(1, Math.round(performance.now() - 0)) });
  } catch (err: any) {
    if (err?.name === "AbortError") return jsonResponse({ ok: false, retryDirect: true, error: "Connection timed out (9.0s)" }, 504);
    return jsonResponse({ ok: false, retryDirect: true, error: err?.message || "Network error" }, 502);
  } finally {
    clearTimeout(timer);
  }
}

interface AiMessage { role: string; content: string; parts?: Array<Record<string, unknown>>; }

async function handleChat(request: Request): Promise<Response> {
  let body: any;
  try { body = await request.json(); } catch { return jsonResponse({ error: { message: "Invalid JSON body" } }, 400); }

  const provider = normalizeProvider(body?.provider);
  const apiKey = String(body?.apiKey || "").trim();
  const defaultChatModels: Record<string, string> = {
    gemini: "gemini-3.6-flash",
    openai: "gpt-4o-mini",
    claude: "claude-sonnet-4-20250514",
    groq: "llama-3.3-70b-versatile",
    deepseek: "deepseek-chat",
    openrouter: "openrouter/auto",
    custom: "gpt-4o-mini",
  };
  const model = String(body?.model || "").trim() || defaultChatModels[provider] || "gemini-3.6-flash";
  const rawBaseUrl = String(body?.baseUrl || "").trim();
  const baseUrl = rawBaseUrl ? normalizeCustomBaseUrl(rawBaseUrl) : "";
  const apiFormat = resolveApiFormat(provider, body?.apiFormat);
  const authHeader = String(body?.authHeader || "").trim();
  const authPrefix = String(body?.authPrefix ?? "").trim();
  const extraHeaders = parseExtraHeaders(body?.extraHeaders);

  const messages: AiMessage[] = Array.isArray(body?.messages) ? body.messages : [];
  const systemPrompt = body?.systemPrompt ? String(body.systemPrompt) : "";
  const useSearchGrounding = Boolean(body?.useSearchGrounding);
  const fastMode = body?.fastMode !== false;
  const maxTokens = Number(body?.maxTokens) || 1024;
  const wantsStream = Boolean(body?.stream);

  if (!provider || !apiKey || !model) return jsonResponse({ error: { message: "Missing provider, model, or API key." } }, 400);
  if (rawBaseUrl && !baseUrl) return jsonResponse({ error: { message: "Invalid Base URL (must start with http:// or https://)." } }, 400);
  if (provider === "custom" && !baseUrl) return jsonResponse({ error: { message: "Custom API requires a valid Base URL." } }, 400);

  const ctrl = new AbortController();
  const onClose = () => { if (!controllerIsClosed) ctrl.abort(); };
  let controllerIsClosed = false;

  try {
    let upstreamResp: Response;

    if (apiFormat === "gemini") {
      const action = wantsStream ? "streamGenerateContent" : "generateContent";
      const defaultBase = "https://generativelanguage.googleapis.com/v1beta";
      const effectiveBase = resolveGeminiBaseUrl(baseUrl) || defaultBase;
      const url = buildGeminiCustomUrl(effectiveBase, model, action, apiKey, true);

      const contents = messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: Array.isArray(m.parts) && m.parts.length > 0 ? m.parts : [{ text: String(m.content || "") }],
      }));
      const generationConfig: Record<string, unknown> = { temperature: 0.7 };
      if (maxTokens) generationConfig.maxOutputTokens = maxTokens;
      if (body?.responseMimeType) generationConfig.responseMimeType = String(body.responseMimeType);
      if (fastMode) {
        if (model.includes("2.5")) generationConfig.thinkingConfig = { thinkingBudget: 0 };
        else if (model.includes("gemini-3") || model.includes("gemini-4")) generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
      }
      const payload: Record<string, unknown> = { contents, generationConfig };
      if (systemPrompt) payload.systemInstruction = { parts: [{ text: systemPrompt }] };
      if (useSearchGrounding) payload.tools = [{ google_search: {} }];

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: wantsStream ? "text/event-stream, application/json" : "application/json",
      };
      applyCustomAuthHeaders(headers, apiKey, "gemini", authHeader, authPrefix, extraHeaders);

      upstreamResp = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
      if (!upstreamResp.ok && upstreamResp.status === 400 && generationConfig.thinkingConfig) {
        delete generationConfig.thinkingConfig;
        upstreamResp = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
      }
      if (!upstreamResp.ok && useSearchGrounding) {
        delete payload.tools;
        upstreamResp = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
      }
    } else if (apiFormat === "anthropic") {
      const effectiveBase = baseUrl || "https://api.anthropic.com/v1";
      const { messagesUrl } = buildAnthropicEndpoints(effectiveBase);
      const claudeMessages = messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }));
      const payload: Record<string, unknown> = { model, max_tokens: maxTokens || 1500, system: systemPrompt, messages: claudeMessages };
      if (wantsStream) payload.stream = true;

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: wantsStream ? "text/event-stream, application/json" : "application/json",
        "User-Agent": UPSTREAM_USER_AGENT,
      };
      applyCustomAuthHeaders(headers, apiKey, "anthropic", authHeader, authPrefix, extraHeaders);

      upstreamResp = await fetch(messagesUrl, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
    } else {
      let endpoint = "https://api.openai.com/v1/chat/completions";
      if (baseUrl) {
        endpoint = buildOpenAiEndpoints(baseUrl).chatUrl;
      } else if (provider === "groq") {
        endpoint = "https://api.groq.com/openai/v1/chat/completions";
      } else if (provider === "deepseek") {
        endpoint = "https://api.deepseek.com/chat/completions";
      } else if (provider === "openrouter") {
        endpoint = "https://openrouter.ai/api/v1/chat/completions";
      }

      const apiMessages: AiMessage[] = [];
      if (systemPrompt) apiMessages.push({ role: "system", content: systemPrompt });
      for (const m of messages) apiMessages.push({ role: String(m.role || "user"), content: String(m.content || "") });

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: wantsStream ? "text/event-stream, application/json" : "application/json",
        "User-Agent": UPSTREAM_USER_AGENT,
      };
      if (provider === "openrouter" && !baseUrl) headers["X-Title"] = "My Apps Hub";
      applyCustomAuthHeaders(headers, apiKey, "openai", authHeader, authPrefix, extraHeaders);

      const payload: Record<string, unknown> = { model, messages: apiMessages, temperature: 0.7 };
      if (maxTokens) payload.max_tokens = maxTokens;
      if (wantsStream) payload.stream = true;

      upstreamResp = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
    }

    if (!upstreamResp.ok) {
      const parsedErr = await parseErrorMessage(upstreamResp, provider.toUpperCase());
      return new Response(JSON.stringify({ error: { message: parsedErr.message }, retryDirect: parsedErr.isHtmlOrProxyBlock || upstreamResp.status >= 500 || (provider === "groq" && upstreamResp.status === 403) }), {
        status: upstreamResp.status,
        headers: { ...corsHeaders(), "Content-Type": "application/json" },
      });
    }

    const upstreamContentType = upstreamResp.headers.get("content-type") || "";
    if (wantsStream && upstreamResp.body && !upstreamContentType.includes("application/json")) {
      const stream = new ReadableStream({
        async start(controller) {
          const reader = upstreamResp.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0) controller.enqueue(value);
            }
            controller.close();
          } catch (err) {
            controller.error(err);
          } finally {
            controllerIsClosed = true;
            reader.releaseLock();
          }
        },
        cancel() {
          controllerIsClosed = true;
          ctrl.abort();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { ...corsHeaders(), "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" },
      });
    }

    const data = await upstreamResp.text();
    return new Response(data, {
      status: 200,
      headers: { ...corsHeaders(), "Content-Type": "application/json" },
    });
  } catch (err: any) {
    if (err?.name === "AbortError") return new Response();
    return jsonResponse({ retryDirect: true, error: { message: err?.message || "Upstream proxy error" } }, 502);
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (path === "/api/ai/test" && request.method === "POST") {
      return handleTest(request);
    }

    if (path === "/api/ai/chat" && request.method === "POST") {
      return handleChat(request);
    }

    return jsonResponse({ error: { message: "Not found" } }, 404);
  },
};
