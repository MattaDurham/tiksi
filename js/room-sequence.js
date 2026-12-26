// A single installer can stage the next room while an earlier finish dries. Work is measured in elapsed
// weekday shifts. Drying is measured in actual clock hours, including weekends.
const DAY = 86400000, HOUR = 3600000, EPS = 1e-7;
const phases = ['Protect and set up', 'Fit casing and aprons', 'Cut and install new trim',
  'Fill and caulk new work', 'Spot-prime filled areas and cut ends', 'Apply first finish coat',
  'Apply second finish coat', 'Clear tools and offcuts', 'Lift protection and inspect'];

function calendar(start, hours) {
  const first = Date.parse(start + 'T08:00:00Z');
  const mornings = [];
  let date = first;
  function morning(day) {
    while (mornings.length <= day) {
      if (![0, 6].includes(new Date(date).getUTCDay())) mornings.push(date);
      date += DAY;
    }
    return mornings[day];
  }
  const clock = (at, end) => {
    const day = Math.max(0, Math.floor(at + (end ? -EPS : EPS)));
    return morning(day) + (at - day) * hours * HOUR;
  };
  function after(at, delay) {
    if (!delay) return at;
    const ready = clock(at, true) + delay * HOUR;
    let day = Math.floor(at);
    while (morning(day) + hours * HOUR < ready - 1) day++;
    return day + Math.max(0, ready - morning(day)) / (hours * HOUR);
  }
  return { after, clock };
}

function roomTasks(plans) {
  const rooms = new Map();
  for (const plan of plans) for (const row of plan.items) {
    const key = row.project.roomId || row.project.id;
    if (!rooms.has(key)) rooms.set(key, { key, name: row.room?.name || row.project.name, parts: phases.map(() => []) });
    const parts = rooms.get(key).parts;
    const put = (i, hours) => {
      if (!(hours > 0)) return;
      const step = { plan, row, hours };
      const order = row.item?.installOrder ?? plan.p.job?.installOrder;
      if (i === 2 && Number.isFinite(order)) {
        step.installOrder = order;
        step.installName = row.item?.installName || plan.p.job?.installName ||
          (row.kind === 'trim' ? phases[i] : row.name);
      }
      parts[i].push(step);
    };
    const add = (i, hours) => {
      if (i === 4) { put(4, hours * .1); put(5, hours * .9); }
      else if (i === 5) put(6, hours);
      else if (i === 6) { put(7, hours * .7); put(8, hours * .3); }
      else put(i, hours);
    };
    if (row.kind === 'trim') {
      for (const t of row.room.trim.flatMap(r => r.labor)) {
        if (t.task === 'paint') { add(4, t.hours / 2); add(5, t.hours / 2); }
        else add(({ setup: 0, cleanup: 6, fill: 3, caulk: 3 })[t.task] ?? 2, t.hours);
      }
    } else if (Array.isArray(row.item?.phaseShares)) {
      row.item.phaseShares.forEach((share, i) => { if (i < phases.length) add(i, row.hours * share); });
    } else add(2, row.hours ?? row.durationDays * 8);
  }
  return [...rooms.values()].map(r => {
    // Cross-project fit order belongs to the room. Setup, coating and drying keep their phase gates.
    r.parts[2].sort((a, b) => (a.installOrder ?? Infinity) - (b.installOrder ?? Infinity));
    return { ...r, steps: r.parts.flatMap((pieces, phase) => pieces.map(p => ({ ...p, phase }))) };
  });
}

function run(order, cal, hours, waits, stageBoth, batchLast) {
  const rooms = order.map((room, i) => {
    const bench = i >= order.length - batchLast;
    const steps = bench ? [...room.steps.filter(s => s.phase === 5), ...room.steps.filter(s => s.phase !== 5)] : room.steps;
    return { room: { ...room, steps }, index: 0, ready: 0, opened: false, bench };
  });
  let now = 0, exposure = 0;
  const segments = [];
  while (rooms.some(r => r.index < r.room.steps.length)) {
    const live = rooms.filter(r => r.index < r.room.steps.length);
    const open = live.filter(r => r.opened);
    // When the only ready work is in the next room, a finished room may keep
    // its protection while its coating dries.
    const drying = open.some(r => r.room.steps[r.index].phase >= 6);
    const activeBatch = live[0].room.batch;
    const eligible = activeBatch == null ? live : live.filter(r => r.room.batch === activeBatch);
    const allowed = open.length >= (drying ? 3 : 2) ? open : eligible;
    const available = allowed.filter(r => r.ready <= now + EPS);
    const firstCoat = stageBoth && drying && available.find(r =>
      r.room.steps[r.index].phase <= 5 && (r.opened || stageBoth === 2));
    const nextRoom = live.find(r => !r.opened);
    const bench = available.find(r => r.bench && r.room.steps[r.index].phase === 5 &&
      (r.opened || r === nextRoom && open.length));
    const r = bench || firstCoat || available.find(r => r.opened) || available[0];
    if (!r) { now = Math.min(...allowed.map(r => r.ready)); continue; }
    const step = r.room.steps[r.index++];
    r.opened = true;
    const es = now;
    now += step.hours / hours;
    if (r.start == null && !(r.bench && step.phase === 5)) r.start = es;
    const gates = [...(r.gates || [])];
    if (segments.length) gates.push([segments.length - 1, 0]);
    const index = segments.length;
    segments.push({ ...step, gates, bench: r.bench && step.phase === 5, roomName: r.room.name, es, ef: now });
    const next = r.room.steps[r.index];
    if (step.phase === 6) r.lastFinish = index;
    if (step.phase === 5) r.lastFirst = index;
    let delay = next && step.phase !== next.phase ? waits[step.phase] || 0 : 0;
    if (r.bench && step.phase === 5 && next?.phase !== 5) delay = waits.touchDry;
    r.gates = [[index, delay]];
    if (next?.phase === 8 && r.lastFinish != null) r.gates.push([r.lastFinish, waits.touchDry]);
    if (next?.phase === 6 && r.lastFirst != null) r.gates.push([r.lastFirst, waits[5]]);
    r.ready = Math.max(...r.gates.map(([from, lag]) => cal.after(segments[from].ef, lag)));
    if (!next) exposure += (cal.clock(now, true) - cal.clock(r.start ?? es, false)) / HOUR;
  }
  return { end: now, exposure, segments };
}

