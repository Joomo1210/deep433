// /api/team-stats.js
// Multi-mode endpoint:
// mode=stats (default): /api/team-stats?leagueId=pl&teamId=33
// mode=teamsearch: /api/team-stats?mode=teamsearch&query=Arsenal
// mode=playersearch: /api/team-stats?mode=playersearch&query=Messi&leagueId=wc2026

const LEAGUE_MAP = {
  wc2026:      { id: 1,   season: 2026 },
  pl:          { id: 39,  season: 2026 },
  laliga:      { id: 140, season: 2026 },
  seriea:      { id: 135, season: 2026 },
  bundesliga:  { id: 78,  season: 2026 },
  ligue1:      { id: 61,  season: 2026 },
  ucl:         { id: 2,   season: 2026 },
  uel:         { id: 3,   season: 2026 },
  facup:       { id: 45,  season: 2026 },
  copadelrey:  { id: 143, season: 2026 },
  uefanationsleague: { id: 5, season: 2026 },
  // Second-tier leagues — confirmed directly from API dashboard.
  // Useful for pulling promoted teams' last-season (second-division)
  // performance data before their top-flight numbers exist.
  championship: { id: 40,  season: 2026 }, // England
  ligue2:       { id: 62,  season: 2026 }, // France
  bundesliga2:  { id: 79,  season: 2026 }, // Germany
  serieb:       { id: 136, season: 2026 }, // Italy
  // Bonus, not second-division but confirmed and potentially useful
  npfl:         { id: 399, season: 2026 }, // Nigeria
  scotprem:     { id: 179, season: 2026 }, // Scotland
  segunda:      { id: 141, season: 2026 }, // Spain Segunda División
  leaguecup:    { id: 48,  season: 2026 }, // EFL Cup (League Cup), England
  // Additional European leagues whose clubs regularly play Champions
  // League football — added to fixtures.js and the frontend selector
  // earlier, but missed here, this file's own separate league map, which
  // is why "Load Team Stats" failed for every one of them despite the
  // fixture picker itself working fine. IDs kept identical to fixtures.js
  // for consistency.
  primeiraliga: { id: 94,  season: 2026 },
  eredivisie:   { id: 88,  season: 2026 },
  belgianpro:   { id: 144, season: 2026 },
  austrianbl:   { id: 218, season: 2026 },
  superleaguegr:{ id: 197, season: 2026 },
  superlig:     { id: 203, season: 2026 },
  ukraine:      { id: 333, season: 2026 },
  swisssl:      { id: 207, season: 2026 },
  czechfl:      { id: 345, season: 2026 },
  croatiahnl:   { id: 210, season: 2026 },
  danishsl:     { id: 119, season: 2026 },
  eliteserien:  { id: 103, season: 2026 },
  serbiasl:     { id: 286, season: 2026 },
  saudi:        { id: 307, season: 2026 },
  mls:          { id: 253, season: 2026 },
  brasileirao:  { id: 71,  season: 2026 },
  argentina:    { id: 128, season: 2026 },
};

