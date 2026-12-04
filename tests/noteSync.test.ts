/**
 * Notlarin cihazlar arasinda esitlenmesi: iki ayri "cihaz" (ayri bellek, ayri disk) ayni
 * sahte sunucuya baglanir. Sahte sunucu gercek tablonun kurallarini uygular: eski surum
 * yenisinin uzerine yazilamaz, silinen notun icerigi temizlenir, herkes yalnizca kendi
 * satirlarini gorur.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Cursor, PushRow, RemoteRow, SyncRemote } from '@/lib/noteSync';
import type { Note, Stroke } from '@/lib/types';

// Ust duzey yuklemede gercek depolama (AsyncStorage, dosya sistemi) yuklenmesin; cihazlar
// kendi kopyalarini asagida device() icinde alir.
vi.mock('@/lib/kv', () => ({ getJson: async (_k: string, f: unknown) => f, setJson: async () => {}, removeKey: async () => {}, clearKv: async () => {} }));
vi.mock('@/lib/noteFiles', () => ({ readNoteFile: async () => null, writeNoteFile: async () => {}, deleteNoteFile: async () => {}, listNoteFileIds: async () => [] }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Alert: { alert() {} },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
const session: { current: { user: { id: string; is_anonymous?: boolean } } | null } = { current: null };
vi.mock('@/lib/auth', () => ({ supabase: null, getSession: () => session.current, subscribeSession: () => () => {} }));
vi.mock('@/lib/config', () => ({ accountsEnabled: true }));
vi.mock('@/lib/settings', () => ({ getSettings: () => ({ cloudSync: true }), subscribeSettings: () => () => {} }));

const { SyncRejected, noteFromRow, mergeNotes } = await import('@/lib/noteSync');
const { encodeNote, decodeNote } = await import('@/lib/noteCodec');

const A = 'user-a';
const B = 'user-b';

interface Row extends RemoteRow {
  user: string;
  title: string;
  search_text: string;
  at: number;
}

/** Sunucudaki tablonun (RLS + notes_before_write tetikleyicisi) davranisi. */
class FakeServer {
  rows = new Map<string, Row>();
  clock = Date.UTC(2026, 11, 4, 10, 0, 0);
  maxBody = Infinity;
  /** Cihazin kendi SyncRejected sinifi (her cihaz modulleri ayri yukler). */
  Rejected: new (msg: string) => Error = SyncRejected;
  bodyReads = 0;

  private tick(): { at: number; iso: string } {
    this.clock += 7;
    // Postgres bicimi: mikrosaniye ve +00:00.
    return { at: this.clock, iso: new Date(this.clock).toISOString().replace('Z', '391+00:00') };
  }

  private write(user: string, row: PushRow, prev: Row | undefined): void {
    if (row.body && JSON.stringify(row.body).length > this.maxBody) throw new this.Rejected('23514');
    const { at, iso } = this.tick();
    this.rows.set(`${user}:${row.id}`, {
      user,
      id: row.id,
      title: row.deleted ? '' : row.title,
      body: row.deleted ? null : JSON.parse(JSON.stringify(row.body)),
      search_text: row.deleted ? '' : row.search_text,
      client_updated_at: row.client_updated_at,
      deleted: row.deleted,
      server_updated_at: iso,
      at: prev && prev.client_updated_at === row.client_updated_at && !row.deleted && prev.deleted === row.deleted ? prev.at : at,
    });
  }

  for(user: string): SyncRemote {
    const visible = () => [...this.rows.values()].filter((r) => r.user === user).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    const list = (r: Row): RemoteRow => ({ id: r.id, client_updated_at: r.client_updated_at, deleted: r.deleted, server_updated_at: r.server_updated_at });
    return {
      update: async (row) => {
        const prev = this.rows.get(`${user}:${row.id}`);
        if (!prev || row.client_updated_at < prev.client_updated_at) return false;
        this.write(user, row, prev);
        return true;
      },
      insert: async (row) => {
        if (this.rows.has(`${user}:${row.id}`)) return false;
        this.write(user, row, undefined);
        return true;
      },
      changes: async (from: Cursor | null, since: string | null, limit: number) => {
        const t = (iso: string) => Date.parse(iso.replace(/(\.\d{3})\d+/, '$1'));
        return visible()
          .filter((r) => (from ? r.at > t(from.at) || (r.at === t(from.at) && r.id > from.id) : since ? r.at >= t(since) : true))
          .slice(0, limit)
          .map(list);
      },
      getMany: async (ids) => {
        this.bodyReads += ids.length;
        return visible()
          .filter((r) => ids.includes(r.id))
          .map((r) => ({ ...list(r), body: r.body }));
      },
    };
  }
}

