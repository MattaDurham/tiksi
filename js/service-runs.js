// Optional property.serviceRuns. Survey paths are in MODEL world coordinates (metres, Y up).
// A trace lists segment ids, in order, including its own id. Never infer connections from
// proximity. A fixture can have several services, and a shared segment can feed many runs.
export function indexServiceRuns(property) {
  const rows = property?.serviceRuns;
  if (!Array.isArray(rows) || !rows.length) return null;
  const byId = new Map(), byKey = new Map(), runs = [];
  const names = new Set(), photos = new Set((property.photos || []).map(p => p.id));
  const validId = id => typeof id === 'string' && /^[\w.:-]{1,80}$/.test(id);
  const text = v => typeof v === 'string' ? v.trim().slice(0, 160) : '';
  const point = v => Array.isArray(v) && v.length === 3 && v.every(n => Number.isFinite(n) && Math.abs(n) < 1e6);
  for (const r of rows) {
    if (!validId(r?.id)) continue;
    if (names.has(r.id)) { byId.delete(r.id); continue; }
    names.add(r.id);
    if (!Array.isArray(r.path) || r.path.length < 2 || !r.path.every(point)) continue;
    byId.set(r.id, { id: r.id, path: r.path, observed: r.state === 'observed',
      photos: Array.isArray(r.photoIds) ? r.photoIds.filter(id => photos.has(id)) : [] });
  }
  for (const r of rows) {
    if (!byId.has(r?.id) || !Array.isArray(r.trace) || !r.trace.includes(r.id)) continue;
    const segments = [...new Set(r.trace)].map(id => byId.get(id));
    // Some runs use only part of a shared header. Limits are inclusive vertex indices.
    for (const [id, span] of Object.entries(r.spans || {})) {
      const i = segments.findIndex(s => s?.id === id);
      if (i < 0 || !Array.isArray(span) || span.length !== 2 || !span.every(Number.isInteger)
          || span[0] < 0 || span[0] >= span[1] || span[1] >= segments[i].path.length) {
        segments.push(null); break;
      }
      segments[i] = { ...segments[i], path: segments[i].path.slice(span[0], span[1] + 1) };
    }
    if (segments.some(s => !s)) continue; // An incomplete chain must never look complete.
    const keys = Array.isArray(r.keys) ? r.keys.filter(k => typeof k === 'string' && /^(fixture:|node:).+/.test(k)) : [];
    const run = { id: r.id, title: text(r.title) || r.id, system: text(r.system) || 'Service',
      focus: Array.isArray(r.focus) ? r.focus.filter(k => typeof k === 'string' && /^(fixture:|node:).+/.test(k)).slice(0, 12) : [],
      labels: (Array.isArray(r.labels) ? r.labels : []).filter(l => point(l?.at) && text(l.name)).slice(0, 4)
        .map(l => ({ at: l.at, name: text(l.name).slice(0, 28) })),
      segments, photos: [...new Set([byId.get(r.id), ...segments].flatMap(s => s.photos))] };
    runs.push(run);
    for (const key of new Set(keys)) {
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(run);
    }
  }
  return runs.length ? { runs, byKey } : null;
}
