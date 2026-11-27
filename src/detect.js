// Diff two snapshots (maps address -> compact record) into typed events.
// A compact record: { symbol, name, supply, multiplier, nav, navAt, effectiveAt, newMultiplier, paused, level }
export function compact(token, chain, verdict) {
  return {
    symbol: token.symbol,
    name: token.name,
    supply: chain?.totalSupply ?? token.total_supply ?? 0,
    multiplier: chain?.uiMultiplier ?? token.multiplier ?? 1,
    nav: verdict?.price ?? token.nav_price ?? null,
    navAt: verdict?.priceUpdatedAt ?? token.nav_price_updated_at ?? null,
    effectiveAt: chain?.effectiveAt ?? null,
    newMultiplier: chain?.newUIMultiplier ?? null,
    paused: chain?.pausedFeatures ?? [],
    level: verdict?.level ?? null,
  };
}

const SUPPLY_EPS = 1e-8;

export function diffSnapshots(prev, next, nowS) {
  const events = [];
  const at = new Date(nowS * 1000).toISOString().replace('.000', '');
  const ev = (type, addr, rec, data) => events.push({ type, address: addr, symbol: rec.symbol, at, ...data });
  if (!prev || !Object.keys(prev).length) return events; // first run = baseline, no events
  for (const [addr, n] of Object.entries(next)) {
    const p = prev[addr];
    if (!p) { ev('NEW_LISTING', addr, n, { name: n.name, supply: n.supply }); continue; }
    if ((p.supply || 0) <= SUPPLY_EPS && n.supply > SUPPLY_EPS) ev('FIRST_MINT', addr, n, { supply: n.supply });
    else {
      const d = (n.supply || 0) - (p.supply || 0);
      if (Math.abs(d) > SUPPLY_EPS) {
        const notional = n.nav != null ? d * n.nav : null;
        ev(d > 0 ? 'CREATION' : 'REDEMPTION', addr, n, { delta: d, supply: n.supply, nav: n.nav, notionalUsd: notional });
      }
    }
    if (p.multiplier != null && n.multiplier != null && Math.abs(n.multiplier - p.multiplier) > 1e-12)
      ev('MULTIPLIER_APPLIED', addr, n, { from: p.multiplier, to: n.multiplier });
    const nowPending = n.effectiveAt && n.effectiveAt > nowS;
    const wasPending = p.effectiveAt && p.effectiveAt > nowS - 0 && p.effectiveAt === n.effectiveAt;
    if (nowPending && !wasPending) ev('MULTIPLIER_SCHEDULED', addr, n, { to: n.newMultiplier, effectiveAt: new Date(n.effectiveAt * 1000).toISOString() });
    if (JSON.stringify(p.paused || []) !== JSON.stringify(n.paused || [])) ev('PAUSE_CHANGED', addr, n, { from: p.paused, to: n.paused });
    if (p.level && n.level && p.level !== n.level) ev('SAFETY_CHANGED', addr, n, { from: p.level, to: n.level });
  }
  return events;
}

// Severity for alert routing.
export function severity(e) {
  if (e.type === 'SAFETY_CHANGED' && e.to === 'DO_NOT_SETTLE') return 'high';
  if (['MULTIPLIER_SCHEDULED', 'MULTIPLIER_APPLIED', 'PAUSE_CHANGED', 'ANNOUNCEMENT'].includes(e.type)) return 'high';
  if (['NEW_LISTING', 'FIRST_MINT', 'FEED_BEFORE_LISTING'].includes(e.type)) return 'medium';
  if ((e.type === 'CREATION' || e.type === 'REDEMPTION') && Math.abs(e.notionalUsd || 0) >= 100000) return 'medium';
  return 'low';
}
