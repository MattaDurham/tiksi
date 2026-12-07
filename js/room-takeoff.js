// Recorded room cuts are a quantity schedule. Money continues to come from the job's
// pricing engine and purchase orders, so displaying a cut never charges for it again.
function measuredRows(values) {
  return (Array.isArray(values) ? values : []).filter(x => Number.isFinite(x?.quantity) && x.quantity >= 0);
}

export function roomTakeoff(room, trim) {
  const measured = room.project?.scopeTakeoff;
  const lines = measuredRows(measured?.lines);
  const stock = [...measuredRows(measured?.stock)];
  const useNative = measured?.includesNativeTrim !== true;
  const hasNative = useNative && !!room.trim?.length;
  if (hasNative) {
    const names = new Set(room.trim.map(x => x.name));
    for (const allocation of Object.values(trim?.alloc || {})) {
      if (!names.has(allocation.room)) continue;
      stock.push({ name: trim.catalog?.[allocation.pid]?.short || allocation.pid,
        kind: allocation.how === 'kit' ? 'kit' : 'board', quantity: allocation.qty,
        lengthIn: allocation.lenIn, nativeProduct: allocation.pid });
    }
  }
  return {
    recorded: !!measured || hasNative, lines, stock, hasNative,
    trimLf: (hasNative ? room.trimLf : 0) + lines.reduce((n, x) =>
      n + (x.kind === 'trim' ? x.quantity * (x.installedLengthIn ?? x.lengthIn ?? 0) / 12 : 0), 0),
    areaSf: Number.isFinite(measured?.areaSf) ? measured.areaSf : null,
    pieces: (hasNative ? room.pieces : 0) + lines.reduce((n, x) => n + x.quantity, 0),
  };
}

const qty = n => n.toLocaleString('en-US', {maximumFractionDigits: 3});
export function stockLabel(stock) {
  const byKind = new Map();
  for (const row of stock) {
    const unit = row.kind || 'unit';
    byKind.set(unit, (byKind.get(unit) || 0) + row.quantity);
  }
  return [...byKind].map(([unit, n]) => qty(n) + ' ' + unit + (Math.abs(n - 1) < 1e-9 ? '' : 's')).join(' + ');
}

// Span on the same working-day axis as the total. Overlapping work is counted once.
export function roomSchedule(schedule, key) {
  const rows = schedule.rows.filter(row => (row.room?.key || 'other') === key && schedule.sched[row.id]);
  if (!rows.length) return { rows, days: 0 };
  const slots = rows.map(row => schedule.sched[row.id]);
  return { rows, days: Math.max(...slots.map(x => x.ef)) - Math.min(...slots.map(x => x.es)) };
}
