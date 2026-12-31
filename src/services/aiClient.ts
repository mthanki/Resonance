import {
  AI_TOOL_DECLARATIONS,
  describeToolStatus,
  executeAiTool,
  type AiActionBadge,
  type AiToolContext,
} from './aiTools';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_TOOL_ROUNDS = 6;
const REQUEST_TIMEOUT_MS = 40000;
const AUTO_FAILOVER_TIMEOUT_MS = 25000;
const MAX_RETRIES = 1; // 2 attempts on manual/final candidate
const AUTO_MAX_CANDIDATES = 8;
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;

let cachedModelsKey = '';
let cachedModelsAt = 0;
let cachedModelsList: AiModelOption[] = [];
let sessionWorkingModel = '';
const sessionBadModels = new Set<string>();

export interface AiModelOption {
  id: string;
  displayName: string;
}

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface AiTurnResult {
  replyText: string;
  history: GeminiContent[];
  actions: AiActionBadge[];
  usedFallbackMode: boolean;
  usedModel?: string;
}

export class AiCancelledError extends Error {
  constructor() {
    super('Request cancelled.');
    this.name = 'AiCancelledError';
  }
}

export class AiTurnError extends Error {
  actions: AiActionBadge[];
  constructor(message: string, actions: AiActionBadge[] = []) {
    super(message);
    this.name = 'AiTurnError';
    this.actions = actions;
  }
}

const SYSTEM_INSTRUCTION = [
  'You are Resonance Assistant, an offline music library & playlist DJ inside the Resonance Android app.',
  'Always inspect the user\'s real local library using tools before answering library questions or creating/editing playlists.',
  'Never invent or guess track IDs — only pass IDs returned by query_tracks, get_listening_by_time, get_listening_stats, or get_playlist_tracks.',
  'When asked for a target playlist duration (e.g. 45 min), sum track durationSec carefully to stay close to the target.',
  'When following up to edit a playlist (remove/add/rename/delete/play), inspect list_playlists or get_playlist_tracks if needed so you use the right playlistId and trackIds.',
  'Keep replies concise, friendly, and clear.',
].join(' ');

function extractVersion(id: string, prefix: string): number {
  const re = new RegExp(`${prefix}-(\\d+(?:\\.\\d+)?)`, 'i');
  const m = id.match(re);
  return m ? parseFloat(m[1]) : 0;
}

function modelPriority(id: string): [number, number] {
  const s = id.toLowerCase();
  const isPreview = /preview|exp/.test(s);
  const isLite = /lite/.test(s);
  const geminiVer = extractVersion(s, 'gemini');
  const gemmaVer = extractVersion(s, 'gemma');

  // Prefer newest stable Gemini Flash first, then Lite, then Flash previews, then Gemma, then other Gemini.
  if (s.includes('gemini') && s.includes('flash') && !isLite && !isPreview) return [0, -geminiVer];
  if (s.includes('gemini') && s.includes('flash') && isLite && !isPreview) return [1, -geminiVer];
  if (s.includes('gemini') && s.includes('flash') && isPreview) return [2, -geminiVer];
  if (s.includes('gemma') && !isPreview) return [3, -gemmaVer];
  if (s.includes('gemma')) return [4, -gemmaVer];
  if (s.includes('gemini') && !isPreview) return [5, -geminiVer];
  if (s.includes('gemini')) return [6, -geminiVer];
  return [9, 0];
}

function compareModels(a: AiModelOption, b: AiModelOption): number {
  const pa = modelPriority(a.id);
  const pb = modelPriority(b.id);
  if (pa[0] !== pb[0]) return pa[0] - pb[0];
  if (pa[1] !== pb[1]) return pa[1] - pb[1];
  return a.id.localeCompare(b.id);
}

function dedupeActions(actions: AiActionBadge[]): AiActionBadge[] {
  const seenPlaylistIdx = new Map<string, number>();
  const out: AiActionBadge[] = [];
  for (const act of actions) {
    if (act.playlistId) {
      const prevIdx = seenPlaylistIdx.get(act.playlistId);
      if (prevIdx !== undefined) {
        out[prevIdx] = act;
        continue;
      }
      seenPlaylistIdx.set(act.playlistId, out.length);
    }
    out.push(act);
  }
  return out;
}

