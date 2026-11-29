/**
 * Kullanici, yapay zekanin okudugu metni duzelttiginde hangi kelimelerin
 * yanlis okundugunu cikarir. Bu ciftler ("okunan -> dogru") sonraki
 * isteklerde modele ipucu olarak verilir; uygulama boylece el yazisini
 * zamanla daha iyi okur.
 */

export interface Correction {
  read: string;
  correct: string;
  count: number;
  lastSeen: number;
}

function tokenize(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

function normalizeWord(w: string): string {
  return w.replace(/^[("'\[]+|[)"'\].,;:!?]+$/g, '');
}

/**
 * Iki metin arasindaki kelime degisimlerini dondurur. LCS ile ortak kelimeler
 * hizalanir; aradaki farkli bolumler degisim olarak eslenir.
 */
export function diffWords(before: string, after: string): { read: string; correct: string }[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];
  // Cok uzun metinlerde bellek kullanimini sinirla.
  if (n * m > 4_000_000) return [];
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        normalizeWord(a[i]).toLocaleLowerCase('tr') === normalizeWord(b[j]).toLocaleLowerCase('tr')
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: { read: string; correct: string }[] = [];
  let i = 0;
  let j = 0;
  let delA: string[] = [];
  let insB: string[] = [];
  const flush = () => {
    if (delA.length && insB.length) {
      const read = delA.map(normalizeWord).join(' ');
      const correct = insB.map(normalizeWord).join(' ');
      if (read && correct && read !== correct && delA.length <= 4 && insB.length <= 4) {
        out.push({ read, correct });
      }
    }
    delA = [];
    insB = [];
  };
  while (i < n && j < m) {
    if (
      normalizeWord(a[i]).toLocaleLowerCase('tr') === normalizeWord(b[j]).toLocaleLowerCase('tr')
    ) {
      flush();
      // Sadece buyuk/kucuk harf ya da noktalama farki varsa onu da kaydet.
      if (normalizeWord(a[i]) !== normalizeWord(b[j])) {
        out.push({ read: normalizeWord(a[i]), correct: normalizeWord(b[j]) });
      }
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      delA.push(a[i]);
      i++;
    } else {
      insB.push(b[j]);
      j++;
    }
  }
  while (i < n) delA.push(a[i++]);
  while (j < m) insB.push(b[j++]);
  flush();
  return out;
}

/** Yeni duzeltmeleri mevcut listeye ekler; en sik ve en yeni olanlari tutar. */
export function mergeCorrections(
  existing: Correction[],
  fresh: { read: string; correct: string }[],
  now = Date.now(),
  limit = 200,
): Correction[] {
  const map = new Map<string, Correction>();
  for (const c of existing) map.set(`${c.read}\u0000${c.correct}`, { ...c });
  for (const f of fresh) {
    const key = `${f.read}\u0000${f.correct}`;
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      cur.lastSeen = now;
    } else {
      map.set(key, { read: f.read, correct: f.correct, count: 1, lastSeen: now });
    }
  }
  return [...map.values()]
    .sort((x, y) => y.count - x.count || y.lastSeen - x.lastSeen)
    .slice(0, limit);
}
