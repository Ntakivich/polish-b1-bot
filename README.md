# Polish B1 Bot

A Telegram bot that prepares adults for the Polish state certificate exam at level **B1** (*egzamin certyfikatowy z języka polskiego jako obcego*). The bot speaks **only Polish**. Each day follows one topic from the official exam catalogue and covers all five parts of the exam.

| When (Warsaw) | What arrives | What the learner does |
|---|---|---|
| 🐓 ~07:00 | **8 new B1 words** with Polish definitions, forms or aspect pairs, case government, collocations and examples, plus a voice clip. **Grammar of the day**: the stored rule, then 6 examples on the day's topic, each with the key form in bold and why it is that form (one shows a contrast or exception). **Spaced-repetition review** as quiz polls: up to 12 due words, taken in turn from different past lessons; a word left unanswered waits until the next day so others get their turn. | listens, repeats, answers the polls |
| 🐙 ~12:00 | **Top 5 world news stories**, each in 2–3 short B1 sentences with a 3–5 word glossary (no links; only the outlets are named) and an audio version to read along with. | reads along with the narrator |
| 🐛 ~15:00 | **Reading text** (230–320 words) that uses the day's words, with read-along audio. Exam-style **reading** and **grammar** quiz polls. A written **grammar task** (exam tasks IV/V/VI) and, right under it, a **writing task** in an official text form, alternating between the short (25–50 words) and long (150–175 words) format. | answers the polls, then writes by text, voice or a photo of handwriting |
| 🦇 ~19:00 | **Listening** recording (dialogue, interview, announcement, or four people giving opinions) synthesized with several voices, exam-style questions, and a transcript button for a second listen with the text. A **speaking task** (monologue, role-play or opinion). | answers the polls, records a voice answer |

**Read along with the narrator.** Every text, word list and news digest comes with a recording, and the bot keeps asking the learner to play it and read the text aloud *with* the narrator (shadowing): it trains pronunciation, rhythm and memory at once. For listening the advice is: listen once without the text, answer, then open the transcript and listen again while reading.

**No time? Do it later.** Tasks don't expire with the next message. The bot says so with each task: the learner can answer later or do everything in the evening.
- Tasks run in order (grammar → writing → speaking), but all tasks of a part are shown at once: the writing task comes right under the grammar task. A task that arrives while an earlier one is still open waits in line and doesn't take its place; when its turn comes, the bot points at the message it is in instead of sending it again.
- Replying (Telegram *Reply*) to a task message answers that task, whatever is open; this also works for yesterday's tasks.
- *Pomiń* skips a task; *Dalej 🐾* after the feedback opens the next one.

