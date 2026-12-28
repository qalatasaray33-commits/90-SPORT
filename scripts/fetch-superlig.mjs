import fs from "node:fs/promises";

const API = "https://en.wikipedia.org/w/api.php?action=parse&page=2026%E2%80%9327_S%C3%BCper_Lig&prop=text&format=json&formatversion=2";
const OUT = "www/data/standings.json";

const clean = (s) => s
  .replace(/<(style|sup)[^>]*>[\s\S]*?<\/\1>/g, "")
  .replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/\u2212/g, "-")
  .replace(/\s*\([A-Z]\)/g, "")
  .trim();

// Birleşik (rowspan) hücreleri açarak tabloyu satır/sütuna çevirir
function grid(table) {
  const out = [], carry = [];
  for (const tr of table.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const row = [];
    const cells = [...tr.matchAll(/<t[hd]([^>]*)>([\s\S]*?)<\/t[hd]>/g)];
    for (let col = 0; cells.length || carry[col]?.left; col++) {
      if (carry[col]?.left) { row[col] = carry[col].text; carry[col].left--; continue; }
      const [, attr, html] = cells.shift();
      row[col] = clean(html);
      const span = Number(/rowspan="?(\d+)/.exec(attr)?.[1] || 1);
      if (span > 1) carry[col] = { text: row[col], left: span - 1 };
    }
    out.push(row);
  }
  return out;
}

const res = await fetch(API, { headers: { "User-Agent": "90PlusSport/1.0 (github.com/qalatasaray33-commits/90-SPORT)" } });
if (!res.ok) throw new Error("Wikipedia HTTP " + res.status);
const html = (await res.json()).parse.text;
const tables = (html.match(/<table[^>]*wikitable[\s\S]*?<\/table>/g) || []).map(grid);
const find = (...names) => tables.find((t) => names.every((n) => t[0]?.some((c) => c.startsWith(n))));
const col = (t, name) => t[0].findIndex((c) => c.startsWith(name));

const st = find("Pos", "Team", "Pld", "Pts");
if (!st) throw new Error("Puan tablosu bulunamadı");
const table = st.slice(1).filter((r) => Number(r[col(st, "Pos")])).map((r) => {
  const n = (name) => Number(r[col(st, name)]);
  const team = r[col(st, "Team")];
  return { position: n("Pos"), teamId: "TSL-" + team, teamName: team, shortName: team, crest: null,
    played: n("Pld"), won: n("W"), draw: n("D"), lost: n("L"), goalsFor: n("GF"), goalsAgainst: n("GA"),
    goalDifference: n("GD"), points: n("Pts"), form: [] };
});
if (table.length !== 18) throw new Error("Beklenen 18 takım, gelen " + table.length);

const sc = find("Rank", "Player", "Goals");
const scorers = !sc ? [] : sc.slice(1).filter((r) => Number(r[col(sc, "Goals")])).map((r) => ({
  name: r[col(sc, "Player")], team: r[col(sc, "Club")], nationality: "", birth: "", crest: "",
  played: null, goals: Number(r[col(sc, "Goals")]), assists: null, penalties: null }));

const data = JSON.parse(await fs.readFile(OUT, "utf8"));
const TSL = { code: "TSL", name: "Süper Lig (Kaynak: Wikipedia, CC BY-SA)", emblem: null, table, scorers };
const { TSL: _, ...others } = data.leagues;
data.leagues = { TSL, ...others };
await fs.writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
console.log("Süper Lig:", table.length, "takım,", scorers.length, "golcü");
