import { ApiError, GoogleGenAI, type Part, type ThinkingLevel } from '@google/genai';
import { decodeTtsAudio, toVoiceClip, type Pcm, type VoiceClip } from './audio.js';
import { config } from './config.js';

// @google/genai v3 defaults to the `v1` API; TTS, per-part media resolution and some
// models are only on `v1beta`, so we pin it for every call.
let client: GoogleGenAI | undefined;
function ai() {
  return (client ??= new GoogleGenAI({
    apiKey: config.geminiApiKey,
    apiVersion: 'v1beta',
    httpOptions: { timeout: 120_000 }, // a safety net: withFallback sets the real limits
  }));
}

const TRANSIENT = new Set([500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A model that has not answered by now is treated as down (a full lesson takes about 50 s). */
const CALL_TIMEOUT_MS = 90_000;
/** Lesson and news calls: with no answer by now, the next model starts too and the first answer wins. */
export const HEDGE_MS = 45_000;
/** A model that failed or was too slow goes to the end of the line for this long. */
const COOLDOWN_MS = 10 * 60_000;
/** Pause before going through all the models again, and the least time worth another round. */
const ROUND_PAUSE_MS = 10_000;
const MIN_ROUND_MS = 40_000;

const cooldown = new Map<string, number>();
export const resetCooldown = () => cooldown.clear();

/** No model could answer right now (overload, timeout, quota): the same request may work later. */
export class ModelsBusyError extends Error {
  constructor(cause: unknown) {
    super(`No Gemini model is available: ${String(cause).slice(0, 300)}`, { cause });
    this.name = 'ModelsBusyError';
  }
}

export type FallbackOptions = {
  /** Start the next model in parallel after this long without an answer. */
  hedgeMs?: number;
  /** When all models fail for a temporary reason, keep trying until this time (epoch ms). */
  deadline?: number;
};

type Run<T> = (model: string, signal: AbortSignal) => Promise<T>;
const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : undefined);

/**
 * Tries each model in order. During an outage Gemini models answer 503 or simply hang, so a
 * call has a time limit, a quick 5xx gets one retry on the same model, and any other error
 * (quota, timeout, unsupported model) moves on — on the free tier each model has its own
 * daily quota. Models that just failed are tried last.
 */
export async function withFallback<T>(models: string[], run: Run<T>, opts: FallbackOptions = {}): Promise<T> {
  for (;;) {
    const failures: unknown[] = [];
    try {
      return await tryModels(models, run, opts, failures);
    } catch (error) {
      const temporary = failures.some((e) => TRANSIENT.has(statusOf(e) ?? 0) || isConnection(e));
      if (!temporary) throw failures.some((e) => statusOf(e) === 429) ? new ModelsBusyError(error) : error;
      if (!opts.deadline || Date.now() + ROUND_PAUSE_MS + MIN_ROUND_MS > opts.deadline) throw new ModelsBusyError(error);
      console.warn('all gemini models failed, trying again');
      await sleep(ROUND_PAUSE_MS);
    }
  }
}

/** A timeout or a dropped connection. */
function isConnection(error: unknown): boolean {
  return error instanceof Error && /abort|timeout|timed out|fetch failed/i.test(`${error.name} ${error.message}`);
}

/** One pass over the models: the next one starts when the last failed, or is slower than `hedgeMs`. */
function tryModels<T>(models: string[], run: Run<T>, opts: FallbackOptions, failures: unknown[]): Promise<T> {
  const now = Date.now();
  const isDown = (m: string) => Number((cooldown.get(m) ?? 0) > now);
  const queue = [...models].sort((x, y) => isDown(x) - isDown(y));
  const running = new Map<string, AbortController>();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const startNext = () => {
      clearTimeout(hedge);
      const model = queue.shift();
      if (!model) {
        if (!running.size) {
          settled = true;
          reject(failures.at(-1) ?? new Error('No models configured'));
        }
        return;
      }
      const stop = new AbortController();
      running.set(model, stop);
      if (opts.hedgeMs) hedge = setTimeout(startNext, opts.hedgeMs);
      callModel(model, run, stop.signal, opts.deadline).then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(hedge);
          cooldown.delete(model);
          // Models that started earlier and still have no answer: don't wait for them first next time.
          const started = [...running.keys()];
          for (const slow of started.slice(0, started.indexOf(model))) cooldown.set(slow, Date.now() + COOLDOWN_MS);
          for (const controller of running.values()) controller.abort();
          resolve(value);
        },
        (error) => {
          running.delete(model);
          if (settled) return;
          failures.push(error);
          cooldown.set(model, Date.now() + COOLDOWN_MS);
          startNext();
        },
      );
    };
    startNext();
  });
}

