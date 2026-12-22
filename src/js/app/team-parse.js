// Turns a pasted list of people into names and phones, and compares it with the team. Pure: reads and writes nothing.
import { normPhone, phoneOk } from '../ui/index.js';

const MARKS = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g; // invisible, copied along from WhatsApp and contacts
// an Israeli mobile in any spelling, or else any long run of digits (a short number has to be noticed, not hidden in the name)
const PHONE = /(?:(?:\+|00)?972[ .\-]*(?:\(?0\)?)?[ .\-]*|0)5\d(?:[ .\-]{0,3}\d){7}(?!\d)|(?:\+|00)?\(?\d(?:[ ().\-]{0,3}\d){5,}/g;
const STAMP = /^(?:\[[^\]]*\d:\d\d[^\]]*\]\s*|\d{1,2}[./]\d{1,2}[./]\d{2,4},? \d{1,2}:\d\d(?::\d\d)?(?: ?[ap]m)?\s*-\s*)/i; // "[22.12.26, 10:31] "
const BULLET = /^(?:\d{1,3}[.)]\s*(?=\D)|\d{1,3}[.)]\s+|\d{1,2}\s+(?=\p{L})|[\-•*·]\s*)/u;
const LABEL = /(^|[\s,;:(])(?:טלפון|טל['׳]|נייד|סלולרי|פלאפון|מספר|mobile|phone|tel|cell)(?=$|[\s,;:.)])[:.]?/gi;

export const cleanName = s => String(s || '').replace(MARKS, '').replace(LABEL, '$1').replace(/[,;|"()[\]<>~=_]+/g, ' ')
  .replace(/\s+/g, ' ').replace(/^[\s:.\-/+]+|[\s:.\-/+]+$/g, '').slice(0, 40).trim();
const letters = s => /\p{L}/u.test(s);
const key = s => cleanName(s).toLowerCase().replace(/\s/g, '');
const words = s => cleanName(s).toLowerCase().split(' ').filter(Boolean);

// of several numbers, the one WhatsApp can use
export const bestPhone = list => list.find(p => phoneOk(p) && normPhone(p).startsWith('9725')) || list.find(phoneOk) || list[0] || '';
// the way numbers are written here: 050-1112233. Anything else stays as it was typed.
export function nicePhone(p) {
  const n = normPhone(p), t = String(p || '').replace(MARKS, '').replace(/\s+/g, ' ').trim();
  return n.startsWith('9725') && n.length === 12 ? `0${n.slice(3, 5)}-${n.slice(5)}` : t;
}

// "אבי 050-1112233" | "050-1112233 אבי כהן" | "+972 50-111-2233, נועה" | a name, and the phone on the next line | names only
export function parsePeople(text) {
  const out = [];
  let was = null; // the line before, when it still misses a phone or a name
  for (const raw of String(text || '').replace(MARKS, '').replace(/[\u00a0\u202f\t]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-').split(/[\n\r\u2028\u2029;]+/)) {
    const stamped = STAMP.test(raw.trim());
    let line = raw.trim().replace(STAMP, '').replace(BULLET, '').trim();
    if (stamped) { const m = /^[^:\d]+:\s*(.+)$/.exec(line); if (m && letters(m[1].replace(PHONE, ''))) line = m[1]; } // who wrote it is not who it is about
    const phones = [...line.matchAll(PHONE)];
    if (!phones.length) {
      if (!letters(line) || /:$/.test(line)) { was = null; continue; } // a heading, a separator
      const names = line.split(/[,،]/).map(cleanName).filter(n => letters(n) && words(n).length <= 4);
      if (was && !was.name && names.length === 1) { was.name = names[0]; was = null; continue; }
      for (const name of names) out.push({ name, phone: '' });
      was = names.length === 1 ? out[out.length - 1] : null;
      continue;
    }
    // what stands between the phones; names go with the phone after them, or before them when the line starts with a phone
    const gaps = []; let end = 0;
    for (const m of phones) { gaps.push(line.slice(end, m.index)); end = m.index + m[0].length; }
    gaps.push(line.slice(end));
    const names = gaps.map(cleanName).map(n => (letters(n) ? n : '')), said = names.filter(Boolean);
    const nums = phones.map(m => m[0].trim());
    if (nums.length === 1 || said.length <= 1) {
      const phone = nicePhone(bestPhone(nums)), name = cleanName(said.join(' '));
      if (!name && was && was.name && !was.phone) { was.phone = phone; was = null; continue; }
      out.push({ name, phone }); was = name ? null : out[out.length - 1];
    } else {
      const shift = names[0] ? 0 : 1;
      nums.forEach((p, i) => out.push({ name: names[i + shift] || '', phone: nicePhone(p) }));
      was = null;
    }
  }
  return out;
}

// What each entry means for this team:
//   'new'   a new person           'fill'  on the team already, and gets the phone (e)
//   'known' nothing to do (e)      'twice' the same person again in this list      'nameless' a number without a name
// warn: 'short' (not a whole number) | 'taken' (someone else has this number: other) | 'differs' (known with another number, which stays)
export function review(entries, team) {
  const seen = [], filled = new Set();
  return entries.map(x => {
    const name = cleanName(x.name), phone = nicePhone(x.phone), num = phone && phoneOk(phone) ? normPhone(phone) : '';
    const r = { name, phone, kind: 'new', warn: phone && !num ? 'short' : '', e: null, other: '' };
    const holder = num && team.find(e => normPhone(e.phone) === num);
    if (!name) return { ...r, kind: holder ? 'known' : 'nameless', e: holder || null };
    const again = seen.find(s => key(s.name) === key(name) && (!phone || !s.phone || normPhone(s.phone) === normPhone(phone)));
    if (again) return { ...r, kind: 'twice' };
    const e = r.e = who(name, phone, team.filter(t => !filled.has(t.id)));
    if (e && phone && !phoneOk(e.phone)) { r.kind = 'fill'; filled.add(e.id); }
    else if (e) { r.kind = 'known'; if (phone && normPhone(e.phone) !== normPhone(phone)) r.warn = 'differs'; }
    const twin = num && r.warn !== 'differs' && (holder && holder !== e ? holder : seen.find(s => normPhone(s.phone) === num));
    if (twin) { r.warn = 'taken'; r.other = twin.name; }
    seen.push(r);
    return r;
  });
}
// The colleague this name means: the same name; or "אבי" and "אבי כהן" when only one person could be meant.
function who(name, phone, team) {
  const fits = e => !phone || !phoneOk(e.phone) || normPhone(e.phone) === normPhone(phone);
  const same = team.filter(e => key(e.name) === key(name));
  if (same.length) return same.find(fits) || same[0];
  const w = words(name), near = team.filter(e => { const t = words(e.name); return t[0] === w[0] && (t.length === 1 || w.length === 1); });
  return near.length === 1 && fits(near[0]) ? near[0] : null;
}
