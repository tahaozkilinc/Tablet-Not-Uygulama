/** Gecici dosyalar: bir saatten eski PDF'ler ve yarim kalmis kayitlar silinir, notlar korunur. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = new Map<string, { mtime: number; deleted: boolean }>();

vi.mock('expo-file-system', () => {
  class File {
    constructor(
      readonly dir: string,
      readonly name: string,
    ) {}
    info() {
      return { modificationTime: files.get(`${this.dir}/${this.name}`)!.mtime };
    }
    delete() {
      files.get(`${this.dir}/${this.name}`)!.deleted = true;
    }
  }
  class Directory {
    readonly path: string;
    constructor(base: string, name: string) {
      this.path = `${base}/${name}`;
    }
    get exists() {
      return [...files.keys()].some((k) => k.startsWith(`${this.path}/`));
    }
    list() {
      return [...files.keys()].filter((k) => k.startsWith(`${this.path}/`)).map((k) => new File(this.path, k.slice(this.path.length + 1)));
    }
  }
  return { File, Directory, Paths: { cache: 'cache', document: 'doc' } };
});

const { cleanTempFiles } = await import('@/lib/storageCleanup');

const now = 10 * 60 * 60_000;
beforeEach(() => {
  files.clear();
  files.set('cache/Print/eski.pdf', { mtime: now - 2 * 60 * 60_000, deleted: false });
  files.set('cache/Print/yeni.pdf', { mtime: now - 5 * 60_000, deleted: false });
  files.set('doc/notes/n1.json', { mtime: now - 99 * 60 * 60_000, deleted: false });
  files.set('doc/notes/n1.tmp', { mtime: now - 2 * 60 * 60_000, deleted: false });
  files.set('doc/notes/n2.tmp', { mtime: now - 60_000, deleted: false });
});

describe('cleanTempFiles', () => {
  it('yalnizca bir saatten eski PDF ve .tmp dosyalarini siler', () => {
    expect(cleanTempFiles(now)).toBe(2);
    const deleted = [...files.entries()].filter(([, v]) => v.deleted).map(([k]) => k);
    expect(deleted.sort()).toEqual(['cache/Print/eski.pdf', 'doc/notes/n1.tmp']);
  });
});