/** Ayri bellek ve diskle yeni bir cihaz. */
async function device() {
  vi.resetModules();
  // Her cihazin kendi anahtar-deger deposu ve not dosyalari vardir.
  const kv = new Map<string, string>();
  vi.doMock('@/lib/kv', () => ({
    getJson: async (k: string, f: unknown) => (kv.has(k) ? JSON.parse(kv.get(k)!) : f),
    setJson: async (k: string, v: unknown) => void kv.set(k, JSON.stringify(v)),
    removeKey: async (k: string) => void kv.delete(k),
    clearKv: async () => kv.clear(),
  }));
  const files = new Map<string, string>();
  vi.doMock('@/lib/noteFiles', () => ({
    readNoteFile: async (id: string) => (files.has(id) ? decodeNote(JSON.parse(files.get(id)!)) : null),
    writeNoteFile: async (n: Note) => void files.set(n.id, JSON.stringify(encodeNote(n))),
    deleteNoteFile: async (id: string) => void files.delete(id),
    listNoteFileIds: async () => [...files.keys()],
  }));
  const notes = await import('@/lib/notes');
  const sync = await import('@/lib/noteSync');
  return { notes, sync };
}
type Device = Awaited<ReturnType<typeof device>>;

let strokeN = 0;
function stroke(t: number): Stroke {
  strokeN += 1;
  return { id: `s${strokeN}`, color: '#1C1C1E', width: 2.4, t, points: [10, 20.5, 11.2, 22, 13.7, 25.1] };
}

/** Kullanici bir not yazar ve not diske kaydedilir. */
async function write(d: Device, title: string, strokes = 2): Promise<Note> {
  const n = await d.notes.createNote();
  d.notes.updateNote(n.id, (cur) => ({ title, strokes: [...cur.strokes, ...Array.from({ length: strokes }, (_, i) => stroke(Date.now() + i))] }));
  await d.notes.flushNote(n.id);
  return (await d.notes.getNote(n.id))!;
}

async function addStroke(d: Device, id: string) {
  d.notes.updateNote(id, (cur) => ({ strokes: [...cur.strokes, stroke(Date.now())] }));
  await d.notes.flushNote(id);
}

let server: FakeServer;
beforeEach(() => {
  server = new FakeServer();
});

