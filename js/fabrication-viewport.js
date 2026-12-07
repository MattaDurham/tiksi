// Paper-point geometry shared by the native drawing preview and vector PDF.
// A fabrication sheet can contain only text and rectangles, never imported markup.
import { safeUrl } from './material-identity.js';

const colors = { ink:'#172522', muted:'#425950', line:'#cbd4cb', light:'#edf2ed', cut:'#a7c5b6', alternate:'#d5e3d6', paper:'#ffffff' };
const id = /^[\w.:-]{1,80}$/;
const bounded = n => Number.isFinite(n) && n >= 0 && n <= 4000;

export function normalizeFabricationMarks(input) {
  if (!Array.isArray(input)) return [];
  const marks = [];
  for (const m of input.slice(0, 8000)) {
    if (!m || !bounded(m.x) || !bounded(m.y) || !Object.hasOwn(colors, m.color)) continue;
    const base = { kind:m.kind, x:m.x, y:m.y, color:m.color };
    if (m.kind === 'rect' && bounded(m.w) && bounded(m.h)) marks.push({...base, w:m.w, h:m.h});
    if (m.kind !== 'text' || typeof m.value !== 'string' || !Number.isFinite(m.size) || m.size < 5 || m.size > 72) continue;
    const mark = {...base, value:m.value.slice(0, 500), size:m.size, bold:m.bold === true};
    if (m.align === 'right') mark.align = 'right';
    if (bounded(m.linkWidth) && m.linkWidth > 0) {
      const url = safeUrl(m.url);
      if (url) Object.assign(mark, {url, linkWidth:m.linkWidth});
      else if (typeof m.targetViewportId === 'string' && id.test(m.targetViewportId)) Object.assign(mark, {targetViewportId:m.targetViewportId, linkWidth:m.linkWidth});
    }
    marks.push(mark);
  }
  return marks;
}

export function fabricationSvg(view, links, esc) {
  const output = [];
  for (const mark of normalizeFabricationMarks(view.marks)) {
    const {x,y,color} = mark;
    const fill = colors[color];
    if (mark.kind === 'rect') {
      output.push(`<rect x="${x}" y="${y}" width="${mark.w}" height="${mark.h}" fill="${fill}"/>`);
      continue;
    }
    if (mark.url || mark.targetViewportId) links.push({
      x:view.x * 72 + x - (mark.align === 'right' ? mark.linkWidth : 0), y:view.y * 72 + y - mark.size,
      w:mark.linkWidth, h:mark.size * 1.3, label:mark.value,
      ...(mark.url ? {url:mark.url} : {targetId:mark.targetViewportId}),
    });
    output.push(`<text x="${x}" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${mark.size}" font-weight="${mark.bold ? 700 : 400}" text-anchor="${mark.align === 'right' ? 'end' : 'start'}" fill="${fill}">${esc(mark.value)}</text>`);
  }
  return output.join('');
}