async function callModel<T>(model: string, run: Run<T>, stop: AbortSignal, deadline?: number): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const limit = Math.max(1, Math.min(CALL_TIMEOUT_MS, (deadline ?? Infinity) - started));
    try {
      return await run(model, AbortSignal.any([stop, AbortSignal.timeout(limit)]));
    } catch (error) {
      if (stop.aborted) throw error; // another model answered first
      const status = statusOf(error);
      const ms = Date.now() - started;
      console.warn(`gemini ${model} attempt ${attempt} failed after ${ms} ms`, status ?? '', String(error).slice(0, 300));
      if (attempt > 1 || !status || !TRANSIENT.has(status) || ms > 10_000) throw error;
      await sleep(2000);
    }
  }
}

export type Thinking = 'minimal' | 'low' | 'medium' | 'high';

function thinkingConfig(level?: Thinking) {
  return level ? { thinkingLevel: level.toUpperCase() as ThinkingLevel } : undefined;
}

/** Structured generation: the model must answer with JSON matching `schema`. */
export async function generateJson<T>(opts: {
  models: string[];
  system: string;
  parts: Part[];
  schema: object;
  thinking?: Thinking;
  fallback?: FallbackOptions;
}): Promise<T> {
  return (await generateJsonWithSources<T>(opts)).data;
}

/**
 * Structured generation that may search the web first (Google Search grounding).
 * JSON + search together is a preview feature: if a model rejects it, we retry that
 * model without search rather than failing the user's message.
 */
export async function generateJsonWithSources<T>(opts: {
  models: string[];
  system: string;
  parts: Part[];
  schema: object;
  thinking?: Thinking;
  search?: boolean;
  fallback?: FallbackOptions;
}): Promise<{ data: T; sources: Source[] }> {
  return withFallback(opts.models, async (model, abortSignal) => {
    const call = async (search: boolean) => {
      const res = await ai().models.generateContent({
        model,
        contents: [{ role: 'user', parts: opts.parts }],
        config: {
          abortSignal,
          systemInstruction: opts.system,
          responseMimeType: 'application/json',
          responseJsonSchema: opts.schema,
          thinkingConfig: thinkingConfig(opts.thinking),
          tools: search ? [{ googleSearch: {} }] : undefined,
        },
      });
      const text = res.text;
      if (!text) throw new Error(`Empty response from ${model} (${res.candidates?.[0]?.finishReason ?? 'no candidate'})`);
      return { data: parseJson<T>(text), sources: sourcesOf(res) };
    };
    if (!opts.search) return call(false);
    try {
      return await call(true);
    } catch (error) {
      // On the free tier, grounding may be unavailable (an error or a zero quota, i.e. 429),
      // so one plain retry on the same model; if that fails too, withFallback moves on.
      console.warn(`gemini ${model}: JSON with search failed, retrying without search`, String(error).slice(0, 200));
      return call(false);
    }
  }, opts.fallback);
}

/** Parses model JSON, tolerating a stray ```json fence (seen with tools enabled). */
export function parseJson<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(trimmed) as T;
}

export type Source = { title: string; url: string };

function sourcesOf(res: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>): Source[] {
  const sources: Source[] = [];
  for (const chunk of res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
    const url = chunk.web?.uri;
    if (url && !sources.some((s) => s.url === url)) sources.push({ title: chunk.web?.title || chunk.web?.domain || url, url });
  }
  return sources;
}

