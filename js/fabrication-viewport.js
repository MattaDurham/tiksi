// Paper-point geometry shared by the native drawing preview and vector PDF.
// Only validated numeric geometry and escaped text are written to SVG.
import { safeUrl } from './material-identity.js';

const colors = { ink:'#172522', muted:'#425950', line:'#cbd4cb', light:'#edf2ed', cut:'#a7c5b6', alternate:'#d5e3d6', paper:'#ffffff' };
// Authored drawing standards also carry their exact group and room colors into the PDF.
const fillColor = value => Object.hasOwn(colors, value) ? colors[value] :
  typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : null;
const id = /^[\w.:-]{1,80}$/;
const bounded = n => Number.isFinite(n) && n >= 0 && n <= 4000;

export function normalizeFabricationMarks(input) {
  if (!Array.isArray(input)) return [];
  const marks = [];
  for (const m of input.slice(0, 8000)) {
    if (!m || !bounded(m.x) || !bounded(m.y) || !fillColor(m.color)) continue;
    const base = { kind:m.kind, x:m.x, y:m.y, color:m.color };
    if (m.kind === 'rect' && bounded(m.w) && bounded(m.h)) {
      const target = typeof m.targetViewportId === 'string' && id.test(m.targetViewportId) && typeof m.label === 'string'
        ? {targetViewportId:m.targetViewportId, label:m.label.slice(0,160)} : {};
      marks.push({...base, w:m.w, h:m.h, ...target});
    }
    if (m.kind === 'polygon' && bounded(m.w) && m.w > 0 && bounded(m.h) && m.h > 0 &&
        Array.isArray(m.points) && m.points.length >= 3 && m.points.length <= 512 &&
        m.points.every(p => Array.isArray(p) && p.length === 2 &&
          bounded(p[0]) && p[0] <= m.w && bounded(p[1]) && p[1] <= m.h)) {
      marks.push({...base, w:m.w, h:m.h, points:m.points.map(p => [p[0], p[1]])});
    }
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
    const fill = fillColor(color);
    if (mark.kind === 'rect') {
      output.push(`<rect x="${x}" y="${y}" width="${mark.w}" height="${mark.h}" fill="${fill}"/>`);
      if (mark.targetViewportId) links.push({x:view.x*72+x,y:view.y*72+y,w:mark.w,h:mark.h,
        targetId:mark.targetViewportId,label:mark.label});
      continue;
    }
    if (mark.kind === 'polygon') {
      const points = mark.points.map(([px, py]) => (x + px) + ',' + (y + py)).join(' ');
      output.push(`<polygon points="${points}" fill="${fill}"/>`);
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
