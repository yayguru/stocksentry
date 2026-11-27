import { openSecondsBetween, feedWindowOpen, HEARTBEAT_S, DEVIATION } from './market.js';

export const GRACE_S = 3600;
export const LEVELS = ['OK_TO_PRICE', 'CAUTION', 'DISPLAY_ONLY', 'DO_NOT_SETTLE', 'NO_FEED'];

const rel = (a, b) => (b === 0 ? (a === 0 ? 0 : Infinity) : Math.abs(a - b) / Math.abs(b));
const iso = (s) => new Date(s * 1000).toISOString().replace('.000', '');

// Price-safety verdict for one tokenized stock. Every check cites the raw values it used.
export function priceSafety({ token, feed, chain, nowS }) {
  const checks = [];
  const add = (id, status, detail, data = {}) => checks.push({ id, status, detail, ...data });

  if (!feed) {
    add('feed', 'fail', 'No Chainlink NAV feed is listed for this token in /nav-feeds.');
  } else if (feed.error) {
    add('feed', 'fail', `Feed ${feed.feed} could not be read onchain.`);
  } else {
    const ageS = nowS - feed.updatedAt;
    const openAge = openSecondsBetween(feed.updatedAt, nowS);
    const windowOpen = feedWindowOpen(nowS);
    if (openAge > HEARTBEAT_S + GRACE_S) {
      add('heartbeat', 'fail', `Feed has not updated for ${(openAge / 3600).toFixed(1)}h of open 24/5 time (heartbeat is 24h). Treat as frozen.`, { updatedAt: iso(feed.updatedAt), openAgeS: openAge, ageS });
    } else if (!windowOpen) {
      add('heartbeat', 'warn', 'Market window is closed: the feed is holding its last value. Fine to display, not to settle or liquidate.', { updatedAt: iso(feed.updatedAt), ageS });
    } else {
      add('heartbeat', 'ok', `Updated ${(ageS / 60).toFixed(0)} min ago inside the 24/5 window.`, { updatedAt: iso(feed.updatedAt), ageS });
    }
    if (token.nav_price != null) {
      const d = rel(token.nav_price, feed.answer);
      const apiAt = token.nav_price_updated_at ? Date.parse(token.nav_price_updated_at) / 1000 : null;
      const sameRound = apiAt != null && Math.abs(apiAt - feed.updatedAt) < 2;
      // Different values for the same onchain round = real inconsistency; an older API round = cache lag.
      const status = d <= DEVIATION ? 'ok' : sameRound ? 'warn' : 'note';
      add('api_vs_chain_nav', status, `API nav_price ${token.nav_price} vs onchain ${round(feed.answer)} (${(d * 100).toFixed(3)}% apart${status === 'note' ? ', API still on an older round' : ''}).`, { apiNav: token.nav_price, chainNav: round(feed.answer) });
    } else {
      add('api_vs_chain_nav', 'warn', `API returns no nav_price, but the onchain feed reads ${round(feed.answer)}.`, { chainNav: round(feed.answer) });
    }
  }

  if (chain) {
    if (chain.uiMultiplier != null) {
      const d = rel(token.multiplier ?? 1, chain.uiMultiplier);
      add('multiplier', d > 1e-9 ? 'warn' : 'ok', `API multiplier ${token.multiplier} vs onchain uiMultiplier ${chain.uiMultiplier}.`);
    }
    if (chain.effectiveAt && chain.effectiveAt > nowS) {
      const inS = chain.effectiveAt - nowS;
      add('pending_multiplier', inS < 24 * 3600 ? 'fail' : 'warn', `Scheduled multiplier change ${chain.uiMultiplier} -> ${chain.newUIMultiplier} at ${iso(chain.effectiveAt)} (in ${(inS / 3600).toFixed(1)}h). Feed freezes during corporate actions.`, { effectiveAt: iso(chain.effectiveAt), newMultiplier: chain.newUIMultiplier });
    } else {
      add('pending_multiplier', 'ok', 'No scheduled multiplier change (effectiveAt is not in the future).');
    }
    if (chain.pausedFeatures && chain.pausedFeatures.length) {
      add('paused', chain.pausedFeatures.includes('TRANSFER') ? 'fail' : 'warn', `Paused onchain: ${chain.pausedFeatures.join(', ')}.`);
    } else if (chain.pausedFeatures) {
      add('paused', 'ok', 'No B20 features paused.');
    }
    if (chain.totalSupply != null && token.total_supply != null) {
      const d = rel(token.total_supply, chain.totalSupply);
      // The API caches supply; right after AP mints/burns it lags the chain. Onchain is the truth.
      add('supply', d > 1e-6 ? 'note' : 'ok', `API total_supply ${token.total_supply} vs onchain ${chain.totalSupply}${d > 1e-6 ? ' (API lagging; onchain value used)' : ''}.`);
    }
  }

  let level;
  if (!feed) level = 'NO_FEED';
  else if (checks.some((c) => c.status === 'fail')) level = 'DO_NOT_SETTLE';
  else if (checks.find((c) => c.id === 'heartbeat')?.status === 'warn') level = 'DISPLAY_ONLY';
  else if (checks.some((c) => c.status === 'warn')) level = 'CAUTION';
  else level = 'OK_TO_PRICE';

  return {
    symbol: token.symbol,
    address: token.contract_address,
    level,
    price: feed && !feed.error ? round(feed.answer) : null,
    priceUpdatedAt: feed && !feed.error ? iso(feed.updatedAt) : null,
    checkedAt: iso(nowS),
    checks,
  };
}

export function round(x, dp = 6) {
  if (x == null) return null;
  return Math.round(x * 10 ** dp) / 10 ** dp;
}
