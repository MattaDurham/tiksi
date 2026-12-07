// The same checked job, rooms and work schedule feed each project document and drawing.
import { selectedJobGroups, jobAmounts } from './job.js';
import { programSchedule, workday, wholeDays } from './program.js';

export function selectedDocumentJobs(projects, start) {
  const groups = selectedJobGroups(projects);
  if (!groups.length) return null;
  const { plans } = programSchedule(projects, start);
  const offset = plans.length ? Math.min(...plans.map(x => x.offset)) : 0;
  const begin = Math.floor(offset);
  const rows = [], sched = {};
  for (const plan of plans) {
    for (const row of plan.items) {
      const id = plan.p.id + '|' + row.id, times = plan.sched[row.id];
      rows.push({ ...row, id, name: (groups.length > 1 ? plan.p.name + ' · ' : '') + row.name });
      sched[id] = { es: plan.offset - begin + times.es, ef: plan.offset - begin + times.ef };
    }
  }
  const schedule = { rows, sched, days: wholeDays(Math.max(begin,...plans.map(p => p.finish)) - begin) };
  const root = groups.length === 1 ? groups[0].root : {
    name: 'Selected projects',
    proposal: { included: 'The work listed above.', excluded: 'Work outside the scope listed above.' },
  };
  return { groups, root, settings: groups[0].settings, origin: workday(start, begin), schedule,
    ...jobAmounts(groups) };
}

export function selectedDocumentRooms(selected) {
  const rooms = new Map();
  for (const [i, job] of selected.groups.entries()) {
    for (const r of [...job.rooms, { ...job.other, name: 'Project-wide work', general: true }]) {
      if (!r.items.length && !r.trim?.length && !r.price?.likely && !r.project?.scopeTakeoff) continue;
      const key = r.general ? 'general' : r.project.roomId ? 'room:' + r.project.roomId : 'name:' + r.name.trim().toLowerCase();
      if (!rooms.has(key)) rooms.set(key, { key, name: r.name, parts: selected.groups.map(() => []) });
      rooms.get(key).parts[i].push(r);
    }
  }
  return [...rooms.values()].sort((a,b) => Number(a.key === 'general') - Number(b.key === 'general'));
}
