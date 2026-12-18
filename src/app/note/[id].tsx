/**
 * Not ekrani: solda yazi sayfasi, sagda akilli panel.
 * Dar ekranlarda (telefon, dikey tablet) panel bir dugmeyle acilir.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import type { ComponentRef } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isConfigured, queueRead, readNote, researchSelection, stopReading, useReadState } from '@/ai';
import { InkCanvas, type InkTool, LINE_GAP, TEXT_SIZE, TEXT_SIZES, textLineHeight } from '@/components/InkCanvas';
import { DRAWER_TAB, DRAWER_TAB_TOP, PanelDrawer } from '@/components/PanelDrawer';
import { SmartPanel } from '@/components/SmartPanel';
import { fonts, PEN_COLORS, PEN_WIDTHS, useTheme } from '@/components/theme';
import { Tip } from '@/components/Tip';
import { Button, IconButton, Text } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { featuresActive } from '@/lib/account';
import { useAndroidBack } from '@/lib/back';
import { setVisibleNote } from '@/lib/answerNotify';
import { isAnswerable } from '@/lib/insights';
import { confirm, notify } from '@/lib/confirm';
import { copyNote, emailNote, sharePdf } from '@/lib/export';
import { uid } from '@/lib/ink';
import { selectionFromLasso } from '@/lib/lasso';
import { deleteNote, flushNoteSafe, peekNote, updateNote, useNote } from '@/lib/notes';
import { updateSettings, useSettings } from '@/lib/settings';
import { type Insight, type NoteText, PAGE_WIDTH, type Stroke } from '@/lib/types';
import { friendlyMessage } from '@/lib/errors';
import { tx } from '@/i18n';

/** Ust cubuk ve arac satiri yukseklikleri (acilir menulerin konumu icin): 44 px dugme + bosluklar. */
const BAR = 55;
const ROW = 53;

type Op = { kind: 'add'; strokes: Stroke[] } | { kind: 'erase'; strokes: Stroke[] };

/** Yeni metin kutusu: dokunulan satira oturur, sayfanin disina tasmaz. */
function newTextBox(x: number, y: number, color: string, size: number): NoteText {
  return {
    id: uid('t'),
    x: Math.min(Math.max(12, x - 8), PAGE_WIDTH - 220),
    y: Math.max(LINE_GAP, Math.floor(y / LINE_GAP) * LINE_GAP),
    text: '',
    color,
    size,
    t: Date.now(),
  };
}

