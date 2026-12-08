// A dated reading copy is attached to a pair of issued PDFs. The estimate rows
// beside it always belong to the current selection.
import { escapeHtml as esc, fmtDate } from './store.js';
import { sameJson } from './workspace-merge.js';
import { safeUrl } from './material-identity.js';

const dateOf = s => fmtDate(s.date);
const titleOf = p => p.sheet + ' · ' + p.title;
const btn = (key, label) => '<button type="button" class="pr-link" data-review-key="'+esc(key)+'">'+esc(label)+'</button>';
const sheetKey = (side, page) => 'sheet/'+side+'/'+page;
const editions = r => r.currentEdition ? [...r.sources, r.currentEdition] : r.sources;
const original = (property, source, page = 1) => '#/documents?file='+encodeURIComponent(source.documentId)+
  '&amp;page='+page+'&amp;property='+encodeURIComponent(property.id);
const searchable = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ');

export function issuedReview(property) {
  const available = (property?.proposalReviews || []).filter(r => r && Array.isArray(r.sources) && r.sources.length === 2 &&
    r.sources.every(s => s?.documentId && s.pdfHash && s.pages?.length && property.photos?.some(f => f.id === s.documentId && f.mime === 'application/pdf')) &&
    Array.isArray(r.topics));
  const records = [...(property?.proposalSentHistory || []), property?.proposalBaseline,
    ...(property?.docSets || []).flatMap(set => set.revisions || [])].filter(Boolean);
  const review = available.filter(r => r.sources.every(s => records.some(x => x.documentId === s.documentId && x.pdfHash === s.pdfHash)))
    .sort((a,b) => String(b.sources[1].date).localeCompare(String(a.sources[1].date)))[0] || null;
  if (!review?.currentEdition) return review;
  const edition = review.currentEdition;
  const saved = records.find(x => x.documentId === edition.documentId && x.pdfHash === edition.pdfHash);
  if (saved && edition.pages?.length && Array.isArray(edition.clauses) && property.photos.some(f =>
      f.id === edition.documentId && f.mime === 'application/pdf')) return review;
  return { ...review, currentEdition: null };
}

function sheetLinks(review, side, refs) {
  const pages = editions(review)[side].pages;
  return '<div class="pr-refs">'+refs.filter(n => pages[n-1]).map(n => btn(sheetKey(side,n),pages[n-1].sheet+' · p. '+n)).join(' ')+'</div>';
}

function topicSources(review, topic) {
  const current = review.currentEdition;
  const refs = current?.topicPages?.[topic.id];
  const currentPages = Array.isArray(refs) ? refs.filter(n => Number.isInteger(n) && current.pages[n-1]) : [];
  return [
    {source:review.sources[0],side:0,refs:topic.refs[0],text:topic.before},
    currentPages.length ? {source:current,side:2,refs:currentPages,text:topic.after} :
      {source:review.sources[1],side:1,refs:topic.refs[1],text:topic.after}
  ];
}

export function writtenComparison(review, property, content, print = false) {
  if (!review) return '';
  const before = review.sources[0], after = review.currentEdition || review.sources[1];
  const revision = (property.docSets || []).flatMap(s => s.revisions || []).find(r => r.documentId === after.documentId);
  const changed = !content.snapshot || content.baseline?.pdfHash !== before.pdfHash || !revision?.proposalSnapshot ||
    ['amounts','projects','rooms','tasks','products','schedule'].some(k => !sameJson(content.snapshot[k],revision.proposalSnapshot[k]));
  const line = (s,i) => print ? esc(s.label) : btn('source/'+i, dateOf(s)+' · '+s.label);
  let html = '<section class="pc-written"><h2>Issued scope comparison</h2><p class="pc-source">'+line(before,0)+' &nbsp; '+line(after,review.currentEdition ? 2 : 1)+'</p>';
  if (review.currentEdition) {
    if (!print) html += '<p><a class="pr-original" href="'+original(property,after)+'">Open saved PDF</a></p>';
    html += '<details><summary>Earlier drawing issue</summary><p>'+line(review.sources[1],1)+'</p></details>';
  }
  const reader = safeUrl(review.readerUrl);
  if (reader && !print) html += '<p><a class="pr-original" href="'+esc(reader)+'" target="_blank" rel="noopener noreferrer">Open comparison in Reader</a></p>';
  if (changed) html += '<p class="pc-note">This comparison records the two dated issues. The working selection has changed since they were prepared.</p>';
  for (const title of new Set(review.topics.map(t => t.group))) {
    html += '<h3>'+esc(title)+'</h3>';
    for (const t of review.topics.filter(t => t.group === title)) {
      if (print) html += '<section><h4>'+esc(t.title)+'</h4><table><thead><tr><th>'+esc(dateOf(before))+'</th><th>'+esc(dateOf(after))+'</th></tr></thead><tbody><tr><td>'+
        esc(t.before)+'</td><td>'+esc(t.after)+'</td></tr></tbody></table><p>'+esc(t.why)+'</p><p class="pc-note">'+topicSources(review,t).map(({source,refs}) =>
          esc(source.label+' · '+refs.map(n=>source.pages[n-1]?.sheet).filter(Boolean).join(', '))).join(' / ')+'</p></section>';
      else html += '<div class="pc-review-topic">'+btn('topic/'+t.id,t.title)+'<p>'+esc(t.why)+'</p></div>';
    }
  }
  if (print) for (const source of [before,after]) {
    html += '<h3>'+esc(dateOf(source)+' · '+source.label)+'</h3>'+source.clauses.map(c =>
      '<h4>'+esc(c.heading)+'</h4><p>'+esc(c.text)+'</p><small>'+esc(source.pages[c.page-1].sheet)+' · p. '+c.page+'</small>').join('');
  }
  return html+'</section>';
}

