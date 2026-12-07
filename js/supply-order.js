// Consume the open package before buying another of the same SKU and package size.
// A manual buy count is an instruction to purchase that many whole packages.
export function allocateSupply(row, stock) {
  const key = row.supplyKey || (row.added ? [row.product.trim().toLowerCase(), row.package || '', row.per_package || 1].join('|') : row.id);
  const need = Math.max(0, row.need / (row.per_package || 1));
  const available = stock.get(key) || 0;
  const used = Math.min(available, need);
  const minimum = row.counted > Math.ceil(need - 1e-9) ? row.counted : need;
  const packages = row.packagesSet ? Math.ceil(row.packages) : Math.max(0, Math.ceil(minimum - available - 1e-9));
  stock.set(key, Math.max(0, available + packages - need));
  const tiers = Array.isArray(row.priceTiers) && row.priceSourceUrl && !row.priceSet
    ? row.priceTiers.filter(t => Number.isFinite(t?.price) && t.price > 0 &&
        packages >= (t.minQty ?? 1) && (t.maxQty == null || packages <= t.maxQty)) : [];
  const price = tiers.length === 1 ? tiers[0].price : row.price;
  return { ...row, carried: used, demand: need, packages, price, ext: packages * price };
}

// A project can buy the same catalog unit from another store. Keep the observed offer
// attached to the price actually used after package tiers and manual overrides.
export function purchaseEvidence(row, offer) {
  if (!offer || offer.supplyId !== row.id || !Number.isFinite(offer.price) ||
      offer.price <= 0 || Math.abs(row.price - offer.price) > 0.000001 ||
      !/^https?:\/\//i.test(offer.source || '') || !offer.supplier || !offer.date) return row;
  return { ...row, store: offer.supplier, url: offer.source, priceSourceUrl: offer.source,
    priceCheckedAt: offer.date, seen: offer.date, basis: offer.observation || row.basis,
    pickupObservation: offer.observation || '' };
}
