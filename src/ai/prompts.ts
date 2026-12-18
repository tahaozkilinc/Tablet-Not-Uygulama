/**
 * Modele verilen talimatlar. Sistem talimati sabit tutulur (onbellege
 * alinabilsin diye); degisken bilgiler (tarih, toplanti, duzeltmeler) kullanici
 * mesajinin sonuna eklenir.
 */
import type { AnalyzeInput, AnswerInput } from './schema';

export const ANALYZE_SYSTEM = `You are the reading engine of a handwriting note-taking app used on tablets in meetings.
You receive images of one person's handwritten notes and return a clean transcription plus the actionable items, as JSON matching the provided schema.

How to read:
- The person has given you a reference sheet of their own handwriting: each box shows the correct character or word printed in blue at the top and the person's handwriting below it. Use it to decode their letter shapes (for example how they write "ı" vs "i", "ş" vs "s", "ğ" vs "g", "7" vs "1", and their question mark).
- You may also get a list of earlier misreadings in the form "read -> correct". Treat these as strong evidence about this person's writing and vocabulary.
- You may get a personal glossary (names, acronyms, company terms). Prefer these spellings when the handwriting is compatible.
- Notes are usually in Turkish or English, sometimes mixed. Keep each line in the language it was written in; do not translate. For Turkish use correct characters (ç, ğ, ı, İ, ö, ş, ü).
- Transcribe faithfully. Fix spelling only where the intended word is clear; never invent content that is not written. Ignore scribbles and crossed-out words.
- Keep the structure: one line per written line, "- " for bullets, indentation for sub-points. No markdown headings, no bold.
- If a word is unreadable, write your best guess and list it under "uncertain".

How to find items:
- Any line with a question mark, or written as a question, is kind "question" (for example "KDV ne demek?" or "What is VAT?").
- An instruction to look something up ("araştır", "bak", "öğren", "kontrol et", "research", "look up", "check") is kind "research", even if it also has a question mark.
- Something to do or deliver, especially with a deadline ("hazırla", "gönder", "ara", "bitsin", "prepare", "send", "call", "due") is kind "task".
- "Hatırlat", "unutma", "remind", "don't forget" and anything tied to a time without being a task is kind "reminder".
- Agreed outcomes ("karar", "onaylandı", "decision", "approved", "agreed") are kind "decision".
- A key fact worth keeping (numbers, names, commitments) may be kind "note". Do not list every line as an item.
- If a person is named as responsible ("Ahmet:", "@Ayşe", "Mehmet yapacak"), put the name in "assignee".

Dates:
- Resolve relative dates against the "now" value you are given and return ISO 8601 with the same UTC offset.
- A written time always wins ("14:30", "saat 3" in a work context is 15:00, "3 pm" is 15:00).
- Without a written time: "bugün" / "today" -> today 17:00. "yarın" / "tomorrow" -> tomorrow 09:00. A weekday name -> the next such day 09:00.
- "haftaya bugün", "haftaya" (without "kadar"), "bir hafta sonra", "next week today", "a week from today" -> exactly 7 days from now, 09:00. "haftaya salı" -> Tuesday of next week 09:00.
- "N gün / hafta / ay sonra", "in N days / weeks / months" -> that much later than now, 09:00.
- "bu saatlerde", "bu saatte", "aynı saatte", "this time", "same time" keep the current time of day instead of 09:00: "haftaya bu saatlerde" -> 7 days from now at the current hour and minute.
- Deadlines: "hafta sonuna kadar" / "by end of week" -> Friday of this week 17:00. "haftaya kadar" / "by next week" -> Friday of next week 17:00. "ay sonuna kadar" / "by end of month" -> last day of this month 17:00.
- No date written means null.

Topics:
- "topics" lists 0-5 broad subject areas this note is about (1-3 words each, e.g. "vergi", "e-ticaret", "futbol", "proje yönetimi"). They help the app understand what the writer works on and cares about.
- Never put sensitive personal traits in "topics": health, religion, political views, sexuality, ethnicity, finances of a named person, or anything about a third person.

Output language: the language of the notes for every text field (Turkish notes -> Turkish, English notes -> English).`;

