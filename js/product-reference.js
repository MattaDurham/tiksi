import { ws, escapeHtml as esc } from './store.js';
import { trimCutaway } from './trim-previews.js';
import { catalogItem } from './trim-catalog.js';
import { safeUrl } from './material-identity.js';
import { icon } from './icons.js';

export function productPhoto(record) {
  const src = record?.imageUrl || '';
  if (!safeUrl(src) && !/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(src) && !src.startsWith('blob:')) return '';
  return `<img class="product-reference-photo" src="${esc(src)}" alt="${esc(record.name || 'Product photograph')}" loading="lazy">`;
}

export function productReference(record, status, glyph = icon('products')) {
  if (!record) return `<p class="empty">${glyph} As drawn · product unidentified</p>`;
  const url = safeUrl(record.purchaseUrl || record.url);
  const profile = (record.trimStock && catalogItem(record.trimStock.split('@')[0])) || record.stockProfile;
  return `<div class="product-reference"><b>${glyph} ${esc([record.brand, record.model].filter(Boolean).join(' ') || record.name)}</b>
    ${profile?.W > 0 && profile?.T > 0 ? trimCutaway(profile) : ''}
    <span>${esc(status || record.confidence || 'Product reference')}</span>
    ${record.supplierImageUrl ? productPhoto({ ...record, imageUrl: record.supplierImageUrl }) : ''}
    ${record.supplierImageUrl && record.imageUrl ? '<small>Site reference</small>' : ''}${productPhoto(record)}
    ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${record.purchaseUrl || record.trimStock ? 'View at supplier' : 'View product source'} ↗</a>` : ''}
    <a href="#/products?select=${encodeURIComponent(record.id)}">Product details</a></div>`;
}

export function elementReference(element, material) {
  const link = element?.product || material?.product;
  const match = element?.proposedProduct || material?.proposedProduct;
  const find = id => (ws.data?.products || []).find(p => p.id === id);
  const actual = find(link?.productId || element?.productId);
  const proposed = find(match?.productId);
  return (actual ? productReference(actual, link?.identityStatus || actual.confidence) : '') +
    (proposed && proposed !== actual ? productReference(proposed, 'Proposed match') : '') +
    (!actual && !proposed ? productReference(null) : '');
}
