import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePanel, panelChoices, panelChoicesHtml } from '../js/panel-choices.js';

function fixture() {
  return ['beads', 'laps', 'rail'].flatMap((id, i) => [
    {id, propertyId:'house', panelOptionGroup: i < 2 ? 'lower walls' : undefined, selected:i !== 1},
    ...['entry','hall'].map(roomId => ({id:id + roomId, propertyId:'house', parentId:id, roomId, selected:i !== 1})),
  ]);
}

test('the selected room can change panel, then the whole selected scope can follow', () => {
  const p = fixture(), checked = () => p.filter(r => r.selected).map(r => r.id);
  assert.equal(choosePanel(p, 'beadsentry', 'laps', true).id, 'lapsentry');
  assert.deepEqual(checked(), ['beads','beadshall','laps','lapsentry','rail','railentry','railhall']);
  assert.equal(choosePanel(p, 'lapsentry', 'laps', false).id, 'lapsentry');
  assert.deepEqual(checked(), ['laps','lapsentry','lapshall','rail','railentry','railhall']);
});

test('missing corresponding room fails without partial edits and inactive rooms stay parked', () => {
  const p = fixture().filter(r => r.id !== 'lapshall'), original = structuredClone(p);
  assert.equal(choosePanel(p,'beadsentry','laps',false),null);
  assert.deepEqual(p,original);
  p.find(r => r.id === 'beadshall').selected = false;
  choosePanel(p, 'beadsentry','laps',false);
  assert.equal(p.find(r => r.id === 'beadshall').selected,false);
  assert.equal(panelChoices(p,'railentry'),null);
});

test('picker lists the real purchase unit and shows missing prices explicitly', () => {
  const p = fixture();
  p[0].panelProductIds = ['sheet'];
  p[3].panelProductIds = ['board'];
  const html = panelChoicesHtml(panelChoices(p,'beadsentry'), [
    {id:'sheet',model:'Sheet A',unit:'sheet'}, {id:'board',model:'<stock>',price:11.28,unit:'board'}]);
  assert.match(html,/Price pending/); assert.match(html,/&lt;stock&gt; · \$11.28 \/ board/);
});

test('a room change uses the documented tier on actual packages and preserves manual prices', async () => {
  const {allocateSupply} = await import('../js/supply-order.js');
  const row = {id:'board',need:3,counted:3,price:20,priceSourceUrl:'https://example.test/board',priceTiers:[
    {minQty:1,maxQty:9,price:30},{minQty:10,price:20}]};
  assert.equal(allocateSupply(row,new Map()).ext,90);
  assert.equal(allocateSupply({...row,need:12,counted:12},new Map()).ext,240);
  assert.equal(allocateSupply({...row,price:25,priceSet:true},new Map()).ext,75);
});
