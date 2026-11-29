/**
 * Notu disari aktarma: PDF (paylasim menusuyle Google Drive, Dosyalar, Mail,
 * WhatsApp vb. her yere), e-posta (Gmail dahil cihazdaki posta uygulamasi) ve
 * panoya kopyalama.
 */
import * as Clipboard from 'expo-clipboard';
import * as MailComposer from 'expo-mail-composer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { formatDateTime, parseIso, formatRelative } from './dates';
import { KIND_LABEL } from './insights';
import { renderNoteImages } from './render';
import type { Note } from './types';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function noteToPlainText(note: Note): string {
  const lines: string[] = [note.title, formatDateTime(new Date(note.createdAt)), ''];
  if (note.meeting) {
    lines.push(`Toplantı: ${note.meeting.eventTitle}`);
    if (note.meeting.attendees.length) lines.push(`Katılımcılar: ${note.meeting.attendees.join(', ')}`);
    lines.push('');
  }
  if (note.analysis?.summary) lines.push('ÖZET', note.analysis.summary, '');
  const tasks = note.insights.filter((i) => i.kind === 'task' || i.kind === 'reminder');
  if (tasks.length) {
    lines.push('GÖREVLER');
    for (const i of tasks) {
      const due = parseIso(i.due);
      lines.push(
        `- [${i.status === 'done' ? 'x' : ' '}] ${i.text}${i.assignee ? ` (${i.assignee})` : ''}${due ? ` - ${formatRelative(due)}` : ''}`,
      );
    }
    lines.push('');
  }
  const qs = note.insights.filter((i) => i.kind === 'question' || i.kind === 'research');
  if (qs.length) {
    lines.push('SORULAR VE ARAŞTIRMALAR');
    for (const i of qs) {
      lines.push(`- ${i.text}`);
      if (i.answer && i.status === 'answered') lines.push(`  ${i.answer.replace(/\n/g, '\n  ')}`);
    }
    lines.push('');
  }
  const decisions = note.insights.filter((i) => i.kind === 'decision');
  if (decisions.length) {
    lines.push('KARARLAR', ...decisions.map((i) => `- ${i.text}`), '');
  }
  if (note.analysis?.text) lines.push('NOT METNİ', note.analysis.text);
  return lines.join('\n');
}

export function noteToHtml(note: Note, withHandwriting = true): string {
  const sec = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>${body}` : '');
  const items = (kinds: string[], withAnswer = false) =>
    note.insights
      .filter((i) => kinds.includes(i.kind))
      .map((i) => {
        const due = parseIso(i.due);
        const meta = [i.assignee, due ? formatRelative(due) : null].filter(Boolean).join(' · ');
        const ans =
          withAnswer && i.answer && i.status === 'answered'
            ? `<div class="answer">${esc(i.answer).replace(/\n/g, '<br/>')}</div>` +
              (i.sources?.length
                ? `<div class="src">${i.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.title)}</a>`).join(' · ')}</div>`
                : '')
            : '';
        return `<li class="${i.status === 'done' ? 'done' : ''}"><span class="k">${esc(KIND_LABEL[i.kind])}</span> ${esc(i.text)}${meta ? ` <span class="meta">${esc(meta)}</span>` : ''}${ans}</li>`;
      })
      .join('');
  const list = (html: string) => (html ? `<ul>${html}</ul>` : '');
  const images = withHandwriting ? renderNoteImages(note.strokes) : [];
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
  body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#1c1c1e;margin:36px;font-size:13px;line-height:1.5}
  h1{font-size:24px;margin:0} .date{color:#6e6e73;margin:4px 0 18px}
  h2{font-size:13px;letter-spacing:.06em;color:#6e6e73;text-transform:uppercase;margin:22px 0 8px;border-bottom:1px solid #e5e5ea;padding-bottom:4px}
  ul{padding-left:18px;margin:0} li{margin:6px 0} li.done{color:#8e8e93;text-decoration:line-through}
  .k{display:inline-block;font-size:10px;font-weight:600;color:#007aff;background:#e8f1ff;border-radius:4px;padding:1px 5px;margin-right:4px}
  .meta{color:#6e6e73;font-size:12px} .answer{background:#f5f5f7;border-radius:8px;padding:8px 10px;margin-top:6px}
  .src{font-size:11px;margin-top:4px} .src a{color:#007aff;text-decoration:none}
  pre{white-space:pre-wrap;font-family:inherit;margin:0}
  img{width:100%;border:1px solid #e5e5ea;border-radius:8px;margin-bottom:12px;page-break-inside:avoid}
  </style></head><body>
  <h1>${esc(note.title)}</h1>
  <div class="date">${esc(formatDateTime(new Date(note.createdAt)))}${note.meeting?.attendees.length ? ` · ${esc(note.meeting.attendees.join(', '))}` : ''}</div>
  ${sec('Özet', note.analysis?.summary ? `<p>${esc(note.analysis.summary)}</p>` : '')}
  ${sec('Görevler', list(items(['task', 'reminder'])))}
  ${sec('Sorular ve araştırmalar', list(items(['question', 'research'], true)))}
  ${sec('Kararlar ve önemli noktalar', list(items(['decision', 'note'])))}
  ${sec('Not metni', note.analysis?.text ? `<pre>${esc(note.analysis.text)}</pre>` : '')}
  ${sec('El yazısı', images.map((b64) => `<img src="data:image/png;base64,${b64}"/>`).join(''))}
  </body></html>`;
}

export async function sharePdf(note: Note): Promise<void> {
  const html = noteToHtml(note);
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: note.title });
  }
}

export async function emailNote(note: Note): Promise<boolean> {
  if (!(await MailComposer.isAvailableAsync())) return false;
  let attachments: string[] | undefined;
  try {
    const { uri } = await Print.printToFileAsync({ html: noteToHtml(note) });
    attachments = [uri];
  } catch {
    attachments = undefined;
  }
  await MailComposer.composeAsync({
    subject: note.title,
    body: noteToPlainText(note),
    attachments,
  });
  return true;
}

export async function copyNote(note: Note): Promise<void> {
  await Clipboard.setStringAsync(noteToPlainText(note));
}
