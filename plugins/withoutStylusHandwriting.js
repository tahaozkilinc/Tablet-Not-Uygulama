/**
 * Yazi kutularinda telefonun "kalemle yazinca metne cevir" ozelligini kapatir.
 *
 * Android 14 ve sonrasinda (Samsung'da "S Pen ile metne") kalem bir yazi kutusunun
 * uzerinden ya da yakinindan gecince sistem el yazisi moduna girer: ekranin ustune
 * murekkep cizer ve yaziyi metne cevirmeye calisir. Hatt'ta bu, ayarlar sayfasini
 * kalemle kaydirirken (ornegin "Sik kullanilan isim ve terimler" kutusunun
 * uzerinden gecince) sayfanin kendi kendine yazi yaziyormus gibi gorunmesine, not
 * sayfasinda da klavye yazi kutularinin yanindaki kalem cizgilerinin nota
 * cizilmemesine yol acar. Hatt el yazisini kendisi okudugu icin bu ozellik
 * uygulamanin butun yazi kutularinda kapatilir; klavye her zamanki gibi calisir.
 *
 * - android:autoHandwritingEnabled=false: Android'in belgelenmis ayari (API 33+).
 * - privateImeOptions "disableDirectWriting=true": Samsung klavyesinin eski
 *   surumlerindeki "S Pen ile metne" icin; tanimayan klavyeler yok sayar.
 *
 * React Native'in yazi kutusu (AppCompatEditText) varsayilan bicimini temanin
 * "editTextStyle" degerinden alir; bicim AppCompat'in kendi varsayilanindan
 * turetildigi icin gorunus degismez.
 */
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const STYLE = 'HattEditText';

module.exports = function withoutStylusHandwriting(config) {
  return withAndroidStyles(config, (c) => {
    let xml = c.modResults;
    const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles;
    const style = { name: STYLE, parent: 'Widget.AppCompat.EditText' };
    xml = assignStylesValue(xml, { add: true, parent: style, name: 'android:autoHandwritingEnabled', value: 'false', targetApi: '33' });
    xml = assignStylesValue(xml, { add: true, parent: style, name: 'android:privateImeOptions', value: 'disableDirectWriting=true' });
    xml = assignStylesValue(xml, { add: true, parent: getAppThemeGroup(), name: 'editTextStyle', value: `@style/${STYLE}` });
    c.modResults = xml;
    return c;
  });
};