**Daily summary.** After the last task (or with `/podsumowanie`, or the next morning if the day wasn't finished) a short coach note: what went well, what to watch with examples from the learner's own mistakes, and an encouraging send-off that fits the day. The numbers are computed in code; the model only writes the words.

**Tone.** Few emoji, and when there is one it is a silly animal or a little monster (🦉🐙🦖👾) rather than ✅/⚠️ icons.

**Answers.** Text, voice notes and **photos of handwritten answers** all work. The bot first shows what it heard or read ("Usłyszałem / Odczytałem: …"), because speech recognition and OCR silently "fix" endings and diacritics. Then it grades the answer:
- writing and speaking get **points by the official criteria** (task completion, language range, accuracy) against the 50% pass mark;
- grammar items are checked against the answer key;
- up to 5 corrections, each with a one-line rule and an error category;
- a corrected version of the answer that you can play as audio (🦜 Posłuchaj);
- a 🦉 Wyjaśnij button for a longer explanation.

**Free chat.** Any message that isn't an answer to a task gets a reply in Polish: a question, a voice note about your day, a photo of a sign or menu. The bot can search the web for current facts and adds up to 3 gentle corrections. If you write something unrelated while a task is open, it is recognised as not being an answer and handled as chat; the task stays open.

**Progress.** `/postepy` shows your score in each exam part (last 30 days) against the 50% pass mark, the size of your SRS deck and your most frequent error types.

Commands: `/dzis` (today's lesson), `/powtorka` (review now), `/podsumowanie` (summary of the day), `/postepy`, `/egzamin` (exam format), `/pauza`, `/wznow`, `/pomoc`.

## Grounding in the official exam

Sources were read and checked in December 2026:

- **Exam format and pass rule.** Rozporządzenie MNiSW z 14.02.2025 (Dz.U. 2025 poz. 217), plus the official papers from February and April 2024 and the 2020 sample test.
  - Parts: listening 30 pts, reading 30, grammar 30 (tasks I–VIII), writing 30, speaking 40.
  - You need **at least 50% in each part**.
  - Writing: one set of two texts, a short one (25–50 words) and a long one (150–175 words), 200 words together.
- **Topics.** The official *Katalog B*: 16 blocks and 82 subtopics, copied verbatim into [src/content/topics.ts](src/content/topics.ts). They are spread evenly over an 82-day cycle, and the topic block changes every day.
- **Grammar.** The B1 *Lista zagadnień gramatycznych*: cases and their functions, virile plural, numerals, aspect, tenses, imperative with *niech*, conditional with *gdyby*, comparison, conjunctions, prepositions, *swój*, double negation, vocative.
  - Passive voice, participles and *-no/-to* forms are B2 and left out.
  - Each point is practised in the format of one exam grammar task.
  - Rules are stored in [src/content/grammar.ts](src/content/grammar.ts) and are never invented by the model.
  - The model writes the day's examples and the short "why" under each one, from the stored rule only. These explanations are not machine-checked the way quiz keys are.
- **Instructions.** Exercise instructions use the wording of the official papers ("Proszę podkreślić poprawne formy…", "TAK – gdy zdanie jest zgodne z tekstem…") and live in [src/content/exam.ts](src/content/exam.ts).
- **Upcoming change.** A draft regulation (13.11.2026) would merge reading and grammar for B1 from **2028**; 2027 keeps the current format. The exam parts are therefore data, not code.

## Design choices (and why)

- **Curriculum as data, the LLM only writes around it.** Topics, grammar rules, task formats and rubrics are fixed. Gemini picks words for the topic and writes the texts and exercises.
- **Every closed question is double-checked.** A separate model call answers all quiz items **blind**, without the key. Items where it disagrees are dropped, and if too many fail the lesson is regenerated. Wrong answer keys are the most common defect of generated exercises.
- **One shared lesson per day, personal review.**
  - The lesson is generated once (the evening before, see the schedule below) and every TTS clip is uploaded once, then reused via Telegram `file_id`.
  - Personalisation comes from **FSRS-7 spaced repetition** (ts-fsrs v6): every taught word becomes a card for each learner, and poll answers reschedule it (correct → Good, wrong → Again, back the next day).
- **Pedagogy.**
  - 8 new words a day, in context and themed.
  - The same words come back in the reading text, in the listening and through SRS.
  - Retrieval practice through polls and written or spoken production.
  - Explicit corrections with a short rule, at most 5, prioritised.
  - Grammar categories are mixed in review: the quiz revisits an earlier topic when today's point is practised in writing.
- **Honest limits.** Pronunciation is not scored sound by sound; models do that unreliably. Content, grammar, vocabulary and fluency are scored instead.
- **News without breaking the rules.** The Gemini API terms allow Google Search–grounded answers to be shown only to the user who asked; they may not be cached or broadcast. So the daily digest is built from public **RSS feeds** (BBC, Al Jazeera, DW, NPR, France 24, TVN24, Polsat News, RMF24):
  - the model picks the stories that most outlets cover;
  - it retells them using only the headlines and teasers;
  - only the outlets' names are shown; the digest carries no links, so the space goes to vocabulary.

  Web search is used only in personal chat.
- **Real voice messages.** TTS output (WAV/PCM) is encoded to **OGG/Opus** in pure JS/WASM (libopus via `opusscript` plus a small Ogg muxer), so Telegram shows a waveform and speed control. No ffmpeg is needed on serverless. MP3 is the fallback.
- **Dialogues** use Gemini's two-speaker TTS. With four speakers (the "opinions" task) each turn is synthesized in its own voice and the turns are joined.

## Stack

- **TypeScript + [grammY](https://grammy.dev)** on **Vercel** (Hobby, free):
  - webhook `/api/telegram`: replies 200 at once, does the Gemini work in `waitUntil`, and deduplicates redeliveries by `update_id`;
  - 6 daily Vercel Cron jobs (Hobby allows each to run once a day, at some point within its scheduled hour):
    - one per part of the day (morning, news, reading, evening). Each run also sends the parts of the day a learner is still missing, so a run that failed or ran out of time (a slow or failed Gemini call) is made up by the next one;
    - `prepare` (~17:00) makes tomorrow's lesson in its own function call; the evening and `catchup` runs try again if it failed;
    - `catchup` (~21:00) sends whatever is still missing today.

    A run that could not finish queues another try with **Vercel Queues** (`api/queue.ts`): every hour for tomorrow's lesson, through the night, until it is made; every 15 minutes for content missing today, up to 21:00 UTC; after a minute if only time ran out.

    A run first makes its own content (the lesson or the news), then content for an earlier missed part only if at least 200 s of its time are left. It stops before the time limit and leaves the rest to the next run;
  - function limit 300 s.
- **Neon Postgres** (free) over the HTTP driver.
- **Gemini API** via `@google/genai` v3, pinned to `apiVersion: 'v1beta'`, which TTS needs.

| Role | Default chain (first that works) |
|---|---|
| Lesson and news (2–3 calls a day) | `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` |
| Blind check, answer reviews, chat, daily summary | `gemini-4-hydrogen` → `gemini-3.5-flash-lite` → `gemini-3.6-flash` |
| Speech | `gemini-3.8-flash-tts` → `gemini-3.8-flash-lite-tts` (voices Kore, Charon, Aoede, Puck) |

Gemini 4 Hydrogen comes first everywhere; the older models are fallbacks. The blind check is most independent with a different model than the generator: set `GEMINI_CHECK_MODELS=gemini-3.6-flash,…` if you want that. Model IDs were checked against the Gemini docs in December 2026. Override them with env vars (see [.env.example](.env.example)). A quick 5xx gets one retry on the same model; a 429, a timeout (90 s) or another error moves to the next model, and a model that failed is tried last for 10 minutes. Lesson and news calls don't wait for a hanging model: after 45 s the next one starts in parallel and the first answer wins. If every model is down, scheduled runs keep trying until their time runs out.

**When an answer can't be checked** because all models are busy: after 25 s the bot says (jokingly) that it is busy and keeps trying for 2 minutes; then it promises a second try and queues it for 5 minutes later; if that fails too, it apologises and asks to send the message again later. The second try still belongs to the task the message answered.

## Setup

1. **Bot:** create one with [@BotFather](https://t.me/BotFather) and copy the token.
2. **Gemini key:** get one at [AI Studio](https://aistudio.google.com/apikey). Check your project's limits under *Rate limits*.
3. **Install and check:**
   ```bash
   npm install
   npm run typecheck && npm test
   ```
4. **Preview the content (only `GEMINI_API_KEY` needed):**
   ```bash
   cp .env.example .env.local   # fill in GEMINI_API_KEY
   npm run preview              # writes ./preview/<day>/: lesson.txt, lesson.json, news.txt, audio .ogg
   ```
5. **Deploy to Vercel:**
   1. Import the repo.
   2. Add Neon under *Storage*; this sets `DATABASE_URL`.
   3. Set the env vars from `.env.example`, and use Node 24.
6. **Database and webhook (with `.env.local` filled in):**
   ```bash
   npm run db:migrate
   npm run set-webhook -- https://<your-app>.vercel.app
   ```
7. **Share** `t.me/<your_bot>?start=<INVITE_CODE>` with your friends.

Local development without Vercel: `npm run dev` uses long polling and removes the webhook; run `set-webhook` again afterwards. `npm run stage -- morning|news|reading|evening|catchup|prepare` runs one cron job by hand.

## Costs and limits

- **Free tier.** Flash-Lite allows roughly 500 requests a day and Flash-class models roughly 20. Google no longer publishes exact limits, so check AI Studio. When Hydrogen's quota runs out (429), calls fall through to the next model in the chain.
  - A day's content costs about 3–6 requests (lesson, check, news, retries).
  - Every answer, chat message, explanation, 🦜 clip or summary is one request. `MAX_CHECKS_PER_DAY` (default 40) caps each user.
- **Web search in chat** needs a paid key on Gemini 3+ models (5,000 grounded queries a month free, then about $14 per 1,000). On a free key, chat quietly answers without search. Set `CHAT_SEARCH=off` to skip the attempt.
- **Content use.** The Gemini API terms require users to be **18 or older**. Free-tier content may be used by Google to improve its products.
- **Price change.** 3.8 Flash and the 3.8 TTS models double in price on 2027-01-01.

## Project layout

```
api/telegram.ts          webhook (Vercel function)
api/cron/*.ts            morning · news · reading · evening · prepare · catchup
src/content/topics.ts    official topic catalogue (Katalog B) and the daily cycle
src/content/grammar.ts   B1 grammar syllabus with stored rules
src/content/exam.ts      exam parts, official instructions, writing/speaking forms, rubrics
src/lesson.ts            daily lesson generation, validation, blind check
src/news.ts              RSS → news digest
src/review.ts            grading of answers (text/voice/photo) by exam criteria
src/chat.ts              free conversation with optional web search
src/srs.ts               FSRS spaced repetition and review polls
src/summary.ts           end-of-day coach summary
src/stages.ts            sending the four parts of the day, task queue, cron runs
src/bot.ts               commands, buttons, message handling
src/audio.ts             WAV/PCM → OGG/Opus (and MP3)
src/gemini.ts            Gemini calls with model fallbacks, TTS
schema.sql               database schema (npm run db:migrate)
```
