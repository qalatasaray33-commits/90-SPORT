import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const SOURCES_PATH = path.join(ROOT, "config/sources.json");
const OUT_PATH = path.join(ROOT, "www/data/standings.json");

const token = process.env.FOOTBALL_DATA_TOKEN?.trim();
if (!token) {
  console.error("HATA: FOOTBALL_DATA_TOKEN ortam değişkeni tanımlı değil.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanForm(form) {
  if (typeof form !== "string" || !form.trim()) return [];
  return form
    .split(",")
    .map((x) => x.trim().toUpperCase())
    .filter((x) => ["W", "D", "L"].includes(x));
}

function mapTableRow(row) {
  const team = row?.team || {};
  return {
    position: Number.isFinite(row?.position) ? row.position : null,
    teamId: team.id ?? null,
    teamName: team.name || team.shortName || null,
    shortName: team.shortName || team.tla || null,
    crest: team.crest || null,
    played: Number.isFinite(row?.playedGames) ? row.playedGames : null,
    won: Number.isFinite(row?.won) ? row.won : null,
    draw: Number.isFinite(row?.draw) ? row.draw : null,
    lost: Number.isFinite(row?.lost) ? row.lost : null,
    goalsFor: Number.isFinite(row?.goalsFor) ? row.goalsFor : null,
    goalsAgainst: Number.isFinite(row?.goalsAgainst) ? row.goalsAgainst : null,
    goalDifference: Number.isFinite(row?.goalDifference) ? row.goalDifference : null,
    points: Number.isFinite(row?.points) ? row.points : null,
    form: cleanForm(row?.form)
  };
}

async function fetchCompetitionStandings(baseUrl, comp) {
  const url = `${baseUrl}/competitions/${encodeURIComponent(comp.code)}/standings`;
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
  const standings = Array.isArray(json?.standings) ? json.standings : [];
  const totalTable =
    standings.find((s) => s.type === "TOTAL" && (!s.group || s.group === null)) ||
    standings.find((s) => s.type === "TOTAL") ||
    standings[0];

  const rows = Array.isArray(totalTable?.table) ? totalTable.table.map(mapTableRow) : [];

  return {
    code: comp.code,
    name: json?.competition?.name || comp.name,
    country: json?.area?.name || comp.country,
    emblem: json?.competition?.emblem || null,
    season: json?.season
      ? {
          id: json.season.id ?? null,
          startDate: json.season.startDate ?? null,
          endDate: json.season.endDate ?? null,
          currentMatchday: json.season.currentMatchday ?? null
        }
      : null,
    table: rows
  };
}

async function main() {
  const rawSources = await fs.readFile(SOURCES_PATH, "utf8");
  const config = JSON.parse(rawSources);

  const baseUrl = config.baseUrl || "https://api.football-data.org/v4";
  const rateLimit = Number(config.rateLimitPerMinute) || 10;
  const intervalMs = Math.ceil((60_000 / rateLimit) * 1.15);

  const enabledComps = (config.competitions || []).filter((c) => c.enabled);
  const leagues = {};
  const errors = [];

  for (let i = 0; i < enabledComps.length; i++) {
    const comp = enabledComps[i];
    try {
      leagues[comp.code] = await fetchCompetitionStandings(baseUrl, comp);
      console.log(`OK: ${comp.code} (${leagues[comp.code].table.length} takım)`);
      await sleep(15000);
      const res = await fetch(`${baseUrl}/competitions/${comp.code}/scorers?limit=30`, {
        headers: { "X-Auth-Token": token }
      });
      if (!res.ok) throw new Error(`${comp.code} oyuncu verisi HTTP ${res.status}`);
      const json = await res.json();
      leagues[comp.code].scorers = (json.scorers || []).map((x) => ({
        name: x.player?.name || "-",
        nationality: x.player?.nationality || "",
        birth: x.player?.dateOfBirth || "",
        team: x.team?.shortName || x.team?.name || "",
        crest: x.team?.crest || "",
        played: x.playedMatches ?? null,
        goals: x.goals ?? 0,
        assists: x.assists ?? 0,
        penalties: x.penalties ?? 0
      }));
      try {
        await sleep(15000);
        const tr = await fetch(`${baseUrl}/competitions/${comp.code}/teams`, { headers: { "X-Auth-Token": token } });
        if (!tr.ok) throw new Error("HTTP " + tr.status);
        const squads = {};
        for (const team of (await tr.json()).teams || []) {
          if (team.squad?.length) squads[team.id] = team.squad.map((p) => ({
            name: p.name, position: p.position || "", birth: p.dateOfBirth || "", nationality: p.nationality || "" }));
        }
        leagues[comp.code].squads = squads;
        console.log(`Kadro: ${comp.code} (${Object.keys(squads).length} takım)`);
      } catch (e) {
        console.warn(`Kadro alınamadı: ${comp.code} ${e.message}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push({ code: comp.code, error: msg });
      console.warn(`HATA: ${msg}`);
    }

    if (i < enabledComps.length - 1) {
      await sleep(15000);
    }
  }

  let previousLeagues = {};
  try {
    const prevRaw = await fs.readFile(OUT_PATH, "utf8");
    const prevJson = JSON.parse(prevRaw);
    if (prevJson && typeof prevJson.leagues === "object") {
      previousLeagues = prevJson.leagues;
    }
  } catch (_) {}

  const mergedLeagues = { ...previousLeagues, ...leagues };

  const output = {
    provider: config.provider || "football-data.org",
    updatedAt: new Date().toISOString(),
    leagues: mergedLeagues,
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
