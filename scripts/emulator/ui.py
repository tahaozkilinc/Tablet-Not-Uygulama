"""Emulatorde ekrani okuyup dokunan kucuk yardimci (uiautomator ile).

Kullanim:
  ui.py see    SANIYE "yazi1|yazi2"   ekranda gorunene kadar bekler
  ui.py tap    SANIYE "yazi1|yazi2"   bulunca ortasina dokunur
  ui.py absent SANIYE "yazi1|yazi2"   verilen sure sonunda ekranda YOKSA basarili
  ui.py scrolltap SANIYE "yazi"       ekranda yoksa sayfayi yukari kaydirarak arar, bulunca dokunur
  ui.py size                          ekranin piksel boyutu: "GENISLIK YUKSEKLIK"
Yazi, gorunen metinde ya da erisilebilirlik etiketinde (content-desc) aranir;
"=" ile baslayan yazi birebir aranir (ornegin "=Allow", "Don't allow" ile karismasin);
"!" ile baslayan yazi bulunan ogede OLMAMALI (ornegin "Today|!Sample").
"""
import html
import re
import subprocess
import sys
import time


def raw_dump():
    for _ in range(3):
        subprocess.run(['adb', 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], capture_output=True)
        xml = subprocess.run(['adb', 'exec-out', 'cat', '/sdcard/ui.xml'], capture_output=True, text=True).stdout
        if '<node' in xml:
            return xml
        time.sleep(1)
    return ''


ANR = re.compile(r"^(.+?) (?:isn't responding|yanıt vermiyor)$")


def foreign_anr(xml):
    """Baska bir uygulamanin (ornegin emulatorun Pixel Launcher'i) "yanit vermiyor"
    penceresi: Hatt'la ilgisi yok ama ekrani kapatir. Hatt'in kendi penceresi
    kapatilmaz (o bir hatadir ve denetimde gorunmeli)."""
    for t, d, _ in nodes(xml):
        m = ANR.match(html.unescape(t or d).strip())
        if m and 'hatt' not in m.group(1).lower():
            return m.group(1)
    return None


def dump():
    xml = raw_dump()
    for _ in range(3):
        app = foreign_anr(xml)
        if not app:
            break
        # Donan baska uygulama kapatilir (Bekle'ye basmak emulatorun Launcher'inda
        # yetmiyor, tekrar tekrar donuyor); Hatt am start ile acildigi icin etkilenmez.
        pos = find(xml, ['=Close app', '=Uygulamayı kapat', '=Wait', '=Bekle'])
        if not pos:
            break
        # stderr'e: "ui size" ciktisi (GENISLIK YUKSEKLIK) bozulmasin.
        print(f'SISTEM: "{app}" yanit vermiyor (Hatt degil); pencere kapatildi', file=sys.stderr)
        subprocess.run(['adb', 'shell', 'input', 'tap', str(pos[0]), str(pos[1])])
        time.sleep(2)
        xml = raw_dump()
    return xml


def nodes(xml):
    for m in re.finditer(r'<node [^>]*>', xml):
        n = m.group(0)
        t = (re.search(r' text="([^"]*)"', n) or [None, ''])[1]
        d = (re.search(r' content-desc="([^"]*)"', n) or [None, ''])[1]
        b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
        if b:
            yield t, d, tuple(map(int, b.groups()))


def match(t, d, w):
    if w.startswith('='):
        w = w[1:].lower()
        return t.strip().lower() == w or d.strip().lower() == w
    return w.lower() in (t + ' ' + d).lower()


def find(xml, words):
    pos = [w for w in words if not w.startswith('!')]
    neg = [w[1:] for w in words if w.startswith('!')]
    for t, d, (x1, y1, x2, y2) in nodes(xml):
        if any(match(t, d, w) for w in pos) and not any(match(t, d, w) for w in neg):
            return (x1 + x2) // 2, (y1 + y2) // 2
    return None


def texts(xml):
    return sorted({t for t, _, _ in nodes(xml) if t} | {d for _, d, _ in nodes(xml) if d})[:50]


mode = sys.argv[1]
if mode == 'size':
    out = subprocess.run(['adb', 'shell', 'wm', 'size'], capture_output=True, text=True).stdout
    w, h = map(int, re.findall(r'(\d+)x(\d+)', out)[-1])
    xml = dump()
    first = next(nodes(xml), None)
    if first:
        _, _, (x1, y1, x2, y2) = first
        w, h = x2 - x1, y2 - y1
    print(w, h)
    sys.exit(0)

timeout, words = int(sys.argv[2]), sys.argv[3].split('|')
if mode == 'absent':
    time.sleep(timeout)
    xml = dump()
    if find(xml, words):
        print('EKRANDA VAR (olmamali):', words[0])
        print('ekrandaki yazilar:', texts(xml))
        sys.exit(1)
    print('YOK (beklendigi gibi):', words[0])
    sys.exit(0)

def screen():
    out = subprocess.run(['adb', 'shell', 'wm', 'size'], capture_output=True, text=True).stdout
    return tuple(map(int, re.findall(r'(\d+)x(\d+)', out)[-1]))


end = time.time() + timeout
first = True
while first or time.time() < end:
    first = False
    xml = dump()
    pos = find(xml, words)
    if mode == 'scrolltap':
        w, h = screen()
        # Ekranin altinda (klavye ya da kenar cubugu bolgesinde) kalan oge de yok sayilir.
        if not pos or pos[1] > h * 0.85:
            # Sagdaki panel (telefonda acik cekmece) yukari kaydirilir.
            x = int(w * 0.8)
            subprocess.run(['adb', 'shell', 'input', 'swipe', str(x), str(int(h * 0.7)), str(x), str(int(h * 0.4)), '400'])
            time.sleep(1)
            continue
        subprocess.run(['adb', 'shell', 'input', 'tap', str(pos[0]), str(pos[1])])
        print('BULUNDU:', words[0], pos)
        sys.exit(0)
    if pos:
        if mode == 'tap':
            subprocess.run(['adb', 'shell', 'input', 'tap', str(pos[0]), str(pos[1])])
        print('BULUNDU:', words[0], pos)
        sys.exit(0)
    time.sleep(2)
print('BULUNAMADI:', words[0])
print('ekrandaki yazilar:', texts(dump()))
sys.exit(1)