describe('notlar cihazlar arasinda', () => {
  it('telefonda yazilan not tablette gorunur; tablette eklenen telefona doner', async () => {
    const phone = await device();
    const note = await write(phone, 'Bütçe toplantısı', 3);
    await phone.sync.syncOnce(server.for(A), A);

    const tablet = await device();
    expect(await tablet.notes.listNotes()).toEqual([]);
    expect(await tablet.sync.syncOnce(server.for(A), A)).toBe(true);
    const onTablet = await tablet.notes.getNote(note.id);
    expect(onTablet?.title).toBe('Bütçe toplantısı');
    expect(onTablet?.strokes).toEqual(note.strokes);
    expect(onTablet?.updatedAt).toBe(note.updatedAt);

    await addStroke(tablet, note.id);
    await tablet.sync.syncOnce(server.for(A), A);
    expect(await phone.sync.syncOnce(server.for(A), A)).toBe(true);
    expect((await phone.notes.getNote(note.id))?.strokes).toHaveLength(4);
  });

  it('bilgisayarda silinen not tablette de silinir', async () => {
    const pc = await device();
    const tablet = await device();
    const keep = await write(pc, 'Kalacak');
    const gone = await write(pc, 'Silinecek');
    await pc.sync.syncOnce(server.for(A), A);
    await tablet.sync.syncOnce(server.for(A), A);
    expect((await tablet.notes.listNotes()).map((m) => m.title).sort()).toEqual(['Kalacak', 'Silinecek']);

    // Silme, esitleme motoruna notes.ts uzerinden bildirilir.
    let recorded: Promise<void> = Promise.resolve();
    pc.notes.onNoteDeleted((id, t) => {
      recorded = pc.sync.recordDeletion(id, t, A);
    });
    await pc.notes.deleteNote(gone.id);
    await recorded;
    await pc.sync.syncOnce(server.for(A), A);
    expect(server.rows.get(`${A}:${gone.id}`)).toMatchObject({ deleted: true, body: null, title: '' });

    await tablet.sync.syncOnce(server.for(A), A);
    expect((await tablet.notes.listNotes()).map((m) => m.id)).toEqual([keep.id]);
  });

  it('iki cihazda birden yazilan not birlesir; hicbir darbe kaybolmaz', async () => {
    const phone = await device();
    const tablet = await device();
    const note = await write(phone, 'Proje', 1);
    await phone.sync.syncOnce(server.for(A), A);
    await tablet.sync.syncOnce(server.for(A), A);

    // Ikisi de internetsizken ayni nota yazar.
    await addStroke(phone, note.id);
    await addStroke(tablet, note.id);
    await addStroke(tablet, note.id);

    await phone.sync.syncOnce(server.for(A), A);
    await tablet.sync.syncOnce(server.for(A), A);
    await phone.sync.syncOnce(server.for(A), A);

    const p = (await phone.notes.getNote(note.id))!;
    const t = (await tablet.notes.getNote(note.id))!;
    expect(p.strokes).toHaveLength(4);
    expect(t.strokes.map((s) => s.id)).toEqual(p.strokes.map((s) => s.id));
    // Bir tur daha: artik degisiklik yok, gereksiz yukleme olmaz.
    const reads = server.bodyReads;
    expect(await phone.sync.syncOnce(server.for(A), A)).toBe(false);
    expect(await tablet.sync.syncOnce(server.for(A), A)).toBe(false);
    expect(server.bodyReads).toBe(reads);
  });

  it('kendi gonderdigi notu yeniden indirmez', async () => {
    const phone = await device();
    await write(phone, 'Bir');
    await write(phone, 'İki');
    await phone.sync.syncOnce(server.for(A), A);
    await phone.sync.syncOnce(server.for(A), A);
    expect(server.bodyReads).toBe(0);
  });

  it('saati geri kalmis cihazdaki degisiklik de kaydedilir', async () => {
    const phone = await device();
    const tablet = await device();
    const note = await write(phone, 'Saat');
    await phone.sync.syncOnce(server.for(A), A);
    await tablet.sync.syncOnce(server.for(A), A);
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now - 3_600_000);
    try {
      await addStroke(tablet, note.id);
      await tablet.sync.syncOnce(server.for(A), A);
    } finally {
      spy.mockRestore();
    }
    await phone.sync.syncOnce(server.for(A), A);
    expect((await phone.notes.getNote(note.id))?.strokes).toHaveLength(3);
  });

  it('ornek not ve baska hesabin notlari bu hesaba gonderilmez', async () => {
    const shared = await device();
    const sample = await shared.notes.createNote();
    await shared.notes.putNote({ ...sample, sample: true, title: 'Örnek' });
    const ofA = await write(shared, 'A hesabinin notu');
    await shared.sync.syncOnce(server.for(A), A);
    // A cikis yapar (notlar cihazda kalir), B girer.
    await shared.sync.claimUnowned(A);
    const ofB = await write(shared, 'B hesabinin notu');
    await shared.sync.syncOnce(server.for(B), B);

    const ids = (u: string) => [...server.rows.values()].filter((r) => r.user === u).map((r) => r.id);
    expect(ids(A)).toEqual([ofA.id]);
    expect(ids(B)).toEqual([ofB.id]);

    // B bu cihazda A'nin notunu silerse A'nin hesabindan silinmez.
    await shared.sync.recordDeletion(ofA.id, ofA.updatedAt, B);
    await shared.notes.deleteNote(ofA.id, { localOnly: true });
    await shared.sync.syncOnce(server.for(A), A);
    expect(server.rows.get(`${A}:${ofA.id}`)?.deleted).toBe(false);
  });

  it('kabul edilmeyen (cok buyuk) not her turda yeniden gonderilmez; degisince yeniden denenir', async () => {
    const phone = await device();
    const big = await write(phone, 'Büyük', 3);
    server.maxBody = 50;
    server.Rejected = phone.sync.SyncRejected;
    const remote = server.for(A);
    const update = vi.spyOn(remote, 'update');
    const insert = vi.spyOn(remote, 'insert');
    await phone.sync.syncOnce(remote, A);
    const tries = update.mock.calls.length + insert.mock.calls.length;
    expect(tries).toBe(1);
    await phone.sync.syncOnce(remote, A);
    expect(update.mock.calls.length + insert.mock.calls.length).toBe(tries);
    server.maxBody = Infinity;
    await addStroke(phone, big.id);
    await phone.sync.syncOnce(remote, A);
    expect(server.rows.get(`${A}:${big.id}`)?.deleted).toBe(false);
  });

  it('silindikten sonra baska cihazda degistirilen not geri gelir', async () => {
    const phone = await device();
    const tablet = await device();
    const note = await write(phone, 'Tartışmalı');
    await phone.sync.syncOnce(server.for(A), A);
    await tablet.sync.syncOnce(server.for(A), A);
    await phone.sync.recordDeletion(note.id, note.updatedAt, A);
    await phone.notes.deleteNote(note.id, { localOnly: true });
    await new Promise((r) => setTimeout(r, 5));
    await addStroke(tablet, note.id);
    await tablet.sync.syncOnce(server.for(A), A);
    await phone.sync.syncOnce(server.for(A), A);
    expect((await phone.notes.getNote(note.id))?.strokes).toHaveLength(3);
  });

  it('cok sayida not sayfa sayfa alinir', async () => {
    const pc = await device();
    for (let i = 0; i < 130; i++) await pc.notes.putNote({ ...(await pc.notes.createNote()), title: `Not ${i}` });
    await pc.sync.syncOnce(server.for(A), A);
    const tablet = await device();
    await tablet.sync.syncOnce(server.for(A), A);
    expect(await tablet.notes.listNotes()).toHaveLength(130);
  });
});