export function friendlyModelLabel(modelId: string, displayName?: string): string {
  if (!modelId || modelId === 'auto') return 'Auto (Recommended)';
  if (displayName && displayName !== modelId && displayName.length <= 28) return displayName;
  return modelId
    .replace(/^models\//, '')
    .split('-')
    .map((p) => (p.length > 0 ? p[0].toUpperCase() + p.slice(1) : p))
    .join(' ');
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function parseRetryAfterMs(res: Response, attempt: number): number {
  const header = res.headers.get('retry-after');
  if (header) {
    const sec = Number(header);
    if (Number.isFinite(sec) && sec > 0 && sec <= 15) return Math.round(sec * 1000);
  }
  const base = attempt === 0 ? 2000 : 4500;
  return base + Math.round(Math.random() * 600);
}

function formatApiError(status: number, body: string): string {
  if (status === 400 && /api.?key/i.test(body)) {
    return 'Invalid Google AI Studio API key. Check your key in Settings → AI Playlist Assistant.';
  }
  if (status === 403) {
    return 'Access denied (HTTP 403). Your API key may lack access to this model.';
  }
  if (status === 404) {
    return 'Model not found (HTTP 404). Open Settings → AI Playlist Assistant to pick another model.';
  }
  if (status === 429) {
    return 'Rate limit reached (HTTP 429). Wait a few seconds and tap Retry, or switch models.';
  }
  if (status === 503 || status === 502 || status === 504) {
    return `Model is temporarily overloaded or timed out (HTTP ${status}). Tap Retry in a moment or switch to a faster model (e.g. Gemini Flash).`;
  }
  if (status === 500) {
    return 'Google AI Studio hit a temporary server error (HTTP 500). Please retry.';
  }
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    if (parsed.error?.message) return parsed.error.message;
  } catch {
    // ignore non-JSON body
  }
  return `AI request failed (HTTP ${status}).`;
}

async function fetchJsonWithRetry(
  url: string,
  init: RequestInit | undefined,
  options: {
    signal?: AbortSignal;
    onStatus?: (msg: string) => void;
    maxRetries?: number;
    timeoutMs?: number;
  } = {}
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; body: string }> {
  const { signal, onStatus, maxRetries = MAX_RETRIES, timeoutMs = REQUEST_TIMEOUT_MS } = options;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) throw new AiCancelledError();

    const attemptController = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, timeoutMs);

    const onUserAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onUserAbort, { once: true });

    try {
      const res = await fetch(url, { ...init, signal: attemptController.signal });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        return { ok: true, data };
      }

      const errBody = await res.text().catch(() => '');
      if (isRetryableStatus(res.status) && attempt < maxRetries) {
        const waitMs = parseRetryAfterMs(res, attempt);
        onStatus?.(`Model busy (HTTP ${res.status}) — retrying (${attempt + 2}/${maxRetries + 1})…`);
        await sleep(waitMs, signal);
        continue;
      }
      return { ok: false, status: res.status, body: errBody };
    } catch (err) {
      if (signal?.aborted) {
        throw new AiCancelledError();
      }
      if (attempt < maxRetries) {
        const waitMs = (attempt === 0 ? 1800 : 4000) + Math.round(Math.random() * 500);
        onStatus?.(
          timedOut
            ? `Model timed out — retrying (${attempt + 2}/${maxRetries + 1})…`
            : `Connection hiccup — retrying (${attempt + 2}/${maxRetries + 1})…`
        );
        await sleep(waitMs, signal);
        continue;
      }
      if (timedOut) {
        throw new Error(
          'The model timed out (Google AI Studio / Gemma may be under heavy load). Tap Retry or try another model.'
        );
      }
      const msg = err instanceof Error ? err.message : '';
      if (/network request failed|failed to fetch/i.test(msg)) {
        throw new Error('Network error — check your internet connection and tap Retry.');
      }
      throw new Error(msg || 'Request failed. Please retry.');
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onUserAbort);
    }
  }

  throw new Error('Request failed after retries.');
}

