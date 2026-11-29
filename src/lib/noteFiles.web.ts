/** Web surumu: notlar tarayici depolamasinda tutulur (deneme ve onizleme icin). */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Note } from './types';

const PREFIX = 'note:';

export async function readNoteFile(id: string): Promise<Note | null> {
  const raw = await AsyncStorage.getItem(PREFIX + id);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Note;
  } catch {
    return null;
  }
}

export async function writeNoteFile(note: Note): Promise<void> {
  await AsyncStorage.setItem(PREFIX + note.id, JSON.stringify(note));
}

export async function deleteNoteFile(id: string): Promise<void> {
  await AsyncStorage.removeItem(PREFIX + id);
}

export async function listNoteFileIds(): Promise<string[]> {
  const keys = await AsyncStorage.getAllKeys();
  return keys.filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
}