function entriesFor(review, content) {
  const entries = new Map();
  const add = (key, group, title, extra, fields) => entries.set(key,{key,group,title,search:searchable([title,group,extra].join(' ')),...fields});
  if (review) {
    editions(review).forEach((s,i) => add('source/'+i,'Full proposal scope',dateOf(s)+' · '+s.label,
      s.clauses.map(c => c.text).join(' '),{kind:'source',side:i}));
    for (const topic of review.topics) add('topic/'+topic.id,topic.group,topic.title,
      [topic.before,topic.after,topic.why].join(' '),{kind:'topic',topic});
  }
  content.sections.forEach((section,si) => section.rows.forEach((row,ri) =>
    add('row/'+si+'/'+ri,section.title,row[0],row.slice(1).join(' '),{kind:'row',section,row})));
  if (review) editions(review).forEach((source,side) => source.pages.forEach((page,i) =>
    add(sheetKey(side,i+1),dateOf(source)+' · '+source.label+' · complete text',titleOf(page),[page.text,page.imprint,...(page.insets || []).map(v=>v.title+' '+v.text),'page '+(i+1)].join(' '),
      {kind:'sheet',side,page,n:i+1})));
  return entries;
}

function detail(entry, review, property, content) {
  if (entry.kind === 'row') {
    const {section,row} = entry;
    return '<p class="pr-meta">'+esc(section.title)+' · Working comparison</p><h3>'+esc(entry.title)+'</h3><dl>'+
      row.slice(1).map((v,i) => '<dt>'+esc(section.headers[i+1])+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+
      (section.note ? '<p>'+esc(section.note)+'</p>' : '')+
      (section.title === 'Price comparison' ? content.notes.map(n=>'<p>'+esc(n)+'</p>').join('') : '');
  }
  if (entry.kind === 'topic') {
    const t = entry.topic;
    const pair = topicSources(review,t);
    let html = '<p class="pr-meta">'+esc(t.group)+'</p><h3>'+esc(t.title)+'</h3>'+pair.map(({source,side,refs,text}) =>
      '<details open class="pr-block"><summary>'+esc(dateOf(source)+' · '+source.label)+'</summary><p>'+esc(text)+'</p>'+
      sheetLinks(review,side,refs)+'</details>').join('')+'<h4>What changed and why</h4><p>'+esc(t.why)+'</p>';
    if (pair[1].side === 2 && t.refs[1].length) html += '<details class="pr-block"><summary>Earlier drawing issue · '+esc(review.sources[1].label)+'</summary>'+
      sheetLinks(review,1,t.refs[1])+'</details>';
    return html;
  }
  const s = editions(review)[entry.side];
  if (entry.kind === 'source') return '<p class="pr-meta">'+esc(dateOf(s))+'</p><h3>'+esc(s.label)+'</h3>'+
    s.clauses.map(c => '<details open class="pr-block"><summary>'+esc(c.heading)+'</summary><blockquote>'+esc(c.text)+'</blockquote>'+
      sheetLinks(review,entry.side,[c.page])+'</details>').join('')+
    '<details open class="pr-block"><summary>All '+s.pages.length+' sheets</summary><div class="pr-pages">'+
    s.pages.map((p,i)=>btn(sheetKey(entry.side,i+1),(i+1)+'. '+titleOf(p))).join('')+'</div></details>';
  const {page,n,side} = entry;
  return '<p class="pr-meta">'+esc(dateOf(s))+' · Page '+n+' of '+s.pages.length+'</p><h3>'+esc(titleOf(page))+'</h3>'+
    '<div class="pr-pager">'+(n>1 ? btn(sheetKey(side,n-1),'Previous sheet') : '')+(n<s.pages.length ? btn(sheetKey(side,n+1),'Next sheet') : '')+'</div>'+
    '<a class="pr-original" href="'+original(property,s,n)+'">Open original PDF at page '+n+'</a>'+
    '<details class="pr-block" data-review-figure><summary>View original sheet</summary><div data-review-image></div></details>'+
    '<details open class="pr-block"><summary>Sheet text</summary><div class="pr-verbatim">'+esc(page.text)+'</div></details>'+
    (page.insets || []).map(v=>'<details open class="pr-block"><summary>'+esc(v.title)+'</summary><div class="pr-verbatim">'+esc(v.text)+'</div></details>').join('')+
    '<details class="pr-block"><summary>Sheet title block</summary><div class="pr-verbatim">'+esc(page.imprint)+'</div></details>';
}

export function mountReviewPanel(layout, property, content, review, state) {
  const side = layout.querySelector('[data-review-side]'), host = side.querySelector('[data-review-host]');
  const rows = entriesFor(review,content);
  const prefix = property.id+'|'+(review?.id || '')+'|'+(content.baseline?.pdfHash || '');
  if (state.prefix !== prefix) Object.assign(state,{prefix,trail:[],query:'',open:new Set(),indexTouched:false,mobile:false});
  layout.toggleAttribute('data-review-open',state.mobile);
  state.trail = state.trail.filter(v=>rows.get(v.key)?.title === v.title);
  function results() {
    const words = searchable(state.query).trim().split(/\s+/).filter(Boolean);
    const groups = new Map();
    for (const entry of rows.values()) if (words.every(w=>entry.search.includes(w))) {
      if (!groups.has(entry.group)) groups.set(entry.group,[]);
      groups.get(entry.group).push(entry);
    }
    const box=host.querySelector('[data-review-results]');
    box.innerHTML = [...groups].map(([group,items],i) => '<details class="pr-index" data-group="'+esc(group)+'"'+
      (words.length || state.open.has(group) || (!state.open.size && !state.indexTouched && i===0) ? ' open' : '')+'><summary>'+esc(group)+
      ' <small>'+items.length+'</small></summary><div>'+items.map(e=>btn(e.key,e.title)).join('')+'</div></details>').join('') ||
      '<p role="status">No matches. Try a room, product or sheet number.</p>';
    box.querySelectorAll('details').forEach(d => d.querySelector('summary').onclick=()=> {
      if (words.length) return;
      state.indexTouched=true;
      state.open=new Set([...box.querySelectorAll('details[open]')].map(el=>el.dataset.group));
      if (d.open) state.open.delete(d.dataset.group); else state.open.add(d.dataset.group);
    });
  }
  function paint() {
    const entry = rows.get(state.trail.at(-1)?.key);
    layout.querySelectorAll('.pc-document [data-review-key]').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.reviewKey===entry?.key)));
    if (!entry) {
      host.innerHTML='<h3>Explore comparison</h3><label class="jd-f">Search topics, figures and sheet text<input type="search" data-review-search></label><div data-review-results></div>';
      const input=host.querySelector('input');
      input.value=state.query;
      input.oninput=()=>{state.query=input.value; results();};
      results();return;
    }
    host.innerHTML='<div class="pr-pager"><button type="button" class="btn small" data-review-back>Back</button>'+
      (state.trail.length>1 ? '<button type="button" class="btn small" data-review-index>All topics</button>' : '')+
      '</div><div class="pr-detail">'+detail(entry,review,property,content)+'</div>';
    const figure=host.querySelector('[data-review-figure]');
    if (figure) figure.ontoggle=async ()=>{
      const image=figure.querySelector('[data-review-image]');
      if (!figure.open || image.childNodes.length) return;
      image.textContent='Loading sheet…';
      try {
        const {renderPdfPage}=await import('./documents.js');
        const r=await renderPdfPage(editions(review)[entry.side].documentId,entry.n,1400);
        r.canvas.setAttribute('aria-label',entry.title);
        if (image.isConnected) image.replaceChildren(r.canvas);
      } catch { if (image.isConnected) image.textContent='The preview could not load. Open the original PDF above.'; }
    };
  }
  function open(key,fromPaper) {
    const entry=rows.get(key);
    if (!entry) return;
    if (fromPaper) state.trail=[];
    if (state.trail.at(-1)?.key!==key) state.trail.push({key,title:entry.title});
    if (fromPaper && matchMedia('(max-width:760px)').matches) {
      state.mobile=true; layout.setAttribute('data-review-open','');
    }
    paint();side.scrollTop=0;
    host.querySelector('[data-review-back]')?.focus({preventScroll:true});
  }
  layout.onclick=event=>{
    if (event.target.closest('[data-review-show],[data-review-hide]')) {
      state.mobile=!!event.target.closest('[data-review-show]');
      layout.toggleAttribute('data-review-open',state.mobile);
      (state.mobile ? side.querySelector('[data-review-hide]') : layout.querySelector('[data-review-show]')).focus();
      return;
    }
    const target=event.target.closest('[data-review-key],[data-review-back],[data-review-index],tr[data-review-row]');
    if (!target) return;
    if ('reviewBack' in target.dataset || 'reviewIndex' in target.dataset) {
      if ('reviewIndex' in target.dataset) state.trail=[]; else state.trail.pop();
      paint();side.scrollTop=0;
      (host.querySelector('[data-review-back]') || host.querySelector('input'))?.focus({preventScroll:true});return;
    }
    open(target.dataset.reviewKey || target.dataset.reviewRow,!side.contains(target));
  };
  paint();
}