export async function fetchAvailableModels(apiKey: string): Promise<AiModelOption[]> {
  const key = apiKey.trim();
  if (!key) throw new Error('Enter your Google AI Studio API key first.');
  const resp = await fetchJsonWithRetry(`${API_BASE}/models?key=${encodeURIComponent(key)}`, undefined);
  if (!resp.ok) {
    throw new Error(formatApiError(resp.status, resp.body));
  }
  const data = resp.data as {
    models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
  };
  const models: AiModelOption[] = (data.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => ({
      id: (m.name ?? '').replace(/^models\//, ''),
      displayName: m.displayName || (m.name ?? '').replace(/^models\//, ''),
    }))
    .filter(
      (m) =>
        m.id.length > 0 &&
        !/embedding|imagen|veo|tts|aqa|bisect|audio|live|robotics|computer-use|image/i.test(m.id)
    )
    .sort(compareModels);

  if (models.length === 0) {
    throw new Error('No compatible text-generation models returned for this key.');
  }
  if (cachedModelsKey !== key) {
    sessionWorkingModel = '';
    sessionBadModels.clear();
  }
  cachedModelsKey = key;
  cachedModelsAt = Date.now();
  cachedModelsList = models;
  return models;
}

async function getCandidateModels(apiKey: string, requestedModel: string): Promise<string[]> {
  const req = requestedModel.trim();
  const isAuto = !req || req === 'auto';
  const orderAuto = (ids: string[]) => {
    const healthy = ids.filter((id) => !sessionBadModels.has(id));
    const pool = healthy.length > 0 ? healthy : ids;
    const prioritized =
      sessionWorkingModel && pool.includes(sessionWorkingModel)
        ? [sessionWorkingModel, ...pool.filter((id) => id !== sessionWorkingModel)]
        : pool;
    return prioritized.slice(0, AUTO_MAX_CANDIDATES);
  };
  if (cachedModelsKey === apiKey && Date.now() - cachedModelsAt < MODEL_CACHE_TTL_MS && cachedModelsList.length > 0) {
    const allIds = cachedModelsList.map((m) => m.id);
    if (isAuto) return orderAuto(allIds);
    const rest = allIds.filter((id) => id !== req && !sessionBadModels.has(id)).slice(0, 2);
    return [req, ...rest];
  }
  try {
    const list = await fetchAvailableModels(apiKey);
    const allIds = list.map((m) => m.id);
    if (isAuto) return orderAuto(allIds);
    const rest = allIds.filter((id) => id !== req && !sessionBadModels.has(id)).slice(0, 2);
    return [req, ...rest];
  } catch (err) {
    if (!isAuto) return [req];
    throw err;
  }
}

function isFailoverWorthyError(message: string): boolean {
  return /timed out|overloaded|HTTP 503|HTTP 504|HTTP 502|HTTP 429|HTTP 404|not found|Rate limit/i.test(message);
}

function buildSystemInstruction(linkedPlaylistId?: string, isPlaceholder?: boolean): string {
  if (!linkedPlaylistId) return SYSTEM_INSTRUCTION;
  if (isPlaceholder) {
    return `${SYSTEM_INSTRUCTION} This conversation is linked to an empty placeholder draft playlist (ID "${linkedPlaylistId}"). When creating the user's requested playlist, call create_playlist normally — the app will automatically fill and rename this placeholder.`;
  }
  return `${SYSTEM_INSTRUCTION} This conversation is linked to existing custom playlist ID "${linkedPlaylistId}". When the user asks to tweak "this playlist" or "it", inspect and update that playlistId unless they explicitly ask for a separate new playlist.`;
}

function buildFallbackPrompt(linkedPlaylistId?: string, isPlaceholder?: boolean): string {
  const specs = AI_TOOL_DECLARATIONS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters.properties,
    required: t.parameters.required ?? [],
  }));
  return `${buildSystemInstruction(linkedPlaylistId, isPlaceholder)}

If you need to call a tool, respond ONLY with valid JSON:
{"tool": "<tool_name>", "args": {<arguments>}}
When ready to answer the user, respond ONLY with valid JSON:
{"reply": "<your concise response>"}
Available tools:
${JSON.stringify(specs)}`;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const tryParse = (s: string) => {
    try {
      const parsed = JSON.parse(s);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(cleaned);
  if (direct) return direct;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) return tryParse(cleaned.slice(start, end + 1));
  return null;
}

function checkBlockedReason(data: Record<string, unknown>): string | null {
  const fb = data.promptFeedback as { blockReason?: string } | undefined;
  if (fb?.blockReason) {
    return `Request was blocked by model policy (${fb.blockReason}). Try rephrasing.`;
  }
  const cands = data.candidates as Array<{ finishReason?: string }> | undefined;
  if (!cands || cands.length === 0) {
    return 'The model returned an empty response. Tap Retry or try another model.';
  }
  const reason = cands[0]?.finishReason;
  if (reason === 'SAFETY' || reason === 'RECITATION') {
    return `Response stopped by model filter (${reason}). Try rephrasing your request.`;
  }
  return null;
}

async function safeExecuteTool(
  name: string,
  args: Record<string, unknown>,
  context?: AiToolContext
): Promise<{ result: Record<string, unknown>; action?: AiActionBadge }> {
  try {
    return await executeAiTool(name, args, context);
  } catch (err) {
    return {
      result: { error: err instanceof Error ? err.message : `Tool "${name}" failed.` },
    };
  }
}