export default async function handler(req, res) {
  const { mode, leagueId, teamId, query } = req.query;
  const apiKey = process.env.API_FOOTBALL_KEY;

  // ── Crest image proxy: same-origin copy of an API-Football image so the reel can be recorded as a video ──
  if (mode === "crest") {
    try {
      const u = new URL(String(req.query.url || ""));
      if (u.protocol !== "https:" || u.hostname !== "media.api-sports.io") return res.status(400).json({ error: "bad url" });
      const r = await fetch(u.toString());
      if (!r.ok) return res.status(404).json({ error: "not found" });
      const buf = Buffer.from(await r.arrayBuffer());
      res.setHeader("Content-Type", r.headers.get("content-type") || "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000");
      return res.status(200).send(buf);
    } catch (e) { return res.status(500).json({ error: e.message }); }
  }

  // ── Team name search ──
  // ── League search (any of API-Football's 1000+ leagues, not just our curated 7) ──
  // ── Best of Europe: top 2 teams from each of the 5 major leagues, last completed season ──
  // Retries a fetch once after a short delay if it comes back empty/failed —
  // handles transient rate-limiting so a single hiccup doesn't silently
  // drop a team from the results.
  async function fetchWithRetry(url, headers, validate) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(url, { headers });
        const data = await r.json();
        if (validate(data)) return data;
      } catch {}
      if (attempt === 0) await new Promise(res => setTimeout(res, 400));
    }
    return null;
  }

  // ── League-wide totals across the 5 major leagues ──
  // Goals: true total, summed directly from standings (cheap, 1 call per league)
  // Assists: NOT a true total (would need scanning every player, ~500+ calls per
  // league) — instead sums the top 20 assist providers per league, clearly
  // labeled as such rather than presented as a full league total.
  // ── Europe's top individual assist providers, combined across the 5 major leagues ──
  // ── Europe's top individual players, combined across the 5 major leagues ──
  // stat: assists (default, so the old call still works) | scorers | yellow | red
  // season: "this" = the current season, anything else = last completed season (the old behaviour)
  if (mode === "euroassists") {
    const BIG5 = ["pl", "laliga", "seriea", "bundesliga", "ligue1"];
    const LEAGUE_LABELS = { pl: "Premier League", laliga: "La Liga", seriea: "Serie A", bundesliga: "Bundesliga", ligue1: "Ligue 1" };
    const STAT = String(req.query.stat || "assists");
    const ENDPOINT = { assists: "topassists", scorers: "topscorers", yellow: "topyellowcards", red: "topredcards" }[STAT];
    if (!ENDPOINT) return res.status(400).json({ players: [], error: "Unknown stat" });
    const thisSeason = req.query.season === "this";
    try {
      const allPlayers = [];
      const failed = [];
      let seasonUsed = null;

      for (const leagueKey of BIG5) {
        const league = LEAGUE_MAP[leagueKey];
        const season = thisSeason ? league.season : league.season - 1;
        seasonUsed = season;
        let got = false;

        for (let attempt = 0; attempt < 2 && !got; attempt++) {
          try {
            const r = await fetch(`https://v3.football.api-sports.io/players/${ENDPOINT}?league=${league.id}&season=${season}`, {
              headers: { "x-apisports-key": apiKey }
            });
            const data = await r.json();
            const players = data.response || [];
            if (players.length > 0) {
              got = true;
              players.forEach(p => {
                const st = p.statistics?.[0] || {};
                const yellow = (st.cards?.yellow || 0) + (st.cards?.yellowred || 0);
                allPlayers.push({
                  name: p.player?.name,
                  photo: p.player?.photo,
                  nationality: p.player?.nationality,
                  team: st.team?.name,
                  teamLogo: st.team?.logo,
                  league: leagueKey,
                  leagueLabel: LEAGUE_LABELS[leagueKey],
                  assists: st.goals?.assists || 0,
                  goals: st.goals?.total || 0,
                  yellow: st.cards?.yellow || 0,
                  red: st.cards?.red || 0,
                  appearances: st.games?.appearences,
                  minutes: st.games?.minutes,
                });
              });
            } else if (attempt === 0) {
              await new Promise(res => setTimeout(res, 500));
            }
          } catch {}
        }
        if (!got) failed.push(LEAGUE_LABELS[leagueKey]);
      }

      const key = { assists: "assists", scorers: "goals", yellow: "yellow", red: "red" }[STAT];
      // Ties: for cards, the other card colour breaks it; otherwise fewer appearances first (better rate).
      const sorted = allPlayers
        .sort((a, b) => (b[key] || 0) - (a[key] || 0)
          || (STAT === "yellow" ? (b.red || 0) - (a.red || 0) : STAT === "red" ? (b.yellow || 0) - (a.yellow || 0) : 0)
          || ((a.appearances || 999) - (b.appearances || 999)))
        .slice(0, 10);
      if (sorted.length && !failed.length) res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=3600");
      return res.status(200).json({ players: sorted, stat: STAT, season: seasonUsed, failed });
    } catch (err) {
      return res.status(200).json({ players: [], error: err.message });
    }
  }

  if (mode === "leaguetotals") {
    const BIG5 = ["pl", "laliga", "seriea", "bundesliga", "ligue1"];
    const LEAGUE_LABELS = { pl: "Premier League", laliga: "La Liga", seriea: "Serie A", bundesliga: "Bundesliga", ligue1: "Ligue 1" };
    try {
      const results = [];

      for (const leagueKey of BIG5) {
        const league = LEAGUE_MAP[leagueKey];
        const lastSeason = league.season - 1;

        // Total goals — sum every team's goalsFor from standings
        let totalGoals = null;
        for (let attempt = 0; attempt < 2 && totalGoals === null; attempt++) {
          try {
            const standingsR = await fetch(`https://v3.football.api-sports.io/standings?league=${league.id}&season=${lastSeason}`, {
              headers: { "x-apisports-key": apiKey }
            });
            const standingsData = await standingsR.json();
            const table = standingsData.response?.[0]?.league?.standings?.[0] || [];
            if (table.length > 0) {
              totalGoals = table.reduce((sum, row) => sum + (row.all?.goals?.for || 0), 0);
            } else if (attempt === 0) {
              await new Promise(res => setTimeout(res, 500));
            }
          } catch {}
        }

        // Top 20 assist providers combined — not a true league total
        let top20Assists = null;
        let assistsPlayerCount = 0;
        for (let attempt = 0; attempt < 2 && assistsPlayerCount === 0; attempt++) {
          try {
            const assistsR = await fetch(`https://v3.football.api-sports.io/players/topassists?league=${league.id}&season=${lastSeason}`, {
              headers: { "x-apisports-key": apiKey }
            });
            const assistsData = await assistsR.json();
            const players = assistsData.response || [];
            if (players.length > 0) {
              assistsPlayerCount = players.length;
              top20Assists = players.reduce((sum, p) => sum + (p.statistics?.[0]?.goals?.assists || 0), 0);
            } else if (attempt === 0) {
              await new Promise(res => setTimeout(res, 500));
            }
          } catch {}
        }

        results.push({
          league: leagueKey,
          leagueLabel: LEAGUE_LABELS[leagueKey],
          season: lastSeason,
          totalGoals,
          top20Assists,
          assistsPlayerCount,
        });
      }

      return res.status(200).json({ leagues: results });
    } catch (err) {
      return res.status(200).json({ leagues: [], error: err.message });
    }
  }

  if (mode === "eurotop10") {
    const BIG5 = ["pl", "laliga", "seriea", "bundesliga", "ligue1"];
    const debugInfo = [];
    try {
      const teams = [];

      for (const leagueKey of BIG5) {
        const league = LEAGUE_MAP[leagueKey];
        // Use last completed season (LEAGUE_MAP holds the upcoming season)
        const lastSeason = league.season - 1;

        const standingsData = await fetchWithRetry(
          `https://v3.football.api-sports.io/standings?league=${league.id}&season=${lastSeason}`,
          { "x-apisports-key": apiKey },
          (d) => d.response?.[0]?.league?.standings?.[0]?.length > 0
        ) || {};
        const table = standingsData.response?.[0]?.league?.standings?.[0] || [];
        const top2 = table.slice(0, 2);

        let addedForThisLeague = 0;

        for (const row of top2) {
          const teamId = row.team?.id;
          const statsData = await fetchWithRetry(
            `https://v3.football.api-sports.io/teams/statistics?league=${league.id}&season=${lastSeason}&team=${teamId}`,
            { "x-apisports-key": apiKey },
            (d) => !!d.response
          );
          const s = statsData?.response;
          if (!s) continue;

          teams.push({
            team: s.team?.name,
            logo: s.team?.logo,
            league: leagueKey,
            leagueLabel: { pl: "Premier League", laliga: "La Liga", seriea: "Serie A", bundesliga: "Bundesliga", ligue1: "Ligue 1" }[leagueKey],
            position: row.rank,
            season: lastSeason,
            played: s.fixtures?.played?.total,
            wins: s.fixtures?.wins?.total,
            goalsFor: s.goals?.for?.total?.total,
            goalsAgainst: s.goals?.against?.total?.total,
            cleanSheets: s.clean_sheet?.total,
          });
          addedForThisLeague++;
        }

        debugInfo.push({
          leagueKey,
          lastSeasonQueried: lastSeason,
          standingsGroupsFound: standingsData.response?.[0]?.league?.standings?.length || 0,
          tableRowsFound: table.length,
          teamsAdded: addedForThisLeague,
          standingsApiError: standingsData.errors && Object.keys(standingsData.errors).length ? standingsData.errors : null,
        });
      }

      if (req.query.debug === "true") {
        return res.status(200).json({ debug: true, debugInfo, teamCount: teams.length });
      }

      return res.status(200).json({ teams, complete: teams.length === 10 });
    } catch (err) {
      return res.status(200).json({ teams: [], error: err.message });
    }
  }

  // ── Full league table/standings ──
  if (mode === "standings") {
    if (!leagueId) return res.status(400).json({ error: "leagueId required" });
    const league = LEAGUE_MAP[leagueId];
    if (!league) return res.status(400).json({ error: "Unknown league" });
    try {
      const r = await fetch(`https://v3.football.api-sports.io/standings?league=${league.id}&season=${league.season}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const data = await r.json();
      const table = data.response?.[0]?.league?.standings?.[0] || [];
      if (!table.length) return res.status(200).json({ available: false });
      const rows = table.map(row => ({
        position: row.rank,
        team: row.team?.name,
        logo: row.team?.logo,
        played: row.all?.played,
        won: row.all?.win,
        drawn: row.all?.draw,
        lost: row.all?.lose,
        goalsFor: row.all?.goals?.for,
        goalsAgainst: row.all?.goals?.against,
        goalDiff: row.goalsDiff,
        points: row.points,
        form: row.form,
      }));
      return res.status(200).json({ available: true, rows });
    } catch (err) {
      return res.status(200).json({ available: false, error: err.message });
    }
  }

  if (mode === "leaguesearch") {
    if (!query || query.length < 3) return res.status(200).json({ leagues: [] });
    try {
      const r = await fetch(`https://v3.football.api-sports.io/leagues?search=${encodeURIComponent(query)}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const data = await r.json();
      const leagues = (data.response || []).slice(0, 10).map(l => {
        const seasons = l.seasons || [];
        const current = seasons.find(s => s.current) || seasons[seasons.length - 1];
        return {
          id: l.league?.id,
          name: l.league?.name,
          logo: l.league?.logo,
          country: l.country?.name,
          countryFlag: l.country?.flag,
          type: l.league?.type,
          currentSeason: current?.year || null,
        };
      });
      return res.status(200).json({ leagues });
    } catch (err) {
      return res.status(200).json({ leagues: [], error: err.message });
    }
  }

  if (mode === "teamsearch") {
    if (!query || query.length < 3) return res.status(200).json({ teams: [] });
    try {
      const r = await fetch(`https://v3.football.api-sports.io/teams?search=${encodeURIComponent(query)}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const data = await r.json();

      if (req.query.debug === "true") {
        return res.status(200).json({
          debug: true,
          rawResponseCount: data.response?.length || 0,
          apiErrors: data.errors,
          rawResponse: data.response,
        });
      }

      // API-Football's search matches on country name too, so searching "Norway"
      // returns 300+ Norwegian clubs alongside the actual Norway national team.
      // Sort so exact name matches (especially national teams) come first,
      // otherwise the national team gets buried past our result limit.
      const q = query.toLowerCase();
      const sorted = [...(data.response || [])].sort((a, b) => {
        const aExact = a.team?.name?.toLowerCase() === q;
        const bExact = b.team?.name?.toLowerCase() === q;
        if (aExact !== bExact) return aExact ? -1 : 1;
        if (a.team?.national !== b.team?.national) return a.team?.national ? -1 : 1;
        return 0;
      });

      const teams = sorted.slice(0, 8).map(t => ({
        id: t.team?.id,
        name: t.team?.name,
        logo: t.team?.logo,
        country: t.team?.country,
      }));
      return res.status(200).json({ teams });
    } catch (err) {
      return res.status(200).json({ teams: [], error: err.message });
    }
  }

  // ── Season league ratings for a whole squad (for the Combined XI card) ──
  // leagueId is one of our league keys; season comes from that league's entry.
  if (mode === "squadratings") {
    const lg = LEAGUE_MAP[leagueId];
    if (!teamId || !lg) return res.status(400).json({ error: "teamId and a valid leagueId required" });
    try {
      const season = req.query.season || lg.season;
      const out = [];
      let teamInfo = null;
      for (let page = 1; page <= 4; page++) {
        const r = await fetch(`https://v3.football.api-sports.io/players?team=${teamId}&league=${lg.id}&season=${season}&page=${page}`, {
          headers: { "x-apisports-key": apiKey }
        });
        const d = await r.json();
        for (const row of d.response || []) {
          const st = (row.statistics || []).find(x => x.league?.id === lg.id) || row.statistics?.[0];
          if (!st) continue;
          teamInfo = teamInfo || st.team;
          out.push({
            id: row.player?.id, name: row.player?.name, photo: row.player?.photo,
            position: st.games?.position,
            rating: st.games?.rating ? parseFloat(st.games.rating) : null,
            apps: st.games?.appearences || 0, minutes: st.games?.minutes || 0,
            goals: st.goals?.total || 0, assists: st.goals?.assists || 0,
          });
        }
        if (!d.paging || page >= (d.paging.total || 1)) break;
      }
      // Players with no league stats yet (injured, new, barely used) are missing from the list above,
      // so add them from the full squad. They come through with no rating and can be rated by hand.
      try {
        const sr = await fetch(`https://v3.football.api-sports.io/players/squads?team=${teamId}`, { headers: { "x-apisports-key": apiKey } });
        const squad = ((await sr.json()).response || [])[0];
        const have = new Set(out.map(x => String(x.id)));
        for (const q of squad?.players || []) {
          if (have.has(String(q.id))) continue;
          out.push({ id: q.id, name: q.name, photo: q.photo, position: q.position, rating: null, apps: 0, minutes: 0, goals: 0, assists: 0, noStats: true });
        }
        if (!teamInfo && squad?.team) teamInfo = squad.team;
      } catch {}
      // Usual side of the pitch for each player, from the last few starting line-ups.
      // The lineup grid is "line:column", column running left to right, so a player's column
      // within his line (0 = far left, 1 = far right) shows which flank he plays.
      try {
        const fr = await fetch(`https://v3.football.api-sports.io/fixtures?team=${teamId}&league=${lg.id}&season=${season}&last=6`, { headers: { "x-apisports-key": apiKey } });
        const fids = ((await fr.json()).response || []).map(f => f.fixture?.id).filter(Boolean);
        const lineups = await Promise.all(fids.map(id =>
          fetch(`https://v3.football.api-sports.io/fixtures/lineups?fixture=${id}`, { headers: { "x-apisports-key": apiKey } })
            .then(r => r.json()).then(d => (d.response || []).find(t => String(t.team?.id) === String(teamId))).catch(() => null)));
        const agg = {};
        for (const lu of lineups) {
          const xi = lu?.startXI || [];
          const sizes = {};
          xi.forEach(x => { const [l] = String(x.player?.grid || "").split(":"); if (l) sizes[l] = (sizes[l] || 0) + 1; });
          xi.forEach(x => {
            const [l, c] = String(x.player?.grid || "").split(":").map(Number);
            if (!l || !c || !sizes[l]) return;
            const side = sizes[l] > 1 ? (c - 1) / (sizes[l] - 1) : 0.5;
            const g = (agg[x.player.id] = agg[x.player.id] || { sum: 0, n: 0 });
            g.sum += side; g.n++;
          });
        }
        out.forEach(p => { const g = agg[p.id]; if (g) { p.side = Math.round((g.sum / g.n) * 100) / 100; p.starts = g.n; } });
      } catch {}
      return res.status(200).json({ players: out, team: teamInfo, season });
    } catch (err) {
      return res.status(200).json({ players: [], error: err.message });
    }
  }

  // ── Team squad (full roster, any team worldwide, no league needed) ──
  if (mode === "teamsquad") {
    const { teamId } = req.query;
    if (!teamId) return res.status(400).json({ error: "teamId required" });
    try {
      const r = await fetch(`https://v3.football.api-sports.io/players/squads?team=${teamId}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const data = await r.json();
      const squad = data.response?.[0];
      if (!squad) return res.status(200).json({ players: [] });
      const players = (squad.players || []).map(p => ({
        id: p.id,
        name: p.name,
        photo: p.photo,
        position: p.position,
        number: p.number,
        age: p.age,
      }));
      return res.status(200).json({ players, team: squad.team });
    } catch (err) {
      return res.status(200).json({ players: [], error: err.message });
    }
  }

  // ── Player season stats (aggregated across all competitions) ──
  if (mode === "playerseason") {
    const { playerId, season, teamId } = req.query;
    if (!playerId || !season) return res.status(400).json({ error: "playerId and season required" });
    try {
      const fetchSeason = async (s) => {
        const r = await fetch(`https://v3.football.api-sports.io/players?id=${playerId}&season=${s}`, {
          headers: { "x-apisports-key": apiKey }
        });
        const data = await r.json();
        return data.response?.[0] || null;
      };

      // Builds the same deduped, team-filtered stats array we ultimately need —
      // used for both the requested season and, if empty, the fallback season,
      // so the emptiness check genuinely matches what the response will contain.
      const buildStatsArr = (entry) => {
        if (!entry) return [];
        const rawStats = entry.statistics || [];
        const validStats = rawStats.filter(s => s.league?.id != null);
        const seen = new Set();
        let arr = validStats.filter(s => {
          const key = `${s.team?.id}-${s.league?.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (teamId) arr = arr.filter(s => String(s.team?.id) === String(teamId));
        return arr;
      };

      let seasonUsed = parseInt(season);
      let entry = await fetchSeason(seasonUsed);
      let statsArr = buildStatsArr(entry);

      // If the team-filtered stats are genuinely empty — the real check that
      // matters, not just "does the player have any 2026 record at all" —
      // fall back to the previous season. Common right after a transfer,
      // since a player has no appearances logged yet for their new club
      // this season. The fallback intentionally does NOT re-apply the
      // teamId filter, since a transferred player's most recent real stats
      // are from their old club — filtering by the new team's ID there
      // would just wipe the data out again, defeating the fallback's purpose.
      if (!statsArr.length && !isNaN(seasonUsed)) {
        const prevSeason = seasonUsed - 1;
        const prevEntry = await fetchSeason(prevSeason);
        const prevStatsArrUnfiltered = buildStatsArrNoTeamFilter(prevEntry);
        if (prevStatsArrUnfiltered.length) {
          entry = prevEntry;
          seasonUsed = prevSeason;
          statsArr = prevStatsArrUnfiltered;
        }
      }

      // Same dedup logic as buildStatsArr, but intentionally skips the
      // teamId filter — only used for the fallback season specifically.
      function buildStatsArrNoTeamFilter(entry) {
        if (!entry) return [];
        const rawStats = entry.statistics || [];
        const validStats = rawStats.filter(s => s.league?.id != null);
        const seen = new Set();
        return validStats.filter(s => {
          const key = `${s.team?.id}-${s.league?.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }

      if (!entry || !statsArr.length) return res.status(200).json({ available: false });

      // If a specific competition is requested (e.g. World Cup only), restrict further —
      // excludes friendlies/other competitions the team played in the same calendar year
      const { onlyLeagueId } = req.query;
      if (onlyLeagueId) {
        statsArr = statsArr.filter(s => String(s.league?.id) === String(onlyLeagueId));
      }

      // Club seasons only: the same API season also lists the national team (qualifiers, friendlies, tournaments),
      // which was being added into club totals and could even show the country as the "club". Skipped for the
      // national-team comparisons (a teamId or onlyLeagueId is given) or when includeNational=true is passed.
      if (!onlyLeagueId && !teamId && req.query.includeNational !== "true") {
        const nat = String(entry.player?.nationality || "").toLowerCase();
        const isNational = (st) => { const t = String(st.team?.name || "").toLowerCase(); return !!nat && (t === nat || t.startsWith(nat + " ")); };
        const clubOnly = statsArr.filter(st => !isNational(st));
        if (clubOnly.length) statsArr = clubOnly;
      }

      // League only (Player Trajectory "League only" switch): keep the domestic league and drop cups, European
      // games, the Community Shield, play-offs and friendlies. If that leaves nothing, keep every competition.
      if (req.query.leagueOnly === "true") {
        const notLeague = /cup|champions|europa|conference|shield|super|trophy|friendl|play-?off|qualif|nations|copa|coupe|coppa|pokal|carabao|league one trophy|intercontinental|club world/i;
        const leagueRows = statsArr.filter(st => !notLeague.test(String(st.league?.name || "")) || /^(premier league|la liga|serie a|bundesliga|ligue 1|eredivisie|primeira liga)$/i.test(String(st.league?.name || "")));
        const strict = statsArr.filter(st => !/(^|\s)(cup|shield|trophy)(\s|$)|champions league|europa|conference league|super cup|friendl|play-?off|qualif/i.test(String(st.league?.name || "")));
        const pick = strict.length ? strict : leagueRows;
        if (pick.length) statsArr = pick;
      }

      // Debug mode — see exactly what's being summed, per competition
      if (req.query.debug === "true") {
        return res.status(200).json({
          debug: true,
          requestedSeason: parseInt(season),
          seasonUsed,
          usedFallback: seasonUsed !== parseInt(season),
          afterTeamFilterCount: statsArr.length,
          entries: statsArr.map(s => ({
            team: s.team?.name,
            teamId: s.team?.id,
            league: s.league?.name,
            leagueId: s.league?.id,
            season: s.league?.season,
            appearances: s.games?.appearences,
            goals: s.goals?.total,
            assists: s.goals?.assists,
            // Richer stats added alongside goals/assists, so the raw
            // per-competition breakdown supports "beyond the scoresheet"
            // comparisons, not just goals and assists.
            tackles: s.tackles?.total,
            interceptions: s.tackles?.interceptions,
            duelsWon: s.duels?.won,
            keyPasses: s.passes?.key,
            passAccuracy: s.passes?.accuracy,
            rating: s.games?.rating,
            // Added so goalkeeper stats can actually be diagnosed — every
            // other field here (tackles, key passes, duels) is near-
            // meaningless for a keeper, which made their stats look broken
            // when really the two fields that matter for their role just
            // weren't visible in this debug view at all.
            saves: s.goals?.saves,
            goalsConceded: s.goals?.conceded,
          })),
        });
      }

      const sum = (path) => statsArr.reduce((acc, s) => {
        const val = path.split(".").reduce((o, k) => o?.[k], s);
        return acc + (parseFloat(val) || 0);
      }, 0);
      const ratingsAvg = () => {
        // Weighted by minutes played, so a short cup run does not pull the average as much as the league does.
        const rated = statsArr.map(s => ({ r: parseFloat(s.games?.rating), m: parseFloat(s.games?.minutes) || 0 })).filter(x => !isNaN(x.r));
        if (!rated.length) return null;
        const mins = rated.reduce((a, x) => a + x.m, 0);
        return mins > 0 ? rated.reduce((a, x) => a + x.r * x.m, 0) / mins : rated.reduce((a, x) => a + x.r, 0) / rated.length;
      };
      const passAccuracyAvg = () => {
        const accs = statsArr.map(s => parseFloat(s.passes?.accuracy)).filter(a => !isNaN(a));
        return accs.length ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length) : null;
      };

      // The club he played most for that season (after a mid-season move this is the club with more appearances).
      const mainStat = [...statsArr].sort((a, b) => (b.games?.appearences || 0) - (a.games?.appearences || 0))[0] || statsArr[0];
      return res.status(200).json({
        available: true,
        seasonUsed,
        id: entry.player?.id,
        name: entry.player?.name,
        photo: entry.player?.photo,
        nationality: entry.player?.nationality,
        team: mainStat?.team?.name,
        teamLogo: mainStat?.team?.logo,
        position: mainStat?.games?.position,
        goals: sum("goals.total"),
        assists: sum("goals.assists"),
        rating: ratingsAvg(),
        appearances: sum("games.appearences"),
        minutes: sum("games.minutes"),
        shots: sum("shots.total"),
        shotsOnTarget: sum("shots.on"),
        keyPasses: sum("passes.key"),
        passAccuracy: passAccuracyAvg(),
        dribbles: sum("dribbles.success"),
        tackles: sum("tackles.total"),
        interceptions: sum("tackles.interceptions"),
        duelsWon: sum("duels.won"),
        yellowCards: sum("cards.yellow"),
        redCards: sum("cards.red"),
        // Added for goalkeeper comparisons specifically — API-Football
        // nests these oddly under "goals" even though they're clearly
        // goalkeeping stats, not scoring ones. Not independently verified
        // this session; worth confirming the field paths return real
        // numbers once deployed, same caution as the new league IDs.
        saves: sum("goals.saves"),
        goalsConceded: sum("goals.conceded"),
        // Extra detail for defenders, midfielders and keepers (Player Trajectory card)
        blocks: sum("tackles.blocks"),
        passesTotal: sum("passes.total"),
        duelsTotal: sum("duels.total"),
        penaltySaved: sum("penalty.saved"),
        foulsCommitted: sum("fouls.committed"),
        foulsDrawn: sum("fouls.drawn"),
        competitions: statsArr.length,
      });
    } catch (err) {
      return res.status(200).json({ available: false, error: err.message });
    }
  }

  // ── Player name search ──
  if (mode === "playersearch") {
    if (!query || query.length < 3) return res.status(200).json({ players: [] });
    const { season: seasonParam, teamId: searchTeamId } = req.query;
    let apiUrl;
    if (searchTeamId) {
      // Team-scoped search — API-Football requires either league or team
      // alongside the search param, it genuinely rejects a bare name search
      // with no scope at all ("The League or Team field is required with
      // the Search field"). This is also more precise than league-scoped
      // search, since it only returns players from this exact team.
      const season = seasonParam || 2026;
      apiUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&team=${searchTeamId}&season=${season}`;
    } else if (leagueId) {
      // Scoped search within one of our curated leagues
      const league = LEAGUE_MAP[leagueId];
      if (!league) return res.status(400).json({ error: "Unknown league" });
      apiUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&league=${league.id}&season=${league.season}`;
    } else {
      // Global search across ALL competitions API-Football covers — just
      // name + season. This branch previously defaulted to a stale 2025
      // season while the other two branches correctly used 2026 — for a
      // genuinely global, unscoped search (used by the Transfer Alerts
      // tool, since a transfer can involve a club from any league), a
      // wrong season here meant it was quietly searching last season's
      // player data and often coming back empty for anyone whose season
      // records hadn't carried over the way the scoped branches expect.
      const season = seasonParam || 2026;
      apiUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&season=${season}`;
    }
    try {
      let r = await fetch(apiUrl, {
        headers: { "x-apisports-key": apiKey }
      });
      let data = await r.json();
      let usedFallback = false;

      // If the league-scoped OR team-scoped search comes back empty, the new
      // season likely doesn't have this player's stats recorded yet (API-
      // Football only returns a player once they have a real match appearance
      // logged for that season) — automatically retry with the previous
      // season. Once the new season's data exists, this naturally stops
      // triggering.
      if (leagueId && (!data.response || data.response.length === 0)) {
        const league = LEAGUE_MAP[leagueId];
        const prevUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&league=${league.id}&season=${league.season - 1}`;
        r = await fetch(prevUrl, { headers: { "x-apisports-key": apiKey } });
        data = await r.json();
        usedFallback = true;
      } else if (searchTeamId && (!data.response || data.response.length === 0)) {
        const season = parseInt(seasonParam || 2026);
        const prevUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&team=${searchTeamId}&season=${season - 1}`;
        r = await fetch(prevUrl, { headers: { "x-apisports-key": apiKey } });
        data = await r.json();
        usedFallback = true;
      } else if (!leagueId && !searchTeamId && (!data.response || data.response.length === 0)) {
        // Same fallback for the global (unscoped) branch, which previously
        // had none at all — a completely empty result here used to just be
        // a dead end for the caller, with no retry against last season's
        // data the way both scoped branches already got.
        const season = parseInt(seasonParam || 2026);
        const prevUrl = `https://v3.football.api-sports.io/players?search=${encodeURIComponent(query)}&season=${season - 1}`;
        r = await fetch(prevUrl, { headers: { "x-apisports-key": apiKey } });
        data = await r.json();
        usedFallback = true;
      }

      if (req.query.debug === "true") {
        return res.status(200).json({ debug: true, apiUrl, usedFallback, finalResponseCount: data.response?.length || 0, apiErrors: data.errors, rawResponse: data.response?.slice(0, 3) });
      }

      const players = (data.response || []).slice(0, 8).map(p => ({
        id: p.player?.id,
        name: p.player?.name,
        photo: p.player?.photo,
        nationality: p.player?.nationality,
        team: p.statistics?.[0]?.team?.name,
        teamLogo: p.statistics?.[0]?.team?.logo,
        position: p.statistics?.[0]?.games?.position,
        goals: p.statistics?.[0]?.goals?.total || 0,
        assists: p.statistics?.[0]?.goals?.assists || 0,
        rating: p.statistics?.[0]?.games?.rating,
        appearances: p.statistics?.[0]?.games?.appearences || 0,
        minutes: p.statistics?.[0]?.games?.minutes || 0,
        shots: p.statistics?.[0]?.shots?.total || 0,
        shotsOnTarget: p.statistics?.[0]?.shots?.on || 0,
        keyPasses: p.statistics?.[0]?.passes?.key || 0,
        passAccuracy: p.statistics?.[0]?.passes?.accuracy,
        dribbles: p.statistics?.[0]?.dribbles?.success || 0,
        tackles: p.statistics?.[0]?.tackles?.total || 0,
        duelsWon: p.statistics?.[0]?.duels?.won || 0,
        yellowCards: p.statistics?.[0]?.cards?.yellow || 0,
        redCards: p.statistics?.[0]?.cards?.red || 0,
      }));
      return res.status(200).json({ players });
    } catch (err) {
      return res.status(200).json({ players: [], error: err.message });
    }
  }

  // ── Team shots: the team statistics endpoint has no shots, so they are added up from each match. ──
  // Step 1: ?mode=teamshots&leagueId=pl&teamId=33&season=2026            -> the team's finished match ids (1 request)
  // Step 2: ?mode=teamshots&leagueId=pl&teamId=33&ids=1,2,3 (max 12)     -> shots for and against in those matches (1 request each)
  // ── Last N finished matches for one team, for the Form card ──
  // Optional leagueId limits it to that competition; without it every competition counts.
  // Always returns goals for and against; match statistics (shots, possession, corners, xG) come from one extra request per match.
  // ── Best XI pool: the top rated players of one league, by position (for the League, Europe and World XI cards) ──
  // One league per call so each call stays well inside the function time limit; the card calls it once per league.
  // ── Europe table: one league's standings, flattened so the client can rank every league's clubs by points per game ──
  // One league per call (the client loops over the leagues), so a single call stays well inside the function time limit.
  if (mode === "europetable") {
    const lg = LEAGUE_MAP[leagueId];
    if (!lg) return res.status(400).json({ error: "Unknown league" });
    try {
      const d = await fetchWithRetry(
        `https://v3.football.api-sports.io/standings?league=${lg.id}&season=${lg.season}`,
        { "x-apisports-key": apiKey },
        (x) => x.response?.[0]?.league?.standings?.length > 0
      );
      const groups = d?.response?.[0]?.league?.standings || [];
      const byId = new Map();
      for (const g of groups) for (const row of g) {
        const id = row.team?.id;
        if (!id) continue;
        const played = row.all?.played || 0;
        const prev = byId.get(id);
        if (prev && prev.played >= played) continue; // split leagues list a club in two groups: keep the later one
        byId.set(id, { id, name: row.team?.name, logo: row.team?.logo, played, points: row.points || 0, won: row.all?.win || 0, drawn: row.all?.draw || 0, lost: row.all?.lose || 0, gf: row.all?.goals?.for || 0, ga: row.all?.goals?.against || 0 });
      }
      res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate");
      return res.status(200).json({ available: byId.size > 0, season: lg.season, leagueLogo: d?.response?.[0]?.league?.logo || null, rows: [...byId.values()] });
    } catch (err) {
      return res.status(200).json({ available: false, error: err.message });
    }
  }

  if (mode === "bestxi") {
    const lg = LEAGUE_MAP[leagueId];
    if (!lg) return res.status(400).json({ error: "Unknown leagueId" });
    try {
      const season = req.query.season || lg.season;
      const floor = Math.max(0, parseInt(req.query.minMinutes) || 300);
      const H = { "x-apisports-key": apiKey };
      const getPage = (p) => fetchWithRetry(`https://v3.football.api-sports.io/players?league=${lg.id}&season=${season}&page=${p}`, H, d => Array.isArray(d?.response));
      const first = await getPage(1);
      if (!first) return res.status(200).json({ players: [], error: "API did not respond" });
      const total = Math.min(first.paging?.total || 1, 45);
      const pages = [first];
      for (let p = 2; p <= total; p += 6) {
        const batch = [];
        for (let q = p; q < Math.min(p + 6, total + 1); q++) batch.push(getPage(q));
        pages.push(...(await Promise.all(batch)));
      }
      const players = [];
      let leagueLogo = null;
      for (const pg of pages) {
        for (const row of pg?.response || []) {
          const sts = (row.statistics || []).filter(x => x.league?.id === lg.id && x.games?.rating);
          if (!sts.length) continue;
          const st = sts.sort((a, b) => (b.games?.minutes || 0) - (a.games?.minutes || 0))[0];
          const minutes = sts.reduce((a, x) => a + (x.games?.minutes || 0), 0);
          if (minutes < floor) continue;
          leagueLogo = leagueLogo || st.league?.logo;
          players.push({
            id: row.player?.id, name: row.player?.name, photo: row.player?.photo,
            position: st.games?.position, rating: parseFloat(st.games.rating), minutes,
            goals: st.goals?.total || 0, assists: st.goals?.assists || 0,
            team: { id: st.team?.id, name: st.team?.name, logo: st.team?.logo },
          });
        }
      }
      const cap = { Goalkeeper: 10, Defender: 20, Midfielder: 20, Attacker: 20 };
      const out = [];
      for (const pos of Object.keys(cap)) out.push(...players.filter(x => x.position === pos).sort((a, b) => b.rating - a.rating).slice(0, cap[pos]));
      const missing = pages.filter(x => !x).length;
      res.setHeader("Cache-Control", "s-maxage=21600, stale-while-revalidate=3600");
      return res.status(200).json({ players: out, season, leagueLogo, missingPages: missing });
    } catch (err) {
      return res.status(200).json({ players: [], error: err.message });
    }
  }

  // ── Season compare: one team's numbers vs last season at the same point (for the "Season compare" card) ──
  // Built from the fixture list alone (1 call per season, 2 in total), so any league with fixtures works.
  // Each team's first N finished matches are counted, so "after 15 matches" means the same thing in both seasons.
  if (mode === "seasoncompare") {
    const lg = LEAGUE_MAP[leagueId];
    if (!lg) return res.status(400).json({ error: "Unknown leagueId" });
    try {
      const H = { "x-apisports-key": apiKey };
      const getSeason = async (season) => {
        const d = await fetchWithRetry(`https://v3.football.api-sports.io/fixtures?league=${lg.id}&season=${season}`, H, d => Array.isArray(d?.response));
        return d?.response || null;
      };
      const [curFx, prevFx] = await Promise.all([getSeason(lg.season), getSeason(lg.season - 1)]);
      if (!curFx) return res.status(200).json({ error: "API did not respond" });
      const DONE = ["FT", "AET", "PEN"];
      const build = (fx) => {
        const teams = {};
        (fx || []).filter(f => DONE.includes(f.fixture?.status?.short) && f.goals?.home != null && f.goals?.away != null)
          .sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date))
          .forEach(f => {
            [["home", "away"], ["away", "home"]].forEach(([me, op]) => {
              const t = f.teams[me];
              if (!t?.id) return;
              const e = teams[t.id] || (teams[t.id] = { id: t.id, name: t.name, logo: t.logo, m: [] });
              e.m.push({ home: me === "home", gf: f.goals[me], ga: f.goals[op] });
            });
          });
        return teams;
      };
      const cur = build(curFx), prev = build(prevFx);
      const maxPlayed = Math.max(0, ...Object.values(cur).map(t => t.m.length));
      const n = Math.max(1, Math.min(parseInt(req.query.n) || maxPlayed || 1, 60));
      const stats = (list) => {
        const s = { p: list.length, points: 0, wins: 0, draws: 0, losses: 0, goalsfor: 0, goalsagainst: 0, cleansheets: 0, fts: 0, btts: 0, over25: 0, homepts: 0, awaypts: 0 };
        list.forEach(x => {
          const pts = x.gf > x.ga ? 3 : x.gf === x.ga ? 1 : 0;
          s.points += pts; if (x.home) s.homepts += pts; else s.awaypts += pts;
          if (pts === 3) s.wins++; else if (pts === 1) s.draws++; else s.losses++;
          s.goalsfor += x.gf; s.goalsagainst += x.ga;
          if (x.ga === 0) s.cleansheets++;
          if (x.gf === 0) s.fts++;
          if (x.gf > 0 && x.ga > 0) s.btts++;
          if (x.gf + x.ga > 2.5) s.over25++;
        });
        s.goaldiff = s.goalsfor - s.goalsagainst;
        return s;
      };
      const rows = (src) => Object.values(src).map(t => ({ id: t.id, name: t.name, logo: t.logo, ...stats(t.m.slice(0, n)) }));
      res.setHeader("Cache-Control", "s-maxage=1800, stale-while-revalidate=600");
      return res.status(200).json({ n, season: lg.season, cur: rows(cur), prev: prevFx ? rows(prev) : [], prevMissing: !prevFx });
    } catch (err) {
      return res.status(200).json({ error: err.message });
    }
  }

  if (mode === "teamform") {
    if (!teamId) return res.status(400).json({ error: "teamId required" });
    const hdr = { "x-apisports-key": apiKey };
    const getJson = async path => {
      const r = await fetch(`https://v3.football.api-sports.io/${path}`, { headers: hdr });
      if (!r.ok) throw new Error(`API-Football ${r.status}`);
      const d = await r.json();
      const errs = Array.isArray(d.errors) ? d.errors.length : Object.keys(d.errors || {}).length;
      if (errs > 0) throw new Error(`API-Football: ${JSON.stringify(d.errors)}`);
      return d.response || [];
    };
    try {
      const n = Math.min(Math.max(parseInt(req.query.n, 10) || 5, 1), 10);
      const lg = LEAGUE_MAP[leagueId];
      let path = `fixtures?team=${teamId}&last=${n}`;
      if (lg) path += `&league=${lg.id}&season=${lg.season}`;
      const raw = await getJson(path);
      const done = raw
        .filter(f => ["FT", "AET", "PEN"].includes(f.fixture?.status?.short) && f.goals?.home != null && f.goals?.away != null)
        .sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date))
        .slice(-n);
      let team = null;
      const matches = done.map(f => {
        const isHome = String(f.teams?.home?.id) === String(teamId);
        const mine = isHome ? f.teams.home : f.teams.away;
        const opp = isHome ? f.teams.away : f.teams.home;
        team = team || { id: mine?.id, name: mine?.name, logo: mine?.logo };
        const gf = isHome ? f.goals.home : f.goals.away;
        const ga = isHome ? f.goals.away : f.goals.home;
        return {
          id: f.fixture?.id, date: f.fixture?.date, comp: f.league?.name, home: isHome,
          opp: { id: opp?.id, name: opp?.name, logo: opp?.logo },
          gf, ga, res: gf > ga ? "W" : gf < ga ? "L" : "D",
          pens: f.fixture?.status?.short === "PEN",
        };
      });
      if (String(req.query.stats || "1") !== "0" && matches.length) {
        const num = v => { const x = parseInt(String(v ?? "").replace(/[^0-9]/g, ""), 10); return Number.isFinite(x) ? x : null; };
        const find = (arr, type) => (arr || []).find(x => String(x.type).toLowerCase() === type)?.value;
        const results = await Promise.allSettled(matches.map(m => getJson(`fixtures/statistics?fixture=${m.id}`)));
        results.forEach((r, i) => {
          if (r.status !== "fulfilled" || !r.value.length) return;
          const mine = r.value.find(t => String(t.team?.id) === String(teamId));
          if (!mine) return;
          const xg = parseFloat(find(mine.statistics, "expected_goals"));
          matches[i].stats = {
            shots: num(find(mine.statistics, "total shots")),
            sot: num(find(mine.statistics, "shots on goal")),
            poss: num(find(mine.statistics, "ball possession")),
            corners: num(find(mine.statistics, "corner kicks")),
            xg: Number.isFinite(xg) ? xg : null,
          };
        });
      }
      res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=300");
      return res.status(200).json({ team, matches });
    } catch (err) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: err.message });
    }
  }

  if (mode === "teamshots") {
    if (!teamId) return res.status(400).json({ error: "teamId required" });
    const lg = LEAGUE_MAP[leagueId];
    if (!lg) return res.status(400).json({ error: "Unknown league" });
    const hdr = { "x-apisports-key": apiKey };
    const getJson = async path => {
      const r = await fetch(`https://v3.football.api-sports.io/${path}`, { headers: hdr });
      if (!r.ok) throw new Error(`API-Football ${r.status}`);
      const d = await r.json();
      const errs = Array.isArray(d.errors) ? d.errors.length : Object.keys(d.errors || {}).length;
      if (errs > 0) throw new Error(`API-Football: ${JSON.stringify(d.errors)}`);
      return d.response || [];
    };
    try {
      const ids = String(req.query.ids || "").split(",").map(x => parseInt(x, 10)).filter(Boolean).slice(0, 12);
      if (!ids.length) {
        const season = req.query.season || lg.season;
        const fx = await getJson(`fixtures?league=${lg.id}&season=${season}&team=${teamId}&status=FT-AET-PEN`);
        res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=600");
        return res.status(200).json({ fixtures: fx.map(f => f.fixture?.id).filter(Boolean) });
      }
      const num = v => { const n = parseInt(String(v ?? "0").replace(/[^0-9]/g, ""), 10); return Number.isFinite(n) ? n : 0; };
      const stat = (arr, type) => num((arr || []).find(x => String(x.type).toLowerCase() === type)?.value);
      const out = {}, failed = [];
      const results = await Promise.allSettled(ids.map(id => getJson(`fixtures/statistics?fixture=${id}`)));
      results.forEach((r, i) => {
        if (r.status !== "fulfilled" || !r.value.length) return failed.push(ids[i]);
        const mine = r.value.find(t => String(t.team?.id) === String(teamId));
        const theirs = r.value.find(t => String(t.team?.id) !== String(teamId));
        if (!mine) return failed.push(ids[i]);
        out[ids[i]] = [
          stat(mine.statistics, "total shots"), stat(mine.statistics, "shots on goal"),
          theirs ? stat(theirs.statistics, "total shots") : 0, theirs ? stat(theirs.statistics, "shots on goal") : 0,
        ];
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ stats: out, failed });
    } catch (err) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: err.message });
    }
  }

  // ── Team trajectory: one team's domestic league record, last N seasons ──
  // /api/team-stats?mode=teamtrajectory&teamId=33&years=5
  // Per season: league, position, points, W/D/L, goals, clean sheets.
  // 3 API calls per season (leagues, teams/statistics, standings), run in parallel across seasons.
  // ── Gameweek top rated players, by position (Gameweek Top Rated card) ──
  // /api/team-stats?mode=gameweekratings&leagueId=pl            (latest finished round)
  // /api/team-stats?mode=gameweekratings&leagueId=pl&gw=18      (a chosen round number)
  // Calls: 1 round list, 1 current round, 1 to 3 fixture lists, then 1 per finished match (about 10 in a full round).
  if (mode === "gameweekratings") {
    const lg = LEAGUE_MAP[leagueId];
    if (!lg) return res.status(400).json({ error: "Unknown league" });
    const hdr = { "x-apisports-key": apiKey };
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    // A rate-limited call answers HTTP 200 with an errors object, so it is retried instead of read as "no data".
    const getRaw = async path => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetch(`https://v3.football.api-sports.io/${path}`, { headers: hdr });
          if (r.ok) {
            const d = await r.json();
            const errs = Array.isArray(d.errors) ? d.errors.length : Object.keys(d.errors || {}).length;
            if (!errs) return d.response || [];
          }
        } catch {}
        await sleep(500 * (attempt + 1));
      }
      throw new Error("API-Football unavailable");
    };
    const DONE = new Set(["FT", "AET", "PEN"]);
    const SETTLED = new Set(["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"]);
    try {
      const base = `league=${lg.id}&season=${lg.season}`;
      const rounds = await getRaw(`fixtures/rounds?${base}`);
      const fxOf = r => getRaw(`fixtures?${base}&round=${encodeURIComponent(r)}`);
      let round = null, fixtures = [];
      const gw = parseInt(req.query.gw, 10);
      if (gw) {
        round = rounds.find(r => new RegExp(`(^|\\D)${gw}$`).test(String(r))) || null;
        if (!round) return res.status(200).json({ available: false, reason: "Round not found" });
        fixtures = await fxOf(round);
      } else {
        const cur = (await getRaw(`fixtures/rounds?${base}&current=true`))[0];
        let idx = rounds.indexOf(cur);
        if (idx < 0) idx = rounds.length - 1;
        // Newest round first: use the latest round where every match is settled and at least one was played.
        for (let k = idx; k >= Math.max(0, idx - 4); k--) {
          const fx = await fxOf(rounds[k]);
          if (fx.length && fx.every(f => SETTLED.has(f.fixture?.status?.short)) && fx.some(f => DONE.has(f.fixture?.status?.short))) {
            round = rounds[k]; fixtures = fx; break;
          }
        }
      }
      const played = fixtures.filter(f => DONE.has(f.fixture?.status?.short));
      if (!round || !played.length) return res.status(200).json({ available: false, reason: "No finished round yet" });

      const entries = [];
      const all = []; // every player who played, with the full stat line (Gameweek Stats card)
      let failed = 0;
      for (let i = 0; i < played.length; i += 5) {
        const batch = played.slice(i, i + 5);
        const got = await Promise.all(batch.map(async f => {
          try { return { f, teams: await getRaw(`fixtures/players?fixture=${f.fixture.id}`) }; } catch { failed++; return null; }
        }));
        for (const g of got) {
          if (!g) continue;
          const { f, teams } = g;
          const h = f.teams?.home?.name, a = f.teams?.away?.name, hg = f.goals?.home, ag = f.goals?.away;
          for (const t of teams) {
            for (const p of (t.players || [])) {
              const st = p.statistics?.[0] || {};
              const gm = st.games || {};
              const rating = parseFloat(gm.rating);
              const minutes = gm.minutes || 0;
              if (minutes > 0) {
                all.push({
                  id: p.player?.id, name: p.player?.name, photo: p.player?.photo,
                  team: t.team?.name, teamLogo: t.team?.logo, position: gm.position, minutes, rating: isNaN(rating) ? null : rating,
                  goals: st.goals?.total || 0, assists: st.goals?.assists || 0, saves: st.goals?.saves || 0, conceded: st.goals?.conceded || 0,
                  shots: st.shots?.total || 0, shotsOn: st.shots?.on || 0, keyPasses: st.passes?.key || 0, passes: st.passes?.total || 0,
                  tackles: st.tackles?.total || 0, interceptions: st.tackles?.interceptions || 0, blocks: st.tackles?.blocks || 0,
                  duelsWon: st.duels?.won || 0, takeOns: st.dribbles?.success || 0, fouled: st.fouls?.drawn || 0, fouls: st.fouls?.committed || 0,
                  yellow: st.cards?.yellow || 0, red: st.cards?.red || 0, penScored: st.penalty?.scored || 0, penSaved: st.penalty?.saved || 0,
                });
              }
              if (isNaN(rating) || minutes < 45) continue;
              entries.push({
                id: p.player?.id, name: p.player?.name, photo: p.player?.photo,
                team: t.team?.name, teamLogo: t.team?.logo,
                position: gm.position, rating, minutes,
                goals: p.statistics?.[0]?.goals?.total || 0, assists: p.statistics?.[0]?.goals?.assists || 0,
                match: `${h} ${hg}-${ag} ${a}`,
              });
            }
          }
        }
      }
      const rank = (a, b) => b.rating - a.rating || (b.goals + b.assists) - (a.goals + a.assists) || b.minutes - a.minutes;
      const top = pos => entries.filter(e => e.position === pos).sort(rank).slice(0, 5);
      const m = /(\d+)\s*$/.exec(String(round));
      const complete = failed === 0;
      res.setHeader("Cache-Control", complete ? "public, s-maxage=1800, stale-while-revalidate=1800" : "public, s-maxage=30");
      return res.status(200).json({
        available: true, round, label: m ? `Gameweek ${m[1]}` : String(round),
        matches: played.length, totalMatches: fixtures.length, failedMatches: failed,
        goalkeepers: top("G"), defenders: top("D"), midfielders: top("M"), attackers: top("F"),
        players: all,
        results: played.map(f => ({ home: f.teams?.home?.name, away: f.teams?.away?.name, homeLogo: f.teams?.home?.logo, awayLogo: f.teams?.away?.logo, hg: f.goals?.home, ag: f.goals?.away })),
      });
    } catch (err) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ available: false, error: err.message });
    }
  }

  // ── Friday Picks: suggested result for each match from the teams' home and away league records ──
  // /api/team-stats?mode=fridaypicks&matches=[["Home","Away"],...]
  // Per match: find both teams, find their domestic league, read that league table once (home and away splits for every team)
  // and compare the home side's HOME record with the away side's AWAY record. About 3 calls per match plus 1 per league.
  if (mode === "fridaypicks") {
    const hdr = { "x-apisports-key": apiKey };
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const getRaw = async path => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetch(`https://v3.football.api-sports.io/${path}`, { headers: hdr });
          if (r.ok) {
            const d = await r.json();
            const errs = Array.isArray(d.errors) ? d.errors.length : Object.keys(d.errors || {}).length;
            if (!errs) return d.response || [];
          }
        } catch {}
        await sleep(500 * (attempt + 1));
      }
      throw new Error("API-Football unavailable");
    };
    let pairs = [];
    try { pairs = JSON.parse(req.query.matches || "[]"); } catch { return res.status(400).json({ error: "matches must be JSON" }); }
    pairs = (Array.isArray(pairs) ? pairs : []).filter(p => Array.isArray(p) && p[0] && p[1]).slice(0, 16);
    if (!pairs.length) return res.status(400).json({ error: "matches required" });
    const now = new Date();
    const season = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const ALIAS = {
      "qpr": "Queens Park Rangers", "man utd": "Manchester United", "man united": "Manchester United", "man city": "Manchester City",
      "spurs": "Tottenham", "wolves": "Wolverhampton Wanderers", "west brom": "West Bromwich Albion", "nottm forest": "Nottingham Forest",
      "nott m forest": "Nottingham Forest", "sheff utd": "Sheffield United", "sheff wed": "Sheffield Wednesday", "leeds": "Leeds United",
      "brighton": "Brighton", "newcastle": "Newcastle", "preston": "Preston North End", "bristol city": "Bristol City", "birmingham": "Birmingham",
      "cardiff": "Cardiff", "stoke": "Stoke", "hull": "Hull", "norwich": "Norwich", "blackburn": "Blackburn", "boro": "Middlesbrough",
      "atletico madrid": "Atletico Madrid", "inter": "Inter", "ac milan": "AC Milan", "psg": "Paris Saint Germain",
    };
    const teamCache = new Map();
    const findTeam = async name => {
      const key = norm(name);
      if (teamCache.has(key)) return teamCache.get(key);
      const q = ALIAS[key] || name;
      let out = null;
      try {
        const list = (await getRaw(`teams?search=${encodeURIComponent(q)}`)).filter(t => !t.team?.national && !/( w| u\d+| ii| women)$/i.test(t.team?.name || ""));
        const qn = norm(q);
        const hit = list.find(t => norm(t.team.name) === qn)
          || list.find(t => norm(t.team.name).startsWith(qn) || (qn.startsWith(norm(t.team.name)) && norm(t.team.name).length >= 4))
          || list.find(t => norm(t.team.name).includes(qn));
        if (hit) out = { id: hit.team.id, name: hit.team.name, logo: hit.team.logo };
      } catch {}
      teamCache.set(key, out);
      return out;
    };
    const names = [...new Set(pairs.flat().map(String))];
    for (let i = 0; i < names.length; i += 6) {
      await Promise.all(names.slice(i, i + 6).map(findTeam));
      await sleep(150);
    }
    const leagueOfTeam = new Map();
    const domesticLeague = async teamId => {
      if (leagueOfTeam.has(teamId)) return leagueOfTeam.get(teamId);
      let out = null;
      try {
        const lgs = await getRaw(`leagues?team=${teamId}&season=${season}`);
        const dom = lgs.filter(x => x.league?.type === "League");
        const pick = dom.find(x => !/champions|europa|conference|libertadores|sudamericana|afc|caf/i.test(x.league?.name || "")) || dom[0];
        if (pick) out = { id: pick.league.id, name: pick.league.name };
      } catch {}
      leagueOfTeam.set(teamId, out);
      return out;
    };
    const tableCache = new Map();
    const tableRows = async lid => {
      if (tableCache.has(lid)) return tableCache.get(lid);
      let rows = [];
      try {
        const t = await getRaw(`standings?league=${lid}&season=${season}`);
        rows = (t[0]?.league?.standings || []).filter(Array.isArray).flat();
      } catch {}
      tableCache.set(lid, rows);
      return rows;
    };
    const rowFor = (rows, id) => rows.filter(r => String(r.team?.id) === String(id)).sort((a, b) => (b.all?.played || 0) - (a.all?.played || 0))[0] || null;
    const rec = x => ({ p: x?.played || 0, w: x?.win || 0, d: x?.draw || 0, l: x?.lose || 0, gf: x?.goals?.for || 0, ga: x?.goals?.against || 0 });
    const txt = r => `W${r.w} D${r.d} L${r.l}`;
    const results = [];
    for (const [hn, an] of pairs) {
      const base = { home: hn, away: an, available: false };
      try {
        const [h, a] = [await findTeam(hn), await findTeam(an)];
        if (!h || !a) { results.push({ ...base, homeLogo: h?.logo || null, awayLogo: a?.logo || null, reason: "Team not found" }); continue; }
        const lg = await domesticLeague(h.id);
        if (!lg) { results.push({ ...base, homeLogo: h.logo, awayLogo: a.logo, reason: "No league table found" }); continue; }
        const rows = await tableRows(lg.id);
        const hr = rowFor(rows, h.id), ar = rowFor(rows, a.id);
        if (!hr || !ar) { results.push({ ...base, homeLogo: h.logo, awayLogo: a.logo, league: lg.name, reason: "Not in the same league table" }); continue; }
        const H = rec(hr.home), A = rec(ar.away);
        if (!H.p || !A.p) { results.push({ ...base, homeLogo: h.logo, awayLogo: a.logo, league: lg.name, reason: "Not enough games yet" }); continue; }
        const hppg = (3 * H.w + H.d) / H.p, appg = (3 * A.w + A.d) / A.p;
        const hgd = (H.gf - H.ga) / H.p, agd = (A.gf - A.ga) / A.p;
        const diff = (hppg - appg) + 0.35 * (hgd - agd);
        const pick = diff > 0.45 ? "H" : diff < -0.45 ? "A" : "D";
        const hx = (H.gf / H.p + A.ga / A.p) / 2, ax = (A.gf / A.p + H.ga / H.p) / 2;
        let gh = Math.round(hx), ga = Math.round(ax);
        if (pick === "H" && gh <= ga) gh = ga + 1;
        if (pick === "A" && ga <= gh) ga = gh + 1;
        if (pick === "D") { gh = ga = Math.round((hx + ax) / 2); }
        gh = Math.min(gh, 5); ga = Math.min(ga, 5);
        const abs = Math.abs(diff);
        results.push({
          home: hn, away: an, available: true, league: lg.name, leagueId: lg.id,
          homeLogo: h.logo, awayLogo: a.logo, homeName: h.name, awayName: a.name,
          pick, score: [gh, ga], conf: abs > 1 ? "strong" : abs > 0.45 ? "lean" : "tight", diff: Math.round(diff * 100) / 100,
          homeRec: H, awayRec: A, homeRecText: `Home ${txt(H)}`, awayRecText: `Away ${txt(A)}`,
          homePpg: Math.round(hppg * 100) / 100, awayPpg: Math.round(appg * 100) / 100,
          reason: `${h.name} ${hppg.toFixed(1)} pts per game at home, ${a.name} ${appg.toFixed(1)} away`,
        });
      } catch (e) {
        results.push({ ...base, reason: "Could not read the data" });
      }
    }
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=1800");
    return res.status(200).json({ season, results });
  }

  if (mode === "teamtrajectory") {
    if (!teamId) return res.status(400).json({ error: "teamId required" });
    const hdr = { "x-apisports-key": apiKey };
    // API-Football answers a rate-limited call with HTTP 200, an "errors" object and an empty response, so an empty
    // answer with errors is treated as a failure and retried with a short wait, instead of being read as "no data".
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const getRaw = async path => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetch(`https://v3.football.api-sports.io/${path}`, { headers: hdr });
          if (r.ok) {
            const d = await r.json();
            const errs = Array.isArray(d.errors) ? d.errors.length : Object.keys(d.errors || {}).length;
            if (!errs) return d.response;
          }
        } catch {}
        await sleep(500 * (attempt + 1));
      }
      throw new Error("API-Football unavailable");
    };
    const getJson = async path => (await getRaw(path)) || [];
    try {
      const years = Math.min(Math.max(parseInt(req.query.years, 10) || 5, 1), 6);
      const now = new Date();
      const currentSeason = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
      const seasons = Array.from({ length: years }, (_, i) => currentSeason - (years - 1 - i));
      let team = null;
      const rows = await Promise.all(seasons.map(async (season, idx) => {
        await sleep(idx * 250); // stagger so the calls do not arrive in one burst
        const label = `${season}-${String(season + 1).slice(-2)}`;
        const blank = { season, label, available: false };
        try {
          // The team's domestic league that season (type "League"; cups and European ties are skipped).
          const lgs = await getJson(`leagues?team=${teamId}&season=${season}`);
          const dom = lgs.filter(x => x.league?.type === "League");
          if (!dom.length) return blank;
          // If a team is in more than one league table, take the one that is not a continental competition.
          const pick = dom.find(x => !/champions|europa|conference|libertadores|sudamericana|afc|caf/i.test(x.league?.name || "")) || dom[0];
          const lid = pick.league.id;
          // Position comes from the full league table. Split leagues (e.g. the Scottish Premiership after 33 games)
          // return several tables: Regular Season, then a Championship Group and a Relegation Group. The table is never
          // read as standings[0]. Instead the FINAL tables are the groups where games played is highest; the team's
          // final position is its rank there (with the rank offset when a group restarts at 1), and its Regular Season
          // rank is kept separately so the card can show it only when it differs.
          // An empty answer (rate limit) is retried.
          const tableInfo = async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                const t = await getJson(`standings?league=${lid}&season=${season}`);
                const groups = (t[0]?.league?.standings || []).filter(g => Array.isArray(g) && g.length);
                if (!groups.length) throw new Error("empty");
                const maxPlayed = Math.max(...groups.flat().map(r => r.all?.played || 0));
                const finalGroups = groups.filter(g => g.some(r => (r.all?.played || 0) === maxPlayed));
                const mine = String(teamId);
                let position = null, offset = 0, ownGroup = null;
                for (const g of finalGroups) {
                  const row = g.find(r => String(r.team?.id) === mine);
                  if (row) { ownGroup = g; position = (row.rank > offset ? row.rank - offset : row.rank) + offset; break; }
                  offset += g.length;
                }
                if (position === null) throw new Error("team not in final table");
                // Regular season: a table where the team appears with fewer games played than the final one.
                let regularPosition = null;
                for (const g of groups) {
                  if (finalGroups.includes(g)) continue;
                  const row = g.find(r => String(r.team?.id) === mine);
                  if (row) { regularPosition = row.rank; break; }
                }
                // Gap to first: the best points total across the final tables minus this team's points.
                const finalRows = finalGroups.flat();
                const leaderPoints = Math.max(...finalRows.map(r => r.points || 0));
                const myRow = ownGroup.find(r => String(r.team?.id) === mine);
                return { position, regularPosition: regularPosition !== position ? regularPosition : null, gapToFirst: Math.max(leaderPoints - (myRow?.points || 0), 0), split: finalGroups.length > 1 || groups.length > 1 };
              } catch {}
              await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
            }
            return null;
          };
          const [stRes, rankRes] = await Promise.allSettled([
            getRaw(`teams/statistics?league=${lid}&season=${season}&team=${teamId}`).then(response => ({ response })),
            tableInfo(),
          ]);
          const s = stRes.status === "fulfilled" ? stRes.value.response : null;
          const played = s?.fixtures?.played?.total || 0;
          if (!s || played === 0) return blank;
          if (!team && s.team) team = { id: s.team.id, name: s.team.name, logo: s.team.logo };
          const info = rankRes.status === "fulfilled" ? rankRes.value : null;
          const position = info ? info.position : null;
          const w = s.fixtures?.wins?.total || 0, d = s.fixtures?.draws?.total || 0, l = s.fixtures?.loses?.total || 0;
          const gf = s.goals?.for?.total?.total ?? null, ga = s.goals?.against?.total?.total ?? null;
          const pts = w * 3 + d;
          return {
            season, label, available: true,
            league: pick.league.name, leagueId: lid, country: pick.country?.name || null,
            position, regularPosition: info ? info.regularPosition : null, gapToFirst: info ? info.gapToFirst : null, splitLeague: info ? info.split : false, played, wins: w, draws: d, losses: l, points: pts,
            ppg: Math.round((pts / played) * 100) / 100,
            goalsFor: gf, goalsAgainst: ga,
            goalDiff: gf !== null && ga !== null ? gf - ga : null,
            gfpg: gf !== null ? Math.round((gf / played) * 100) / 100 : null,
            gapg: ga !== null ? Math.round((ga / played) * 100) / 100 : null,
            cleanSheets: s.clean_sheet?.total ?? null,
            failedToScore: s.failed_to_score?.total ?? null,
          };
        } catch { return blank; }
      }));
      // A response with a failed (blank) season must not be cached for an hour, or the blank is served to everyone.
      const complete = rows.slice(1).every(r => r.available); // the oldest of the 6 may be legitimately empty
      res.setHeader("Cache-Control", complete ? "public, s-maxage=3600, stale-while-revalidate=3600" : "public, s-maxage=30");
      return res.status(200).json({ team, seasons: rows });
    } catch (err) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: err.message });
    }
  }

  // ── Default: team season statistics ──
  if (!teamId) return res.status(400).json({ error: "teamId required" });

  const { apiLeagueId, season: rawSeason, noFallback } = req.query;
  let leagueApiId, leagueSeason;

  if (apiLeagueId && rawSeason) {
    // Raw mode — any of API-Football's 1000+ leagues, from leaguesearch results
    leagueApiId = apiLeagueId;
    leagueSeason = rawSeason;
  } else if (leagueId) {
    // Curated mode — our fixed shortlist
    const league = LEAGUE_MAP[leagueId];
    if (!league) return res.status(400).json({ error: "Unknown league" });
    leagueApiId = league.id;
    leagueSeason = league.season;
  } else {
    return res.status(400).json({ error: "leagueId or (apiLeagueId + season) required" });
  }

  try {
    let r = await fetch(`https://v3.football.api-sports.io/teams/statistics?league=${leagueApiId}&season=${leagueSeason}&team=${teamId}`, {
      headers: { "x-apisports-key": apiKey }
    });
    let data = await r.json();
    let s = data.response;
    let seasonUsed = leagueSeason;

    // If the current season has zero matches played, it likely hasn't kicked off yet —
    // automatically fall back to the previous season's completed stats instead.
    // Once real matches start being recorded, this will naturally switch back on its own.
    // Skipped entirely when noFallback=true is passed (used by the Current Season
    // tool, which should show live in-progress data — including zeros before
    // kickoff — rather than silently substituting last season's numbers).
    const playedCount = s?.fixtures?.played?.total || 0;
    if (playedCount === 0 && !apiLeagueId && noFallback !== "true") {
      const prevSeason = parseInt(leagueSeason) - 1;
      const fallbackR = await fetch(`https://v3.football.api-sports.io/teams/statistics?league=${leagueApiId}&season=${prevSeason}&team=${teamId}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const fallbackData = await fallbackR.json();
      if (fallbackData.response?.fixtures?.played?.total > 0) {
        s = fallbackData.response;
        seasonUsed = prevSeason;
      }
    }

    if (!s) return res.status(200).json({ available: false });

    // Fetch standings to get the team's actual league table position
    let position = null;
    try {
      const standingsR = await fetch(`https://v3.football.api-sports.io/standings?league=${leagueApiId}&season=${seasonUsed}`, {
        headers: { "x-apisports-key": apiKey }
      });
      const standingsData = await standingsR.json();
      const table = standingsData.response?.[0]?.league?.standings?.[0] || [];
      const teamRow = table.find(row => String(row.team?.id) === String(teamId));
      position = teamRow?.rank || null;
    } catch {}

    res.status(200).json({
      available: true,
      team: s.team?.name,
      logo: s.team?.logo,
      seasonUsed,
      // True when showing the season that's actually current right now — a
      // fallback to the previous (fully completed) season only happens when
      // the current one has no matches played yet. The frontend uses this
      // to label the card "Current Stats" vs "Final Stats" correctly,
      // instead of a hardcoded label that was wrong whenever no fallback
      // occurred (i.e. most of the time, for any season already underway).
      isCurrentSeason: seasonUsed === leagueSeason,
      position,
      form: s.form,
      played: s.fixtures?.played?.total,
      wins: s.fixtures?.wins?.total,
      draws: s.fixtures?.draws?.total,
      losses: s.fixtures?.loses?.total,
      goalsFor: s.goals?.for?.total?.total,
      goalsAgainst: s.goals?.against?.total?.total,
      cleanSheets: s.clean_sheet?.total,
      failedToScore: s.failed_to_score?.total,
      biggestWin: s.biggest?.wins?.total,
      biggestLoss: s.biggest?.loses?.total,
      avgGoalsFor: s.goals?.for?.average?.total,
      avgGoalsAgainst: s.goals?.against?.average?.total,
      goalIntervalsFor: s.goals?.for?.minute,
      goalIntervalsAgainst: s.goals?.against?.minute,
      // ── Everything else teams/statistics gives us ──
      home: {
        played: s.fixtures?.played?.home, wins: s.fixtures?.wins?.home, draws: s.fixtures?.draws?.home, losses: s.fixtures?.loses?.home,
        goalsFor: s.goals?.for?.total?.home, goalsAgainst: s.goals?.against?.total?.home, cleanSheets: s.clean_sheet?.home,
      },
      away: {
        played: s.fixtures?.played?.away, wins: s.fixtures?.wins?.away, draws: s.fixtures?.draws?.away, losses: s.fixtures?.loses?.away,
        goalsFor: s.goals?.for?.total?.away, goalsAgainst: s.goals?.against?.total?.away, cleanSheets: s.clean_sheet?.away,
      },
      streaks: { wins: s.biggest?.streak?.wins, draws: s.biggest?.streak?.draws, losses: s.biggest?.streak?.loses },
      biggestWinHome: s.biggest?.wins?.home, biggestWinAway: s.biggest?.wins?.away,
      biggestLossHome: s.biggest?.loses?.home, biggestLossAway: s.biggest?.loses?.away,
      mostScoredInGame: { home: s.biggest?.goals?.for?.home, away: s.biggest?.goals?.for?.away },
      mostConcededInGame: { home: s.biggest?.goals?.against?.home, away: s.biggest?.goals?.against?.away },
      penalty: { scored: s.penalty?.scored?.total, missed: s.penalty?.missed?.total, total: s.penalty?.total },
      cards: {
        yellow: Object.values(s.cards?.yellow || {}).reduce((a, b) => a + (b?.total || 0), 0),
        red: Object.values(s.cards?.red || {}).reduce((a, b) => a + (b?.total || 0), 0),
      },
      lateGoalsFor: ["76-90", "91-105", "106-120"].reduce((a, k) => a + (s.goals?.for?.minute?.[k]?.total || 0), 0),
      lateGoalsAgainst: ["76-90", "91-105", "106-120"].reduce((a, k) => a + (s.goals?.against?.minute?.[k]?.total || 0), 0),
      earlyGoalsFor: s.goals?.for?.minute?.["0-15"]?.total || 0,
      earlyGoalsAgainst: s.goals?.against?.minute?.["0-15"]?.total || 0,
      formations: (s.lineups || []).slice().sort((a, b) => (b.played || 0) - (a.played || 0)).slice(0, 3).map(l => ({ formation: l.formation, played: l.played })),
    });
  } catch (err) {
    res.status(200).json({ available: false, error: err.message });
  }
}
