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
    httpOptions: { timeout: 240_000 },
  }));
}

const TRANSIENT = new Set([500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tries each model in order. A transient error (overloaded/5xx) gets one retry
 * on the same model; quota (429), unsupported-model and other errors move on
 * to the next model — on the free tier each model has its own daily quota.
 */
export async function withFallback<T>(models: string[], run: (model: string) => Promise<T>): Promise<T> {
  let lastError: unknown = new Error('No models configured');
  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await run(model);
      } catch (error) {
        lastError = error;
        const status = error instanceof ApiError ? error.status : undefined;
        console.warn(`gemini ${model} attempt ${attempt} failed`, status ?? '', String(error).slice(0, 300));
        if (!status || !TRANSIENT.has(status)) break;
        await sleep(2000);
      }
    }
  }
  throw lastError;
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
}): Promise<{ data: T; sources: Source[] }> {
  return withFallback(opts.models, async (model) => {
    const call = async (search: boolean) => {
      const res = await ai().models.generateContent({
        model,
        contents: [{ role: 'user', parts: opts.parts }],
        config: {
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
  });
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
  return withFallback(opts.models, async (model) => {
    const res = await ai().models.generateContent({
      model,
      contents: [{ role: 'user', parts: opts.parts }],
      config: {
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
  return withFallback(config.ttsModels, async (model) => {
    const res = await ai().models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text, speechMetadata: { style } }] }],
      config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice } } },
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
      const pcm = await withFallback(config.ttsModels, async (model) => {
        const res = await ai().models.generateContent({
          model,
          contents: [{ role: 'user', parts: turns.map((t) => ({ text: t.text, speechMetadata: { speaker: idOf(t.speaker), style } })) }],
          config: {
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
