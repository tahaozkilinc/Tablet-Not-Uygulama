/**
 * Not dosyalari (iOS / Android): her not, uygulamanin Belgeler klasorunde
 * ayri bir JSON dosyasi olarak saklanir. Boylece notlar birbirinden bagimsizdir,
 * buyuk notlar digerlerini yavaslatmaz ve yedekleme kolaydir. Kalem noktalari
 * sikistirilmis bicimde yazilir (bkz. noteCodec.ts).
 */
import { Directory, File, Paths } from 'expo-file-system';

import { decodeNote, encodeNote } from './noteCodec';
import type { Note } from './types';

function notesDir(): Directory {
  const dir = new Directory(Paths.document, 'notes');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function noteFile(id: string): File {
  return new File(notesDir(), `${id}.json`);
}

export async function readNoteFile(id: string): Promise<Note | null> {
  const f = noteFile(id);
  if (!f.exists) return null;
  try {
    return decodeNote(JSON.parse(await f.text()));
  } catch {
    return null;
  }
}

export async function writeNoteFile(note: Note): Promise<void> {
  const f = noteFile(note.id);
  // Once gecici dosyaya yaz, sonra tasi: yazma sirasinda uygulama kapanirsa not bozulmaz.
  const tmp = new File(notesDir(), `${note.id}.tmp`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  await tmp.write(JSON.stringify(encodeNote(note)));
  if (f.exists) f.delete();
  tmp.moveSync(f);
}

export async function deleteNoteFile(id: string): Promise<void> {
  const f = noteFile(id);
  if (f.exists) f.delete();
}

export async function listNoteFileIds(): Promise<string[]> {
  return notesDir()
    .list()
    .filter((e): e is File => e instanceof File && e.name.endsWith('.json'))
    .map((f) => f.name.replace(/\.json$/, ''));
}
