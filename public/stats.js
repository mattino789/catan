export const STATS_STORAGE_KEY = 'catan-player-stats-v1';
const MAX_HISTORY = 10;

function defaultStats() {
  return {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    totalTurns: 0,
    winTurnsTotal: 0,
    fastestWinTurns: null,
    history: [],
  };
}

function getDefaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadStats(storage = getDefaultStorage()) {
  const base = defaultStats();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STATS_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      gamesPlayed: Number.isFinite(parsed.gamesPlayed) && parsed.gamesPlayed >= 0 ? parsed.gamesPlayed : 0,
      wins: Number.isFinite(parsed.wins) && parsed.wins >= 0 ? parsed.wins : 0,
      losses: Number.isFinite(parsed.losses) && parsed.losses >= 0 ? parsed.losses : 0,
      totalTurns: Number.isFinite(parsed.totalTurns) && parsed.totalTurns >= 0 ? parsed.totalTurns : 0,
      winTurnsTotal: Number.isFinite(parsed.winTurnsTotal) && parsed.winTurnsTotal >= 0 ? parsed.winTurnsTotal : 0,
      fastestWinTurns:
        Number.isFinite(parsed.fastestWinTurns) && parsed.fastestWinTurns > 0 ? parsed.fastestWinTurns : null,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
    };
  } catch {
    return base;
  }
}

function saveStats(stats, storage = getDefaultStorage()) {
  if (!storage) return;
  try {
    storage.setItem(STATS_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore quota / privacy errors
  }
}

export function recordGameResult(
  { won, turns, vp = 0, targetVP = 10, difficulty = 'medium', players = 4 },
  storage = getDefaultStorage()
) {
  const stats = loadStats(storage);
  const safeTurns = Math.max(1, Math.round(Number(turns) || 1));

  stats.gamesPlayed += 1;
  stats.totalTurns += safeTurns;

  if (won) {
    stats.wins += 1;
    stats.winTurnsTotal += safeTurns;
    if (stats.fastestWinTurns === null || safeTurns < stats.fastestWinTurns) {
      stats.fastestWinTurns = safeTurns;
    }
  } else {
    stats.losses += 1;
  }

  stats.history.unshift({
    won: Boolean(won),
    turns: safeTurns,
    vp: Number(vp) || 0,
    targetVP: Number(targetVP) || 10,
    difficulty: String(difficulty || 'medium'),
    players: Number(players) || 4,
    at: new Date().toISOString(),
  });
  if (stats.history.length > MAX_HISTORY) {
    stats.history = stats.history.slice(0, MAX_HISTORY);
  }

  saveStats(stats, storage);
  return stats;
}

export function resetStats(storage = getDefaultStorage()) {
  const fresh = defaultStats();
  saveStats(fresh, storage);
  return fresh;
}

export function summarizeStats(stats) {
  const winRate = stats.gamesPlayed > 0 ? Math.round((stats.wins / stats.gamesPlayed) * 100) : 0;
  const avgTurns = stats.gamesPlayed > 0 ? (stats.totalTurns / stats.gamesPlayed).toFixed(1) : null;
  const avgWinTurns = stats.wins > 0 ? (stats.winTurnsTotal / stats.wins).toFixed(1) : null;
  return {
    ...stats,
    winRate,
    avgTurns,
    avgWinTurns,
  };
}
