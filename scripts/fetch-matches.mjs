import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const SOURCES_PATH = path.join(ROOT, "config/sources.json");
const OUT_PATH = path.join(ROOT, "www/data/matches.json");

const token = process.env.FOOTBALL_DATA_TOKEN?.trim();
if (!token) {
  console.error("HATA: FOOTBALL_DATA_TOKEN ortam değişkeni tanımlı değil.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

function mapMatch(m) {
  return {
    id: m.id ?? null,
    utcDate: m.utcDate ?? null,
    status: m.status ?? null,
    matchday: m.matchday ?? null,
    stage: m.stage ?? null,
    homeTeam: {
      id: m.homeTeam?.id ?? null,
      name: m.homeTeam?.shortName || m.homeTeam?.name || null,
      crest: m.homeTeam?.crest || null
    },
    awayTeam: {
      id: m.awayTeam?.id ?? null,
      name: m.awayTeam?.shortName || m.awayTeam?.name || null,
      crest: m.awayTeam?.crest || null
    },
    score: {
      home: m.score?.fullTime?.home ?? null,
      away: m.score?.fullTime?.away ?? null,
      halfTimeHome: m.score?.halfTime?.home ?? null,
      halfTimeAway: m.score?.halfTime?.away ?? null
    }
  };
}

async function fetchCompetitionMatches(baseUrl, comp, dateFrom, dateTo) {
  const url =
    `${baseUrl}/competitions/${encodeURIComponent(comp.code)}/matches` +
    `?dateFrom=${dateFrom}&dateTo=${dateTo}`;

  const res = await fetch(url, {
    headers: {
      "X-Auth-Token": token,
      "Accept": "application/json"
    }
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${comp.code} HTTP ${res.status}: ${body.slice(0, 180)}`);
  }

  const json = await res.json();
  const matches = Array.isArray(json?.matches) ? json.matches.map(mapMatch) : [];

  return {
    code: comp.code,
    name: json?.competition?.name || comp.name,
    emblem: json?.competition?.emblem || null,
    matches
  };
}

async function main() {
  const rawSources = await fs.readFile(SOURCES_PATH, "utf8");
  const config = JSON.parse(rawSources);

  const baseUrl = config.baseUrl || "https://api.football-data.org/v4";
  const rateLimit = Number(config.rateLimitPerMinute) || 10;
  const intervalMs = Math.ceil((60_000 / rateLimit) * 1.15);

  const now = new Date();
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 7);
  const toDate = new Date(now);
  toDate.setUTCDate(toDate.getUTCDate() + 14);

  const dateFrom = formatDate(fromDate);
  const dateTo = formatDate(toDate);

  const enabledComps = (config.competitions || []).filter((c) => c.enabled);
  const leagues = {};
  const errors = [];

  for (let i = 0; i < enabledComps.length; i++) {
    const comp = enabledComps[i];
    try {
      leagues[comp.code] = await fetchCompetitionMatches(baseUrl, comp, dateFrom, dateTo);
      console.log(`OK: ${comp.code} (${leagues[comp.code].matches.length} maç)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push({ code: comp.code, error: msg });
      console.warn(`HATA: ${msg}`);
    }

    if (i < enabledComps.length - 1) {
      await sleep(intervalMs);
    }
  }

  const output = {
    provider: config.provider || "football-data.org",
    updatedAt: new Date().toISOString(),
    range: { dateFrom, dateTo },
    leagues,
    errors
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log(`Yazıldı: ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
