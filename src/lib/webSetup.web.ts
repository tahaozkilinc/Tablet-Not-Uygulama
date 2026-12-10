/**
 * Web surumu bir uygulama gibi davransin: kalemle ya da parmakla yazarken
 * tarayici uzun basmayi "metin secimi" sanip sayfayi maviye boyamasin,
 * "Kopyala / Ara / Cevir" menusunu acmasin. Yazi alanlari ve cevap metinleri
 * (selectable) secilebilir kalir.
 */
const CSS = `
html, body, #root {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
canvas {
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
}
input, textarea, [contenteditable="true"] {
  -webkit-user-select: text;
  user-select: text;
  -webkit-touch-callout: default;
}
`;

if (typeof document !== 'undefined' && !document.getElementById('hatt-web-setup')) {
  const style = document.createElement('style');
  style.id = 'hatt-web-setup';
  style.textContent = CSS;
  document.head.appendChild(style);
}

export {};
