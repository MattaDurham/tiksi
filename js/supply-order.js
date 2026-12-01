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
  return { ...row, carried: used, demand: need, packages, ext: packages * row.price };
}
