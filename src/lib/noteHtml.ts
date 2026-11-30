/**
 * Notun PDF / e-posta icin HTML hali. Saf modul (test edilir).
 * Guvenlik: tum metinler HTML kacislidir; baglantilar yalnizca http(s) ise
 * tiklanabilir; gorseller yalnizca gecerli base64 ise eklenir.
 */
import { formatDateTime, formatRelative, parseIso } from './dates';
import { kindLabel } from './insights';
import type { Note } from './types';
import { tx } from '../i18n';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function safeHttpUrl(u: string): boolean {
  return /^https?:\/\/[^\s"'<>]+$/i.test(u);
}

export function buildNoteHtml(note: Note, images: string[]): string {
  const sec = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>${body}` : '');
  const items = (kinds: string[], withAnswer = false) =>
    note.insights
      .filter((i) => kinds.includes(i.kind))
      .map((i) => {
        const due = parseIso(i.due);
        const meta = [i.assignee, due ? formatRelative(due) : null].filter(Boolean).join(' · ');
        const ans =
          withAnswer && i.answer && i.status === 'answered'
            ? `<div class="answer">${esc(i.answer).replace(/\n/g, '<br/>')}</div>` +
              (i.sources?.length
                ? `<div class="src">${i.sources.map((s) => (safeHttpUrl(s.url) ? `<a href="${esc(s.url)}">${esc(s.title)}</a>` : esc(s.title))).join(' · ')}</div>`
                : '')
            : '';
        return `<li class="${i.status === 'done' ? 'done' : ''}"><span class="k">${esc(kindLabel(i.kind))}</span> ${esc(i.text)}${meta ? ` <span class="meta">${esc(meta)}</span>` : ''}${ans}</li>`;
      })
      .join('');
  const list = (html: string) => (html ? `<ul>${html}</ul>` : '');
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
  body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#1c1c1e;margin:36px;font-size:13px;line-height:1.5}
  h1{font-size:24px;margin:0} .date{color:#6e6e73;margin:4px 0 18px}
  h2{font-size:13px;letter-spacing:.06em;color:#6e6e73;text-transform:uppercase;margin:22px 0 8px;border-bottom:1px solid #e5e5ea;padding-bottom:4px}
  ul{padding-left:18px;margin:0} li{margin:6px 0} li.done{color:#8e8e93;text-decoration:line-through}
  .k{display:inline-block;font-size:10px;font-weight:600;color:#007aff;background:#e8f1ff;border-radius:4px;padding:1px 5px;margin-right:4px}
  .meta{color:#6e6e73;font-size:12px} .answer{background:#f5f5f7;border-radius:8px;padding:8px 10px;margin-top:6px}
  .src{font-size:11px;margin-top:4px} .src a{color:#007aff;text-decoration:none}
  pre{white-space:pre-wrap;font-family:inherit;margin:0}
  img{width:100%;border:1px solid #e5e5ea;border-radius:8px;margin-bottom:12px;page-break-inside:avoid}
  </style></head><body>
  <h1>${esc(note.title)}</h1>
  <div class="date">${esc(formatDateTime(new Date(note.createdAt)))}${note.meeting?.attendees.length ? ` · ${esc(note.meeting.attendees.join(', '))}` : ''}</div>
  ${sec(tx('Özet'), note.analysis?.summary ? `<p>${esc(note.analysis.summary)}</p>` : '')}
  ${sec(tx('Görevler'), list(items(['task', 'reminder'])))}
  ${sec(tx('Sorular ve araştırmalar'), list(items(['question', 'research'], true)))}
  ${sec(tx('Kararlar ve önemli noktalar'), list(items(['decision', 'note'])))}
  ${sec(tx('Not metni'), note.analysis?.text ? `<pre>${esc(note.analysis.text)}</pre>` : '')}
  ${sec(
    tx('Klavyeyle yazılanlar'),
    !note.analysis?.text && note.texts?.some((x) => x.text.trim())
      ? `<pre>${esc(
          [...note.texts]
            .filter((x) => x.text.trim())
            .sort((a, b) => a.y - b.y || a.x - b.x)
            .map((x) => x.text.trim())
            .join('\n'),
        )}</pre>`
      : '',
  )}
  ${sec(tx('El yazısı'), images.filter((b64) => /^[A-Za-z0-9+/]+={0,2}$/.test(b64)).map((b64) => `<img src="data:image/png;base64,${b64}"/>`).join(''))}
  </body></html>`;
}
