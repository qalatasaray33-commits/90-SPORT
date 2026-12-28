// Süper Lig maçları (ESPN, resmi olmayan anahtarsız servis) -> matches.json içine TSL olarak eklenir
import fs from "node:fs/promises";

const OUT = "www/data/matches.json";
const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10).replaceAll("-", "");
const URL_ = `https://site.api.espn.com/apis/site/v2/sports/soccer/tur.1/scoreboard?dates=${day(-30)}-${day(45)}&limit=200`;

// Takım adlarını puan tablosundaki (Wikipedia) adlarla eşleştirir
const key = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").toLowerCase()
  .replace(/[^a-z]/g, "").replace(/(spor|sk|fk)$/, "");

const standings = JSON.parse(await fs.readFile("www/data/standings.json", "utf8"));
const teams = standings.leagues.TSL?.table || [];

function team(c) {
  const name = c.team.displayName;
  const k = key(name);
  const hit = teams.find((t) => k.includes(key(t.teamName)) || key(t.teamName).includes(k));
  if (!hit) console.warn("Eşleşmeyen takım:", name);
  return { id: hit?.teamId ?? "TSL-" + name, name: hit?.teamName ?? name, crest: c.team.logo || null };
}

const res = await fetch(URL_);
if (!res.ok) throw new Error("ESPN HTTP " + res.status);
const { events = [] } = await res.json();

const matches = events.map((e) => {
  const comp = e.competitions[0];
  const home = comp.competitors.find((c) => c.homeAway === "home");
  const away = comp.competitors.find((c) => c.homeAway === "away");
  const { state, completed, name } = e.status.type;
  const status = completed ? "FINISHED" : state === "in" ? "IN_PLAY" : name === "STATUS_POSTPONED" ? "POSTPONED" : "SCHEDULED";
  const goals = (c) => (status === "FINISHED" || status === "IN_PLAY" ? Number(c.score) : null);
  return { id: "espn-" + e.id, utcDate: e.date, status, matchday: null, stage: null,
    homeTeam: team(home), awayTeam: team(away),
    score: { home: goals(home), away: goals(away), halfTimeHome: null, halfTimeAway: null } };
});
if (!matches.length) throw new Error("ESPN maç döndürmedi");

const data = JSON.parse(await fs.readFile(OUT, "utf8"));
const { TSL: _, ...others } = data.leagues;
data.leagues = { TSL: { code: "TSL", name: "Süper Lig", emblem: null, matches }, ...others };
await fs.writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
console.log("Süper Lig:", matches.length, "maç");
