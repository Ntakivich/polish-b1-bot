// All settings come from environment variables (see .env.example).
// Getters are lazy so modules can be imported (e.g. in tests) without a full env.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var ${name}`);
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

function list(name: string, fallback: string): string[] {
  return optional(name, fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  get telegramToken() {
    return required('TELEGRAM_BOT_TOKEN');
  },
  get webhookSecret() {
    return required('TELEGRAM_WEBHOOK_SECRET');
  },
  get geminiApiKey() {
    return required('GEMINI_API_KEY');
  },
  get databaseUrl() {
    return required('DATABASE_URL');
  },
  get cronSecret() {
    return required('CRON_SECRET');
  },

  // Model chains: the first model that works wins (each free-tier model has its own quota).
  // Gemini 4 Hydrogen leads everywhere; on errors or exhausted quota the next model takes over.
  // Model ids checked against the Gemini API docs in December 2026.

  /** The daily lesson and news digest (2 big calls a day) — quality matters most. */
  get lessonModels() {
    return list('GEMINI_LESSON_MODELS', 'gemini-4-hydrogen,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite');
  },
  /** Blind “solver” that re-checks generated closed questions. */
  get checkModels() {
    return list('GEMINI_CHECK_MODELS', 'gemini-4-hydrogen,gemini-3.5-flash-lite,gemini-3.6-flash');
  },
  /** Reviews of answers (text, voice, handwriting photos), explanations and the daily summary. */
  get reviewModels() {
    return list('GEMINI_REVIEW_MODELS', 'gemini-4-hydrogen,gemini-3.5-flash-lite,gemini-3.6-flash');
  },
  /** Free conversation with Google Search grounding. */
  get chatModels() {
    return list('GEMINI_CHAT_MODELS', 'gemini-4-hydrogen,gemini-3.5-flash-lite,gemini-3.6-flash');
  },
  get ttsModels() {
    return list('GEMINI_TTS_MODELS', 'gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts');
  },
  /**
   * Prebuilt voices, in speaker order: the narrator and dialogues use the first ones,
   * the 4-person “opinions” listening task uses all four (female, male, female, male).
   */
  get ttsVoices() {
    return list('GEMINI_TTS_VOICES', 'Kore,Charon,Aoede,Puck');
  },
  /** Free chat may search the web. Grounding needs the paid tier on Gemini 3+ models. */
  get chatSearch() {
    return optional('CHAT_SEARCH', 'on') !== 'off';
  },

  /** Lesson days and the “today” boundary follow this timezone. */
  get timezone() {
    return optional('TIMEZONE', 'Europe/Warsaw');
  },
  /** If set, new users must open t.me/<bot>?start=<INVITE_CODE>. */
  get inviteCode() {
    return process.env.INVITE_CODE || '';
  },
  /** Gemini checks (reviews, chat, “listen”) per user per day — protects the quota. */
  get maxChecksPerDay() {
    return Number(optional('MAX_CHECKS_PER_DAY', '40'));
  },
  /** Stop scheduled posts after this many days without any reply from the user. */
  get inactiveDaysBeforePause() {
    return Number(optional('INACTIVE_DAYS_BEFORE_PAUSE', '7'));
  },
  /** Comma-separated RSS feeds for the midday news digest (see src/news.ts for the defaults). */
  get newsFeeds() {
    return list('NEWS_FEEDS', '');
  },
};