/** Free-form text answer, optionally grounded in Google Search. Returns the cited sources too. */
export async function generateText(opts: {
  models: string[];
  system: string;
  parts: Part[];
  thinking?: Thinking;
  search?: boolean;
}): Promise<{ text: string; sources: Source[] }> {
  return withFallback(opts.models, async (model, abortSignal) => {
    const res = await ai().models.generateContent({
      model,
      contents: [{ role: 'user', parts: opts.parts }],
      config: {
        abortSignal,
        systemInstruction: opts.system,
        thinkingConfig: thinkingConfig(opts.thinking),
        tools: opts.search ? [{ googleSearch: {} }] : undefined,
      },
    });
    const text = res.text?.trim();
    if (!text) throw new Error(`Empty response from ${model} (${res.candidates?.[0]?.finishReason ?? 'no candidate'})`);
    return { text, sources: sourcesOf(res) };
  });
}

// ---- speech ----------------------------------------------------------------

function extractAudio(res: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>, model: string): Pcm {
  const audio = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!audio?.data) throw new Error(`No audio from ${model}`);
  return decodeTtsAudio(Buffer.from(audio.data, 'base64'), audio.mimeType);
}

/**
 * Text → PCM. `style` is a sustained delivery instruction (kept out of the text:
 * the TTS models read the text verbatim, so instructions there would be spoken).
 */
async function speakPcm(text: string, style: string, voice: string): Promise<Pcm> {
  return withFallback(config.ttsModels, async (model, abortSignal) => {
    const res = await ai().models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text, speechMetadata: { style } }] }],
      config: { abortSignal, responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice } } },
    });
    return extractAudio(res, model);
  });
}

/** Text → voice clip (OGG/Opus). */
export async function speak(text: string, style: string, name: string, voice = config.ttsVoices[0]!): Promise<VoiceClip> {
  return toVoiceClip(await speakPcm(text, style, voice), name);
}

export type Turn = { speaker: string; text: string };

/**
 * A dialogue → voice clip. Gemini TTS renders up to two speakers in one natural take;
 * with more speakers, or if that fails, each turn is spoken separately and joined.
 */
export async function speakDialogue(turns: Turn[], style: string, name: string): Promise<VoiceClip> {
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const voiceOf = (speaker: string) => config.ttsVoices[speakers.indexOf(speaker) % config.ttsVoices.length]!;
  // Speaker labels go to the API as plain ASCII ids; the learner never hears them.
  const idOf = (speaker: string) => `Speaker${speakers.indexOf(speaker) + 1}`;

  if (speakers.length === 2) {
    try {
      const pcm = await withFallback(config.ttsModels, async (model, abortSignal) => {
        const res = await ai().models.generateContent({
          model,
          contents: [{ role: 'user', parts: turns.map((t) => ({ text: t.text, speechMetadata: { speaker: idOf(t.speaker), style } })) }],
          config: {
            abortSignal,
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: speakers.map((speaker) => ({
                  speaker: idOf(speaker),
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceOf(speaker) } },
                })),
              },
            },
          },
        });
        return extractAudio(res, model);
      });
      return toVoiceClip(pcm, name);
    } catch (error) {
      console.warn('multi-speaker TTS failed, falling back to turn-by-turn', String(error).slice(0, 300));
    }
  }

  // Turn by turn, a few at a time (order is kept by index).
  const clips: Pcm[] = new Array(turns.length);
  let next = 0;
  const worker = async () => {
    while (next < turns.length) {
      const i = next++;
      clips[i] = await speakPcm(turns[i]!.text, style, voiceOf(turns[i]!.speaker));
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, turns.length) }, worker));
  return toVoiceClip(joinPcm(clips, 0.45), name);
}

/** Concatenates clips with `gapSeconds` of silence between them (resampling is not needed: all are 24 kHz). */
export function joinPcm(clips: Pcm[], gapSeconds: number): Pcm {
  const sampleRate = clips[0]?.sampleRate ?? 24000;
  const gap = Math.round(sampleRate * gapSeconds);
  const total = clips.reduce((n, c) => n + c.samples.length, 0) + gap * Math.max(0, clips.length - 1);
  const samples = new Int16Array(total);
  let pos = 0;
  clips.forEach((c, i) => {
    samples.set(c.samples, pos);
    pos += c.samples.length + (i < clips.length - 1 ? gap : 0);
  });
  return { samples, sampleRate };
}
