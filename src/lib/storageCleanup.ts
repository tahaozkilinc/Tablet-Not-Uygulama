/**
 * Gereksiz dosyalarin temizlenmesi (iOS / Android): uygulama telefonda yer kaplamasin.
 *
 * - PDF paylasma ve e-postayla gonderme her seferinde gecici bir PDF olusturur
 *   (onbellek klasorunde "Print"). Paylasilan uygulama dosyayi okuyabilsin diye hemen
 *   silinmez; bir saatten eski olanlar sonraki acilista silinir.
 * - Kayit sirasinda uygulama kapanirsa notlar klasorunde ".tmp" dosyasi kalabilir; asil
 *   not dosyasi bozulmadigi icin bunlar da silinir.
 */
import { Directory, File, Paths } from 'expo-file-system';

const HOUR = 60 * 60_000;

function sweep(dir: Directory, keep: (f: File) => boolean): number {
  if (!dir.exists) return 0;
  let n = 0;
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || keep(entry)) continue;
    try {
      entry.delete();
      n++;
    } catch {
      // Silinemeyen dosya bir sonraki acilista yeniden denenir.
    }
  }
  return n;
}

/** Silinen dosya sayisini dondurur. Hata olursa sessizce gecer (uygulama etkilenmez). */
export function cleanTempFiles(now = Date.now()): number {
  try {
    const oldPdf = (f: File) => !f.name.endsWith('.pdf') || now - (f.info().modificationTime ?? now) < HOUR;
    const tmp = (f: File) => !f.name.endsWith('.tmp') || now - (f.info().modificationTime ?? now) < HOUR;
    return sweep(new Directory(Paths.cache, 'Print'), oldPdf) + sweep(new Directory(Paths.document, 'notes'), tmp);
  } catch {
    return 0;
  }
}
