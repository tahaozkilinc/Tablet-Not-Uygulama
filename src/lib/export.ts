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
import { buildNoteHtml } from './noteHtml';
import { renderNoteImages } from './render';
import type { Note } from './types';
import { tx } from '../i18n';

export function noteToPlainText(note: Note): string {
  const lines: string[] = [note.title, formatDateTime(new Date(note.createdAt)), ''];
  if (note.meeting) {
    lines.push(tx('Toplantı: {0}', note.meeting.eventTitle));
    if (note.meeting.attendees.length) lines.push(tx('Katılımcılar: {0}', note.meeting.attendees.join(', ')));
    lines.push('');
  }
  if (note.analysis?.summary) lines.push(tx('ÖZET'), note.analysis.summary, '');
  const tasks = note.insights.filter((i) => i.kind === 'task' || i.kind === 'reminder');
  if (tasks.length) {
    lines.push(tx('GÖREVLER'));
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
    lines.push(tx('SORULAR VE ARAŞTIRMALAR'));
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
  if (note.analysis?.text) lines.push(tx('NOT METNİ'), note.analysis.text);
  return lines.join('\n');
}

export function noteToHtml(note: Note, withHandwriting = true): string {
  return buildNoteHtml(note, withHandwriting ? renderNoteImages(note.strokes) : []);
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