describe('cikis', () => {
  it('hesapta saklanan notlar cihazdan kaldirilir; gonderilemeyen ve baska hesabin notu kalir', async () => {
    const tablet = await device();
    const sample = await tablet.notes.createNote();
    await tablet.notes.putNote({ ...sample, sample: true });
    const other = await write(tablet, 'B hesabinin notu');
    await tablet.sync.syncOnce(server.for(B), B);
    await tablet.sync.claimUnowned(B);
    await write(tablet, 'Gonderildi 1');
    await write(tablet, 'Gonderildi 2');
    await tablet.sync.syncOnce(server.for(A), A);
    const offline = await write(tablet, 'Internet yokken yazildi');

    session.current = { user: { id: A } };
    try {
      expect(tablet.sync.notesLeaveWithAccount()).toBe(true);
      expect(await tablet.sync.removeAccountNotes(0)).toBe(1);
    } finally {
      session.current = null;
    }
    const left = (await tablet.notes.listNotes()).map((m) => m.id).sort();
    expect(left).toEqual([sample.id, other.id, offline.id].sort());

    // Yeniden girince hepsi geri gelir; birakilan not da gonderilir.
    await tablet.sync.syncOnce(server.for(A), A);
    expect((await tablet.notes.listNotes()).filter((m) => !m.sample && m.id !== other.id)).toHaveLength(3);
    expect([...server.rows.values()].filter((r) => r.user === A)).toHaveLength(3);
  });

  it('misafir ve giris yapmamis kullanicida cihazdan hicbir not kaldirilmaz', async () => {
    const d = await device();
    await write(d, 'Misafir notu');
    session.current = { user: { id: 'guest', is_anonymous: true } };
    try {
      expect(d.sync.notesLeaveWithAccount()).toBe(false);
      expect(await d.sync.removeAccountNotes(0)).toBe(0);
    } finally {
      session.current = null;
    }
    expect(await d.notes.listNotes()).toHaveLength(1);
  });
});

describe('sunucudan gelen notun denetimi', () => {
  const row = (id: string, body: unknown): RemoteRow => ({ id, body, client_updated_at: 5, deleted: false, server_updated_at: '' });

  it('gecersiz kimlik (dosya yolu) ve bozuk icerik reddedilir', () => {
    expect(noteFromRow(row('../../etc', { id: 'x', strokes: [] }))).toBeNull();
    expect(noteFromRow(row('n1', null))).toBeNull();
    expect(noteFromRow(row('n1', 'metin'))).toBeNull();
  });

  it('eksik alanlar tamamlanir; kimlik ve surum satirdan gelir; ornek isareti alinmaz', () => {
    const n = noteFromRow(row('n1', { id: 'baska', title: 7, strokes: [['s', '#000', 2, 1, 'AB']], insights: [{ id: 'i', text: 'x', kind: 'task', status: 'open' }, { id: 'j', text: 'y' }, 'bozuk'], meeting: { eventTitle: 'T' }, sample: true }))!;
    expect(n.id).toBe('n1');
    expect(n.updatedAt).toBe(5);
    expect(n.title).toBe('');
    expect(n.insights).toHaveLength(1);
    expect(n.analysis).toBeNull();
    expect(n.meeting).toBeNull();
    expect(n.sample).toBeUndefined();
    expect(n.strokes).toHaveLength(1);
    expect(n.height).toBeGreaterThanOrEqual(400);
  });

  it('birlestirmede iki taraftaki darbe ve metinler kalir, son degisen tarafin basligi gecerli', () => {
    const base = { createdAt: 1, height: 1600, analysis: null, insights: [], meeting: null, textEdited: false };
    const local: Note = { ...base, id: 'n', title: 'Yerel', updatedAt: 10, strokes: [stroke(1), stroke(2)], texts: [{ id: 'x1', x: 0, y: 0, text: 'a', color: '#000', t: 1 }] };
    const remote: Note = { ...base, id: 'n', title: 'Uzak', updatedAt: 20, height: 2000, strokes: [local.strokes[0], stroke(3)] };
    const m = mergeNotes(local, remote);
    expect(m.title).toBe('Uzak');
    expect(m.strokes).toHaveLength(3);
    expect(m.texts).toHaveLength(1);
    expect(m.height).toBe(2000);
    expect(m.updatedAt).toBe(21);
  });
});
