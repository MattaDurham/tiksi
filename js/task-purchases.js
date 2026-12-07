// Spread the actual purchase (including package rounding, overrides and carried stock)
// in proportion to the demand that created it. No second order is calculated here.
export function distributePurchase(row, parts, drawnNeed, drawnFeet, rootKey) {
  const claims = [];
  for (const part of parts) {
    const feet = part.trim.reduce((n, t) => n + t.trimLf, 0);
    const drawn = drawnNeed * feet / (drawnFeet || 1);
    if (drawn > 0) claims.push({ key: part.key, quantity: drawn });
    for (const item of part.items) {
      const quantity = (item.supplyUse?.[row.id] || 0) * (item.qty ?? 1);
      if (quantity > 0) claims.push({ key: part.key, itemId: item.id, quantity });
    }
  }
  const demand = claims.reduce((sum, claim) => sum + claim.quantity, 0);
  if (!demand) claims.push({ key: rootKey, quantity: row.need || 0 });
  const costType = row.costType === 'material' ? 'material' : 'supply';
  return claims.map(({ key, itemId, quantity }) => {
    const share = demand ? quantity / demand : 1;
    return { key, itemId, purchase: {
      id: row.id, productId: row.productId, product: row.product, package: row.package,
      unit: row.unit, price: row.price, perPackage: row.per_package || 1, quantity,
      packages: row.packages * share, carried: (row.carried || 0) * share,
      amount: row.ext * share, costType, url: row.url, priceSourceUrl: row.priceSourceUrl,
      priceCheckedAt: row.priceCheckedAt || row.seen, itemId,
    } };
  });
}