// Backward pass on the chosen crew order, including each elapsed drying interval.
function markCritical(segments, cal) {
  const latest = segments.map(() => segments.at(-1).ef);
  for (let i = segments.length - 1; i >= 0; i--) {
    const s = segments[i];
    const start = latest[i] - (s.ef - s.es);
    s.slack = Math.max(0, start - s.es);
    for (const [j, lag] of s.gates) {
      let lo = segments[j].ef, hi = Math.min(start, latest[j]);
      if (lag) {
        for (let k = 0; k < 32; k++) {
          const mid = (lo + hi) / 2;
          if (cal.after(mid, lag) <= start + EPS) lo = mid; else hi = mid;
        }
      }
      latest[j] = Math.min(latest[j], lag ? lo : start);
    }
  }
}

// Compare room orders for a small job. Keep the listed order for larger programs.
export function roomSequence(plans, start, options) {
  const hours = options.hoursPerDay;
  if (!(hours > 0 && hours <= 16) || !Number.isFinite(Date.parse(start + 'T08:00:00Z'))) return null;
  if (['fillDryHours','primerDryHours','recoatHours','touchDryHours'].some(k => !Number.isFinite(options[k]) || options[k] < 0)) return null;
  const indexed = new Map();
  const roomBatches = Array.isArray(options.roomBatches) ? options.roomBatches.filter(Array.isArray) : [];
  roomBatches.forEach((batch, i) => batch.forEach(id => {
    if (typeof id === 'string' && !indexed.has(id)) indexed.set(id, i);
  }));
  const batchOf = room => indexed.size ? indexed.get(room.key) ?? roomBatches.length : null;
  const rooms = roomTasks(plans).filter(r => r.steps.length).map(r => ({ ...r, batch:batchOf(r) }))
    .sort((a, b) => (a.batch ?? 0) - (b.batch ?? 0));
  if (!rooms.length) return null;
  const cal = calendar(start, hours);
  const waits = { 3: options.fillDryHours, 4: options.primerDryHours, 5: options.recoatHours, touchDry: options.touchDryHours };
  let candidates = [];
  function tryOrder(order, remaining) {
    if (remaining.length && rooms.length <= 6) {
      for (const room of remaining) {
        if (room.batch !== remaining[0].batch) break;
        tryOrder([...order, room], remaining.filter(r => r !== room));
      }
      return;
    }
    for (const stageBoth of [0, 1, 2]) for (const batchLast of [0, 1, 2]) {
      const result = run([...order, ...remaining], cal, hours, waits, stageBoth, options.benchCoat ? batchLast : 0);
      if (candidates.some(x => x.end <= result.end + EPS && x.exposure <= result.exposure + EPS)) continue;
      candidates = candidates.filter(x => x.end < result.end - EPS || x.exposure < result.exposure - EPS);
      candidates.push(result);
    }
  }
  tryOrder([], rooms);
  const grouped = plans.map(p => ({ ...p, offset: 0, finish: 0, end: 0, items: [], sched: {} }));
  const timeline = [];
  // Within half an hour of the fastest finish on the same weekday, prefer
  // fewer clock hours with rooms protected, including overnight and weekend time.
  const fastest = Math.min(...candidates.map(x => x.end));
  const cutoff = Math.min(Math.ceil(fastest - EPS), fastest + .5 / hours);
  const best = candidates.filter(x => x.end <= cutoff + EPS).sort((a,b) => a.exposure - b.exposure || a.end - b.end)[0];
  markCritical(best.segments, cal);
  const batches = [];
  for (const seg of best.segments) {
    const prev = batches.at(-1);
    if (prev && (prev.row === seg.row || (prev.installOrder == null && seg.installOrder == null)) && prev.phase === seg.phase && Math.abs(prev.slack - seg.slack) < EPS && prev.row.project.id === seg.row.project.id && Math.abs(prev.ef - seg.es) < EPS) {
      prev.ef = seg.ef; prev.hours += seg.hours;
    } else batches.push({ ...seg });
  }
  for (const [i, seg] of batches.entries()) {
    const plan = grouped[plans.indexOf(seg.plan)], id = 'phase-' + i;
    const row = { ...seg.row, id, kind: 'phase', name: seg.bench ? 'First coat on primed stock at the workbench' : seg.installName || phases[seg.phase], hours: seg.hours,
      durationDays: seg.ef - seg.es, deps: [], phase: seg.phase, roomName: seg.roomName };
    plan.items.push(row);
    plan.sched[id] = { es: seg.es, ef: seg.ef, slack: seg.slack, critical: seg.slack < 1e-5 };
    plan.finish = plan.end = seg.ef;
    timeline.push({ row, es: seg.es, ef: seg.ef, name: seg.roomName, job: plan.p.name, ...plan.sched[id] });
  }
  return { plans: grouped, timeline, hoursPerDay: hours, end: best.end };
}