/** Bir cevabin kimligi: ayni soru tekrar sorulup yeni cevap gelince yeni sayilir. */
const answerKey = (i: Insight) => `${i.id}\u0000${i.answer ?? ''}`;

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useNote(id);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const settings = useSettings();
  const readState = useReadState(id);

  const wide = width >= 900;
  // Panel varsayilan olarak genis ekranda acik; kullanici degistirirse o ekran genisligi icin hatirlanir.
  const [panelChoice, setPanelChoice] = useState<{ wide: boolean; open: boolean } | null>(null);
  const panelOpen = panelChoice && panelChoice.wide === wide ? panelChoice.open : wide;
  const setPanelOpen = (fn: (open: boolean) => boolean) => setPanelChoice({ wide, open: fn(panelOpen) });
  // Tum araclar tek satira sigiyorsa ust cubukta, sigmiyorsa ikinci satirda kaydirilabilir.
  const wideBar = width >= 1000;
  // Telefonda (dar ekran) renkler ve kalinliklar tek dugmenin arkasinda: arac cubugu kaydirmadan sigar.
  const compactBar = width < 640;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tool, setTool] = useState<InkTool>('pen');
  const [shareOpen, setShareOpen] = useState(false);
  const [aiReady, setAiReady] = useState(true);
  const undoStack = useRef<Op[]>([]);
  const redoStack = useRef<Op[]>([]);
  // Geri al / yinele dugmeleri icin yigin boyutlari (ref'ler render sirasinda okunmaz).
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const syncHist = () => setHist({ undo: undoStack.current.length, redo: redoStack.current.length });
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Surekli yazarken okumanin en gec yapilacagi an. Her darbede zamanlayici sifirlandigi
  // icin bu ust sinir olmadan hic okunmazdi; 0 ise acik bir pencere yok.
  const readDueAt = useRef(0);
  // Kullanici okumayi durdurdu: yeni yazi gelene kadar (sayfadan cikarken de) okunmaz.
  const readStopped = useRef(false);

  useEffect(() => {
    void isConfigured().then(setAiReady);
  }, [settings]);

  // Bu not ekrandayken cevap bildirimi gonderilmez (kirmizi rozet yeterli).
  useEffect(() => {
    setVisibleNote(id);
    return () => setVisibleNote(null);
  }, [id]);

  // Cevaplar: panel kapaliyken gelen cevap ekranda belli edilir (telefonda panel kapalidir).
  // Not acildiginda var olan cevaplar "gorulmus" sayilir; panel kapaninca yeniler de gorulmus olur.
  const answered = note ? note.insights.filter((i) => isAnswerable(i) && i.status === 'answered' && !!i.answer && !i.reported) : [];
  const answeringCount = note ? note.insights.filter((i) => isAnswerable(i) && i.status === 'answering').length : 0;
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  if (note && seen === null) setSeen(new Set(answered.map(answerKey)));
  const unseen = seen ? answered.filter((i) => !seen.has(answerKey(i))) : [];
  const newAnswers = new Set(unseen.map((i) => i.id));
  const unseenSig = unseen.map(answerKey).join('|');
  // Panel acikken yeni cevaplar bir sure "Yeni cevap" diye isaretli kalir, sonra gorulmus sayilir.
  useEffect(() => {
    if (!panelOpen || !unseenSig) return;
    const timer = setTimeout(() => setSeen((prev) => new Set([...(prev ?? []), ...unseenSig.split('|')])), 20_000);
    return () => clearTimeout(timer);
  }, [panelOpen, unseenSig]);
  // Panel yeni cevapla acilinca Sorular sekmesinden baslar (panel yeniden kurulur).
  const [panelKey, setPanelKey] = useState(0);
  const setPanel = (open: boolean) => {
    if (open === panelOpen) return;
    if (!open) setSeen((prev) => new Set([...(prev ?? []), ...unseen.map(answerKey)]));
    else if (unseen.length) setPanelKey((k) => k + 1);
    setPanelOpen(() => open);
  };
  const togglePanel = () => setPanel(!panelOpen);

  const typedTexts = note?.texts ?? [];
  const hasNewInk =
    !!note &&
    (note.strokes.length > 0 || typedTexts.some((x) => x.text.trim())) &&
    (!note.analysis ||
      note.strokes.some((s) => s.t > note.analysis!.strokesUntil) ||
      typedTexts.some((x) => x.t > note.analysis!.strokesUntil));

  const scheduleRead = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    readStopped.current = false;
    const secs = settings.autoAnalyzeSeconds;
    if (!secs || !aiReady) return;
    // Not okunana kadar "bekleyen" listesinde kalir: internet yoksa ya da uygulama
    // okumadan kapanirsa baglanti gelince okunur.
    queueRead(id);
    if (!featuresActive()) return;
    // Maliyet ve hiz icin: yalnizca bir iki cizgi eklendiyse (bir isaret, bir nokta)
    // biraz daha bekle ve toplu oku; bir kelime ve fazlasi yazildiysa hemen oku.
    // El yazisinda (bitisik) kisa bir soru bile 5-6 cizgi olabilir.
    const n = peekNote(id);
    const since = n?.analysis?.strokesUntil ?? 0;
    const fresh = n ? n.strokes.filter((st) => st.t > since).length : 0;
    // Klavyeyle yazilan bir satir da "yeterince yeni yazi" sayilir.
    const freshTyped = n ? (n.texts ?? []).some((x) => x.t > since && x.text.trim()) : false;
    const delay = fresh >= 5 || freshTyped || !n?.analysis ? secs : Math.max(secs, 15);
    // Ust sinir: kullanici durmadan yazsa bile ilk yeni yazidan en gec bu kadar sonra
    // arka planda okunur ve bulunan sorular cevaplanir (yazmaya devam edilebilir).
    const now = Date.now();
    const maxWait = Math.max(secs * 3, 18) * 1000;
    if (!readDueAt.current) readDueAt.current = now + maxWait;
    const wait = Math.min(delay * 1000, Math.max(0, readDueAt.current - now));
    idleTimer.current = setTimeout(() => {
      readDueAt.current = 0;
      void flushNoteSafe(id).then(() => readNote(id));
    }, wait);
  }, [id, settings.autoAnalyzeSeconds, aiReady]);

  useEffect(
    () => () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      // Nottan cikarken bos birakilan yazi kutulari silinir.
      if (peekNote(id)?.texts?.some((x) => !x.text.trim())) {
        updateNote(id, (n) => ({ texts: (n.texts ?? []).filter((x) => x.text.trim()) }));
      }
    },
    [id],
  );

  const onActivity = useCallback(() => {
    // Yazarken zamanlayiciyi ertele; kalem kalkinca yeniden kurulur.
    if (idleTimer.current) clearTimeout(idleTimer.current);
  }, []);

  // ---------------------------------------------------------------- klavyeyle yazi
  const [editingText, setEditingText] = useState<string | null>(null);
  const composerInput = useRef<ComponentRef<typeof TextInput>>(null);
  const onTextTap = (x: number, y: number, hit: string | null) => {
    if (editingText && hit === editingText) {
      // Acik kutuya dokunuldu: klavye kapandiysa yeniden acilir.
      composerInput.current?.focus();
      return;
    }
    // Acik kutunun disina dokunuldu: kutu kapanir (bossa silinir); yeni kutu ikinci dokunusta acilir.
    if (editingText) {
      onTextDone(editingText);
      if (!hit) return;
    }
    if (hit) {
      setEditingText(hit);
      return;
    }
    const item = newTextBox(x, y, settings.penColor, TEXT_SIZES[settings.textSize ?? 'medium']);
    // Sayfanin altina yakin acilan kutu klavyenin altinda kalmasin: sayfa uzar, kutu yukari kaydirilabilir.
    updateNote(id, (n) => ({ texts: [...(n.texts ?? []), item], height: item.y > n.height - 700 ? n.height + 900 : n.height }));
    setEditingText(item.id);
    onActivity();
  };
  const onTextChange = (tid: string, text: string) => {
    updateNote(id, (n) => ({ texts: (n.texts ?? []).map((x) => (x.id === tid ? { ...x, text, t: Date.now() } : x)) }));
    onActivity();
  };
  const onTextWidth = useCallback(
    (tid: string, w: number) => updateNote(id, (n) => ({ texts: (n.texts ?? []).map((x) => (x.id === tid ? { ...x, w: Math.round(w) } : x)) })),
    [id],
  );
  /** Acik kutu surukleyerek tasindi: yeni yeri satira oturur, sayfanin disina tasmaz. */
  const onTextMove = (tid: string, dx: number, dy: number) => {
    updateNote(id, (n) => ({
      texts: (n.texts ?? []).map((x) => {
        if (x.id !== tid) return x;
        const lh = textLineHeight(x.size ?? TEXT_SIZE);
        return {
          ...x,
          x: Math.min(Math.max(12, x.x + dx), PAGE_WIDTH - 220),
          y: Math.max(LINE_GAP / 2, Math.round((x.y + dy) / lh) * lh),
          t: Date.now(),
        };
      }),
    }));
    scheduleRead();
  };
  const onTextDone = (tid: string) => {
    // Bos birakilan kutu silinir; yazilan metin okunmak uzere siraya girer.
    updateNote(id, (n) => ({ texts: (n.texts ?? []).filter((x) => x.id !== tid || x.text.trim()) }));
    setEditingText((cur) => (cur === tid ? null : cur));
    scheduleRead();
  };
  // ---------------------------------------------------------------- kalem tusuyla arastirma
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  const onLasso = useCallback(
    (points: number[]) => {
      const n = peekNote(id);
      if (!n) return;
      const sel = selectionFromLasso(points, n.strokes, n.texts ?? []);
      if (!sel.strokes.length && !sel.texts.length) {
        showToast(tx('Araştırmak istediğiniz yazıyı daire içine alın ya da altını çizin'));
        return;
      }
      if (!aiReady) {
        router.push({ pathname: '/settings/[section]', params: { section: 'ai' } });
        return;
      }
      if (!featuresActive()) return;
      showToast(tx('Seçilen yazı araştırılıyor…'));
      void flushNoteSafe(id).then(() => researchSelection(id, sel.strokes, sel.texts));
    },
    [id, aiReady, showToast],
  );

  const chooseTool = (next: InkTool) => {
    if (next !== 'text' && editingText) {
      Keyboard.dismiss();
      onTextDone(editingText);
    }
    setTool(next);
  };

  const onAddStroke = useCallback(
    (s: Stroke) => {
      updateNote(id, (n) => ({ strokes: [...n.strokes, s] }));
      undoStack.current.push({ kind: 'add', strokes: [s] });
      redoStack.current = [];
      syncHist();
      scheduleRead();
    },
    [id, scheduleRead],
  );

  // Bir silgi hareketinde silinenler tek bir "geri al" adiminda toplanir.
  const eraseOp = useRef<Op | null>(null);
  const onErase = useCallback(
    (ids: string[]) => {
      const set = new Set(ids);
      let removed: Stroke[] = [];
      updateNote(id, (n) => {
        removed = n.strokes.filter((s) => set.has(s.id));
        return { strokes: n.strokes.filter((s) => !set.has(s.id)) };
      });
      if (removed.length) {
        if (eraseOp.current) {
          eraseOp.current.strokes.push(...removed);
        } else {
          eraseOp.current = { kind: 'erase', strokes: removed };
          undoStack.current.push(eraseOp.current);
        }
        redoStack.current = [];
        syncHist();
        // Silmek de icerigi degistirir: analiz zamanini sifirla ki yeniden okunsun.
        updateNote(id, (n) => (n.analysis ? { analysis: { ...n.analysis, strokesUntil: 0 } } : {}));
        scheduleRead();
      }
    },
    [id, scheduleRead],
  );

  const apply = (op: Op, reverse: boolean) => {
    const adding = (op.kind === 'add') !== reverse;
    const ids = new Set(op.strokes.map((s) => s.id));
    updateNote(id, (n) => ({
      strokes: adding ? [...n.strokes, ...op.strokes].sort((a, b) => a.t - b.t) : n.strokes.filter((s) => !ids.has(s.id)),
      analysis: n.analysis ? { ...n.analysis, strokesUntil: 0 } : null,
    }));
    scheduleRead();
  };
  const undo = () => {
    const op = undoStack.current.pop();
    if (!op) return;
    apply(op, true);
    redoStack.current.push(op);
    syncHist();
  };
  const redo = () => {
    const op = redoStack.current.pop();
    if (!op) return;
    apply(op, false);
    undoStack.current.push(op);
    syncHist();
  };

  const navigateBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const goBack = async () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    await flushNoteSafe(id);
    // Okunmamis yazi kaldiysa arka planda oku.
    if (hasNewInk && aiReady && !readStopped.current) void readNote(id);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  // Android geri tusu: acik bir katmani (yazi kutusu, palet, paylas, telefonda panel)
  // once kapatir; hicbiri acik degilse normal geri gider. Boylece geri tusu
  // kullaniciyi dogrudan ana ekrana atmaz.
  useAndroidBack(() => {
    if (editingText) {
      Keyboard.dismiss();
      onTextDone(editingText);
      return true;
    }
    if (paletteOpen) {
      setPaletteOpen(false);
      return true;
    }
    if (shareOpen) {
      setShareOpen(false);
      return true;
    }
    if (panelOpen && !wide) {
      setPanel(false);
      return true;
    }
    void goBack();
    return true;
  });

  if (note === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: t.background }]}>
        <ActivityIndicator />
      </View>
    );
  }
  if (note === null) {
    return (
      <View style={[styles.center, { backgroundColor: t.background }]}>
        <Text variant="headline">{tx('Not bulunamadı')}</Text>
        <Button title={tx('Notlara dön')} kind="plain" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const share = async (what: 'pdf' | 'mail' | 'copy') => {
    setShareOpen(false);
    await flushNoteSafe(id);
    try {
      if (what === 'pdf') await sharePdf(note);
      if (what === 'copy') {
        await copyNote(note);
        notify(tx('Kopyalandı'), tx('Notun metni, görevleri ve cevaplar panoya kopyalandı.'));
      }
      if (what === 'mail' && !(await emailNote(note))) notify(tx('E-posta'), tx('Bu cihazda e-posta hesabı ayarlı değil.'));
    } catch (e) {
      notify(tx('Paylaşılamadı'), friendlyMessage(e));
    }
  };

  const removeNote = async () => {
    if (!(await confirm(tx('Not silinsin mi?'), tx('"{0}" kalıcı olarak silinecek.', note.title)))) return;
    if (idleTimer.current) clearTimeout(idleTimer.current);
    try {
      await deleteNote(id);
      navigateBack();
    } catch (e) {
      notify(tx('Not silinemedi'), friendlyMessage(e));
    }
  };

  const clearPage = async () => {
    if (!note.strokes.length) return;
    if (await confirm(tx('Sayfa temizlensin mi?'), tx('Bu nottaki tüm el yazısı silinecek. Geri al ile geri getirebilirsiniz.'), tx('Temizle'))) {
      undoStack.current.push({ kind: 'erase', strokes: note.strokes });
      updateNote(id, { strokes: [] });
      syncHist();
    }
  };

  const colorButtons = PEN_COLORS.map((c) => (
    <Pressable
      key={c}
      accessibilityLabel={tx('Kalem rengi')}
      accessibilityState={{ selected: settings.penColor === c }}
      onPress={() => {
        setPaletteOpen(false);
        void updateSettings({ penColor: c });
        // Yazi aracinda renk, acik yazi kutusuna da uygulanir; diger araclarda kaleme gecilir.
        if (tool === 'text') {
          if (editingText) updateNote(id, (n) => ({ texts: (n.texts ?? []).map((x) => (x.id === editingText ? { ...x, color: c, t: Date.now() } : x)) }));
        } else chooseTool('pen');
      }}
      style={styles.hit}>
      <View style={[styles.colorDot, { borderColor: settings.penColor === c && (tool === 'pen' || tool === 'text') ? t.accent : 'transparent' }]}>
        <View style={[styles.colorInner, { backgroundColor: c, borderColor: t.swatchRing }]} />
      </View>
    </Pressable>
  ));
  const widthButtons = PEN_WIDTHS.map((w) => (
    <Pressable
      key={w}
      accessibilityLabel={tx('Kalem kalınlığı')}
      accessibilityState={{ selected: settings.penWidth === w }}
      onPress={() => {
        setPaletteOpen(false);
        void updateSettings({ penWidth: w });
      }}
      style={styles.hit}>
      <View style={[styles.widthBtn, settings.penWidth === w && { backgroundColor: t.accentSoft }]}>
        <View style={{ width: 16, height: w + 0.5, borderRadius: 3, backgroundColor: t.label }} />
      </View>
    </Pressable>
  ));
  // Yazi kutusu acikken arac cubugunda yalnizca yazi boyutu, silme ve "Bitti" gorunur;
  // yazi dogrudan sayfadaki kutuda yazilir (ustte ayri bir kart ekrani daraltmaz).
  type TextSizeKey = keyof typeof TEXT_SIZES;
  const editingItem = editingText ? (note?.texts ?? []).find((x) => x.id === editingText) ?? null : null;
  const editingSizeKey: TextSizeKey =
    (Object.keys(TEXT_SIZES) as TextSizeKey[]).find((k) => TEXT_SIZES[k] === editingItem?.size) ?? settings.textSize ?? 'medium';
  const setTextSize = (k: TextSizeKey) => {
    void updateSettings({ textSize: k });
    if (editingText) updateNote(id, (n) => ({ texts: (n.texts ?? []).map((x) => (x.id === editingText ? { ...x, size: TEXT_SIZES[k], t: Date.now() } : x)) }));
  };
  const removeText = () => {
    if (!editingText) return;
    const tid = editingText;
    setEditingText(null);
    Keyboard.dismiss();
    updateNote(id, (n) => ({ texts: (n.texts ?? []).filter((x) => x.id !== tid) }));
    scheduleRead();
  };
  const finishText = () => {
    if (!editingText) return;
    Keyboard.dismiss();
    onTextDone(editingText);
  };
  const divider = (key?: string) => <View key={key} style={[styles.divider, { backgroundColor: t.separator }]} />;
  const sizeLabel = { small: tx('Küçük yazı'), medium: tx('Orta yazı'), large: tx('Büyük yazı') } as const;
  const textBar = editingItem ? (
    <View style={styles.tools}>
      <View style={styles.tools} accessibilityRole="radiogroup">
        {(['small', 'medium', 'large'] as const).map((k, i) => {
          const active = editingSizeKey === k;
          return (
            <Pressable
              key={k}
              onPress={() => setTextSize(k)}
              accessibilityRole="radio"
              accessibilityLabel={sizeLabel[k]}
              accessibilityState={{ selected: active }}
              style={[styles.sizeBtn, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentSoft : 'transparent' }]}>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13 + i * 4, color: t.label }}>A</Text>
            </Pressable>
          );
        })}
      </View>
      {divider()}
      <IconButton name="trash" label={tx('Yazıyı sil')} color={t.danger} onPress={removeText} />
      <Button title={tx('Bitti')} small onPress={finishText} style={{ marginLeft: 6, paddingHorizontal: 20 }} />
    </View>
  ) : null;
  // Yazi aracinda kalinlik dugmeleri gizlenir.
  const sizeGroup = tool === 'text' ? null : widthButtons;

  const toolbar = (
    <View style={styles.tools}>
      <IconButton name="pen" label={tx('Kalem')} active={tool === 'pen'} onPress={() => chooseTool('pen')} />
      <IconButton name="eraser" label={tx('Silgi')} active={tool === 'eraser'} onPress={() => chooseTool('eraser')} />
      {/* Klavyeyle yazi: secince sayfada dokunulan yere metin kutusu acilir. */}
      <IconButton name="type" label={tx('Klavyeyle yaz')} active={tool === 'text'} onPress={() => chooseTool(tool === 'text' ? 'pen' : 'text')} />
      {divider()}
      {compactBar ? (
        // Telefonda renk ve kalinlik tek dugmede: dokununca kucuk bir palet acilir.
        <Pressable
          accessibilityLabel={tx('Renk ve kalınlık')}
          accessibilityState={{ expanded: paletteOpen }}
          onPress={() => setPaletteOpen((o) => !o)}
          style={[styles.hit, paletteOpen && { backgroundColor: t.accentSoft, borderRadius: 8 }]}>
          <View style={[styles.colorDot, { borderColor: t.accent }]}>
            <View style={[styles.colorInner, { backgroundColor: settings.penColor, borderColor: t.swatchRing }]} />
          </View>
        </Pressable>
      ) : (
        <>
          {colorButtons}
          {sizeGroup ? divider() : null}
          {sizeGroup}
        </>
      )}
      {divider()}
      <IconButton name="undo" label={tx('Geri al')} onPress={undo} disabled={hist.undo === 0} />
      <IconButton name="redo" label={tx('Yinele')} onPress={redo} disabled={hist.redo === 0} />
      {/* El: sayfayi parmakla ya da fareyle tutup kaydirir (yazmaz). */}
      <IconButton name="hand" label={tx('Kaydır')} active={tool === 'hand'} onPress={() => chooseTool(tool === 'hand' ? 'pen' : 'hand')} />
    </View>
  );

  const stopRead = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    readDueAt.current = 0;
    readStopped.current = true;
    stopReading(id);
  };

  // "Sor" / "Oku": beklemeden hemen okur ve bulunan sorulari cevaplar. Yazmayi kesmez;
  // arka planda calisir, kullanici yazmaya devam edebilir.
  const readNow = () => {
    if (!aiReady) {
      router.push({ pathname: '/settings/[section]', params: { section: 'ai' } });
      return;
    }
    if (idleTimer.current) clearTimeout(idleTimer.current);
    readDueAt.current = 0;
    readStopped.current = false;
    void flushNoteSafe(id).then(() => readNote(id));
  };

  const panel = (
    <SmartPanel
      key={panelKey}
      note={note}
      readState={readState}
      hasNewInk={hasNewInk}
      aiReady={aiReady}
      newAnswers={newAnswers}
      onRead={readNow}
      onStop={stopRead}
    />
  );

  // Telefondaki alt cubuk: durum (yukleniyor / cevap geldi) ve paneli acma yeri.
  // Internet yok: hata degil; yazmaya devam edilir, baglanti gelince okunur.
  const offline = readState.state === 'error' && readState.code === 'network';
  const status: 'answer' | 'offline' | 'error' | 'answering' | 'reading' | 'idle' = unseen.length
    ? 'answer'
    : offline
      ? 'offline'
      : readState.state === 'error'
      ? 'error'
      : answeringCount
        ? 'answering'
        : readState.state === 'reading'
          ? 'reading'
          : 'idle';
  const questionCount = note.insights.filter(isAnswerable).length;
  const taskCount = note.insights.filter((i) => (i.kind === 'task' || i.kind === 'reminder') && i.status !== 'done').length;
  // Ekran okuyucu icin sekmenin adi: durum ve ne ise yaradigi.
  const drawerLabel = [
    status === 'answer'
      ? unseen.length === 1
        ? tx('Sorunuzun cevabı geldi')
        : tx('{0} sorunun cevabı geldi', unseen.length)
      : status === 'offline'
        ? tx('İnternet yok. Notunuz kaydedildi, bağlantı gelince okunacak.')
        : status === 'error'
        ? tx('Okunamadı')
        : status === 'answering'
          ? tx('Sorunuz cevaplanıyor…')
          : status === 'reading'
            ? tx('Not okunuyor…')
            : '',
    tx('Sorular · Özet · Hatırlatıcılar'),
    questionCount ? tx('{0} soru', questionCount) : '',
    taskCount ? tx('{0} hatırlatıcı', taskCount) : '',
  ]
    .filter(Boolean)
    .join('. ');
  // Sag kenardaki sekme: durum ikonu (yukleniyor / kirmizi zil) ve acma yonu.
  const drawerTab = (
    <View style={{ alignItems: 'center', gap: 8 }} accessibilityLiveRegion="polite">
      {status === 'answering' || status === 'reading' ? (
        <ActivityIndicator size="small" color={t.accent} />
      ) : status === 'answer' ? (
        <Icon name="bell" size={22} color={t.danger} strokeWidth={2.1} />
      ) : status === 'error' ? (
        <Icon name="alert" size={22} color={t.danger} />
      ) : status === 'offline' ? (
        <Icon name="wifiOff" size={22} color={t.secondary} />
      ) : (
        <Icon name="list" size={22} color={t.accent} />
      )}
      <View style={{ transform: [{ rotate: panelOpen ? '0deg' : '180deg' }] }}>
        <Icon name="chevronRight" size={18} color={t.secondary} />
      </View>
      {status === 'answer' ? (
        <View style={[styles.badge, { top: -16, right: -6, backgroundColor: t.danger, borderColor: t.surface }]}>
          <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700', fontSize: 11, lineHeight: 14 }}>
            {unseen.length}
          </Text>
        </View>
      ) : null}
    </View>
  );
  // Sekmenin yanindaki kisa durum yazisi (yalnizca bir sey oluyorsa).
  const drawerNote =
    status === 'idle' ? null : (
      <View
        style={[
          styles.drawerNote,
          status === 'answer' || status === 'error'
            ? { backgroundColor: t.danger }
            : { backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth },
        ]}>
        <Text variant="footnote" color={status === 'answer' || status === 'error' ? '#FFFFFF' : t.label} style={{ fontWeight: '600' }} numberOfLines={1}>
          {status === 'answer'
            ? unseen.length === 1
              ? tx('Cevap geldi')
              : tx('{0} cevap geldi', unseen.length)
            : status === 'offline'
              ? tx('Kaydedildi')
              : status === 'error'
              ? tx('Okunamadı')
              : status === 'answering'
                ? tx('Cevaplanıyor…')
                : tx('Okunuyor…')}
        </Text>
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      {/* Ust cubuk */}
      <View style={[styles.topBar, { paddingTop: insets.top + 4, backgroundColor: t.surface, borderBottomColor: t.separator }]}>
        <IconButton name="chevronLeft" label={tx('Notlar')} onPress={goBack} color={t.accent} size={26} />
        <TextInput
          value={note.title}
          onChangeText={(title) => updateNote(id, { title, titleEdited: title.trim().length > 0 })}
          style={[styles.title, { color: t.label, fontFamily: fonts.display }]}
          placeholder={tx('Başlık')}
          placeholderTextColor={t.tertiary}
        />
        {wideBar && (textBar ?? toolbar)}
        <View style={styles.rightTools}>
          <IconButton name="more" label={tx('Paylaş ve diğer')} onPress={() => setShareOpen((s) => !s)} color={t.accent} />
          {/* Telefonda panel alttaki cubuktan acilir; ust cubukta dugmesi yoktur. */}
          {wide ? (
            <View>
              <IconButton
                name="panel"
                label={unseen.length && !panelOpen ? tx('Akıllı panel, {0} yeni cevap', unseen.length) : tx('Akıllı panel')}
                active={panelOpen}
                onPress={togglePanel}
                color={t.accent}
              />
              {unseen.length > 0 && !panelOpen ? (
                <View style={[styles.badge, { backgroundColor: t.success, borderColor: t.surface }]} pointerEvents="none">
                  <Text variant="caption" color="#FFFFFF" style={{ fontWeight: '700', fontSize: 11, lineHeight: 14 }}>
                    {unseen.length}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      {!wideBar &&
        (compactBar ? (
          <View style={[styles.toolRow, styles.toolRowCompact, { backgroundColor: t.surface, borderBottomColor: t.separator }]}>{textBar ?? toolbar}</View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.toolRow, { backgroundColor: t.surface, borderBottomColor: t.separator }]} contentContainerStyle={{ paddingHorizontal: 8 }}>
            {textBar ?? toolbar}
          </ScrollView>
        ))}

      {compactBar && paletteOpen && (
        <>
          <Pressable style={[StyleSheet.absoluteFill, { zIndex: 9 }]} accessibilityLabel={tx('Paleti kapat')} onPress={() => setPaletteOpen(false)} />
          <View style={[styles.palette, { top: insets.top + BAR + ROW, backgroundColor: t.surface, borderColor: t.border, shadowColor: '#000' }]}>
            <View style={styles.paletteRow}>{colorButtons}</View>
            {sizeGroup ? <View style={[styles.paletteRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.separator }]}>{sizeGroup}</View> : null}
          </View>
        </>
      )}

      {shareOpen && (
        <View style={[styles.menu, { top: insets.top + BAR + (wideBar ? 0 : ROW), backgroundColor: t.surface, borderColor: t.border, shadowColor: '#000' }]}>
          <MenuItem icon="doc" label={tx('PDF olarak paylaş (Drive, Dosyalar...)')} onPress={() => share('pdf')} />
          <MenuItem icon="mail" label={tx('E-posta ile gönder')} onPress={() => share('mail')} />
          <MenuItem icon="copy" label={tx('Metni kopyala')} onPress={() => share('copy')} />
          <MenuItem icon="trash" label={tx('Sayfayı temizle')} danger onPress={() => { setShareOpen(false); void clearPage(); }} />
          <MenuItem icon="trash" label={tx('Notu sil')} danger onPress={() => { setShareOpen(false); void removeNote(); }} />
        </View>
      )}

      {!note.sample && wide && !panelOpen && (
        <Tip
          id="editor-panel"
          after="editor-write"
          arrow="up-right"
          text={tx('Okunan metin, sorular ve görevler için bu düğmeye dokunun.')}
          style={{ top: insets.top + BAR - 4, right: 8 }}
        />
      )}
      <View style={styles.body}>
        <View style={{ flex: 1, backgroundColor: t.paper }}>
          <InkCanvas
            strokes={note.strokes}
            height={note.height}
            tool={tool}
            color={settings.penColor}
            width={settings.penWidth}
            pencilOnly={settings.pencilOnly}
            onAddStroke={onAddStroke}
            onEraseStrokes={onErase}
            onEraseEnd={() => {
              eraseOp.current = null;
            }}
            onGrow={(h) => updateNote(id, { height: Math.max(note.height, h) })}
            onActivity={onActivity}
            texts={note.texts}
            editingTextId={editingText}
            onTextTap={onTextTap}
            onTextMove={onTextMove}
            onTextChange={onTextChange}
            onTextWidth={onTextWidth}
            textInputRef={composerInput}
            rightInset={wide ? 0 : DRAWER_TAB}
            writeZoom={!note.strokes.length && !note.texts?.length}
            penButton={settings.penButton}
            onLasso={onLasso}
          />
          {toast ? (
            <View style={[styles.textHint, { backgroundColor: t.ink }]} pointerEvents="none" accessibilityLiveRegion="polite">
              <Text variant="footnote" color={t.onInk}>
                {toast}
              </Text>
            </View>
          ) : null}
          {tool === 'text' && !editingText && !toast ? (
            <View style={[styles.textHint, { backgroundColor: t.ink }]} pointerEvents="none">
              <Text variant="footnote" color={t.onInk}>
                {tx('Yazmak istediğiniz yere dokunun')}
              </Text>
            </View>
          ) : null}
          {!note.sample && !editingItem && (
            <Tip
              id="editor-write"
              arrow="none"
              text={tx('Buraya kalemle ya da parmakla yazın. Yazmayı bıraktığınızda Hatt sayfayı okur. Sayfayı kaydırmak için üstteki el düğmesine basın ya da iki parmak kullanın.')}
              style={{ top: 18, left: 18 }}
            />
          )}
          {!note.sample && !editingItem && panelOpen && wide && (
            <Tip id="editor-panel" after="editor-write" arrow="right" text={tx('Okunan metin, sorular, cevaplar ve görevler bu panelde görünür.')} style={{ top: 18, right: 18 }} />
          )}
          {!note.sample && !editingItem && !wide && !panelOpen && (
            <Tip
              id="editor-panel"
              after="editor-write"
              arrow="right"
              text={tx('Sorular, özet ve hatırlatıcılar sağdaki sekmede. Açmak için sola kaydırın ya da dokunun. Okunurken orada yükleniyor işareti, cevap gelince kırmızı rozet çıkar.')}
              style={{ top: DRAWER_TAB_TOP + 20, right: DRAWER_TAB + 12 }}
            />
          )}
          {wide && !panelOpen && (unseen.length > 0 || answeringCount > 0 || readState.state !== 'idle') ? (
            <View style={[styles.pillWrap, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
              {unseen.length > 0 ? (
                <Pressable
                  onPress={togglePanel}
                  accessibilityRole="button"
                  accessibilityLiveRegion="polite"
                  style={({ pressed }) => [styles.pill, { backgroundColor: t.success, opacity: pressed ? 0.85 : 1 }]}>
                  <Icon name="check" size={20} color="#FFFFFF" strokeWidth={2.4} />
                  <Text variant="subhead" color="#FFFFFF" style={{ fontWeight: '600' }}>
                    {unseen.length === 1 ? tx('Sorunuzun cevabı geldi') : tx('{0} sorunun cevabı geldi', unseen.length)}
                  </Text>
                  <Text variant="subhead" color="#FFFFFF" style={{ fontWeight: '700', textDecorationLine: 'underline' }}>
                    {tx('Göster')}
                  </Text>
                </Pressable>
              ) : offline ? (
                <View style={[styles.pill, { backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }]} accessibilityLiveRegion="polite">
                  <Icon name="wifiOff" size={18} color={t.secondary} />
                  <Text variant="subhead" color={t.label}>
                    {tx('İnternet yok. Notunuz kaydedildi, bağlantı gelince okunacak.')}
                  </Text>
                </View>
              ) : readState.state === 'error' ? (
                <Pressable onPress={togglePanel} accessibilityRole="button" accessibilityLiveRegion="polite" style={[styles.pill, { backgroundColor: t.danger }]}>
                  <Icon name="alert" size={18} color="#FFFFFF" />
                  <Text variant="subhead" color="#FFFFFF" style={{ fontWeight: '600' }}>
                    {tx('Okunamadı')}
                  </Text>
                  <Text variant="subhead" color="#FFFFFF" style={{ fontWeight: '700', textDecorationLine: 'underline' }}>
                    {tx('Ayrıntı')}
                  </Text>
                </Pressable>
              ) : (
                <View style={[styles.pill, { backgroundColor: t.surface, borderColor: t.border, borderWidth: StyleSheet.hairlineWidth }]} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="small" color={t.accent} />
                  <Text variant="subhead" color={t.label}>
                    {answeringCount > 0 ? (answeringCount === 1 ? tx('Sorunuz cevaplanıyor…') : tx('{0} soru cevaplanıyor…', answeringCount)) : tx('Not okunuyor…')}
                  </Text>
                  {answeringCount === 0 && readState.state === 'reading' ? (
                    <Pressable onPress={stopRead} accessibilityRole="button" accessibilityLabel={tx('Okumayı durdur')} hitSlop={12}>
                      <Text variant="subhead" color={t.accent} style={{ fontWeight: '700', textDecorationLine: 'underline' }}>
                        {tx('Durdur')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          ) : null}
          {/* Telefonda yazarken: panele girmeden "Sor". Hemen okur ve sorulari cevaplar;
              yazmaya devam edilebilir. Okurken/cevaplarken sag kenardaki sekme durumu gosterir. */}
          {!wide && !panelOpen && hasNewInk && aiReady && !offline && readState.state !== 'reading' && answeringCount === 0 && unseen.length === 0 ? (
            <View style={[styles.pillWrap, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
              <Pressable
                onPress={readNow}
                accessibilityRole="button"
                accessibilityLabel={tx('Yazdıklarımı şimdi sor')}
                style={({ pressed }) => [styles.pill, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}>
                <Icon name="sparkle" size={18} color="#FFFFFF" />
                <Text variant="subhead" color="#FFFFFF" style={{ fontWeight: '700' }}>
                  {tx('Sor')}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {note.meeting && (
            <View style={[styles.meetingTag, { backgroundColor: t.accentSoft }]} pointerEvents="none">
              <Text variant="caption" color={t.accent} style={{ fontWeight: '600' }} numberOfLines={1}>
                {note.meeting.attendees.length ? tx('Toplantı · {0}', note.meeting.attendees.slice(0, 4).join(', ')) : tx('Toplantı notu')}
              </Text>
            </View>
          )}
        </View>
        {wide && panelOpen && <View style={{ width: Math.min(420, Math.max(340, width * 0.32)) }}>{panel}</View>}
        {!wide && (
          <PanelDrawer open={panelOpen} onOpenChange={setPanel} label={drawerLabel} tab={drawerTab} note={drawerNote}>
            {panel}
          </PanelDrawer>
        )}
      </View>
    </View>
  );
}

function MenuItem({ icon, label, onPress, danger }: { icon: 'doc' | 'mail' | 'copy' | 'trash'; label: string; onPress: () => void; danger?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: t.fill }]}>
      <IconButton name={icon} label={label} color={danger ? t.danger : t.accent} size={20} onPress={onPress} />
      <Text variant="body" color={danger ? t.danger : t.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  title: { fontSize: 20, minWidth: 140, flexShrink: 1, flexGrow: 1, maxWidth: 360, paddingVertical: 6, outlineStyle: 'none' } as object,
  tools: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  toolRow: { flexGrow: 0, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  toolRowCompact: { paddingHorizontal: 4, alignItems: 'center' },
  rightTools: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 'auto' },
  divider: { width: StyleSheet.hairlineWidth, height: 22, marginHorizontal: 6 },
  // Her dugmenin dokunma alani 44 px; gorunen halka ve kutu daha kucuk.
  hit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sizeBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginHorizontal: 2 },
  colorDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  // Ince kenar: koyu temada siyah kalem rengi de gorunsun.
  colorInner: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
  widthBtn: { width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  palette: {
    position: 'absolute',
    left: 8,
    zIndex: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  paletteRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 2 },
  // Kapali cekmece ekranin sag disinda bekler; sayfa yana kaymasin.
  body: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  drawerNote: {
    paddingHorizontal: 12,
    minHeight: 32,
    justifyContent: 'center',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  pillWrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 5 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textHint: { position: 'absolute', top: 10, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  meetingTag: { position: 'absolute', top: 10, left: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, maxWidth: '70%' },
  menu: {
    position: 'absolute',
    right: 12,
    zIndex: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    minWidth: 300,
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 16 },
});