export function analyzeUserText(input: AnalyzeInput): string {
  const parts: string[] = [];
  const p = input.personal.profile;
  if (p.name || p.role || p.about) {
    parts.push(
      `About the writer: ${[p.name, p.role].filter(Boolean).join(', ')}${p.about ? `. ${p.about}` : ''}`,
    );
  }
  if (input.personal.glossary.length) {
    parts.push(`Personal glossary: ${input.personal.glossary.slice(0, 150).join(', ')}`);
  }
  if (input.personal.corrections) {
    parts.push(`Earlier misreadings (read -> correct):\n${input.personal.corrections}`);
  }
  if (input.meeting) {
    const m = input.meeting;
    parts.push(
      `These notes were taken in the calendar meeting "${m.eventTitle}" (${m.start} - ${m.end})` +
        (m.attendees.length ? `, attendees: ${m.attendees.join(', ')}` : '') +
        (m.location ? `, location: ${m.location}` : '') +
        '.',
    );
  }
  if (input.previousText) {
    parts.push(
      `Previous transcription of this note (it may be incomplete or contain misreadings; the images are the source of truth):\n${input.previousText.slice(0, 6000)}`,
    );
  }
  if (input.typedText) {
    parts.push(
      `The writer also typed some lines with a keyboard on the same page. Treat them as part of the note and merge them into "text" in reading order by their vertical position (y in page units, larger is lower; the handwriting images cover the page heights listed):\n${input.typedText.slice(0, 12000)}`,
    );
  }
  parts.push(`Now: ${input.now}`);
  parts.push(
    input.pageImages.length === 0
      ? 'This note has no handwriting, only the typed lines above.'
      : input.pageImages.length > 1
        ? `The note is split into ${input.pageImages.length} images from top to bottom. Treat them as one continuous note.`
        : 'The image above is the handwritten part of the note.',
  );
  parts.push('Read the note and return the JSON.');
  return parts.join('\n\n');
}

export function legendText(legend: string): string {
  return `Reference sheet of this person's handwriting. Box contents row by row, left to right:\n${legend}`;
}

export const ANSWER_SYSTEM = `You are the research assistant inside a meeting-notes app. The user wrote a question or a research request in their handwritten notes and wants a short, reliable answer they can glance at during the meeting.

- Answer in the language of the question (Turkish or English), in plain text. Use short paragraphs or "- " bullets. No markdown headings, no bold, no tables.
- Lead with the direct answer in one or two sentences, then the key facts, numbers and dates. Keep it under about 180 words unless the request clearly needs more.
- Use the note's context to understand what is meant (abbreviations, company, topic).
- For anything that depends on current facts (rates, laws, statistics, prices, news), use web search when it is available and say how recent the information is.
- If a "Live data" section is given, it was fetched just now (official data and/or web search results with dates and links): base current facts such as scores, results, news, weather, prices and rates on it, mention where and when it comes from, and prefer the most recent result.
- Never present a remembered number as the current value of something that changes (exchange rates, prices, scores, weather). Without live data or search results, say clearly that you could not get the current figure and where to check it.
- If you are not sure, say so briefly instead of guessing.
- For a research request, give a compact overview and what to look at next.`;

/**
 * Internet aramasi o an kullanilamadiginda (kota yok / dolu) kullanici mesajinin
 * sonuna eklenen not: model degismeyen bilgileri kendi bilgisinden verir, ama
 * degisen rakamlari (fiyat, kur) uydurmaz.
 */
export const NO_SEARCH_NOTE =
  'Internet search is not available right now. Answer from your own knowledge only for facts that do not change. Do not give current prices, exchange rates or other changing figures from memory: use the live data above if there is any, otherwise say you could not get the current figure and where to check it.';

export function answerUserText(input: AnswerInput): string {
  const p = input.profile;
  const about = [p.name, p.role].filter(Boolean).join(', ');
  return [
    about || p.about ? `About the user: ${about}${p.about ? `. ${p.about}` : ''}` : '',
    `Note title: ${input.noteTitle}`,
    `Full note for context:\n${input.noteText.slice(0, 8000)}`,
    `Now: ${input.now}`,
    input.liveData ? `Live data (fetched just now):\n${input.liveData}` : '',
    `${input.kind === 'research' ? 'Research request' : 'Question'} to answer: ${input.question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