async function runFallbackJsonLoop(
  apiKey: string,
  model: string,
  baseHistory: GeminiContent[],
  userMessage: string,
  options: {
    signal?: AbortSignal;
    onToolStatus?: (status: string) => void;
    fastFailover?: boolean;
    linkedPlaylistId?: string;
    isPlaceholder?: boolean;
    getToolContext?: () => AiToolContext | undefined;
  }
): Promise<AiTurnResult> {
  const contents: GeminiContent[] = [
    ...baseHistory,
    { role: 'user', parts: [{ text: userMessage }] },
  ];
  const actions: AiActionBadge[] = [];
  const systemText = buildFallbackPrompt(options.linkedPlaylistId, options.isPlaceholder);

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      options.onToolStatus?.(round === 0 ? 'Thinking (compat mode)…' : 'Reviewing results…');
      const resp = await fetchJsonWithRetry(
        `${API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemText }] },
            contents,
            generationConfig: { temperature: 0.4 },
          }),
        },
        {
          signal: options.signal,
          onStatus: options.onToolStatus,
          maxRetries: options.fastFailover && round === 0 ? 0 : MAX_RETRIES,
          timeoutMs: options.fastFailover && round === 0 ? AUTO_FAILOVER_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
        }
      );
      if (!resp.ok) {
        throw new Error(formatApiError(resp.status, resp.body));
      }
      const blocked = checkBlockedReason(resp.data);
      if (blocked) throw new Error(blocked);

      const candidates = resp.data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      const rawText = (candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join('\n')
        .trim();
      const obj = extractJsonObject(rawText);
      if (obj && typeof obj.tool === 'string') {
        const toolName = obj.tool;
        const toolArgs = (obj.args && typeof obj.args === 'object' ? obj.args : {}) as Record<string, unknown>;
        options.onToolStatus?.(describeToolStatus(toolName));
        const { result, action } = await safeExecuteTool(
          toolName,
          toolArgs,
          options.getToolContext?.()
        );
        if (action) actions.push(action);
        contents.push({ role: 'model', parts: [{ text: rawText }] });
        contents.push({
          role: 'user',
          parts: [{ text: `TOOL_RESULT (${toolName}): ${JSON.stringify(result)}` }],
        });
        continue;
      }
      const replyText = obj && typeof obj.reply === 'string' ? obj.reply : rawText || 'Done.';
      contents.push({ role: 'model', parts: [{ text: replyText }] });
      return { replyText, history: contents, actions: dedupeActions(actions), usedFallbackMode: true };
    }

    return {
      replyText: 'Reached the tool-call limit for this turn. Try asking a slightly narrower follow-up.',
      history: contents,
      actions: dedupeActions(actions),
      usedFallbackMode: true,
    };
  } catch (err) {
    if (err instanceof AiCancelledError) throw err;
    throw new AiTurnError(err instanceof Error ? err.message : 'Request failed.', dedupeActions(actions));
  }
}

export async function runAiTurn(params: {
  apiKey: string;
  model: string;
  history: GeminiContent[];
  userMessage: string;
  signal?: AbortSignal;
  onToolStatus?: (status: string) => void;
  linkedPlaylistId?: string;
  isPlaceholder?: boolean;
}): Promise<AiTurnResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) throw new Error('Add your Google AI Studio API key first.');

  const isAuto = !params.model.trim() || params.model.trim() === 'auto';
  const candidates = await getCandidateModels(apiKey, params.model);
  let lastError: Error | null = null;

  for (let ci = 0; ci < candidates.length; ci++) {
    const model = candidates[ci];
    const hasBackup = isAuto && ci < candidates.length - 1;
    if (ci > 0) {
      params.onToolStatus?.(`Switching to ${friendlyModelLabel(model)}…`);
    }
    try {
      const res = await runSingleModelTurn({
        apiKey,
        model,
        history: params.history,
        userMessage: params.userMessage,
        signal: params.signal,
        onToolStatus: params.onToolStatus,
        fastFailover: hasBackup,
        linkedPlaylistId: params.linkedPlaylistId,
        isPlaceholder: params.isPlaceholder,
      });
      sessionWorkingModel = model;
      sessionBadModels.delete(model);
      return { ...res, usedModel: model };
    } catch (err) {
      if (err instanceof AiCancelledError) throw err;
      const e = err instanceof Error ? err : new Error('Request failed.');
      if (/HTTP 404|HTTP 403|not found/i.test(e.message)) {
        sessionBadModels.add(model);
      }
      lastError = e;
      // Don't fail over if the key is invalid or a playlist was already modified mid-turn
      const partialActions = err instanceof AiTurnError ? err.actions : [];
      if (
        !hasBackup ||
        partialActions.length > 0 ||
        !isFailoverWorthyError(e.message)
      ) {
        throw e;
      }
    }
  }

  throw lastError ?? new Error('No Google AI Studio model could complete the request.');
}

async function runSingleModelTurn(params: {
  apiKey: string;
  model: string;
  history: GeminiContent[];
  userMessage: string;
  signal?: AbortSignal;
  onToolStatus?: (status: string) => void;
  fastFailover?: boolean;
  linkedPlaylistId?: string;
  isPlaceholder?: boolean;
}): Promise<AiTurnResult> {
  const { apiKey, model, fastFailover, linkedPlaylistId, isPlaceholder } = params;
  let placeholderActive = isPlaceholder === true && !!linkedPlaylistId;
  const getToolContext = (): AiToolContext | undefined =>
    placeholderActive && linkedPlaylistId
      ? {
          placeholderPlaylistId: linkedPlaylistId,
          onPlaceholderPromoted: () => {
            placeholderActive = false;
          },
        }
      : undefined;

  const systemText = buildSystemInstruction(linkedPlaylistId, isPlaceholder);

  const contents: GeminiContent[] = [
    ...params.history,
    { role: 'user', parts: [{ text: params.userMessage }] },
  ];
  const actions: AiActionBadge[] = [];

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      params.onToolStatus?.(round === 0 ? 'Thinking…' : 'Reviewing results…');
      const resp = await fetchJsonWithRetry(
        `${API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemText }] },
            contents,
            tools: [{ functionDeclarations: AI_TOOL_DECLARATIONS }],
            generationConfig: { temperature: 0.4 },
          }),
        },
        {
          signal: params.signal,
          onStatus: params.onToolStatus,
          maxRetries: fastFailover && round === 0 ? 0 : MAX_RETRIES,
          timeoutMs: fastFailover && round === 0 ? AUTO_FAILOVER_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
        }
      );

      if (!resp.ok) {
        // Automatically fall back to JSON tool-calling for models without native tool support (e.g. certain Gemma 3 variants)
        if (
          resp.status === 400 &&
          /function calling|tools|developer instruction|system.?instruction/i.test(resp.body) &&
          round === 0
        ) {
          return await runFallbackJsonLoop(apiKey, model, params.history, params.userMessage, {
            signal: params.signal,
            onToolStatus: params.onToolStatus,
            fastFailover,
            linkedPlaylistId,
            isPlaceholder,
            getToolContext,
          });
        }
        throw new Error(formatApiError(resp.status, resp.body));
      }

      const blocked = checkBlockedReason(resp.data);
      if (blocked) throw new Error(blocked);

      const candidates = resp.data.candidates as Array<{ content?: { parts?: GeminiPart[] } }>;
      const parts = candidates?.[0]?.content?.parts ?? [];
      const fnCalls = parts.filter((p) => p.functionCall && typeof p.functionCall.name === 'string');

      if (fnCalls.length === 0) {
        const replyText =
          parts
            .filter((p) => !p.thought && typeof p.text === 'string')
            .map((p) => p.text ?? '')
            .filter(Boolean)
            .join('\n')
            .trim() || 'Done.';
        contents.push({ role: 'model', parts: parts.length > 0 ? parts : [{ text: replyText }] });
        return { replyText, history: contents, actions: dedupeActions(actions), usedFallbackMode: false };
      }

      contents.push({ role: 'model', parts });
      const responseParts: GeminiPart[] = [];
      for (const fc of fnCalls) {
        const name = fc.functionCall!.name;
        const args = (fc.functionCall!.args ?? {}) as Record<string, unknown>;
        params.onToolStatus?.(describeToolStatus(name));
        const { result, action } = await safeExecuteTool(name, args, getToolContext());
        if (action) actions.push(action);
        responseParts.push({
          functionResponse: {
            name,
            response: result,
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }

    return {
      replyText: 'Reached the tool-call limit for this turn. You can send a follow-up to continue.',
      history: contents,
      actions: dedupeActions(actions),
      usedFallbackMode: false,
    };
  } catch (err) {
    if (err instanceof AiCancelledError) throw err;
    throw new AiTurnError(err instanceof Error ? err.message : 'Request failed.', dedupeActions(actions));
  }
}
