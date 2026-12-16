import React, { useState, useRef, useEffect } from "react";
import DeepInsightsPanel from "./DeepInsightsPanel";
import MatchStatsCard, { buildStory } from "./MatchStatsCard";
import MatchdayCard from "./MatchdayCard";
import PicksReportCard, { PICK_OPTIONS, gradeRow } from "./PicksReportCard";

// Country name -> ISO code, for flag images (flagcdn.com) — covers national teams
const TEAM_FLAG_CODES = {
  "Mexico": "mx", "South Africa": "za", "Korea Republic": "kr", "Czechia": "cz",
  "Canada": "ca", "Bosnia and Herzegovina": "ba", "USA": "us", "Paraguay": "py",
  "Qatar": "qa", "Switzerland": "ch", "Brazil": "br", "Morocco": "ma",
  "Haiti": "ht", "Scotland": "gb-sct", "Australia": "au", "Türkiye": "tr",
  "Germany": "de", "Curaçao": "cw", "Netherlands": "nl", "Japan": "jp",
  "Côte d'Ivoire": "ci", "Ecuador": "ec", "Sweden": "se", "Tunisia": "tn",
  "Spain": "es", "Cabo Verde": "cv", "Belgium": "be", "Egypt": "eg",
  "Saudi Arabia": "sa", "Uruguay": "uy", "IR Iran": "ir", "New Zealand": "nz",
  "France": "fr", "Senegal": "sn", "Iraq": "iq", "Norway": "no",
  "Argentina": "ar", "Algeria": "dz", "Austria": "at", "Jordan": "jo",
  "Portugal": "pt", "Congo DR": "cd", "England": "gb-eng", "Croatia": "hr",
  "Ghana": "gh", "Panama": "pa", "Uzbekistan": "uz", "Colombia": "co",
};

// ─── New round head start (display + scoring) ──────────────────────────────
// Carried over from the previous LEAGUE round's top 5 into the round that
// starts on 2026-10-09: 1st 5 points, 2nd 3, 3rd 2, 4th and 5th 1 each.
// Players tied on a place each get that place's value (Lumifootballhub and
// TUSH tied 2nd, so 3 each; Monez and Hayzey FC tied 5th, so 1 each).
// Keyed by user id. Delete this table (set to {}) when the round after this
// one begins.
const ROUND_HEAD_START = {};  // previous round's carry-over bonuses removed: this round (from 09/10/2026) starts everyone at zero, same as the site board

// ─── Boards for the share-card tools (reusable) ─────────────────────────────
// One entry per contest board. Every card pull (fixtures table, start time, head
// start) and every default card name reads from here, so starting a new round is
// a one-place edit: change `startIso`, `name` and `endsText` below. Nothing else.
// The switch above the cards sets ACTIVE_BOARD, and the cards remount on change.
const BOARDS = {
  euro: {
    id: "euro", emoji: "🇪🇺", name: "Euro Cups", switchLabel: "Euro Cups board",
    fixturesTable: "euro_fixtures",
    startIso: "2026-10-12T00:00:00Z",          // keep in step with EURO_START_DATE in App.jsx and the SQL trigger
    endsText: "30 predictions across 2 weeks · Champions League & Europa League",
    headStart: false,
  },
  weekly: {
    id: "weekly", emoji: "🏅", name: "Weekly League", switchLabel: "Weekly league",
    fixturesTable: "leaderboard_fixtures",
    startIso: "2026-10-30T00:00:00Z",          // round opens Fri 00:00 UK (first match-day reveal); keep in step with App.jsx and the SQL trigger
    endsText: "Round ends Sunday 23:59 UK",// e.g. "Round 4 ends Sunday 23:59" once the next weekly round is set
    headStart: true,                           // ROUND_HEAD_START applies (set the table to {} when it expires)
  },
  monday: {
    id: "monday", emoji: "🌙", name: "Monday Night", switchLabel: "Monday Night board",
    fixturesTable: "monday_fixtures",
    startIso: "2026-11-02T00:00:00Z",          // keep in step with MONDAY_START_DATE in App.jsx
    endsText: "Leader after the night wins",
    headStart: false,
  },
  daily: {
    id: "daily", emoji: "📅", name: "Daily", switchLabel: "Daily board",
    fixturesTable: "daily_fixtures",
    startIso: "2026-11-01T00:00:00Z",          // keep in step with DAILY_START_DATE in App.jsx
    endsText: "Top 2 win the Daily round",
    headStart: false,
  },
};
let ACTIVE_BOARD = "euro";
const activeBoard = () => BOARDS[ACTIVE_BOARD] || BOARDS.euro;
const boardIsEuro = () => ACTIVE_BOARD === "euro";
const boardFxTable = () => activeBoard().fixturesTable;
const boardStartIso = () => new Date(activeBoard().startIso).toISOString();
const tieRank = (rows, i) => rows.findIndex(x => x.points === rows[i].points) + 1;
const rankColour = (n) => (n === 1 ? "#F5C518" : n === 2 ? "#cbd5e1" : n === 3 ? "#e39a5b" : "#818cf8");
// What the extra-points column should be called on the card: "Bonus" when every extra row on the board is a
// Bonus-match row, "Prem" when none are, "Prem+Bonus" for a mix. Set each time the board's points are fetched.
let BONUS_COLUMN = "Prem";
const bonusLabel = () => BONUS_COLUMN;
// "Prem+Bonus" is wider than the other labels, so its column needs more room or it runs into Pts.
const bonusColW = () => (BONUS_COLUMN === "Prem+Bonus" ? "78px" : "40px");
const bonusWord = () => (BONUS_COLUMN === "Bonus" ? "Bonus" : BONUS_COLUMN === "Prem+Bonus" ? "Premium and Bonus" : "Premium");
const fetchBonusById = async (supabase) => {
  const out = {};
  let nBonus = 0, nPrem = 0;
  try {
    const { data } = await supabase.from("bonus_points").select("user_id, points, reason").eq("board", activeBoard().id).gte("created_at", boardStartIso()); // only this round's Premium points
    (data || []).forEach(b => {
      out[b.user_id] = (out[b.user_id] || 0) + (b.points || 0);
      if (/^\s*bonus/i.test(b.reason || "")) nBonus++; else nPrem++;
    });
  } catch (e) { /* table missing: no bonus */ }
  BONUS_COLUMN = nBonus > 0 && nPrem === 0 ? "Bonus" : nBonus > 0 ? "Prem+Bonus" : "Prem";
  return out;
};
const boardWinners = () => (ACTIVE_BOARD === "daily" ? 2 : ACTIVE_BOARD === "monday" ? 1 : 5); // places that win on the active board
const boardWinBadge = () => (boardWinners() === 1 ? "Winner takes all" : `Top ${boardWinners()} win`);
const boardHeadStart = (id) => (activeBoard().headStart ? (ROUND_HEAD_START[id] || 0) : 0);
const boardRoundLabel = () => activeBoard().name;
const boardEndsText = () => activeBoard().endsText;
const boardTitle = (t) => `${activeBoard().name} ${t}`;

// ─── Past leaderboard rounds (display only) ──────────────────────────────────
// Saved round results come from the leaderboard_round_results table. If the
// table is missing or empty, these built-in results for the first two rounds
// are shown instead, so the section never breaks.
const FALLBACK_PAST_ROUNDS = [
  { label: "League round", rows: [
    { name: "Isaa", points: 76, exact: 3, outcome_only: 13, ou_hits: 22, preds: 30 },
    { name: "Lumifootballhub", points: 69, exact: 4, outcome_only: 9, ou_hits: 22, preds: 30 },
    { name: "TUSH", points: 69, exact: 3, outcome_only: 12, ou_hits: 18, preds: 30 },
    { name: "FAWAZ", points: 65, exact: 1, outcome_only: 15, ou_hits: 15, preds: 30 },
    { name: "Monez✨", points: 63, exact: 0, outcome_only: 15, ou_hits: 18, preds: 29 },
    { name: "Hayzey FC", points: 63, exact: 4, outcome_only: 10, ou_hits: 13, preds: 22 },
  ] },
  { label: "International break round", rows: [
    { name: "Mustee", points: 91, exact: 6, outcome_only: 14, ou_hits: 19, preds: 29 },
    { name: "Blockezekiel", points: 83, exact: 6, outcome_only: 12, ou_hits: 17, preds: 30 },
    { name: "Giant of London", points: 79, exact: 3, outcome_only: 16, ou_hits: 16, preds: 30 },
    { name: "That United Guy", points: 78, exact: 4, outcome_only: 13, ou_hits: 19, preds: 30 },
    { name: "Lumifootballhub", points: 78, exact: 2, outcome_only: 18, ou_hits: 14, preds: 30 },
    { name: "FAWAZ", points: 78, exact: 2, outcome_only: 17, ou_hits: 17, preds: 30 },
  ] },
];
// Groups table rows into rounds ordered oldest to newest.
const groupRounds = (data) => {
  const map = {};
  (data || []).forEach(r => {
    if (!map[r.round_label]) map[r.round_label] = { label: r.round_label, order: r.round_order, rows: [] };
    map[r.round_label].rows.push({ name: r.player_name, points: r.points, exact: r.exact, outcome_only: r.outcome_only, ou_hits: r.ou_hits, preds: r.preds });
  });
  return Object.values(map).sort((a, b) => a.order - b.order);
};
// Paid places are the top five places (ties share a place), with averages.
const summariseRound = (rows) => {
  const placed = rows.map(r => ({
    ...r,
    place: 1 + rows.filter(o => o.points > r.points).length,
    tie: rows.filter(o => o.points === r.points).length > 1,
  }));
  const paid = placed.filter(r => r.place <= 5).sort((a, b) => b.points - a.points);
  const n = paid.length || 1;
  const avg = (f) => paid.reduce((s, r) => s + f(r), 0) / n;
  return {
    paid,
    avgPoints: avg(r => r.points),
    avgExact: avg(r => r.exact),
    avgOutcomeOnly: avg(r => r.outcome_only),
    avgOU: avg(r => r.ou_hits),
    ptsE: avg(r => 5 * r.exact),
    ptsO: avg(r => 3 * r.outcome_only),
    ptsOU: avg(r => r.ou_hits),
    // Points not explained by exact, outcome and Over/Under hits, i.e. any head start.
    ptsHead: Math.max(0, avg(r => r.points) - avg(r => 5 * r.exact) - avg(r => 3 * r.outcome_only) - avg(r => r.ou_hits)),
  };
};
const signed = (d) => `${d >= 0 ? "+" : "-"}${Math.abs(d).toFixed(1)}`;

// ─── Shared mobile-safe download function ────────────────────────────────────
// Uses the Web Share API on devices that support it (iOS Safari/Chrome) since
// the standard `download` attribute doesn't reliably work on iOS — it just
// opens the image instead of saving it. Falls back to standard download link
// for desktop and any browser without Web Share file support.
async function downloadCardImage(cardElement, filename, bgColor = "#0a0a0f", transparent = false, scale = 2) {
  if (!cardElement) return;
  if (!window.html2canvas) {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
    document.head.appendChild(s);
    await new Promise((res, rej) => { s.onload = res; s.onerror = rej; });
  }
  // On phones the on-screen card is narrower than on desktop (viewport - 32px),
  // which squeezes flexible columns such as player names to nothing. Render the
  // downloaded copy at the full desktop card width so the image is identical.
  const CAPTURE_W = 460;
  const isGC = cardElement.hasAttribute && cardElement.hasAttribute("data-gc");
  if (isGC) cardElement.setAttribute("data-gc-capture", "1");
  let canvas;
  try {
    canvas = await window.html2canvas(cardElement, {
      backgroundColor: transparent ? null : bgColor, scale, useCORS: true, logging: false,
      ...(isGC ? { windowWidth: Math.max(window.innerWidth, 1024) } : {}),
      onclone: (doc) => {
        const el = doc.querySelector('[data-gc-capture="1"]');
        if (el) { el.style.width = CAPTURE_W + "px"; el.style.maxWidth = CAPTURE_W + "px"; el.style.minWidth = CAPTURE_W + "px"; }
      },
    });
  } finally {
    if (isGC) cardElement.removeAttribute("data-gc-capture");
  }

  if (navigator.canShare && navigator.share) {
    try {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch {
      // User cancelled share sheet, or share failed — fall through to standard download
    }
  }

  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

const LEAGUE_OPTIONS = [
  { id: "wc2026", label: "FIFA World Cup 2026" },
  { id: "pl",     label: "Premier League" },
  { id: "laliga", label: "La Liga" },
  { id: "seriea", label: "Serie A" },
  { id: "bundesliga", label: "Bundesliga" },
  { id: "ligue1", label: "Ligue 1" },
  { id: "ucl",    label: "Champions League" },
  { id: "uel",    label: "Europa League" },
  { id: "uefanationsleague", label: "UEFA Nations League" },
  { id: "afconqualifiers", label: "AFCON Qualification" },
  { id: "facup",  label: "FA Cup" },
  { id: "copadelrey", label: "Copa del Rey" },
  { id: "afcon",  label: "AFCON" },
  { id: "copamerica", label: "Copa America" },
  { id: "communityshield", label: "Community Shield" },
  { id: "leaguecup", label: "EFL Cup (League Cup)" },
  { id: "dflsupercup", label: "DFL-Supercup" },
  { id: "tropheedeschampions", label: "Trophée des Champions" },
  { id: "supercoppa", label: "Supercoppa Italiana" },
  { id: "championship", label: "Championship" },
  { id: "segunda", label: "Segunda División" },
  { id: "ligue2", label: "Ligue 2" },
  { id: "bundesliga2", label: "2. Bundesliga" },
  { id: "serieb", label: "Serie B" },
  { id: "npfl", label: "NPFL" },
  { id: "scotprem", label: "Scotland Premiership" },
  { id: "primeiraliga", label: "Primeira Liga (Portugal)" },
  { id: "eredivisie", label: "Eredivisie (Netherlands)" },
  { id: "belgianpro", label: "Belgian Pro League" },
  { id: "austrianbl", label: "Austrian Bundesliga" },
  { id: "superleaguegr", label: "Super League Greece" },
  { id: "superlig", label: "Süper Lig (Turkey)" },
  { id: "ukraine", label: "Ukrainian Premier League" },
  { id: "swisssl", label: "Swiss Super League" },
  { id: "czechfl", label: "Czech First League" },
  { id: "croatiahnl", label: "Croatian HNL" },
  { id: "danishsl", label: "Danish Superliga" },
  { id: "eliteserien", label: "Eliteserien (Norway)" },
  { id: "serbiasl", label: "Serbian SuperLiga" },
];

// ─── FIXTURE PICKER ──────────────────────────────────────────────────────────
function FixturePicker({ onSelect }) {
  const [leagueId, setLeagueId] = useState("wc2026");
  const [lastSeason, setLastSeason] = useState(false);
  const [fixtures, setFixtures] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    setLoading(true);
    setFixtures([]);
    // full=true pulls the whole season (past and future) rather than the
    // rolling "yesterday + next 25 days" window the default mode uses —
    // this picker is used by content-creation tools that need to look back
    // at completed matches well beyond a day or two after kickoff. The
    // optional season param lets this same picker browse last season's
    // fixtures instead of the current one, when that toggle is on.
    const params = new URLSearchParams({ leagueId, full: "true" });
    if (lastSeason) params.set("previousSeason", "true");
    fetch(`/api/fixtures?${params}`)
      .then(r => r.json())
      .then(d => setFixtures(d.fixtures || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [leagueId, lastSeason]);

  const getDateLabel = (dateStr) => {
    const now = new Date();
    const localDate = (d) => {
      const yr = d.getFullYear();
      const mo = String(d.getMonth()+1).padStart(2,"0");
      const dy = String(d.getDate()).padStart(2,"0");
      return `${yr}-${mo}-${dy}`;
    };
    const today = localDate(now);
    const yesterday = localDate(new Date(now.getTime() - 86400000));
    const tomorrow = localDate(new Date(now.getTime() + 86400000));
    if (dateStr === today) return "Today";
    if (dateStr === yesterday) return "Yesterday";
    if (dateStr === tomorrow) return "Tomorrow";
    return new Date(dateStr).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  };

  const filtered = search.trim()
    ? fixtures.filter(f => f.home.toLowerCase().includes(search.toLowerCase()) || f.away.toLowerCase().includes(search.toLowerCase()))
    : fixtures;

  // Today first, then upcoming days in date order, then finished days with the most
  // recent first. (The list used to run from the start of the season, so today's
  // matches were buried at the bottom.)
  const todayStr = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const groups = {};
  filtered.forEach(f => {
    if (!groups[f.date]) groups[f.date] = [];
    groups[f.date].push(f);
  });
  const rawDates = Object.keys(groups);
  const upcoming = rawDates.filter(d => d >= todayStr).sort();
  const earlier = rawDates.filter(d => d < todayStr).sort().reverse();
  const byDate = [...upcoming, ...earlier].map(d => [getDateLabel(d), groups[d]]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* League selector */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.map(l => (
          <button key={l.id} onClick={() => setLeagueId(l.id)} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px" }}>
            {l.label}
          </button>
        ))}
      </div>

      {/* Season toggle — lets any tool using this picker look back at last
          season's fixtures instead of only the current one. */}
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e2e8f0" }}>
        <input type="checkbox" checked={lastSeason} onChange={e => setLastSeason(e.target.checked)} />
        Last season
      </label>

      {/* Search */}
      <input
        placeholder="🔍 Search team..."
        value={search}
        onChange={e => setSearch(e.target.value)}
        style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 16, padding: "9px 14px", outline: "none", fontFamily: "inherit" }}
      />

      {loading && <div style={{ fontSize: 15, color: "#e2e8f0", textAlign: "center" }}>Loading fixtures...</div>}

      {/* Fixture list */}
      <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {byDate.map(([date, dateFixtures]) => (
          <div key={date}>
            <div style={{ fontSize: 13, color: date === "Today" ? "#4ade80" : date === "Yesterday" ? "#e2e8f0" : date === "Tomorrow" ? "#f59e0b" : "#444", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, padding: "6px 0 4px" }}>{date}</div>
            {dateFixtures.map((f, i) => (
              <div
                key={i}
                onClick={() => onSelect({ ...f, leagueId, leagueLabel: LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label })}
                style={{ background: "#13131f", border: "1px solid #1e1e30", borderRadius: 8, padding: "8px 12px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {f.homeLogo && <img src={f.homeLogo} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />}
                  <span style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{f.home}</span>
                </div>
                <div style={{ textAlign: "center", fontSize: 14 }}>
                  {f.status === "finished"
                    ? <span style={{ color: "#e2e8f0", fontWeight: 800 }}>{f.score.home}-{f.score.away}</span>
                    : f.status === "live"
                    ? <span style={{ color: "#ef4444", fontWeight: 700 }}>🔴 LIVE</span>
                    : <span style={{ color: "#e2e8f0" }}>{new Date(f.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} BST</span>
                  }
                  <div style={{ fontSize: 12, color: "#333", marginTop: 2 }}>{formatRound(f.round)}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{f.away}</span>
                  {f.awayLogo && <img src={f.awayLogo} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const LEAGUE_LOGOS = {
  wc2026:     "https://media.api-sports.io/football/leagues/1.png",
  pl:         "https://media.api-sports.io/football/leagues/39.png",
  laliga:     "https://media.api-sports.io/football/leagues/140.png",
  seriea:     "https://media.api-sports.io/football/leagues/135.png",
  bundesliga: "https://media.api-sports.io/football/leagues/78.png",
  ligue1:     "https://media.api-sports.io/football/leagues/61.png",
  ucl:        "https://media.api-sports.io/football/leagues/2.png",
};

// API-Football's round strings are often raw internal labels like
// "Regular Season - 1" rather than something a viewer would recognize —
// this converts the common pattern into "Matchday N", and falls back to
// showing the original string untouched for anything that doesn't match
// (cup rounds like "Quarter-finals" are already readable as-is).
function formatRound(round) {
  if (!round) return "";
  const match = round.match(/Regular Season\s*-\s*(\d+)/i);
  if (match) return `Matchday ${match[1]}`;
  return round;
}

// Kick-off from the API as UK date and time, ready to drop into a card.
function ukKickoff(iso) {
  const dt = new Date(iso);
  return {
    date: dt.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" }),
    time: dt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }),
  };
}

const ratingColor = (r) => {
  const n = parseFloat(r);
  if (!n) return "#e2e8f0";
  if (n >= 8) return "#4ade80";
  if (n >= 7) return "#f59e0b";
  if (n >= 6) return "#f97316";
  return "#f87171";
};

function StatRow({ label, home, away, icon }) {
  const h = parseFloat(home) || 0;
  const a = parseFloat(away) || 0;
  const total = h + a || 1;
  const homePct = Math.round((h / total) * 100);
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 17, fontWeight: 800, color: "#4ade80", minWidth: 36 }}>{home ?? "0"}</span>
        <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 600, textTransform: "uppercase", letterSpacing: 1 }}>{icon && icon + " "}{label}</span>
        <span style={{ fontSize: 17, fontWeight: 800, color: "#f59e0b", minWidth: 36, textAlign: "right" }}>{away ?? "0"}</span>
      </div>
      <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${homePct}%`, background: "#4ade80" }} />
        <div style={{ width: `${100 - homePct}%`, background: "#f59e0b", opacity: 0.5 }} />
      </div>
    </div>
  );
}

// Shared shell for every card. Dark cards get the Man of the Match look: warm dark background, soft gold glow behind the
// header, brand accent bar and a gold ring around the logo. Everything is solid colour, gradient and box-shadow only,
// because html2canvas (used for downloads) drops blur filters, gradient text and inset shadows.
function GraphicCard({ children, cardRef, label, light = false, accent = "251,191,36", maxW = 460 }) {
  return (
    <div>
      <div
        ref={cardRef}
        data-gc="1"
        style={{
          background: light ? "#ffffff" : "linear-gradient(160deg, #181205 0%, #0b0b13 55%, #090c0a 100%)",
          border: light ? "1px solid #e5e5e5" : "1px solid #2e2610",
          borderRadius: 16,
          overflow: "hidden",
          position: "relative",
          fontFamily: "'Inter',sans-serif",
          width: "100%",
          maxWidth: typeof window !== "undefined" ? Math.min(maxW, window.innerWidth - 32) : maxW,
          margin: "0 auto",
        }}
      >
        {!light && <div style={{ position: "absolute", top: -110, left: "50%", marginLeft: -200, width: 400, height: 400, borderRadius: "50%", background: `radial-gradient(circle, rgba(${accent},0.20), transparent 65%)`, pointerEvents: "none", zIndex: 0 }} />}
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 4, background: "linear-gradient(90deg,#4ade80,#fbbf24,#a855f7)", zIndex: 2 }} />
        <div style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 2 }}>
          <img src="/deep433.jpg" alt="Deep433" crossOrigin="anonymous" style={{ width: 30, height: 30, borderRadius: "50%", objectFit: "cover", boxShadow: light ? "none" : "0 0 0 2px #fbbf24" }} />
        </div>
        <div style={{ position: "relative", zIndex: 1 }}>
          {children}
        </div>
      </div>
      <div style={{ fontSize: 13, color: "#e2e8f0", textAlign: "center", marginTop: 8 }}>{label}</div>
    </div>
  );
}

// ─── MATCH STATS GRAPHIC ────────────────────────────────────────────────────
// ─── Animated count-up hook ──────────────────────────────────────────────────
function useCountUp(target, duration = 900, trigger = true) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!trigger) { setValue(target); return; }
    let raf;
    const start = performance.now();
    const from = 0;
    const to = parseFloat(target) || 0;
    const tick = (now) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      setValue(from + (to - from) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, trigger]);
  return value;
}

// ─── Animated comparison bar (home vs away) ──────────────────────────────────
function AnimatedStatBar({ label, homeVal, awayVal, unit = "", animate }) {
  // Only render if at least one side actually has real data — the previous
  // `parseFloat(x) || 0` pattern silently turned a genuinely missing value
  // (null/undefined) into a displayed "0", identical to a real zero. That's
  // exactly how "0% Pass Accuracy" kept showing up even when the underlying
  // field simply wasn't returned for a fixture, rather than truly being 0.
  if ((homeVal === null || homeVal === undefined || homeVal === "") &&
      (awayVal === null || awayVal === undefined || awayVal === "")) {
    return null;
  }
  const hv = parseFloat(homeVal) || 0;
  const av = parseFloat(awayVal) || 0;
  const total = hv + av || 1;
  const homePct = (hv / total) * 100;
  const awayPct = 100 - homePct;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { const t = setTimeout(() => setExpanded(true), 60); return () => clearTimeout(t); }, []);
  const displayHv = useCountUp(hv, 900, animate);
  const displayAv = useCountUp(av, 900, animate);

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, gap: 6 }}>
        <span style={{ fontSize: 17, fontWeight: 900, color: "#4ade80", flexShrink: 0 }}>{displayHv.toFixed(unit === "%" ? 0 : (Number.isInteger(hv) ? 0 : 1))}{unit}</span>
        <span style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{label}</span>
        <span style={{ fontSize: 17, fontWeight: 900, color: "#f59e0b", flexShrink: 0 }}>{displayAv.toFixed(unit === "%" ? 0 : (Number.isInteger(av) ? 0 : 1))}{unit}</span>
      </div>
      <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden", background: "#1a1a24" }}>
        <div style={{ width: expanded ? `${homePct}%` : "0%", background: "#4ade80", transition: "width 0.9s cubic-bezier(0.16,1,0.3,1)" }} />
        <div style={{ width: expanded ? `${awayPct}%` : "0%", background: "#f59e0b", opacity: 0.6, transition: "width 0.9s cubic-bezier(0.16,1,0.3,1) 0.05s" }} />
      </div>
    </div>
  );
}

// ─── Bento box wrapper ────────────────────────────────────────────────────────
function BentoBox({ title, icon, color, children, span, light = false }) {
  return (
    <div style={{
      background: light ? "#f8f8fa" : "#13131f",
      border: `1px solid ${color}${light ? "44" : "22"}`,
      borderRadius: 10,
      padding: "12px 14px",
      gridColumn: span ? "span " + span : undefined,
      minWidth: 0,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10, minWidth: 0 }}>
        <span style={{ fontSize: 15, flexShrink: 0 }}>{icon}</span>
        <span style={{ fontSize: 14, color, fontWeight: 800, textTransform: "uppercase", letterSpacing: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
      </div>
      {children}
    </div>
  );
}

// ─── LEAGUE TABLE ─────────────────────────────────────────────────────────
const LEAGUE_TABLE_OPTIONS = [
  { id: "pl", label: "Premier League" },
  { id: "laliga", label: "La Liga" },
  { id: "seriea", label: "Serie A" },
  { id: "bundesliga", label: "Bundesliga" },
  { id: "ligue1", label: "Ligue 1" },
  { id: "championship", label: "Championship" },
  { id: "ligue2", label: "Ligue 2" },
  { id: "bundesliga2", label: "2. Bundesliga" },
  { id: "serieb", label: "Serie B" },
  { id: "segunda", label: "Segunda División" },
  { id: "scotprem", label: "Scotland Premiership" },
  { id: "npfl", label: "NPFL" },
];

// ─── WATCH ALONG POSTER ───────────────────────────────────────────────────
function WatchAlongPosterGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);

  const [homeSearch, setHomeSearch] = useState("");
  const [homeSuggestions, setHomeSuggestions] = useState([]);
  const [homeTeam, setHomeTeam] = useState(null);

  const [awaySearch, setAwaySearch] = useState("");
  const [awaySuggestions, setAwaySuggestions] = useState([]);
  const [awayTeam, setAwayTeam] = useState(null);

  const [competition, setCompetition] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [kickoffTime, setKickoffTime] = useState("");
  const [ctaText, setCtaText] = useState("Tune in, drop your predictions, and be part of the conversation live.");
  const [picks, setPicks] = useState(["Correct Score?", "First Goal Scorer?", "Total Yellow Cards?", "Total Corners?"]);

  const updatePick = (slot, name) => {
    setPicks(prev => prev.map((p, i) => i === slot ? name : p));
  };
  const selectedCategories = picks.map(name => PREDICTION_CATEGORY_POOL.find(c => c.name === name)).filter(Boolean);

  const searchTeam = async (query, setSearch, setSuggestions) => {
    setSearch(query);
    if (query.length < 3) { setSuggestions([]); return; }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(d.teams || []);
    } catch {}
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-watchalong-${homeTeam?.name}-vs-${awayTeam?.name}.png`, "#0a0f2e", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const ready = homeTeam && awayTeam;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Listen Along Space poster + Predict & Win categories, combined in one card — search both teams, fill in details, pick 4 categories, download to post.</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div style={{ position: "relative" }}>
          <input
            value={homeSearch}
            onChange={e => searchTeam(e.target.value, setHomeSearch, setHomeSuggestions)}
            placeholder="Home team..."
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          />
          {homeSuggestions.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
              {homeSuggestions.map(t => (
                <div key={t.id} onClick={() => { setHomeTeam(t); setHomeSuggestions([]); setHomeSearch(t.name); }} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                  {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                  {t.name}
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ position: "relative" }}>
          <input
            value={awaySearch}
            onChange={e => searchTeam(e.target.value, setAwaySearch, setAwaySuggestions)}
            placeholder="Away team..."
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          />
          {awaySuggestions.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
              {awaySuggestions.map(t => (
                <div key={t.id} onClick={() => { setAwayTeam(t); setAwaySuggestions([]); setAwaySearch(t.name); }} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                  {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                  {t.name}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <input value={competition} onChange={e => setCompetition(e.target.value)} placeholder="Competition (e.g. Premier League)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <input value={matchDate} onChange={e => setMatchDate(e.target.value)} placeholder="Date (e.g. Saturday 23 Aug)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
        <input value={kickoffTime} onChange={e => setKickoffTime(e.target.value)} placeholder="Kickoff (e.g. 3:00 PM BST)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
      </div>

      <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginTop: 4 }}>Pick 4 prediction categories</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {picks.map((pick, slot) => {
          const available = PREDICTION_CATEGORY_POOL.filter(c => c.name === pick || !picks.includes(c.name));
          return (
            <select
              key={slot}
              value={pick}
              onChange={e => updatePick(slot, e.target.value)}
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            >
              {available.map(c => (
                <option key={c.name} value={c.name}>{c.icon} {c.name}</option>
              ))}
            </select>
          );
        })}
      </div>

      <input value={ctaText} onChange={e => setCtaText(e.target.value)} placeholder="Call to action" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      {ready && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{
              padding: "44px 24px 32px",
              background: "linear-gradient(160deg, #0a0f2e, #1a1a3a)",
              textAlign: "center",
            }}>
              <div style={{ fontSize: 17, color: "#fbbf24", fontWeight: 900, textTransform: "uppercase", letterSpacing: 2, marginBottom: 8 }}>🎙️ Listen Along</div>
              {competition && <div style={{ fontSize: 15, color: "#94a3b8", marginBottom: 22 }}>{competition}</div>}

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 22, marginBottom: 22 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: 100 }}>
                  {homeTeam.logo && <img src={homeTeam.logo} alt="" crossOrigin="anonymous" style={{ width: 64, height: 64, objectFit: "contain" }} />}
                  <span style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0" }}>{homeTeam.name}</span>
                </div>
                <div style={{ fontSize: 24, fontWeight: 900, color: "#818cf8" }}>VS</div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: 100 }}>
                  {awayTeam.logo && <img src={awayTeam.logo} alt="" crossOrigin="anonymous" style={{ width: 64, height: 64, objectFit: "contain" }} />}
                  <span style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0" }}>{awayTeam.name}</span>
                </div>
              </div>

              {(matchDate || kickoffTime) && (
                <div style={{ fontSize: 18, color: "#e2e8f0", fontWeight: 800, marginBottom: 22 }}>
                  {matchDate}{matchDate && kickoffTime ? " · " : ""}{kickoffTime}
                </div>
              )}

              {selectedCategories.length > 0 && (
                <div style={{ textAlign: "left", marginBottom: 20 }}>
                  <div style={{ fontSize: 15, fontWeight: 900, textAlign: "center", marginBottom: 12, textTransform: "uppercase", letterSpacing: 1, background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>🎯 Predict & Win</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {selectedCategories.map((c, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(74,222,128,0.08)", border: "1.5px solid rgba(74,222,128,0.3)", borderRadius: 10, padding: "10px 14px" }}>
                        <span style={{ fontSize: 18 }}>{c.icon}</span>
                        <span style={{ fontSize: 14, color: "#f0f0f0", fontWeight: 800 }}>{c.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                <div style={{ flex: 1, textAlign: "center", background: "rgba(74,222,128,0.12)", border: "1px solid rgba(74,222,128,0.35)", borderRadius: 8, padding: "9px 6px" }}>
                  <span style={{ fontSize: 12.5, color: "#4ade80", fontWeight: 900 }}>✅ FREE ENTRY</span>
                </div>
                <div style={{ flex: 1, textAlign: "center", background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.35)", borderRadius: 8, padding: "9px 6px" }}>
                  <span style={{ fontSize: 12.5, color: "#fbbf24", fontWeight: 900 }}>🏆 WINNERS ON STAGE</span>
                </div>
              </div>

              {ctaText && <div style={{ fontSize: 16, fontWeight: 800, color: "#4ade80" }}>{ctaText}</div>}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// Zone conventions by competition tier. Bottom-3 relegation is treated as a
// safe default across leagues; European slots only apply to top-flight
// leagues, and promotion/playoff zones only to the second-tier leagues.
// Exact spots vary slightly by season/league (e.g. Bundesliga's 16th-place
// playoff) — this is a reasonable default for a social graphic, not a
// competition-rules engine.
const TOP_FLIGHT_LEAGUES = ["pl", "laliga", "seriea", "bundesliga", "ligue1"];
const SECOND_TIER_LEAGUES = ["championship", "ligue2", "bundesliga2", "serieb", "segunda"];

function getZone(position, totalRows, leagueId) {
  const fromBottom = totalRows - position + 1;
  if (TOP_FLIGHT_LEAGUES.includes(leagueId)) {
    if (position <= 4) return { key: "ucl", color: "#4ade80", label: "Champions League" };
    if (position === 5) return { key: "uel", color: "#60a5fa", label: "Europa League" };
    if (fromBottom <= 3) return { key: "rel", color: "#f87171", label: "Relegation" };
    return null;
  }
  if (SECOND_TIER_LEAGUES.includes(leagueId)) {
    if (position <= 2) return { key: "promo", color: "#4ade80", label: "Automatic Promotion" };
    if (position <= 6) return { key: "playoff", color: "#fbbf24", label: "Playoffs" };
    if (fromBottom <= 3) return { key: "rel", color: "#f87171", label: "Relegation" };
    return null;
  }
  if (fromBottom <= 3) return { key: "rel", color: "#f87171", label: "Relegation" };
  return null;
}

function FormDots({ form, size = 13, gap = 2, fs = 8, ringLatest = false }) {
  if (!form) return <span style={{ fontSize: 10, color: "#444" }}>—</span>;
  const results = form.slice(-5).split("");
  const style = (r) => {
    if (r === "W") return { background: "#4ade80", color: "#0a0f0a" };
    if (r === "L") return { background: "#f87171", color: "#0a0f0a" };
    return { background: "#94a3b8", color: "#0a0f0a" }; // draw
  };
  return (
    <div style={{ display: "flex", gap, justifyContent: "center", alignItems: "center" }}>
      {results.map((r, i) => (
        <div key={i} style={{
          width: size, height: size, borderRadius: "50%", fontSize: fs, fontWeight: 900,
          display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
          ...(ringLatest && i === results.length - 1 ? { boxShadow: "0 0 0 2px #ffffff" } : {}),
          ...style(r),
        }}>{r}</div>
      ))}
    </div>
  );
}

function LeagueTableGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("pl");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [highlightTeam, setHighlightTeam] = useState("");
  const [showWDL, setShowWDL] = useState(false); // W D L columns are off by default so the table stays big and easy to read on X

  const fetchTable = async (id) => {
    setLoading(true); setError(""); setRows([]);
    try {
      const r = await fetch(`/api/team-stats?mode=standings&leagueId=${id}`);
      const d = await r.json();
      if (!d.available) throw new Error("Table not available yet — check back once matches have been played");
      setRows(d.rows || []);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  useEffect(() => { fetchTable(leagueId); }, [leagueId]);

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-table-${leagueId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const leagueLabel = LEAGUE_TABLE_OPTIONS.find(l => l.id === leagueId)?.label || "League";
  const cols = showWDL ? "5px 26px 1fr 24px 24px 24px 24px 36px 118px 40px" : "5px 26px 1fr 28px 40px 118px 44px";
  const zonesPresent = [...new Map(
    rows.map(row => getZone(row.position, rows.length, leagueId)).filter(Boolean).map(z => [z.key, z])
  ).values()];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Full league table, pulled directly from live standings.</div>

      <select
        value={leagueId}
        onChange={e => setLeagueId(e.target.value)}
        style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      >
        {LEAGUE_TABLE_OPTIONS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>

      <input
        value={highlightTeam}
        onChange={e => setHighlightTeam(e.target.value)}
        placeholder="Highlight a team (optional, e.g. Arsenal)"
        style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "8px 12px", outline: "none", fontFamily: "inherit" }}
      />
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e2e8f0", cursor: "pointer" }}>
        <input type="checkbox" checked={showWDL} onChange={e => setShowWDL(e.target.checked)} />
        Show won, drawn, lost columns (smaller text)
      </label>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading table...</div>}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {rows.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "50px 12px 20px" }}>
              {/* Header */}
              <div style={{ textAlign: "center", marginBottom: 2 }}>
                <span style={{ fontSize: 28, fontWeight: 900, color: "#f0f0f0", letterSpacing: 0.3 }}>{leagueLabel}</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <span style={{ fontSize: 14, color: "#fbbf24", fontWeight: 800, textTransform: "uppercase", letterSpacing: 2 }}>
                  Table · Matchday {Math.max(...rows.map(r => r.played || 0))}
                </span>
              </div>

              {/* Column headers */}
              <div style={{ display: "grid", gridTemplateColumns: cols, gap: 3, fontSize: 11, color: "#94a3b8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, padding: "0 6px 6px", borderBottom: "1px solid #23232f", marginBottom: 3, alignItems: "end" }}>
                <div />
                <div style={{ textAlign: "center" }}>#</div>
                <div>Team</div>
                <div style={{ textAlign: "center" }}>P</div>
                {showWDL && <><div style={{ textAlign: "center" }}>W</div><div style={{ textAlign: "center" }}>D</div><div style={{ textAlign: "center" }}>L</div></>}
                <div style={{ textAlign: "center" }}>GD</div>
                <div style={{ textAlign: "center" }}>Last 5</div>
                <div style={{ textAlign: "center" }}>Pts</div>
              </div>

              {rows.map((row, idx) => {
                const isHighlighted = highlightTeam && row.team?.toLowerCase().includes(highlightTeam.toLowerCase());
                const zone = getZone(row.position, rows.length, leagueId);
                const numFs = showWDL ? 13 : 15;
                const numStyle = { fontSize: numFs, fontWeight: 700, color: "#d5dae4", textAlign: "center" };
                return (
                  <div key={row.position} style={{
                    display: "grid", gridTemplateColumns: cols, gap: 3,
                    alignItems: "center", padding: "6px 6px", borderRadius: 7,
                    marginBottom: 2,
                    background: isHighlighted
                      ? "linear-gradient(90deg, #4ade8022, #4ade8008)"
                      : (idx % 2 === 0 ? "#14141f" : "transparent"),
                    boxShadow: isHighlighted ? "0 0 0 1px #4ade8077, 0 0 12px #4ade8033" : "none",
                    position: "relative",
                  }}>
                    <div style={{ width: 3, height: "100%", borderRadius: 2, background: zone ? zone.color : "transparent" }} />
                    <div style={{
                      width: 24, height: 24, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 13, fontWeight: 900, color: isHighlighted ? "#4ade80" : "#cbd5e1",
                      background: isHighlighted ? "#4ade8022" : "#1e1e2c",
                    }}>{row.position}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      {row.logo && <img src={row.logo} alt="" crossOrigin="anonymous" style={{ width: 24, height: 24, objectFit: "contain", flexShrink: 0 }} />}
                      <span style={{ fontSize: showWDL ? (String(row.team || "").length > 14 ? 12 : 13.5) : (String(row.team || "").length > 14 ? 14.5 : 16), fontWeight: isHighlighted ? 900 : 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.team}</span>
                    </div>
                    <div style={numStyle}>{row.played}</div>
                    {showWDL && <><div style={numStyle}>{row.won}</div><div style={numStyle}>{row.drawn}</div><div style={numStyle}>{row.lost}</div></>}
                    <div style={{ ...numStyle, fontWeight: 800, color: row.goalDiff > 0 ? "#4ade80" : row.goalDiff < 0 ? "#f87171" : "#d5dae4" }}>{row.goalDiff > 0 ? "+" : ""}{row.goalDiff}</div>
                    <FormDots form={row.form} size={19} gap={4} fs={11} ringLatest />
                    <div style={{ textAlign: "center" }}>
                      <span style={{
                        display: "inline-block", fontSize: 17, fontWeight: 900, color: "#0a0f0a",
                        background: "linear-gradient(135deg,#fbbf24,#f59e0b)", borderRadius: 6, padding: "2px 8px",
                      }}>{row.points}</span>
                    </div>
                  </div>
                );
              })}

              {/* Legend: how to read the form dots, then the zones */}
              <div style={{ textAlign: "center", marginTop: 12, paddingTop: 10, borderTop: "1px solid #23232f", fontSize: 12, fontWeight: 700, color: "#cbd5e1" }}>
                Last 5 league matches: oldest on the left, latest on the right (ringed)
              </div>
              {zonesPresent.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "center", marginTop: 8 }}>
                  {zonesPresent.map(z => (
                    <div key={z.key} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <div style={{ width: 10, height: 10, borderRadius: 2, background: z.color }} />
                      <span style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 700 }}>{z.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── MATCHDAY LIST GRAPHIC ──────────────────────────────────────────────────
// Tick up to 10 fixtures, pull kick-off, last-5 form and bookmaker-average
// odds from the API, and get one card per 5 matches. Odds are shown only as
// implied chances (plus the average decimal price), never tied to a bookmaker.
function MatchdayGraphic() {
  const cardRefs = useRef([]);
  const [picked, setPicked] = useState([]);
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("Matchday");
  const [dateLabel, setDateLabel] = useState("");

  const add = (f) => {
    if (picked.length >= 10 || picked.some(p => p.fixtureId === f.fixtureId)) return;
    setPicked([...picked, f]);
    setRows(null);
  };
  const remove = (id) => { setPicked(picked.filter(p => p.fixtureId !== id)); setRows(null); };

  const build = async () => {
    if (!picked.length) return;
    setLoading(true); setError(""); setRows(null);
    try {
      const results = await Promise.all(picked.map(async (f) => {
        try {
          const r = await fetch(`/api/fixture-data?type=matchday&fixtureId=${f.fixtureId}`);
          const d = await r.json();
          if (d && d.available) return d;
        } catch {}
        // Fall back to what the picker already knows, so a match is never dropped.
        return {
          available: true, fixtureId: f.fixtureId, kickoff: f.kickoff, league: f.leagueLabel,
          home: { name: f.home, logo: f.homeLogo, form: "" },
          away: { name: f.away, logo: f.awayLogo, form: "" },
          odds: null,
        };
      }));
      results.sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
      const fmt = (iso, opts) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London", ...opts });
      const first = results[0]?.kickoff;
      const isToday = first && fmt(first, {}) === fmt(new Date().toISOString(), {});
      setTitle(isToday ? `Today's ${results.length}` : "Matchday");
      setDateLabel(first ? `${fmt(first, { weekday: "short", day: "numeric", month: "short" })} · UK times` : "UK times");
      setRows(results);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const chunks = [];
  if (rows) for (let i = 0; i < rows.length; i += 5) chunks.push(rows.slice(i, i + 5));

  const download = async (i, transparent = false) => {
    setDownloading(true);
    await new Promise(res => setTimeout(res, 200));
    try {
      const suffix = chunks.length > 1 ? `-${i + 1}of${chunks.length}` : "";
      await downloadCardImage(cardRefs.current[i], `deep433-matchday${suffix}.png`, undefined, transparent);
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };

  const missingOdds = rows ? rows.filter(r => !r.odds).length : 0;
  const missingForm = rows ? rows.filter(r => !r.home.form || !r.away.form).length : 0;
  const btn = { background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 13, color: "#e2e8f0" }}>
        Tap fixtures to add them (up to 10). Kick-off, last-5 form and odds are pulled from the API when you build the card.
      </div>
      <FixturePicker onSelect={add} />

      {picked.length > 0 && (
        <div style={{ background: "#13131f", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Selected ({picked.length}/10)</div>
          {picked.map(f => (
            <div key={f.fixtureId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, color: "#f0f0f0" }}>
              <span>{f.home} v {f.away}</span>
              <button onClick={() => remove(f.fixtureId)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, padding: "2px 8px" }}>Remove</button>
            </div>
          ))}
          <button onClick={build} disabled={loading} style={{ ...btn, fontSize: 16, padding: "10px", marginTop: 4 }}>
            {loading ? "Pulling odds and form..." : "Build matchday card"}
          </button>
        </div>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {rows && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" style={{ flex: 1, minWidth: 0, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <input value={dateLabel} onChange={e => setDateLabel(e.target.value)} placeholder="Date label" style={{ flex: 1, minWidth: 0, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          </div>
          {(missingOdds > 0 || missingForm > 0) && (
            <div style={{ fontSize: 13, color: "#f59e0b" }}>
              {missingOdds > 0 && `${missingOdds} of ${rows.length} matches have no odds from the API (hidden on the card). `}
              {missingForm > 0 && `${missingForm} have incomplete form.`}
            </div>
          )}
          {chunks.map((chunk, i) => (
            <React.Fragment key={i}>
              <GraphicCard cardRef={(el) => { cardRefs.current[i] = el; }} label={chunks.length > 1 ? `Card ${i + 1} of ${chunks.length}` : "Tap Download to save and share"}>
                <MatchdayCard matches={chunk} title={title} dateLabel={dateLabel} pageLabel={chunks.length > 1 ? `${i + 1}/${chunks.length}` : ""} />
              </GraphicCard>
              <button onClick={() => download(i)} disabled={downloading} style={btn}>
                {downloading ? "Generating..." : chunks.length > 1 ? `⬇ Download card ${i + 1} of ${chunks.length}` : "⬇ Download PNG"}
              </button>
            </React.Fragment>
          ))}
        </>
      )}
    </div>
  );
}

// ─── PICKS REPORT CARD ──────────────────────────────────────────────────────
// Our calls for a day or week, graded as the matches finish. Add fixtures, set the
// call for each, build the card, then press Refresh (or switch on auto-refresh)
// until everything has finished. Picks are kept in this browser so the card can be
// reopened later. Calls are judged on the 90-minute score.
const PICKS_REPORT_KEY = "deep433_picks_report_v1";

function PicksReportGraphic() {
  const cardRefs = useRef([]);
  const load = () => {
    try { const raw = localStorage.getItem(PICKS_REPORT_KEY); if (raw) return JSON.parse(raw); } catch {}
    return {};
  };
  const saved = useRef(load()).current;
  const [picks, setPicks] = useState(saved.picks || []);
  const [title, setTitle] = useState(saved.title || "Deep433 calls");
  const [dateLabel, setDateLabel] = useState(saved.dateLabel || "");
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [auto, setAuto] = useState(false);
  const [updated, setUpdated] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    try { localStorage.setItem(PICKS_REPORT_KEY, JSON.stringify({ picks, title, dateLabel })); } catch {}
  }, [picks, title, dateLabel]);

  const add = (f) => {
    if (picks.length >= 12 || picks.some(p => p.fixtureId === f.fixtureId)) return;
    setPicks([...picks, {
      fixtureId: f.fixtureId, home: f.home, away: f.away, kickoff: f.kickoff, league: f.leagueLabel,
      call: { pick: "1", btts: false, goals: "" },
    }]);
  };
  const remove = (id) => setPicks(picks.filter(p => p.fixtureId !== id));
  const setCall = (id, patch) => setPicks(picks.map(p => p.fixtureId === id ? { ...p, call: { ...p.call, ...patch } } : p));
  const clearAll = () => { setPicks([]); setResults({}); setUpdated(""); };

  const refresh = async () => {
    if (!picks.length) return;
    setLoading(true); setError("");
    try {
      const out = {};
      await Promise.all(picks.map(async (p) => {
        try {
          const r = await fetch(`/api/fixture-data?type=result&fixtureId=${p.fixtureId}`);
          const d = await r.json();
          if (d && d.available) out[p.fixtureId] = d;
        } catch {}
      }));
      setResults(prev => ({ ...prev, ...out }));
      setUpdated(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }));
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  // Pull results once when the tool opens with saved picks.
  useEffect(() => { if (picks.length) refresh(); /* eslint-disable-next-line */ }, []);

  const rows = [...picks]
    .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))
    .map(p => ({ ...p, result: results[p.fixtureId] || null }));
  const allDone = rows.length > 0 && rows.every(r => ["landed", "missed", "void"].includes(gradeRow(r).state));

  // Auto-refresh every minute until everything has finished.
  useEffect(() => {
    if (!auto || allDone || !picks.length) return undefined;
    const t = setInterval(refresh, 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line
  }, [auto, allDone, picks.length]);

  const chunks = [];
  for (let i = 0; i < rows.length; i += 6) chunks.push(rows.slice(i, i + 6));

  useEffect(() => {
    if (!dateLabel && rows[0]?.kickoff) {
      setDateLabel(new Date(rows[0].kickoff).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" }));
    }
    // eslint-disable-next-line
  }, [rows.length]);

  const download = async (i, transparent = false) => {
    setDownloading(true);
    await new Promise(res => setTimeout(res, 200));
    try {
      const suffix = chunks.length > 1 ? `-${i + 1}of${chunks.length}` : "";
      await downloadCardImage(cardRefs.current[i], `deep433-picks-report${suffix}.png`, undefined, transparent);
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };

  const inp = { background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "8px 10px", outline: "none", fontFamily: "inherit", minWidth: 0 };
  const btn = { background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 800, padding: "12px", width: "100%" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 13, color: "#e2e8f0" }}>
        Add the matches we are calling (up to 12), set our call for each, then press Refresh results. The card shows kick-off times while matches wait, live scores while they play, and a tick or cross when they finish. Come back later and press Refresh again.
      </div>
      <FixturePicker onSelect={add} />

      {picks.length > 0 && (
        <div style={{ background: "#13131f", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Our calls ({picks.length}/12)</div>
          {rows.map(p => (
            <div key={p.fixtureId} style={{ borderTop: "1px solid #26263a", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, color: "#f0f0f0" }}>
                <span>{p.home} v {p.away}</span>
                <button onClick={() => remove(p.fixtureId)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, padding: "2px 8px" }}>Remove</button>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <select value={p.call.pick} onChange={e => setCall(p.fixtureId, { pick: e.target.value })} style={{ ...inp, flex: "1 1 160px" }}>
                  {PICK_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                <select value={p.call.goals} onChange={e => setCall(p.fixtureId, { goals: e.target.value })} style={{ ...inp, flex: "1 1 110px" }}>
                  <option value="">No goals call</option>
                  <option value="over">Over 2.5</option>
                  <option value="under">Under 2.5</option>
                </select>
                <label style={{ fontSize: 13, color: "#e2e8f0", display: "flex", alignItems: "center", gap: 4 }}>
                  <input type="checkbox" checked={p.call.btts} onChange={e => setCall(p.fixtureId, { btts: e.target.checked })} /> BTTS
                </label>
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={refresh} disabled={loading} style={{ ...btn, fontSize: 15, padding: "10px" }}>
              {loading ? "Pulling results..." : "Refresh results"}
            </button>
            <button onClick={clearAll} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "0 14px" }}>Clear</button>
          </div>
          <label style={{ fontSize: 13, color: "#e2e8f0", display: "flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Auto-refresh every minute until all matches finish
          </label>
          {updated && <div style={{ fontSize: 12, color: "#94a3b8" }}>Last updated {updated} UK{allDone ? " · all matches settled" : ""}</div>}
        </div>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {rows.length > 0 && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" style={{ ...inp, flex: 1 }} />
            <input value={dateLabel} onChange={e => setDateLabel(e.target.value)} placeholder="Date label" style={{ ...inp, flex: 1 }} />
          </div>
          {chunks.map((chunk, i) => (
            <React.Fragment key={i}>
              <GraphicCard cardRef={(el) => { cardRefs.current[i] = el; }} label={chunks.length > 1 ? `Card ${i + 1} of ${chunks.length}` : "Tap Download to save and share"}>
                <PicksReportCard rows={chunk} tallyRows={rows} title={title} dateLabel={dateLabel} pageLabel={chunks.length > 1 ? `${i + 1}/${chunks.length}` : ""} />
              </GraphicCard>
              <button onClick={() => download(i)} disabled={downloading} style={btn}>
                {downloading ? "Generating..." : chunks.length > 1 ? `⬇ Download card ${i + 1} of ${chunks.length}` : "⬇ Download PNG"}
              </button>
            </React.Fragment>
          ))}
        </>
      )}
    </div>
  );
}

function MatchStatsGraphic() {
  const cardRef = useRef(null);
  const cardRef2 = useRef(null);
  const [layout, setLayout] = useState("two"); // "two" = 2 cards, "one" = one long card
  const [fixtureId, setFixtureId] = useState("");
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [animate, setAnimate] = useState(true);
  const [headline, setHeadline] = useState("");
  const [badgeMode, setBadgeMode] = useState("auto"); // "auto" | "on" | "off"

  const handleSelect = (f) => {
    setSelectedFixture(f);
    setFixtureId(f.fixtureId);
    setData(null);
    setError("");
    setHeadline("");
  };

  const fetch_ = async (id) => {
    const fid = id || fixtureId;
    if (!fid) return;
    setLoading(true); setError(""); setData(null);
    try {
      const [statsR, ratingsR, oddsR] = await Promise.all([
        fetch(`/api/fixture-data?type=stats&fixtureId=${fid}`),
        fetch(`/api/fixture-data?type=ratings&fixtureId=${fid}`),
        fetch(`/api/fixture-data?type=odds&fixtureId=${fid}`).catch(() => null),
      ]);
      const d = await statsR.json();
      if (!d.available) throw new Error("No stats available for this fixture yet — try after kickoff");
      // Defensive totals aren't part of API-Football's team-statistics
      // endpoint at all (tackles/interceptions only exist per-player) — so
      // they're derived here by summing each team's individual players from
      // the post-match ratings data, rather than fetched directly.
      try {
        const ratingsD = await ratingsR.json();
        if (ratingsD.available) {
          const sumStat = (players, key) => (players || []).reduce((total, p) => total + (parseInt(p[key]) || 0), 0);
          d.defensive = {
            home: { tackles: sumStat(ratingsD.home?.players, "tackles"), interceptions: sumStat(ratingsD.home?.players, "interceptions") },
            away: { tackles: sumStat(ratingsD.away?.players, "tackles"), interceptions: sumStat(ratingsD.away?.players, "interceptions") },
          };
        }
      } catch {}
      // Pre-match bookmaker odds are optional: the card simply leaves the
      // "Before kick-off" strip out when a league or fixture has none.
      try {
        const oddsD = oddsR ? await oddsR.json() : null;
        if (oddsD && oddsD.available) d.odds = oddsD;
      } catch {}
      setData(d);
      setAnimate(true);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  // which: 1 = first card (or the single long card), 2 = second card
  const download = async (transparent = false, which = 1) => {
    setDownloading(true);
    // Ensure bars/numbers are in their settled state before capturing
    setAnimate(false);
    await new Promise(res => setTimeout(res, 350));
    try {
      const suffix = layout === "two" ? `-${which}of2` : "";
      await downloadCardImage(which === 2 ? cardRef2.current : cardRef.current, `deep433-match-stats-${fixtureId}${suffix}.png`, undefined, transparent);
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };

  const s = data;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setData(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>
          {!data && (
            <button onClick={() => fetch_()} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
              {loading ? "Loading stats..." : "Load Match Stats"}
            </button>
          )}
        </>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {s && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#13131f", borderRadius: 8, padding: "10px 12px" }}>
            <input
              value={headline}
              onChange={e => setHeadline(e.target.value)}
              placeholder={buildStory(s).headline}
              style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            />
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Shocker badge</span>
              {[{ v: "auto", l: "Auto" }, { v: "on", l: "On" }, { v: "off", l: "Off" }].map(o => (
                <button key={o.v} onClick={() => setBadgeMode(o.v)} style={{ background: badgeMode === o.v ? "#4ade80" : "none", border: `1px solid ${badgeMode === o.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 14, color: badgeMode === o.v ? "#0a0f0a" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "4px 12px" }}>{o.l}</button>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Layout</span>
            {[{ v: "two", l: "2 cards" }, { v: "one", l: "1 long card" }].map(o => (
              <button key={o.v} onClick={() => setLayout(o.v)} style={{ background: layout === o.v ? "#4ade80" : "none", border: `1px solid ${layout === o.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 14, color: layout === o.v ? "#0a0f0a" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "4px 12px" }}>{o.l}</button>
            ))}
          </div>
          {layout === "two" ? (
            <>
              <GraphicCard cardRef={cardRef} label="Card 1 of 2: the story">
                <MatchStatsCard s={s} headline={headline} badgeMode={badgeMode} animate={animate} part="story" />
              </GraphicCard>
              <button onClick={() => download(false, 1)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download card 1 of 2"}
              </button>
              <GraphicCard cardRef={cardRef2} label="Card 2 of 2: the full picture">
                <MatchStatsCard s={s} headline={headline} badgeMode={badgeMode} animate={animate} part="detail" />
              </GraphicCard>
              <button onClick={() => download(false, 2)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download card 2 of 2"}
              </button>
              <button onClick={() => download(true, 1)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
                {downloading ? "Generating..." : "⬇ Card 1 Transparent PNG"}
              </button>
              <button onClick={() => download(true, 2)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
                {downloading ? "Generating..." : "⬇ Card 2 Transparent PNG"}
              </button>
            </>
          ) : (
            <>
              <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
                <MatchStatsCard s={s} headline={headline} badgeMode={badgeMode} animate={animate} />
              </GraphicCard>
              <button onClick={() => download(false, 1)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download PNG"}
              </button>
              <button onClick={() => download(true, 1)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
                {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── Possession hero — large animated numbers + bar ──────────────────────────
function PossessionHero({ home, awayVal, animate }) {
  const hv = parseFloat(home) || 50;
  const av = parseFloat(awayVal) || (100 - hv);
  const total = hv + av || 1;
  const homePct = (hv / total) * 100;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { const t = setTimeout(() => setExpanded(true), 60); return () => clearTimeout(t); }, []);
  const displayHv = useCountUp(homePct, 1000, animate);
  const displayAv = useCountUp(100 - homePct, 1000, animate);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <span style={{ fontSize: 32, fontWeight: 900, color: "#4ade80", lineHeight: 1 }}>{Math.round(displayHv)}%</span>
        <span style={{ fontSize: 32, fontWeight: 900, color: "#f59e0b", lineHeight: 1 }}>{Math.round(displayAv)}%</span>
      </div>
      <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", background: "#1a1a24" }}>
        <div style={{ width: expanded ? `${homePct}%` : "0%", background: "linear-gradient(90deg,#22c55e,#4ade80)", transition: "width 1s cubic-bezier(0.16,1,0.3,1)" }} />
        <div style={{ width: expanded ? `${100 - homePct}%` : "0%", background: "linear-gradient(90deg,#f59e0b,#fbbf24)", opacity: 0.7, transition: "width 1s cubic-bezier(0.16,1,0.3,1) 0.05s" }} />
      </div>
    </div>
  );
}

// ─── PLAYER RATINGS GRAPHIC ─────────────────────────────────────────────────
function PlayerRatingsGraphic() {
  const cardRef = useRef(null);
  const [fixtureId, setFixtureId] = useState("");
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [selectedTeam, setSelectedTeam] = useState("home");

  const handleSelect = (f) => {
    setSelectedFixture(f);
    setFixtureId(f.fixtureId);
    setData(null);
    setError("");
  };

  const fetch_ = async () => {
    if (!fixtureId) return;
    setLoading(true); setError(""); setData(null);
    try {
      const r = await fetch(`/api/fixture-data?type=ratings&fixtureId=${fixtureId}`);
      const d = await r.json();
      if (!d.available) throw new Error("No player ratings available yet — try after kickoff");
      setData(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-player-ratings-${fixtureId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const teamData = data?.[selectedTeam];
  // The feed can return names with HTML entities (e.g. O&apos;Shea), so tidy them before drawing.
  const cleanName = (n) => String(n || "").replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const players = teamData?.players ? teamData.players.map(p => ({ ...p, name: cleanName(p.name) })) : [];
  const byRating = (a, b) => parseFloat(b.rating || 0) - parseFloat(a.rating || 0);
  const sorted = [...players].sort(byRating);
  // Starting XI grouped by position, then substitutes. If the feed has no starter/sub flag, everyone is listed by position.
  const hasSubFlag = players.some(p => typeof p.substitute === "boolean");
  const starters = hasSubFlag ? players.filter(p => !p.substitute) : players;
  const subs = hasSubFlag ? players.filter(p => p.substitute) : [];
  const posGroups = [["G", "Goalkeeper"], ["D", "Defenders"], ["M", "Midfielders"], ["F", "Forwards"]];
  const sections = [
    ...posGroups.map(([k, title]) => ({ title, players: starters.filter(p => p.position === k).sort(byRating) })),
    { title: "Substitutes", sub: true, players: subs.sort(byRating) },
  ].filter(sec => sec.players.length);
  const ratingRgb = (r) => { const n = parseFloat(r); return !n ? "226,232,240" : n >= 8 ? "74,222,128" : n >= 7 ? "245,158,11" : n >= 6 ? "249,115,22" : "248,113,113"; };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setData(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>
          {!data && (
            <button onClick={fetch_} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
              {loading ? "Loading ratings..." : "Load Player Ratings"}
            </button>
          )}
        </>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {data && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            {["home", "away"].map(t => (
              <button key={t} onClick={() => setSelectedTeam(t)} style={{ flex: 1, background: selectedTeam === t ? "#4ade80" : "none", border: `1px solid ${selectedTeam === t ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: selectedTeam === t ? "#0a0f0a" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, padding: "8px" }}>
                {data[t]?.team}
              </button>
            ))}
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share" maxW={600}>
            <div style={{ padding: "52px 16px 14px" }}>
              <div style={{ textAlign: "center", marginTop: 8 }}>
                <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: 4, textTransform: "uppercase", color: "#fbbf24" }}>Deep433 Players Rating</div>
                <div style={{ height: 2, width: 64, margin: "9px auto 0", background: "linear-gradient(90deg,#4ade80,#fbbf24,#a855f7)", borderRadius: 2 }} />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "14px 0 10px" }}>
                {teamData?.logo && <img src={teamData.logo} alt="" crossOrigin="anonymous" style={{ width: 36, height: 36, objectFit: "contain", flexShrink: 0 }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 18, fontWeight: 900, color: "#f8fafc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{teamData?.team}</div>
                  <div style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600 }}>{selectedFixture ? `${selectedFixture.home} v ${selectedFixture.away}` : "Full-time ratings"}</div>
                </div>
              </div>
              {sorted[0] && sorted[0].rating && (
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 12, borderRadius: 16, background: "linear-gradient(135deg,#fde047,#facc15 55%,#eab308)", boxShadow: "0 0 0 2px rgba(253,224,71,0.35), 0 6px 22px rgba(250,204,21,0.35)" }}>
                  {sorted[0].photo ? <img src={sorted[0].photo} alt="" crossOrigin="anonymous" style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "3px solid #1a1400", boxSizing: "border-box" }} /> : <div style={{ width: 54, height: 54, flexShrink: 0 }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 2.5, textTransform: "uppercase", color: "#422006" }}>{"\u2B50"} Highest Rated</div>
                    <div style={{ fontSize: 21, fontWeight: 900, color: "#1a1400", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", lineHeight: 1.15 }}>{sorted[0].name}</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#422006" }}>{sorted[0].minutesPlayed}'{sorted[0].goals ? ` · \u26BD ${sorted[0].goals}` : ""}{sorted[0].assists ? ` · \uD83C\uDFAF ${sorted[0].assists}` : ""}</div>
                  </div>
                  <div style={{ fontSize: 46, fontWeight: 900, color: "#1a1400", lineHeight: 1, letterSpacing: -1 }}>{parseFloat(sorted[0].rating).toFixed(1)}</div>
                </div>
              )}
              {sections.map(sec => (
                <div key={sec.title} style={{ marginBottom: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 0 5px" }}>
                    <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 2.5, textTransform: "uppercase", color: sec.sub ? "#94a3b8" : "#fbbf24", whiteSpace: "nowrap" }}>{sec.title}</div>
                    <div style={{ flex: 1, height: 1, background: sec.sub ? "rgba(148,163,184,0.25)" : "rgba(251,191,36,0.3)" }} />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {sec.players.map(p => {
                      const c = ratingRgb(p.rating), top = p === sorted[0];
                      const single = sec.players.length === 1;
                      return (
                        <div key={p.name} style={{ width: single ? "100%" : "calc(50% - 2.5px)", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 7, padding: "5px 7px", borderRadius: 11, background: top ? "rgba(250,204,21,0.22)" : "rgba(255,255,255,0.04)", border: top ? "1.5px solid #facc15" : "1px solid rgba(255,255,255,0.06)" }}>
                          {p.photo ? <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: top ? "2px solid #facc15" : "2px solid rgba(255,255,255,0.12)", boxSizing: "border-box" }} /> : <div style={{ width: 28, height: 28, flexShrink: 0 }} />}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 800, color: top ? "#fde047" : "#f8fafc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                            <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 600, whiteSpace: "nowrap" }}>
                              {p.minutesPlayed}'
                              {p.goals ? ` · ⚽${p.goals}` : ""}
                              {p.assists ? ` · 🎯${p.assists}` : ""}
                              {p.yellowCards ? " · 🟨" : ""}
                              {p.redCards ? " · 🟥" : ""}
                            </div>
                          </div>
                          <div style={{ minWidth: 42, textAlign: "center", padding: "4px 0", borderRadius: 9, fontSize: 17, fontWeight: 900, color: top ? "#1a1400" : ratingColor(p.rating), background: top ? "#facc15" : `rgba(${c},0.14)`, border: top ? "1.5px solid #facc15" : `1.5px solid rgba(${c},0.55)` }}>
                            {p.rating ? parseFloat(p.rating).toFixed(1) : "—"}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div style={{ textAlign: "center", fontSize: 11, fontWeight: 700, letterSpacing: 1.5, color: "#94a3b8", marginTop: 6 }}>Deep433 rating · only on Deep433</div>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── COMBINED XI ──────────────────────────────────────────────────────────────
// The best eleven from two teams, picked by season league rating and laid out on a pitch.
const CXI_FORMATIONS = { "4-3-3": [4, 3, 3], "4-4-2": [4, 4, 2], "3-5-2": [3, 5, 2], "3-4-3": [3, 4, 3] };
function cxiRowXs(n) { return Array.from({ length: n }, (_, i) => ((i + 1) / (n + 1)) * 100); }
function cxiPick(players, formation, minMinutes, excludeIds = []) {
  const [d, m, f] = CXI_FORMATIONS[formation];
  const ok = players.filter(p => p.rating && p.minutes >= minMinutes && !excludeIds.includes(p.id));
  const used = new Set();
  const take = (pos, n) => {
    const got = ok.filter(p => p.position === pos && !used.has(p.id)).sort((x, y) => y.rating - x.rating).slice(0, n);
    got.forEach(p => used.add(p.id));
    return got;
  };
  const rows = [take("Goalkeeper", 1), take("Defender", d), take("Midfielder", m), take("Attacker", f)];
  const need = [1, d, m, f];
  // If a position is short of players, the best remaining outfield players fill the gap.
  [3, 2, 1].forEach(ri => {
    while (rows[ri].length < need[ri]) {
      const next = ok.filter(p => p.position !== "Goalkeeper" && !used.has(p.id)).sort((x, y) => y.rating - x.rating)[0];
      if (!next) break;
      used.add(next.id); rows[ri].push(next);
    }
  });
  // Rows run left to right; the highest rated sit in the middle so the shape looks balanced.
  // Each row runs left to right using the flank the player usually starts on (from recent line-ups).
  // Players with no line-up data sit in the middle, highest rated first.
  const centreOut = (arr) => {
    const sideOf = (p) => (typeof p.side === "number" ? p.side : 0.5);
    return [...arr].sort((x, y) => sideOf(x) - sideOf(y) || y.rating - x.rating);
  };
  return [rows[0], centreOut(rows[1]), centreOut(rows[2]), centreOut(rows[3])];
}
const CXI_FONT = "'Barlow Condensed','Oswald','Arial Narrow',Inter,sans-serif";
// [name fragment, primary, secondary]. Secondary is used only when both teams have similar primaries.
const CXI_COLORS = [
  ["man city", "#6cabdd", "#1c2c5b"], ["manchester city", "#6cabdd", "#1c2c5b"],
  ["man utd", "#da291c", "#fbe122"], ["man united", "#da291c", "#fbe122"], ["manchester united", "#da291c", "#fbe122"],
  ["arsenal", "#ef0107", "#2f6fd0"], ["aston villa", "#95bfe5", "#c0245e"], ["bournemouth", "#da291c", "#f1f5f9"],
  ["brentford", "#e30613", "#f1f5f9"], ["brighton", "#1d6fe0", "#ffcd00"], ["chelsea", "#1d5fd1", "#dba111"],
  ["coventry", "#5bbfea", "#1c2c5b"], ["crystal palace", "#1b5bd1", "#c4122e"], ["everton", "#1f4fbf", "#f1f5f9"],
  ["fulham", "#e5e7eb", "#111111"], ["hull", "#f5a12d", "#111111"], ["ipswich", "#3a7bd5", "#f1f5f9"],
  ["leeds", "#ffcd00", "#1d428a"], ["liverpool", "#d1122e", "#00b2a9"], ["newcastle", "#f1f5f9", "#241f20"],
  ["forest", "#e31b1b", "#f1f5f9"], ["sunderland", "#eb172b", "#f1f5f9"], ["tottenham", "#f1f5f9", "#3b5bdb"],
  ["spurs", "#f1f5f9", "#3b5bdb"], ["west ham", "#b33a55", "#1bb1e7"], ["wolves", "#fdb913", "#111111"],
  ["atletico", "#cb3524", "#3b4fb8"], ["real madrid", "#f1f5f9", "#fbbf24"], ["barcelona", "#c4004f", "#1f6fd1"],
  ["bayern", "#dc052d", "#1f7fd1"], ["dortmund", "#fde100", "#111111"], ["leverkusen", "#e32221", "#111111"],
  ["paris", "#1f5fa8", "#da291c"], ["psg", "#1f5fa8", "#da291c"], ["juventus", "#f1f5f9", "#111111"],
  ["milan", "#fb090b", "#111111"], ["inter", "#1f7fc8", "#111111"], ["napoli", "#12a0d7", "#f1f5f9"],
];
function cxiRgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function cxiRgba(hex, a) { const [r, g, b] = cxiRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function cxiDist(a, b) { const x = cxiRgb(a), y = cxiRgb(b); return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2); }
function cxiInk(hex) { const [r, g, b] = cxiRgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#0a0a12" : "#ffffff"; }
function cxiTeamColors(home, away) {
  const find = (n) => { const t = String(n || "").toLowerCase(); return CXI_COLORS.find(([k]) => t.includes(k)); };
  const H = find(home), A = find(away);
  const hc = H ? H[1] : "#3b82f6";
  let ac = A ? A[1] : "#ef4444";
  if (cxiDist(hc, ac) < 120) ac = A ? A[2] : "#fbbf24";
  if (cxiDist(hc, ac) < 120) ac = "#fbbf24";
  return [hc, ac];
}
function CombinedXIGraphic() {
  const cardRef = useRef(null);
  const [fx, setFx] = useState(null);
  const [squads, setSquads] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [formation, setFormation] = useState("4-3-3");
  const [manual, setManual] = useState({}); // player id -> hand-entered rating, for players the API has no rating for
  const [slots, setSlots] = useState({}); // "row-slot" -> player id. Starts empty: every player is chosen by hand.
  const [downloading, setDownloading] = useState(false);
  const [cw, setCw] = useState(600); // rendered card width, so sizes shrink on narrow phones
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const upd = () => setCw(el.offsetWidth || 600);
    upd();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(upd) : null;
    if (ro) ro.observe(el);
    window.addEventListener("resize", upd);
    return () => { if (ro) ro.disconnect(); window.removeEventListener("resize", upd); };
  }, [squads]);
  const sc = Math.max(0.5, Math.min(1, cw / 520));

  const load = async (f) => {
    setLoading(true); setError(""); setSquads(null); setSlots({}); setManual({});
    try {
      if (!f.homeId || !f.awayId) throw new Error("This fixture list has no team ids yet. Deploy the updated fixtures.js and reload.");
      const get = (id) => fetch(`/api/team-stats?mode=squadratings&leagueId=${f.leagueId}&teamId=${id}`).then(r => r.json());
      const [h, a] = await Promise.all([get(f.homeId), get(f.awayId)]);
      if (!h.players?.length || !a.players?.length) throw new Error("No player ratings found for one of the teams yet.");
      setSquads({ home: h.players, away: a.players, season: h.season });
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async () => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, `deep433-combined-xi-${fx?.home}-v-${fx?.away}.png`); } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const clean = (n) => String(n || "").replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const tag = (list, side) => list.map(p => ({ ...p, name: clean(p.name), side, noRating: !p.rating, rating: p.rating || manual[p.id] || null }));
  const all = squads ? [...tag(squads.home, "home"), ...tag(squads.away, "away")] : [];
  const pool = all;
  const [dN, mN, fN] = CXI_FORMATIONS[formation];
  const counts = [1, dN, mN, fN];
  const rowLabels = ["Goalkeeper", "Defenders", "Midfielders", "Forwards"];
  const rows = counts.map((n, ri) => Array.from({ length: n }, (_, pi) => {
    const id = slots[`${ri}-${pi}`];
    return id ? all.find(x => String(x.id) === String(id)) || null : null;
  }));
  const picked = rows.flat().filter(Boolean);
  const topRating = picked.length ? Math.max(...picked.map(p => p.rating || 0)) : 0;
  const homeCount = picked.filter(p => p.side === "home").length;
  const [hCol, aCol] = cxiTeamColors(fx?.home, fx?.away);
  const COL = { home: hCol, away: aCol };
  const rowY = [81.5, 64, 46.5, 29];
  const season = squads?.season ? `${squads.season}/${String(Number(squads.season) + 1).slice(2)}` : "";
  const sel = { background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontFamily: "inherit", fontSize: 14, padding: "8px 10px" };

  // Choosing a player puts him in that slot and takes him out of any other slot, so nobody appears twice.
  const choose = (key, id) => setSlots(prev => {
    const next = { ...prev };
    if (!id) { delete next[key]; return next; }
    Object.keys(next).forEach(k => { if (String(next[k]) === String(id)) delete next[k]; });
    next[key] = id;
    return next;
  });
  const changeFormation = (f) => {
    // Keep the goalkeeper and as many players per row as the new shape has room for.
    const [d, m, fw] = CXI_FORMATIONS[f];
    const cap = [1, d, m, fw];
    setSlots(prev => { const next = {}; Object.keys(prev).forEach(k => { const [r, i] = k.split("-").map(Number); if (i < cap[r]) next[k] = prev[k]; }); return next; });
    setFormation(f);
  };
  const autoFill = () => {
    const picks = cxiPick(all, formation, 270);
    const next = {};
    picks.forEach((row, ri) => row.forEach((p, pi) => { if (p) next[`${ri}-${pi}`] = p.id; }));
    setSlots(next);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!fx ? (
        <FixturePicker onSelect={(f) => { setFx(f); load(f); }} />
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{fx.home} vs {fx.away}</span>
          <button onClick={() => { setFx(null); setSquads(null); setError(""); setSlots({}); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
        </div>
      )}
      {loading && <div style={{ color: "#e2e8f0", fontSize: 15 }}>Loading season ratings for both squads...</div>}
      {error && <div style={{ color: "#f87171", fontSize: 15 }}>{error}</div>}
      {squads && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            <select value={formation} onChange={e => changeFormation(e.target.value)} style={{ ...sel, flex: 1 }}>
              {Object.keys(CXI_FORMATIONS).map(k => <option key={k} value={k}>{k}</option>)}
            </select>
            <button onClick={autoFill} style={{ ...sel, cursor: "pointer", flex: 1, fontWeight: 700 }}>Fill best XI (optional)</button>
            <button onClick={() => setSlots({})} style={{ ...sel, cursor: "pointer", fontWeight: 700 }}>Clear</button>
          </div>
          <div style={{ background: "#13131f", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Pick any player from either team for each slot, left to right on the pitch. Nothing is forced by position.</div>
            {rows.map((row, ri) => row.map((p, pi) => (
              <div key={`${ri}-${pi}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <div style={{ width: 92, fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>{rowLabels[ri]} {ri === 0 ? "" : pi + 1}</div>
                <select value={slots[`${ri}-${pi}`] || ""} onChange={e => choose(`${ri}-${pi}`, e.target.value)} style={{ ...sel, flex: 1, fontSize: 13, padding: "6px 8px" }}>
                  <option value="">Choose player</option>
                  {[["home", fx?.home], ["away", fx?.away]].map(([side, name]) => (
                    <optgroup key={side} label={name}>
                      {pool.filter(x => x.side === side).sort((x, y) => String(x.position).localeCompare(String(y.position)) || (y.rating || 0) - (x.rating || 0)).map(x => (
                        <option key={x.id} value={x.id}>{motmSurname(x.name)} · {String(x.position || "").slice(0, 3)} · {x.rating ? x.rating.toFixed(2) : "no rating"}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )))}
            {picked.filter(p => p.noRating).map(p => (
              <div key={`m-${p.id}`} style={{ display: "flex", gap: 8, alignItems: "center", background: "#1c1a10", border: "1px solid #5a4a14", borderRadius: 8, padding: "6px 8px" }}>
                <div style={{ flex: 1, fontSize: 13, color: "#fbbf24", fontWeight: 700 }}>{motmSurname(p.name)} has no league rating yet. Enter one (optional):</div>
                <input type="number" step="0.01" min="4" max="10" placeholder="e.g. 7.10" value={manual[p.id] ?? ""} onChange={e => { const v = parseFloat(e.target.value); setManual(m => { const n = { ...m }; if (isFinite(v) && v >= 4 && v <= 10) n[p.id] = v; else delete n[p.id]; return n; }); }} style={{ ...sel, width: 90, fontSize: 13, padding: "6px 8px" }} />
              </div>
            ))}
          </div>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share" maxW={600}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", overflow: "hidden", background: `linear-gradient(90deg, ${cxiRgba(hCol, 0.34)}, transparent 40%, transparent 60%, ${cxiRgba(aCol, 0.34)}), repeating-linear-gradient(180deg, #0f4a27 0%, #0f4a27 7%, #135c2f 7%, #135c2f 14%)` }}>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "27%", background: `radial-gradient(ellipse at 0% 30%, ${cxiRgba(hCol, 0.75)}, transparent 62%), radial-gradient(ellipse at 100% 30%, ${cxiRgba(aCol, 0.75)}, transparent 62%), linear-gradient(180deg, rgba(8,8,16,0.92), rgba(8,8,16,0.55) 70%, transparent)` }} />
              <div style={{ position: "absolute", left: "4%", right: "4%", top: "24%", bottom: "8%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }}>
                <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 0, borderTop: "2px solid rgba(255,255,255,0.4)" }} />
                <div style={{ position: "absolute", left: "50%", top: "50%", width: "26%", aspectRatio: "1", marginLeft: "-13%", marginTop: "-13%", borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", top: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderTop: "none", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", bottom: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderBottom: "none", boxSizing: "border-box" }} />
              </div>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: `${46 * sc}px 8px 0`, textAlign: "center" }}>
                <div style={{ fontFamily: CXI_FONT, fontSize: 50 * sc, fontWeight: 900, letterSpacing: 6 * sc, textTransform: "uppercase", color: "#ffffff", lineHeight: 1, textShadow: "0 2px 12px rgba(0,0,0,0.7)" }}>Combined XI</div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 * sc, marginTop: 6 * sc }}>
                  {fx?.homeLogo && <img src={fx.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 38 * sc, height: 38 * sc, objectFit: "contain" }} />}
                  <div style={{ fontFamily: CXI_FONT, fontSize: 32 * sc, fontWeight: 800, color: "#ffffff", textTransform: "uppercase", letterSpacing: 1, textShadow: "0 2px 8px rgba(0,0,0,0.7)" }}>{fx?.home} v {fx?.away}</div>
                  {fx?.awayLogo && <img src={fx.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 38 * sc, height: 38 * sc, objectFit: "contain" }} />}
                </div>
                <div style={{ fontFamily: CXI_FONT, fontSize: 16 * sc, fontWeight: 700, letterSpacing: 4 * sc, color: "#e2e8f0", textTransform: "uppercase", marginTop: 2 * sc }}>{season} league ratings</div>
              </div>
              {rows.map((row, ri) => cxiRowXs(row.length).map((x, pi) => {
                  const p = row[pi];
                  const big = row.length < 5;
                  const size = (big ? 68 : 60) * sc, boxW = (big ? 112 : 92) * sc, pillFs = (big ? 20 : 17) * sc;
                  const box = { position: "absolute", left: `${x}%`, top: `${rowY[ri]}%`, width: boxW, marginLeft: -boxW / 2, marginTop: -size / 2, textAlign: "center" };
                  if (!p) return (
                    <div key={`${ri}-${pi}`} style={box}>
                      <div style={{ width: size, height: size, borderRadius: "50%", border: "3px dashed rgba(255,255,255,0.5)", boxSizing: "border-box", margin: "0 auto", color: "rgba(255,255,255,0.7)", fontSize: 34 * sc, lineHeight: `${size - 6}px`, fontWeight: 700 }}>+</div>
                    </div>
                  );
                  const top = p.rating === topRating, c = top ? "#facc15" : COL[p.side];
                  const surname = motmSurname(p.name);
                  // Long surnames shrink a little so they always fit inside their slot.
                  const nameFs = (big ? 22 : 18) * sc * Math.max(0.72, Math.min(1, 8 / Math.max(surname.length, 1)));
                  const photoStyle = { width: size, height: size, borderRadius: "50%", objectFit: "cover", border: `${Math.max(3, 4 * sc)}px solid ${c}`, boxSizing: "border-box", background: "#0a0f0a", boxShadow: top ? "0 0 0 4px rgba(250,204,21,0.4), 0 6px 14px rgba(0,0,0,0.6)" : "0 6px 14px rgba(0,0,0,0.6)", display: "block" };
                  return (
                    <div key={`${ri}-${pi}`} style={box}>
                      <div style={{ position: "relative", width: size, margin: "0 auto" }}>
                        {p.photo ? <img src={p.photo} alt="" crossOrigin="anonymous" style={photoStyle} /> : <div style={photoStyle} />}
                        <div style={{ position: "absolute", top: -8 * sc, right: -16 * sc, padding: `0 ${7 * sc}px`, borderRadius: 8, fontFamily: CXI_FONT, fontWeight: 900, fontSize: pillFs, lineHeight: 1.3, background: c, color: cxiInk(c), border: "2px solid #0a0a12", boxShadow: "0 3px 8px rgba(0,0,0,0.5)", whiteSpace: "nowrap" }}>{p.rating ? p.rating.toFixed(2) : "–"}</div>
                      </div>
                      <div style={{ display: "inline-block", maxWidth: boxW + 8 * sc, marginTop: 4 * sc, padding: `1px ${6 * sc}px 0`, background: top ? "#facc15" : "#0a0a12", color: top ? "#1a1400" : "#ffffff", fontFamily: CXI_FONT, fontWeight: 900, fontSize: nameFs, letterSpacing: 0.3, textTransform: "uppercase", lineHeight: 1.2, borderBottom: `3px solid ${c}`, whiteSpace: "nowrap", boxSizing: "border-box" }}>{surname}</div>
                    </div>
                  );
                }))}
              <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: `0 8px ${8 * sc}px`, background: "linear-gradient(0deg, rgba(8,8,16,0.9), rgba(8,8,16,0.6) 70%, transparent)", paddingTop: 14 * sc }}>
                <div style={{ display: "flex", justifyContent: "center", gap: 22 * sc, flexWrap: "wrap" }}>
                  {[["home", fx?.home, fx?.homeLogo, homeCount], ["away", fx?.away, fx?.awayLogo, picked.length - homeCount]].map(([side, name, logo, n]) => (
                    <div key={side} style={{ display: "flex", alignItems: "center", gap: 7 * sc }}>
                      <div style={{ width: 15 * sc, height: 15 * sc, borderRadius: "50%", background: COL[side], border: "2px solid rgba(255,255,255,0.8)", boxSizing: "border-box" }} />
                      {logo && <img src={logo} alt="" crossOrigin="anonymous" style={{ width: 26 * sc, height: 26 * sc, objectFit: "contain" }} />}
                      <div style={{ fontFamily: CXI_FONT, fontSize: 22 * sc, fontWeight: 800, color: "#ffffff", textTransform: "uppercase", letterSpacing: 0.5 }}>{name} ({n})</div>
                    </div>
                  ))}
                </div>
                <div style={{ textAlign: "center", fontFamily: CXI_FONT, fontSize: 14 * sc, fontWeight: 700, letterSpacing: 2.5, textTransform: "uppercase", color: "#cbd5e1", marginTop: 4 * sc }}>Deep433 rating · only on Deep433</div>
              </div>
            </div>
          </GraphicCard>
          {picked.length < 11 && <div style={{ color: "#fbbf24", fontSize: 13 }}>{picked.length} of 11 chosen. Empty slots show a dashed circle, so fill them all before you download.</div>}
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── BEST XI (league, Europe, world) ─────────────────────────────────────────
// The eleven highest rated players, picked automatically from season league ratings and laid out on a pitch.
// Fixed pixel sizes designed for the 460px download width, so the card looks the same on screen and in the PNG.
const BXI_LEAGUES = [
  ["pl", "Premier League"], ["laliga", "La Liga"], ["seriea", "Serie A"], ["bundesliga", "Bundesliga"], ["ligue1", "Ligue 1"],
  ["eredivisie", "Eredivisie"], ["primeiraliga", "Primeira Liga"], ["superlig", "Super Lig"], ["belgianpro", "Belgian Pro League"],
  ["scotprem", "Scottish Premiership"], ["championship", "Championship"], ["saudi", "Saudi Pro League"], ["mls", "MLS"],
  ["brasileirao", "Brasileirao"], ["argentina", "Argentine Liga"],
];
const BXI_EUROPE = ["pl", "laliga", "seriea", "bundesliga", "ligue1", "eredivisie", "primeiraliga"];
const BXI_WORLD = [...BXI_EUROPE, "saudi", "mls", "brasileirao", "argentina"];
function bxiCentre(arr) { const out = []; [...arr].sort((a, b) => b.rating - a.rating).forEach((p, i) => { if (i % 2 === 0) out.push(p); else out.unshift(p); }); return out; }
function bxiPick(pool, formation, minMinutes, maxPerClub) {
  const [d, m, f] = CXI_FORMATIONS[formation];
  const ok = pool.filter(p => p.rating && p.minutes >= minMinutes).sort((a, b) => b.rating - a.rating);
  const used = new Set(), club = {};
  const can = (p) => !used.has(p.id) && (!maxPerClub || (club[p.team?.id] || 0) < maxPerClub);
  const add = (p) => { used.add(p.id); club[p.team?.id] = (club[p.team?.id] || 0) + 1; };
  const take = (pos, n) => { const got = []; for (const p of ok) { if (got.length >= n) break; if (p.position === pos && can(p)) { add(p); got.push(p); } } return got; };
  const rows = [take("Goalkeeper", 1), take("Defender", d), take("Midfielder", m), take("Attacker", f)];
  const need = [1, d, m, f];
  [3, 2, 1].forEach(ri => { while (rows[ri].length < need[ri]) { const nx = ok.find(p => p.position !== "Goalkeeper" && can(p)); if (!nx) break; add(nx); rows[ri].push(nx); } });
  return [rows[0], bxiCentre(rows[1]), bxiCentre(rows[2]), bxiCentre(rows[3])];
}
function BestXIGraphic({ mode }) {
  const cardRef = useRef(null);
  const [leagueKey, setLeagueKey] = useState("pl");
  const [chosen, setChosen] = useState(mode === "world" ? BXI_WORLD : BXI_EUROPE);
  const [byLeague, setByLeague] = useState({});
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const [formation, setFormation] = useState("4-3-3");
  const [minMinutes, setMinMinutes] = useState(900);
  const [maxClub, setMaxClub] = useState(mode === "league" ? 0 : 2);
  const [slots, setSlots] = useState({});
  const [downloading, setDownloading] = useState(false);

  const keys = mode === "league" ? [leagueKey] : chosen;
  const nameOf = (k) => (BXI_LEAGUES.find(x => x[0] === k) || [k, k])[1];
  const clean = (n) => String(n || "").replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const pool = (() => {
    // A player who moved league mid-season can appear twice; keep the entry with the most minutes.
    const m = new Map();
    keys.flatMap(k => (byLeague[k]?.players || []).map(p => ({ ...p, name: clean(p.name), lk: k }))).forEach(p => { const o = m.get(p.id); if (!o || p.minutes > o.minutes) m.set(p.id, p); });
    return [...m.values()];
  })();
  const ready = keys.length > 0 && keys.every(k => byLeague[k]);
  const [dN, mN, fN] = CXI_FORMATIONS[formation];
  const counts = [1, dN, mN, fN];
  const rowLabels = ["Goalkeeper", "Defenders", "Midfielders", "Forwards"];
  const rowPos = ["Goalkeeper", "Defender", "Midfielder", "Attacker"];
  const rows = counts.map((n, ri) => Array.from({ length: n }, (_, pi) => { const id = slots[`${ri}-${pi}`]; return id ? pool.find(x => String(x.id) === String(id)) || null : null; }));
  const picked = rows.flat().filter(Boolean);
  const topRating = picked.length ? Math.max(...picked.map(p => p.rating || 0)) : 0;
  const rowY = [81.5, 64, 46.5, 29];
  const sel = { background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontFamily: "inherit", fontSize: 14, padding: "8px 10px" };

  const fill = (src = pool, f = formation, mm = minMinutes, mc = maxClub) => {
    const picks = bxiPick(src, f, mm, mc), next = {};
    picks.forEach((row, ri) => row.forEach((p, pi) => { if (p) next[`${ri}-${pi}`] = p.id; }));
    setSlots(next);
  };
  const load = async () => {
    setError(""); setSlots({});
    const merged = { ...byLeague };
    try {
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (merged[k]) continue;
        setLoading(`Loading ${nameOf(k)} (${i + 1} of ${keys.length})...`);
        const r = await fetch(`/api/team-stats?mode=bestxi&leagueId=${k}&minMinutes=300`);
        const d = await r.json();
        if (!d.players?.length) throw new Error(`No player ratings found for ${nameOf(k)}${d.error ? ": " + d.error : ""}`);
        merged[k] = d;
        setByLeague({ ...merged });
      }
      const dm = new Map();
      keys.flatMap(k => (merged[k]?.players || []).map(p => ({ ...p, name: clean(p.name), lk: k }))).forEach(p => { const o = dm.get(p.id); if (!o || p.minutes > o.minutes) dm.set(p.id, p); });
      fill([...dm.values()]);
    } catch (e) { setError(e.message); }
    setLoading("");
  };
  const choose = (key, id) => setSlots(prev => { const n = { ...prev }; if (!id) { delete n[key]; return n; } Object.keys(n).forEach(k => { if (String(n[k]) === String(id)) delete n[k]; }); n[key] = id; return n; });
  const changeFormation = (f) => { const [d, m, fw] = CXI_FORMATIONS[f]; const cap = [1, d, m, fw]; setSlots(prev => { const n = {}; Object.keys(prev).forEach(k => { const [r, i] = k.split("-").map(Number); if (i < cap[r]) n[k] = prev[k]; }); return n; }); setFormation(f); };
  const toggle = (k) => setChosen(c => c.includes(k) ? c.filter(x => x !== k) : [...c, k]);

  const title = mode === "league" ? nameOf(leagueKey) : mode === "europe" ? "Europe Best XI" : "World Best XI";
  const season = byLeague[keys[0]]?.season;
  const seasonTxt = season ? `${season}/${String(Number(season) + 1).slice(2)}` : "";
  const sub = mode === "league" ? `Starting XI${seasonTxt ? " · " + seasonTxt : ""}` : `${keys.length} leagues${seasonTxt ? " · " + seasonTxt : ""}`;
  const leagueLogo = mode === "league" ? byLeague[leagueKey]?.leagueLogo : null;
  const download = async () => { setDownloading(true); try { await downloadCardImage(cardRef.current, `deep433-${mode}-best-xi.png`); } catch { alert("Download failed"); } setDownloading(false); };
  const clubColor = (name) => { const t = String(name || "").toLowerCase(); const h = CXI_COLORS.find(([k]) => t.includes(k)); return h ? h[1] : "#a78bfa"; };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {mode === "league" ? (
        <select value={leagueKey} onChange={e => { setLeagueKey(e.target.value); setSlots({}); }} style={sel}>
          {BXI_LEAGUES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {BXI_LEAGUES.map(([k, n]) => { const on = chosen.includes(k); return <button key={k} onClick={() => { toggle(k); setSlots({}); }} style={{ background: on ? "#facc15" : "#13131f", color: on ? "#1a1400" : "#e2e8f0", border: "1px solid #2a2a3a", borderRadius: 14, cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 10px" }}>{n}</button>; })}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select value={formation} onChange={e => changeFormation(e.target.value)} style={{ ...sel, flex: 1 }}>{Object.keys(CXI_FORMATIONS).map(k => <option key={k} value={k}>{k}</option>)}</select>
        <select value={minMinutes} onChange={e => setMinMinutes(Number(e.target.value))} style={{ ...sel, flex: 1 }}>{[300, 600, 900, 1200, 1800].map(v => <option key={v} value={v}>{v}+ minutes</option>)}</select>
        <select value={maxClub} onChange={e => setMaxClub(Number(e.target.value))} style={{ ...sel, flex: 1 }}><option value={0}>No club limit</option><option value={1}>Max 1 per club</option><option value={2}>Max 2 per club</option><option value={3}>Max 3 per club</option></select>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={load} disabled={!!loading || !keys.length} style={{ ...sel, cursor: "pointer", flex: 2, fontWeight: 800, background: "#facc15", color: "#1a1400" }}>{loading ? "Loading..." : ready ? "Reload / rebuild XI" : "Build XI"}</button>
        {ready && <button onClick={() => fill()} style={{ ...sel, cursor: "pointer", flex: 1, fontWeight: 700 }}>Re-pick</button>}
      </div>
      {loading && <div style={{ color: "#e2e8f0", fontSize: 14 }}>{loading} Each league is kept for 6 hours after the first load.</div>}
      {error && <div style={{ color: "#f87171", fontSize: 14 }}>{error}</div>}
      {ready && (
        <>
          <div style={{ background: "#13131f", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>The XI is picked automatically. Swap anyone below (top 40 by rating for that position).</div>
            {rows.map((row, ri) => row.map((p, pi) => (
              <div key={`${ri}-${pi}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <div style={{ width: 92, fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>{rowLabels[ri]} {ri === 0 ? "" : pi + 1}</div>
                <select value={slots[`${ri}-${pi}`] || ""} onChange={e => choose(`${ri}-${pi}`, e.target.value)} style={{ ...sel, flex: 1, fontSize: 13, padding: "6px 8px" }}>
                  <option value="">Choose player</option>
                  {pool.filter(x => x.position === rowPos[ri] && x.rating && x.minutes >= minMinutes).sort((a, b) => b.rating - a.rating).slice(0, 40).map(x => (
                    <option key={x.id} value={x.id}>{motmSurname(x.name)} · {x.team?.name} · {x.rating.toFixed(2)}</option>
                  ))}
                </select>
              </div>
            )))}
          </div>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share" maxW={460}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", overflow: "hidden", background: "repeating-linear-gradient(180deg, #0f4a27 0%, #0f4a27 7%, #135c2f 7%, #135c2f 14%)" }}>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "27%", background: "linear-gradient(180deg, rgba(76,29,149,0.95), rgba(30,16,70,0.75) 65%, transparent)" }} />
              <div style={{ position: "absolute", left: "4%", right: "4%", top: "24%", bottom: "8%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }}>
                <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 0, borderTop: "2px solid rgba(255,255,255,0.4)" }} />
                <div style={{ position: "absolute", left: "50%", top: "50%", width: "26%", aspectRatio: "1", marginLeft: "-13%", marginTop: "-13%", borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", top: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderTop: "none", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", bottom: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderBottom: "none", boxSizing: "border-box" }} />
              </div>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "54px 10px 0", textAlign: "center" }}>
                <div style={{ fontFamily: CXI_FONT, fontSize: 46, fontWeight: 900, letterSpacing: 4, textTransform: "uppercase", color: "#ffffff", lineHeight: 1, textShadow: "0 2px 12px rgba(0,0,0,0.7)", whiteSpace: "nowrap" }}>{title}</div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 6 }}>
                  {leagueLogo && <img src={leagueLogo} alt="" crossOrigin="anonymous" style={{ width: 26, height: 26, objectFit: "contain" }} />}
                  <div style={{ fontFamily: CXI_FONT, fontSize: 22, fontWeight: 800, letterSpacing: 4, color: "#fbbf24", textTransform: "uppercase" }}>{sub}</div>
                </div>
              </div>
              {rows.map((row, ri) => cxiRowXs(row.length).map((x, pi) => {
                const p = row[pi];
                const big = row.length < 5;
                const size = big ? 64 : 58, boxW = big ? 104 : 86, pillFs = big ? 19 : 17;
                const box = { position: "absolute", left: `${x}%`, top: `${rowY[ri]}%`, width: boxW, marginLeft: -boxW / 2, marginTop: -size / 2, textAlign: "center" };
                if (!p) return <div key={`${ri}-${pi}`} style={box}><div style={{ width: size, height: size, borderRadius: "50%", border: "3px dashed rgba(255,255,255,0.5)", boxSizing: "border-box", margin: "0 auto", color: "rgba(255,255,255,0.7)", fontSize: 32, lineHeight: `${size - 6}px`, fontWeight: 700 }}>+</div></div>;
                const top = p.rating === topRating, c = top ? "#facc15" : clubColor(p.team?.name);
                const surname = motmSurname(p.name);
                const nameFs = (big ? 21 : 17) * Math.max(0.72, Math.min(1, 8 / Math.max(surname.length, 1)));
                const photoStyle = { width: size, height: size, borderRadius: "50%", objectFit: "cover", border: `4px solid ${c}`, boxSizing: "border-box", background: "#0a0f0a", boxShadow: top ? "0 0 0 4px rgba(250,204,21,0.4), 0 6px 14px rgba(0,0,0,0.6)" : "0 6px 14px rgba(0,0,0,0.6)", display: "block" };
                return (
                  <div key={`${ri}-${pi}`} style={box}>
                    <div style={{ position: "relative", width: size, margin: "0 auto" }}>
                      {p.photo ? <img src={p.photo} alt="" crossOrigin="anonymous" style={photoStyle} /> : <div style={photoStyle} />}
                      <div style={{ position: "absolute", top: -8, right: -16, padding: "0 7px", borderRadius: 8, fontFamily: CXI_FONT, fontWeight: 900, fontSize: pillFs, lineHeight: 1.3, background: c, color: cxiInk(c), border: "2px solid #0a0a12", boxShadow: "0 3px 8px rgba(0,0,0,0.5)", whiteSpace: "nowrap" }}>{p.rating.toFixed(2)}</div>
                      {p.team?.logo && <div style={{ position: "absolute", bottom: -4, left: -12, width: 28, height: 28, borderRadius: "50%", background: "#ffffff", border: "2px solid #0a0a12", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center" }}><img src={p.team.logo} alt="" crossOrigin="anonymous" style={{ width: 20, height: 20, objectFit: "contain" }} /></div>}
                    </div>
                    <div style={{ display: "inline-block", maxWidth: boxW + 8, marginTop: 4, padding: "1px 6px 0", background: top ? "#facc15" : "#0a0a12", color: top ? "#1a1400" : "#ffffff", fontFamily: CXI_FONT, fontWeight: 900, fontSize: nameFs, letterSpacing: 0.3, textTransform: "uppercase", lineHeight: 1.2, borderBottom: `3px solid ${c}`, whiteSpace: "nowrap", boxSizing: "border-box" }}>{surname}</div>
                  </div>
                );
              }))}
              <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "14px 8px 9px", background: "linear-gradient(0deg, rgba(8,8,16,0.9), rgba(8,8,16,0.6) 70%, transparent)", textAlign: "center", fontFamily: CXI_FONT, fontSize: 15, fontWeight: 700, letterSpacing: 2.5, textTransform: "uppercase", color: "#cbd5e1" }}>Deep433 rating · only on Deep433</div>
            </div>
          </GraphicCard>
          {picked.length < 11 && <div style={{ color: "#fbbf24", fontSize: 13 }}>{picked.length} of 11 chosen. Lower the minutes or loosen the club limit to fill the rest, or pick by hand.</div>}
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>{downloading ? "Generating..." : "⬇ Download PNG"}</button>
        </>
      )}
    </div>
  );
}

// ─── STARTING XI (confirmed line-up or hand picked, one team) ────────────────
// Rows run from the goalkeeper (bottom) up to the forwards (top). Fixed pixel sizes designed for the 460px download width.
const SXI_FORMS = {
  "4-3-3": [1, 4, 3, 3], "4-2-3-1": [1, 4, 2, 3, 1], "4-4-2": [1, 4, 4, 2], "4-1-4-1": [1, 4, 1, 4, 1], "4-4-1-1": [1, 4, 4, 1, 1],
  "3-5-2": [1, 3, 5, 2], "3-4-3": [1, 3, 4, 3], "3-4-2-1": [1, 3, 4, 2, 1], "5-3-2": [1, 5, 3, 2], "5-4-1": [1, 5, 4, 1],
};
// Confirmed line-ups carry a grid ("row:col") per player. Without it, fall back to goalkeeper / defender / midfielder / forward.
function sxiRowsFromLineup(players, formation) {
  const withGrid = (players || []).filter(p => p.grid && /^\d+:\d+$/.test(p.grid));
  if (withGrid.length >= 10) {
    const byRow = {};
    withGrid.forEach(p => { const [r, c] = p.grid.split(":").map(Number); (byRow[r] = byRow[r] || []).push({ ...p, col: c }); });
    return Object.keys(byRow).map(Number).sort((a, b) => a - b).map(r => byRow[r].sort((a, b) => a.col - b.col));
  }
  const order = ["G", "D", "M", "F"];
  const rows = order.map(k => (players || []).filter(p => String(p.position || "").charAt(0).toUpperCase() === k));
  return rows.filter(r => r.length);
}
function StartingXIGraphic() {
  const cardRef = useRef(null);
  const [src, setSrc] = useState("confirmed");
  const [fx, setFx] = useState(null);
  const [lineup, setLineup] = useState(null);
  const [side, setSide] = useState("home");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [team, setTeam] = useState(null);
  const [query, setQuery] = useState("");
  const [sugg, setSugg] = useState([]);
  const [squad, setSquad] = useState([]);
  const [formation, setFormation] = useState("4-3-3");
  const [slots, setSlots] = useState({});
  const [opp, setOpp] = useState("");
  const [extra, setExtra] = useState("");
  const [downloading, setDownloading] = useState(false);
  const sel = { background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontFamily: "inherit", fontSize: 14, padding: "8px 10px" };
  const inp = { ...sel, width: "100%", boxSizing: "border-box", fontSize: 15, padding: "10px 12px" };
  const clean = (n) => String(n || "").replace(/&apos;|&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

  const loadLineup = async (f) => {
    setFx(f); setLineup(null); setError(""); setSide("home");
    if (!f.fixtureId) { setError("No fixture ID available for this match."); return; }
    setLoading(true);
    try {
      const params = new URLSearchParams({ fixtureId: f.fixtureId });
      if (f.home) params.set("homeTeam", f.home);
      if (f.away) params.set("awayTeam", f.away);
      const d = await fetch(`/api/match-lineup?${params}`).then(r => r.json());
      if (!d.available || !d.home?.players?.length) throw new Error("Lineup not confirmed yet. Check back closer to kick-off, or switch to Pick my own.");
      setLineup(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };
  const search = async (q) => {
    setQuery(q); setTeam(null); setSquad([]); setSlots({});
    if (q.length < 3) { setSugg([]); return; }
    try { const d = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(q)}`).then(r => r.json()); setSugg(d.teams || []); } catch {}
  };
  const chooseTeam = async (t) => {
    setTeam(t); setQuery(t.name); setSugg([]); setLoading(true); setError("");
    try {
      const d = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`).then(r => r.json());
      if (!d.players?.length) throw new Error("No squad found for this team.");
      setSquad(d.players.map(p => ({ ...p, name: clean(p.name) })));
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  // What the card draws: rows from the goalkeeper up, plus team details.
  let rowsData = [], teamName = "", teamLogo = null, formTxt = "", oppName = "";
  if (src === "confirmed" && lineup) {
    const L = side === "home" ? lineup.home : lineup.away;
    if (L) {
      teamName = L.team || (side === "home" ? fx?.home : fx?.away) || "";
      teamLogo = L.logo || (side === "home" ? fx?.homeLogo : fx?.awayLogo) || null;
      formTxt = L.formation || "";
      oppName = (side === "home" ? fx?.away : fx?.home) || "";
      rowsData = sxiRowsFromLineup(L.players, L.formation).map(r => r.map(p => ({ name: clean(p.name), number: p.number, photo: p.photo })));
    }
  } else if (src === "pick" && team) {
    const shape = SXI_FORMS[formation];
    teamName = team.name; teamLogo = team.logo; formTxt = formation; oppName = opp;
    rowsData = shape.map((n, ri) => Array.from({ length: n }, (_, pi) => { const id = slots[`${ri}-${pi}`]; const p = id ? squad.find(x => String(x.id) === String(id)) : null; return p ? { name: p.name, number: p.number, photo: p.photo } : null; }));
  }
  const nRows = rowsData.length;
  const filled = rowsData.flat().filter(Boolean).length;
  const [tc] = cxiTeamColors(teamName, "");
  const defaultExtra = [oppName ? `vs ${oppName}` : "", src === "confirmed" ? (fx?.leagueLabel || "") : ""].filter(Boolean).join(" · ");
  const extraTxt = extra.trim() || defaultExtra;
  const dense = nRows >= 5;
  const yTop = dense ? 33 : 34, yBot = dense ? 85 : 82;
  const rowYs = rowsData.map((_, i) => nRows > 1 ? yBot - (i * (yBot - yTop)) / (nRows - 1) : yBot);
  const choose = (key, id) => setSlots(prev => { const n = { ...prev }; if (!id) { delete n[key]; return n; } Object.keys(n).forEach(k => { if (String(n[k]) === String(id)) delete n[k]; }); n[key] = id; return n; });
  const changeForm = (f) => { const shape = SXI_FORMS[f]; setSlots(prev => { const n = {}; Object.keys(prev).forEach(k => { const [r, i] = k.split("-").map(Number); if (r < shape.length && i < shape[r]) n[k] = prev[k]; }); return n; }); setFormation(f); };
  const rowLabel = (ri, n) => ri === 0 ? "Goalkeeper" : ri === n - 1 ? "Forward" : ri === 1 ? "Defender" : "Midfield";
  const download = async () => { setDownloading(true); try { await downloadCardImage(cardRef.current, `deep433-starting-xi-${teamName.replace(/\W+/g, "-")}.png`); } catch { alert("Download failed"); } setDownloading(false); };
  const posOrder = { Goalkeeper: 0, Defender: 1, Midfielder: 2, Attacker: 3 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {[["confirmed", "Confirmed line-up"], ["pick", "Pick my own"]].map(([k, l]) => (
          <button key={k} onClick={() => { setSrc(k); setError(""); }} style={{ ...sel, flex: 1, cursor: "pointer", fontWeight: 800, background: src === k ? "#facc15" : "#13131f", color: src === k ? "#1a1400" : "#e2e8f0" }}>{l}</button>
        ))}
      </div>

      {src === "confirmed" && (
        <>
          {!fx ? <FixturePicker onSelect={loadLineup} /> : (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
              <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{fx.home} vs {fx.away}</span>
              <button onClick={() => { setFx(null); setLineup(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
            </div>
          )}
          {lineup && (
            <div style={{ display: "flex", gap: 8 }}>
              {[["home", fx?.home], ["away", fx?.away]].map(([k, n]) => (
                <button key={k} onClick={() => setSide(k)} style={{ ...sel, flex: 1, cursor: "pointer", fontWeight: 800, background: side === k ? "#4ade80" : "#13131f", color: side === k ? "#0a0f0a" : "#e2e8f0" }}>{n}</button>
              ))}
            </div>
          )}
        </>
      )}

      {src === "pick" && (
        <>
          <div style={{ position: "relative" }}>
            <input placeholder="Search team e.g. Arsenal" value={query} onChange={e => search(e.target.value)} style={{ ...inp, borderColor: team ? "#4ade80" : "#2a2a3a" }} />
            {sugg.length > 0 && !team && (
              <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 10, marginTop: 4, maxHeight: 200, overflowY: "auto" }}>
                {sugg.map(t => (
                  <div key={t.id} onClick={() => chooseTeam(t)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
                    {t.logo && <img src={t.logo} alt="" style={{ width: 24, height: 24, objectFit: "contain" }} />}
                    <div><div style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{t.name}</div><div style={{ fontSize: 13, color: "#e2e8f0" }}>{t.country}</div></div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {squad.length > 0 && (
            <>
              <div style={{ display: "flex", gap: 8 }}>
                <select value={formation} onChange={e => changeForm(e.target.value)} style={{ ...sel, flex: 1 }}>{Object.keys(SXI_FORMS).map(k => <option key={k} value={k}>{k}</option>)}</select>
                <button onClick={() => setSlots({})} style={{ ...sel, cursor: "pointer", fontWeight: 700 }}>Clear</button>
              </div>
              <input placeholder="Opponent (optional), e.g. Bournemouth" value={opp} onChange={e => setOpp(e.target.value)} style={inp} />
              <div style={{ background: "#13131f", borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>Pick each player, left to right on the pitch, goalkeeper first. Nothing is forced by position.</div>
                {SXI_FORMS[formation].map((n, ri) => Array.from({ length: n }, (_, pi) => (
                  <div key={`${ri}-${pi}`} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <div style={{ width: 92, fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>{rowLabel(ri, SXI_FORMS[formation].length)} {ri === 0 ? "" : pi + 1}</div>
                    <select value={slots[`${ri}-${pi}`] || ""} onChange={e => choose(`${ri}-${pi}`, e.target.value)} style={{ ...sel, flex: 1, fontSize: 13, padding: "6px 8px" }}>
                      <option value="">Choose player</option>
                      {[...squad].sort((a, b) => (posOrder[a.position] ?? 9) - (posOrder[b.position] ?? 9) || String(a.name).localeCompare(String(b.name))).map(x => (
                        <option key={x.id} value={x.id}>{x.number ? `${x.number} · ` : ""}{x.name} · {String(x.position || "").slice(0, 3)}</option>
                      ))}
                    </select>
                  </div>
                )))}
              </div>
            </>
          )}
        </>
      )}

      {loading && <div style={{ color: "#e2e8f0", fontSize: 14 }}>Loading...</div>}
      {error && <div style={{ color: "#f87171", fontSize: 14 }}>{error}</div>}
      {nRows > 0 && (
        <>
          <input placeholder="Extra line under the title (optional)" value={extra} onChange={e => setExtra(e.target.value)} style={inp} />
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share" maxW={460}>
            <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", overflow: "hidden", background: `linear-gradient(90deg, ${cxiRgba(tc, 0.28)}, transparent 45%), repeating-linear-gradient(180deg, #0f4a27 0%, #0f4a27 7%, #135c2f 7%, #135c2f 14%)` }}>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "30%", background: `radial-gradient(ellipse at 0% 20%, ${cxiRgba(tc, 0.8)}, transparent 70%), linear-gradient(180deg, rgba(8,8,16,0.95), rgba(8,8,16,0.7) 60%, rgba(8,8,16,0))` }} />
              <div style={{ position: "absolute", left: "4%", right: "4%", top: "28%", bottom: "8%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }}>
                <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: 0, borderTop: "2px solid rgba(255,255,255,0.4)" }} />
                <div style={{ position: "absolute", left: "50%", top: "50%", width: "26%", aspectRatio: "1", marginLeft: "-13%", marginTop: "-13%", borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", top: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderTop: "none", boxSizing: "border-box" }} />
                <div style={{ position: "absolute", left: "24%", right: "24%", bottom: 0, height: "14%", border: "2px solid rgba(255,255,255,0.4)", borderBottom: "none", boxSizing: "border-box" }} />
              </div>
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "54px 10px 0", textAlign: "center" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  {teamLogo && <img src={teamLogo} alt="" crossOrigin="anonymous" style={{ width: 42, height: 42, objectFit: "contain" }} />}
                  <div style={{ fontFamily: CXI_FONT, fontSize: teamName.length > 14 ? 38 : 46, fontWeight: 900, letterSpacing: 3, textTransform: "uppercase", color: "#ffffff", lineHeight: 1, textShadow: "0 2px 12px rgba(0,0,0,0.7)", whiteSpace: "nowrap" }}>{teamName}</div>
                </div>
                <div style={{ fontFamily: CXI_FONT, fontSize: 24, fontWeight: 800, letterSpacing: 4, color: "#fbbf24", textTransform: "uppercase", marginTop: 4 }}>Starting XI{formTxt ? ` · ${formTxt}` : ""}</div>
                {extraTxt && <div style={{ fontFamily: CXI_FONT, fontSize: 16, fontWeight: 700, letterSpacing: 2, color: "#e2e8f0", textTransform: "uppercase", marginTop: 1 }}>{extraTxt}</div>}
              </div>
              {rowsData.map((row, ri) => cxiRowXs(row.length).map((x, pi) => {
                const p = row[pi];
                const size = dense ? 46 : row.length < 5 ? 64 : 58;
                const boxW = Math.min(104, Math.floor((460 * 0.92) / Math.max(row.length, 1)));
                const box = { position: "absolute", left: `${x}%`, top: `${rowYs[ri]}%`, width: boxW, marginLeft: -boxW / 2, marginTop: -size / 2, textAlign: "center" };
                if (!p) return <div key={`${ri}-${pi}`} style={box}><div style={{ width: size, height: size, borderRadius: "50%", border: "3px dashed rgba(255,255,255,0.5)", boxSizing: "border-box", margin: "0 auto", color: "rgba(255,255,255,0.7)", fontSize: 30, lineHeight: `${size - 6}px`, fontWeight: 700 }}>+</div></div>;
                const surname = motmSurname(p.name);
                const base = dense ? 16 : row.length < 5 ? 21 : 18;
                const nameFs = Math.max(11, Math.min(base, (boxW + 6 - 12) / (Math.max(surname.length, 1) * 0.5)));
                const photoStyle = { width: size, height: size, borderRadius: "50%", objectFit: "cover", border: `4px solid ${tc}`, boxSizing: "border-box", background: "#0a0f0a", boxShadow: "0 6px 14px rgba(0,0,0,0.6)", display: "block" };
                return (
                  <div key={`${ri}-${pi}`} style={box}>
                    <div style={{ position: "relative", width: size, margin: "0 auto" }}>
                      {p.photo ? <img src={p.photo} alt="" crossOrigin="anonymous" style={photoStyle} /> : <div style={photoStyle} />}
                      {p.number != null && p.number !== "" && <div style={{ position: "absolute", top: -8, right: -14, minWidth: 24, textAlign: "center", padding: "0 6px", borderRadius: 8, fontFamily: CXI_FONT, fontWeight: 900, fontSize: dense ? 15 : 19, lineHeight: 1.3, background: tc, color: cxiInk(tc), border: "2px solid #0a0a12", boxShadow: "0 3px 8px rgba(0,0,0,0.5)", boxSizing: "border-box" }}>{p.number}</div>}
                    </div>
                    <div style={{ display: "inline-block", maxWidth: boxW + 6, marginTop: 4, padding: "1px 6px 0", background: "#0a0a12", color: "#ffffff", fontFamily: CXI_FONT, fontWeight: 900, fontSize: nameFs, letterSpacing: 0.3, textTransform: "uppercase", lineHeight: 1.2, borderBottom: `3px solid ${tc}`, whiteSpace: "nowrap", boxSizing: "border-box" }}>{surname}</div>
                  </div>
                );
              }))}
              <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "14px 8px 9px", background: "linear-gradient(0deg, rgba(8,8,16,0.9), rgba(8,8,16,0.6) 70%, transparent)", textAlign: "center", fontFamily: CXI_FONT, fontSize: 15, fontWeight: 700, letterSpacing: 2.5, textTransform: "uppercase", color: "#cbd5e1" }}>Only on Deep433</div>
            </div>
          </GraphicCard>
          {src === "pick" && filled < 11 && <div style={{ color: "#fbbf24", fontSize: 13 }}>{filled} of 11 chosen. Empty slots show a dashed circle, so fill them all before you download.</div>}
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>{downloading ? "Generating..." : "⬇ Download PNG"}</button>
        </>
      )}
    </div>
  );
}

// ─── SEASON COMPARE (one stat, one team, this season v last season at the same point) ───
// Data from /api/team-stats?mode=seasoncompare. Fixed pixel sizes designed for the 460px download width.
const SC_STATS = {
  cleansheets: { label: "Clean sheets", title: "Clean sheets", short: "CS" },
  goalsfor: { label: "Goals scored", title: "Goals scored", short: "GF" },
  goalsagainst: { label: "Goals conceded (fewest first)", title: "Fewest goals conceded", short: "GA", asc: true },
  goaldiff: { label: "Goal difference", title: "Goal difference", short: "GD", signed: true },
  points: { label: "Points", title: "Points", short: "PTS" },
  wins: { label: "Wins", title: "Wins", short: "W" },
  homepts: { label: "Home points", title: "Home points", short: "HP" },
  awaypts: { label: "Away points", title: "Away points", short: "AP" },
  fts: { label: "Failed to score (fewest first)", title: "Fewest failed to score", short: "FTS", asc: true },
  btts: { label: "Both teams scored", title: "Both teams scored", short: "BTTS" },
  over25: { label: "Over 2.5 goals", title: "Over 2.5 goals", short: "O2.5" },
};
const SC_LEAGUES = [["pl", "Premier League"], ["laliga", "La Liga"], ["seriea", "Serie A"], ["bundesliga", "Bundesliga"], ["ligue1", "Ligue 1"], ["championship", "Championship"], ["eredivisie", "Eredivisie"], ["primeiraliga", "Primeira Liga"], ["scotprem", "Scottish Premiership"]];
function scRank(rows, key, asc) {
  const v = (r) => r[key];
  const sorted = [...rows].sort((a, b) => (asc ? v(a) - v(b) : v(b) - v(a)) || b.goaldiff - a.goaldiff || String(a.name).localeCompare(String(b.name)));
  return sorted.map(r => ({ ...r, pos: 1 + rows.filter(o => (asc ? v(o) < v(r) : v(o) > v(r))).length }));
}
function SeasonCompareGraphic() {
  const cardRef = useRef(null);
  const [league, setLeague] = useState("pl");
  const [statKey, setStatKey] = useState("cleansheets");
  const [team, setTeam] = useState("");
  const [data, setData] = useState(null);
  const [nInput, setNInput] = useState("");
  const [count, setCount] = useState(3); // teams shown per season, 1 to 5: 1 = just the chosen team, 2 to 5 = the top N with the chosen team highlighted
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const sel = { background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontFamily: "inherit", fontSize: 14, padding: "8px 10px" };
  const def = SC_STATS[statKey];
  const load = async () => {
    setLoading(true); setError("");
    try {
      const d = await fetch(`/api/team-stats?mode=seasoncompare&leagueId=${league}${nInput ? `&n=${parseInt(nInput)}` : ""}`).then(r => r.json());
      if (d.error || !d.cur?.length) throw new Error(d.error || "No data for this league yet.");
      setData(d);
      if (!team || !d.cur.some(t => t.name === team)) setTeam(d.cur.find(t => /arsenal/i.test(t.name))?.name || [...d.cur].sort((a, b) => a.name.localeCompare(b.name))[0].name);
    } catch (e) { setError(e.message); setData(null); }
    setLoading(false);
  };
  const leagueLabel = (SC_LEAGUES.find(x => x[0] === league) || [0, league])[1];
  const season = data?.season;
  const lab = (s) => `${s}/${String(s + 1).slice(2)}`;
  const download = async () => { setDownloading(true); try { await downloadCardImage(cardRef.current, `deep433-${statKey}-${(team || "team").replace(/\W+/g, "-")}.png`); } catch { alert("Download failed"); } setDownloading(false); };
  const fmt = (v) => def?.signed && v > 0 ? `+${v}` : String(v);

  // Panel: top 3 for the stat, with the chosen team always shown (extra row if it is outside the top 3).
  const panel = (rows, seasonLabel, tc) => {
    if (!rows) return null;
    const ranked = scRank(rows, statKey, def.asc);
    const top = ranked.slice(0, count);
    const mine = ranked.find(r => r.name === team);
    if (count === 1) {
      const ord = (n) => n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]);
      return (
        <div style={{ background: "#141a2b", border: "1px solid #2a3552", borderRadius: 14, padding: "12px 16px 14px", position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 6, background: tc }} />
          <div style={{ fontFamily: CXI_FONT, fontSize: 20, fontWeight: 900, letterSpacing: 3, color: "#fbbf24", textTransform: "uppercase" }}>{seasonLabel} season</div>
          {mine ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 4 }}>
              {mine.logo ? <img src={mine.logo} alt="" crossOrigin="anonymous" style={{ width: 62, height: 62, objectFit: "contain" }} /> : <div style={{ width: 62 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: CXI_FONT, fontSize: 28, fontWeight: 900, color: "#ffffff", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{mine.name}</div>
                <div style={{ fontFamily: CXI_FONT, fontSize: 19, fontWeight: 700, letterSpacing: 1.5, color: "#94a3b8", textTransform: "uppercase" }}>{ord(mine.pos)} in {leagueLabel}</div>
              </div>
              <div style={{ fontFamily: CXI_FONT, fontSize: 68, fontWeight: 900, color: "#fbbf24", lineHeight: 1 }}>{fmt(mine[statKey])}</div>
            </div>
          ) : <div style={{ padding: "10px 0", fontFamily: CXI_FONT, fontSize: 19, fontWeight: 700, color: "#94a3b8" }}>{team} not in {leagueLabel} this season</div>}
        </div>
      );
    }
    const extra = mine && !top.some(r => r.id === mine.id) ? mine : null;
    const Row = ({ r }) => {
      const me = r.name === team;
      return (
        <div style={{ display: "grid", gridTemplateColumns: "30px 30px 1fr 34px 64px", alignItems: "center", gap: 8, height: count <= 3 ? 38 : count === 4 ? 34 : 31, padding: "0 10px", borderRadius: 8, background: me ? cxiRgba(tc, 0.38) : "transparent", position: "relative", overflow: "hidden" }}>
          {me && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, background: tc }} />}
          <div style={{ fontFamily: CXI_FONT, fontSize: count <= 3 ? 24 : 21, fontWeight: 900, color: me ? "#ffffff" : "#cbd5e1", textAlign: "center" }}>{r.pos}</div>
          {r.logo ? <img src={r.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} /> : <div />}
          <div style={{ fontFamily: CXI_FONT, fontSize: count <= 3 ? 24 : 21, fontWeight: 800, color: "#ffffff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
          <div style={{ fontFamily: CXI_FONT, fontSize: 18, fontWeight: 700, color: "#94a3b8", textAlign: "center" }}>{r.p}</div>
          <div style={{ fontFamily: CXI_FONT, fontSize: count <= 3 ? 30 : 26, fontWeight: 900, color: "#fbbf24", textAlign: "right" }}>{fmt(r[statKey])}</div>
        </div>
      );
    };
    return (
      <div style={{ background: "#141a2b", border: "1px solid #2a3552", borderRadius: 14, padding: "10px 10px 8px" }}>
        <div style={{ fontFamily: CXI_FONT, fontSize: 20, fontWeight: 900, letterSpacing: 3, color: "#fbbf24", textTransform: "uppercase", padding: "0 6px 4px" }}>{seasonLabel} season</div>
        <div style={{ display: "grid", gridTemplateColumns: "30px 30px 1fr 34px 64px", gap: 8, padding: "0 10px 2px", fontFamily: CXI_FONT, fontSize: 13, fontWeight: 800, letterSpacing: 1.5, color: "#64748b", textTransform: "uppercase" }}>
          <div style={{ textAlign: "center" }}>Pos</div><div /><div>Club</div><div style={{ textAlign: "center" }}>P</div><div style={{ textAlign: "right" }}>{def.short}</div>
        </div>
        {top.map(r => <Row key={r.id} r={r} />)}
        {extra && <><div style={{ textAlign: "center", color: "#64748b", fontSize: 14, lineHeight: "8px", letterSpacing: 4 }}>· · ·</div><Row r={extra} /></>}
        {!mine && <div style={{ padding: "6px 10px", fontFamily: CXI_FONT, fontSize: 17, fontWeight: 700, color: "#94a3b8" }}>{team} not in {leagueLabel} this season</div>}
      </div>
    );
  };

  let curRow = null, prevRow = null, delta = null, better = null;
  if (data && team) {
    curRow = data.cur.find(r => r.name === team);
    prevRow = data.prev.find(r => r.name === team);
    if (curRow && prevRow) { delta = curRow[statKey] - prevRow[statKey]; better = delta === 0 ? null : def.asc ? delta < 0 : delta > 0; }
  }
  const [tc] = cxiTeamColors(team || "", "");
  const title = def.title;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select value={league} onChange={e => { setLeague(e.target.value); setData(null); }} style={{ ...sel, flex: 1 }}>{SC_LEAGUES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select value={statKey} onChange={e => setStatKey(e.target.value)} style={{ ...sel, flex: 1 }}>{Object.entries(SC_STATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input value={nInput} onChange={e => setNInput(e.target.value.replace(/\D/g, ""))} placeholder="Matches (blank = current)" style={{ ...sel, flex: 1, fontSize: 15 }} />
        <button onClick={load} disabled={loading} style={{ ...sel, flex: 1, cursor: "pointer", fontWeight: 800, background: "#facc15", color: "#1a1400" }}>{loading ? "Loading..." : data ? "Reload" : "Load"}</button>
      </div>
      {error && <div style={{ color: "#f87171", fontSize: 14 }}>{error}</div>}
      {data && (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ ...sel, display: "flex", alignItems: "center", color: "#94a3b8", fontWeight: 700 }}>Teams shown</div>
            {[1, 2, 3, 4, 5].map(k => (
              <button key={k} onClick={() => setCount(k)} style={{ ...sel, flex: 1, cursor: "pointer", fontWeight: 800, fontSize: 17, background: count === k ? "#4ade80" : "#13131f", color: count === k ? "#0a0f0a" : "#e2e8f0" }}>{k}</button>
            ))}
          </div>
          <select value={team} onChange={e => setTeam(e.target.value)} style={sel}>{[...data.cur].sort((a, b) => a.name.localeCompare(b.name)).map(t => <option key={t.id} value={t.name}>{t.name}</option>)}</select>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share" maxW={460}>
            <div style={{ position: "relative", width: "100%", minHeight: 613, boxSizing: "border-box", padding: "54px 14px 12px", display: "flex", flexDirection: "column", gap: 10, background: `radial-gradient(ellipse at 50% 0%, ${cxiRgba(tc, 0.45)}, transparent 62%), #0a0f1c` }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontFamily: CXI_FONT, fontSize: title.length > 18 ? 34 : 42, fontWeight: 900, letterSpacing: 3, textTransform: "uppercase", color: "#ffffff", lineHeight: 1.05, whiteSpace: "nowrap" }}>{title}</div>
                <div style={{ fontFamily: CXI_FONT, fontSize: 21, fontWeight: 800, letterSpacing: 3, textTransform: "uppercase", color: "#fbbf24", marginTop: 2 }}>{team} · after {data.n} matches</div>
              </div>
              {panel(data.cur, lab(season), tc)}
              <div style={{ textAlign: "center" }}>
                {prevRow && curRow ? (
                  <span style={{ display: "inline-block", fontFamily: CXI_FONT, fontSize: 22, fontWeight: 900, letterSpacing: 1.5, textTransform: "uppercase", padding: "3px 18px", borderRadius: 20, background: better === null ? "#334155" : better ? "#16a34a" : "#dc2626", color: "#ffffff", boxShadow: "0 4px 14px rgba(0,0,0,0.4)" }}>
                    {delta === 0 ? "Same as last season" : `${delta > 0 ? "▲ +" : "▼ "}${def.signed ? delta : delta} vs last season`}
                  </span>
                ) : <span style={{ fontFamily: CXI_FONT, fontSize: 18, fontWeight: 700, color: "#94a3b8" }}>{data.prevMissing ? "Last season not available" : `${team} was not in ${leagueLabel} last season`}</span>}
              </div>
              {panel(data.prev, lab(season - 1), tc)}
              <div style={{ marginTop: "auto", textAlign: "center", fontFamily: CXI_FONT, fontSize: 15, fontWeight: 700, letterSpacing: 2.5, textTransform: "uppercase", color: "#94a3b8", paddingTop: 4 }}>Deep433 · only on Deep433</div>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>{downloading ? "Generating..." : "⬇ Download PNG"}</button>
        </>
      )}
    </div>
  );
}

// ─── FORM CARD ───────────────────────────────────────────────────────────────
// Last five results, goals scored and conceded, plus optional match stats, for two teams side by side or for one team.
const FORM_COL = { W: "#22c55e", D: "#94a3b8", L: "#ef4444" };
const FORM_EXTRAS = [
  { key: "sot", label: "Shots on target", better: "high", fmt: v => String(v) },
  { key: "shots", label: "Total shots", better: "high", fmt: v => String(v) },
  { key: "poss", label: "Avg possession", better: "high", fmt: v => `${v}%` },
  { key: "corners", label: "Corners", better: "high", fmt: v => String(v) },
  { key: "xg", label: "xG", better: "high", fmt: v => v.toFixed(1) },
];
function formSummary(f) {
  const L = f?.matches || [];
  const w = L.filter(m => m.res === "W").length, d = L.filter(m => m.res === "D").length, l = L.filter(m => m.res === "L").length;
  const total = key => { const v = L.map(m => m.stats?.[key]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
  const poss = L.map(m => m.stats?.poss).filter(x => x != null);
  return {
    n: L.length, w, d, l, pts: w * 3 + d,
    gf: L.reduce((a, m) => a + m.gf, 0), ga: L.reduce((a, m) => a + m.ga, 0),
    sot: total("sot"), shots: total("shots"), corners: total("corners"), xg: total("xg"),
    poss: poss.length ? Math.round(poss.reduce((a, b) => a + b, 0) / poss.length) : null,
  };
}
function FormTile({ m }) {
  const c = FORM_COL[m.res];
  return (
    <div style={{ flex: 1, minWidth: 0, borderRadius: 8, overflow: "hidden", background: "#0d1220", border: `2px solid ${c}`, textAlign: "center", boxSizing: "border-box" }}>
      <div style={{ background: c, color: "#0a0a12", fontFamily: CXI_FONT, fontWeight: 900, fontSize: 22, lineHeight: "26px" }}>{m.res}</div>
      <div style={{ fontFamily: CXI_FONT, fontWeight: 900, fontSize: 30, color: "#ffffff", lineHeight: "36px" }}>{m.gf}-{m.ga}</div>
      <div style={{ height: 38, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
        {m.opp.logo
          ? <img src={m.opp.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />
          : <span style={{ fontFamily: CXI_FONT, fontWeight: 800, fontSize: 18, color: "#e2e8f0" }}>{String(m.opp.name || "").slice(0, 3).toUpperCase()}</span>}
        <span style={{ fontFamily: CXI_FONT, fontWeight: 800, fontSize: 13, color: "#94a3b8" }}>{m.home ? "H" : "A"}</span>
      </div>
    </div>
  );
}
function FormCardGraphic() {
  const cardRef = useRef(null);
  const [mode, setMode] = useState("two");
  const [teams, setTeams] = useState([null, null]);
  const [queries, setQueries] = useState(["", ""]);
  const [sugg, setSugg] = useState([[], []]);
  const [scope, setScope] = useState("all");
  const [opts, setOpts] = useState({ sot: true, shots: false, poss: false, corners: false, xg: false });
  const [showPicker, setShowPicker] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  const setAt = (arr, i, v) => arr.map((x, k) => (k === i ? v : x));
  const search = async (i, q) => {
    setQueries(prev => setAt(prev, i, q));
    setTeams(prev => setAt(prev, i, null));
    setData(null);
    if (q.length < 3) { setSugg(prev => setAt(prev, i, [])); return; }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(q)}`);
      const d = await r.json();
      setSugg(prev => setAt(prev, i, d.teams || []));
    } catch {}
  };
  const choose = (i, t) => { setTeams(prev => setAt(prev, i, t)); setQueries(prev => setAt(prev, i, t.name)); setSugg(prev => setAt(prev, i, [])); setData(null); };
  const switchMode = (m) => { setMode(m); setData(null); setError(""); };

  const need = mode === "one" ? [0] : [0, 1];
  const ready = need.every(i => teams[i]);
  const load = async () => {
    if (!ready) return;
    setLoading(true); setError(""); setData(null);
    try {
      const out = await Promise.all(need.map(i =>
        fetch(`/api/team-stats?mode=teamform&teamId=${teams[i].id}&n=5${scope !== "all" ? `&leagueId=${scope}` : ""}`).then(r => r.json())));
      out.forEach((o, k) => {
        if (o.error) throw new Error(o.error);
        if (!o.matches?.length) throw new Error(`No finished matches found for ${teams[need[k]].name}${scope !== "all" ? " in this competition" : ""}.`);
      });
      setData(out.map((o, k) => ({ ...o, team: { ...teams[need[k]], ...(o.team || {}), name: teams[need[k]].name, logo: o.team?.logo || teams[need[k]].logo } })));
    } catch (e) { setError(e.message); }
    setLoading(false);
  };
  const download = async () => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, `deep433-form-${data.map(d => d.team.name).join("-v-")}.png`); } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const sums = data ? data.map(formSummary) : [];
  const nMatches = sums.length ? Math.max(...sums.map(s => s.n)) : 5;
  const scopeLabel = scope === "all" ? "All competitions" : (LEAGUE_OPTIONS.find(l => l.id === scope)?.label || "League");
  const rowsDef = data ? [
    { label: "Goals scored", get: s => s.gf, better: "high", fmt: v => String(v) },
    { label: "Goals conceded", get: s => s.ga, better: "low", fmt: v => String(v) },
    { label: `Points (of ${nMatches * 3})`, get: s => s.pts, better: "high", fmt: v => String(v) },
    ...FORM_EXTRAS.filter(x => opts[x.key]).map(x => ({ label: x.label, get: s => s[x.key], better: x.better, fmt: x.fmt })),
  ] : [];
  const [hCol, aCol] = cxiTeamColors(data?.[0]?.team?.name, data?.[1]?.team?.name || "");
  const best = (d, mine, other, better) => (mine == null || other == null || mine === other) ? false : (better === "high" ? mine > other : mine < other);
  const pill = { border: "1px solid #2a2a3a", background: "none", borderRadius: 16, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "6px 12px" };
  const inp = { width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 16, padding: "10px 14px", outline: "none", fontFamily: "inherit", boxSizing: "border-box" };
  const sel = { background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontFamily: "inherit", fontSize: 14, padding: "8px 10px" };

  const teamBox = (i, placeholder) => (
    <div key={i} style={{ position: "relative" }}>
      <input placeholder={placeholder} value={queries[i]} onChange={e => search(i, e.target.value)} style={{ ...inp, borderColor: teams[i] ? "#4ade80" : "#2a2a3a" }} />
      {sugg[i].length > 0 && !teams[i] && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 10, marginTop: 4, maxHeight: 200, overflowY: "auto" }}>
          {sugg[i].map(t => (
            <div key={t.id} onClick={() => choose(i, t)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
              {t.logo && <img src={t.logo} alt="" style={{ width: 24, height: 24, objectFit: "contain" }} />}
              <div><div style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{t.name}</div><div style={{ fontSize: 13, color: "#e2e8f0" }}>{t.country}</div></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["two", "Two teams"], ["one", "One team"]].map(([k, l]) => (
          <button key={k} onClick={() => switchMode(k)} style={{ ...pill, background: mode === k ? "#4ade8022" : "none", borderColor: mode === k ? "#4ade80" : "#2a2a3a", color: mode === k ? "#4ade80" : "#e2e8f0" }}>{l}</button>
        ))}
        {mode === "two" && <button onClick={() => setShowPicker(v => !v)} style={pill}>{showPicker ? "Hide fixtures" : "Pick from fixtures"}</button>}
      </div>
      {mode === "two" && showPicker && (
        <FixturePicker onSelect={(f) => {
          setTeams([{ id: f.homeId, name: f.home, logo: f.homeLogo }, { id: f.awayId, name: f.away, logo: f.awayLogo }]);
          setQueries([f.home, f.away]); setSugg([[], []]); setShowPicker(false); setData(null);
        }} />
      )}
      {teamBox(0, mode === "one" ? "Search team e.g. Arsenal" : "Team 1 e.g. Arsenal")}
      {mode === "two" && teamBox(1, "Team 2 e.g. Real Madrid")}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <select value={scope} onChange={e => { setScope(e.target.value); setData(null); }} style={sel}>
          <option value="all">All competitions</option>
          {LEAGUE_OPTIONS.map(l => <option key={l.id} value={l.id}>{l.label} only</option>)}
        </select>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span style={{ fontSize: 13, color: "#94a3b8", fontWeight: 700 }}>Also show:</span>
        {FORM_EXTRAS.map(x => (
          <button key={x.key} onClick={() => setOpts(o => ({ ...o, [x.key]: !o[x.key] }))} style={{ ...pill, fontSize: 12, padding: "5px 10px", background: opts[x.key] ? "#fbbf2422" : "none", borderColor: opts[x.key] ? "#fbbf24" : "#2a2a3a", color: opts[x.key] ? "#fbbf24" : "#e2e8f0" }}>{x.label}</button>
        ))}
      </div>
      <button onClick={load} disabled={!ready || loading} style={{ background: ready ? "#4ade80" : "#2a2a3a", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: ready ? "pointer" : "default", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "Load form"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 15 }}>{error}</div>}

      {data && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ position: "relative", overflow: "hidden", padding: "54px 16px 12px", background: "linear-gradient(180deg, #0b1220 0%, #0a0e17 100%)" }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontFamily: CXI_FONT, fontSize: 40, fontWeight: 900, letterSpacing: 5, textTransform: "uppercase", color: "#ffffff", lineHeight: 1 }}>Form Guide</div>
                <div style={{ fontFamily: CXI_FONT, fontSize: 17, fontWeight: 700, letterSpacing: 2.5, color: "#fbbf24", textTransform: "uppercase", marginTop: 6 }}>Last {nMatches} matches · {scopeLabel}</div>
              </div>
              {data.map((d, k) => {
                const col = k === 0 ? hCol : aCol;
                return (
                  <div key={k} style={{ marginTop: 10, background: "rgba(255,255,255,0.05)", borderLeft: `6px solid ${col}`, borderRadius: 12, padding: "8px 10px 8px 12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
                      {d.team.logo && <img src={d.team.logo} alt="" crossOrigin="anonymous" style={{ width: mode === "one" ? 56 : 40, height: mode === "one" ? 56 : 40, objectFit: "contain" }} />}
                      <div style={{ flex: 1, minWidth: 0, fontFamily: CXI_FONT, fontSize: mode === "one" ? 34 : 28, fontWeight: 900, color: "#ffffff", textTransform: "uppercase", lineHeight: 1.05, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.team.name}</div>
                      <div style={{ fontFamily: CXI_FONT, fontSize: 20, fontWeight: 800, color: "#e2e8f0", letterSpacing: 1, whiteSpace: "nowrap" }}>{sums[k].w}W {sums[k].d}D {sums[k].l}L</div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>{d.matches.map(m => <FormTile key={m.id} m={m} />)}</div>
                  </div>
                );
              })}
              {mode === "two" ? (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1.5fr 1fr", alignItems: "center", textAlign: "center", marginBottom: 5 }}>
                    {[0, 1].map(k => (
                      <div key={k} style={{ gridColumn: k === 0 ? 1 : 3, gridRow: 1, borderBottom: `4px solid ${k === 0 ? hCol : aCol}`, paddingBottom: 4 }}>
                        {data[k].team.logo ? <img src={data[k].team.logo} alt="" crossOrigin="anonymous" style={{ width: 34, height: 34, objectFit: "contain" }} /> : <span style={{ fontFamily: CXI_FONT, fontWeight: 900, fontSize: 20, color: "#fff" }}>{data[k].team.name}</span>}
                      </div>
                    ))}
                    <div style={{ gridColumn: 2, gridRow: 1, fontFamily: CXI_FONT, fontWeight: 700, fontSize: 16, letterSpacing: 2.5, color: "#94a3b8", textTransform: "uppercase" }}>Last {nMatches} totals</div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    {rowsDef.map(r => {
                      const a = r.get(sums[0]), b = r.get(sums[1]);
                      const val = (v, win) => <div style={{ fontFamily: CXI_FONT, fontWeight: 900, fontSize: 32, lineHeight: "36px", color: win ? "#fbbf24" : "#ffffff" }}>{v == null ? "–" : r.fmt(v)}</div>;
                      return (
                        <div key={r.label} style={{ display: "grid", gridTemplateColumns: "1fr 1.5fr 1fr", alignItems: "center", textAlign: "center", background: "rgba(255,255,255,0.05)", borderRadius: 10, padding: "2px 8px" }}>
                          {val(a, best(0, a, b, r.better))}
                          <div style={{ fontFamily: CXI_FONT, fontWeight: 700, fontSize: 16, letterSpacing: 1.5, color: "#e2e8f0", textTransform: "uppercase", lineHeight: 1.1 }}>{r.label}</div>
                          {val(b, best(0, b, a, r.better))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  {rowsDef.map((r, ri) => {
                    const v = r.get(sums[0]);
                    return (
                      <div key={r.label} style={{ gridColumn: rowsDef.length % 2 && ri === rowsDef.length - 1 ? "span 2" : undefined, background: "rgba(255,255,255,0.05)", borderRadius: 10, padding: "6px 8px", textAlign: "center" }}>
                        <div style={{ fontFamily: CXI_FONT, fontWeight: 900, fontSize: 42, lineHeight: "46px", color: "#fbbf24" }}>{v == null ? "–" : r.fmt(v)}</div>
                        <div style={{ fontFamily: CXI_FONT, fontWeight: 700, fontSize: 16, letterSpacing: 1.5, color: "#e2e8f0", textTransform: "uppercase" }}>{r.label}</div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div style={{ textAlign: "center", fontFamily: CXI_FONT, fontSize: 15, fontWeight: 700, letterSpacing: 2.5, textTransform: "uppercase", color: "#94a3b8", marginTop: 10 }}>Deep433 · only on Deep433</div>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── TOP SCORERS GRAPHIC ─────────────────────────────────────────────────────
function TopScorersGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("wc2026");
  const [type, setType] = useState("scorers");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const fetch_ = async () => {
    setLoading(true); setError(""); setData(null);
    try {
      const r = await fetch(`/api/top-scorers?leagueId=${leagueId}&type=${type}`);
      const d = await r.json();
      if (!d.available) throw new Error("No data available");
      setData(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-${type}-${leagueId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const typeLabels = { scorers: "Top Scorers", assists: "Top Assists", cards: "Most Booked" };
  const typeIcons =  { scorers: "⚽", assists: "🎯", cards: "🟨" };
  const statLabel =  { scorers: "GOALS", assists: "ASSISTS", cards: "CARDS" };

  const getStatValue = (p) => {
    if (type === "scorers") return p.goals || 0;
    if (type === "assists") return p.assists || 0;
    return (p.yellowCards || 0);
  };

  const getSecondary = (p) => {
    if (type === "scorers") return p.appearances ? `${p.appearances} apps` : null;
    if (type === "assists") return p.appearances ? `${p.appearances} apps` : null;
    return p.redCards ? `${p.redCards}🟥` : null;
  };

  const rankColor = (i) => {
    if (i === 0) return "#FFD700"; // Gold
    if (i === 1) return "#C0C0C0"; // Silver
    if (i === 2) return "#CD7F32"; // Bronze
    return "#e2e8f0";
  };

  const rankBg = (i) => {
    if (i === 0) return "linear-gradient(135deg, rgba(255,215,0,0.08), rgba(255,215,0,0.02))";
    if (i === 1) return "linear-gradient(135deg, rgba(192,192,192,0.06), rgba(192,192,192,0.01))";
    if (i === 2) return "linear-gradient(135deg, rgba(205,127,50,0.06), rgba(205,127,50,0.01))";
    return "transparent";
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.map(l => (
          <button key={l.id} onClick={() => { setLeagueId(l.id); setData(null); setError(""); }} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {["scorers", "assists", "cards"].map(t => (
          <button key={t} onClick={() => { setType(t); setData(null); setError(""); }} style={{ flex: 1, background: type === t ? "#a855f7" : "none", border: `1px solid ${type === t ? "#a855f7" : "#2a2a3a"}`, borderRadius: 8, color: type === t ? "#fff" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, padding: "8px" }}>
            {typeIcons[t]} {typeLabels[t]}
          </button>
        ))}
      </div>
      <button onClick={fetch_} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "Load Leaderboard"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {data && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              {/* Header */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, marginTop: 8 }}>
                {LEAGUE_LOGOS[leagueId] && <img src={LEAGUE_LOGOS[leagueId]} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain" }} />}
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0" }}>{typeLabels[type]}</div>
                  <div style={{ fontSize: 13, color: "#e2e8f0" }}>{LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label}</div>
                </div>
                <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>{statLabel[type]}</div>
              </div>
              <div style={{ height: 1, background: "#1a1a2a", marginBottom: 8 }} />

              {data.players.map((p, i) => {
                const isTop3 = i < 3;
                const secondary = getSecondary(p);
                return (
                  <div key={i} style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: isTop3 ? "10px 8px" : "7px 4px",
                    borderBottom: "1px solid #0f0f1a",
                    background: rankBg(i),
                    borderRadius: isTop3 ? 8 : 0,
                    marginBottom: isTop3 ? 4 : 0,
                    border: i === 0 ? "1px solid rgba(255,215,0,0.15)" : i === 1 ? "1px solid rgba(192,192,192,0.1)" : i === 2 ? "1px solid rgba(205,127,50,0.1)" : "none",
                  }}>
                    {/* Rank — golden boot for scorers, medals for others */}
                    <div style={{ width: 28, textAlign: "center", flexShrink: 0 }}>
                      {i < 3 && type === "scorers" ? (
                        <svg width="26" height="26" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                          {/* Boot shape */}
                          <path d="M20 70 L20 30 Q20 20 30 20 L55 20 Q65 20 65 30 L65 50 L80 50 Q90 50 90 60 L90 75 Q90 85 80 85 L25 85 Q15 85 15 75 L15 70 Z"
                            fill={i === 0 ? "#FFD700" : i === 1 ? "#C0C0C0" : "#CD7F32"}
                            stroke={i === 0 ? "#B8860B" : i === 1 ? "#A0A0A0" : "#8B4513"}
                            strokeWidth="3"
                          />
                          {/* Sole */}
                          <path d="M15 78 Q15 88 25 88 L80 88 Q90 88 90 78 L90 82 Q90 90 80 90 L25 90 Q15 90 15 82 Z"
                            fill={i === 0 ? "#B8860B" : i === 1 ? "#909090" : "#8B4513"}
                          />
                          {/* Laces */}
                          <line x1="30" y1="35" x2="55" y2="35" stroke={i === 0 ? "#B8860B" : i === 1 ? "#909090" : "#8B4513"} strokeWidth="2.5" strokeLinecap="round"/>
                          <line x1="30" y1="42" x2="55" y2="42" stroke={i === 0 ? "#B8860B" : i === 1 ? "#909090" : "#8B4513"} strokeWidth="2.5" strokeLinecap="round"/>
                          <line x1="30" y1="49" x2="55" y2="49" stroke={i === 0 ? "#B8860B" : i === 1 ? "#909090" : "#8B4513"} strokeWidth="2.5" strokeLinecap="round"/>
                        </svg>
                      ) : (
                        <span style={{ fontSize: isTop3 ? 16 : 12, color: rankColor(i), fontWeight: 900 }}>
                          {i + 1}
                        </span>
                      )}
                    </div>
                    {/* Photo */}
                    {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: isTop3 ? 36 : 28, height: isTop3 ? 36 : 28, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: isTop3 ? `1.5px solid ${rankColor(i)}44` : "none" }} />}
                    {/* Name + team */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: isTop3 ? 14 : 12, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 2 }}>
                        {p.teamLogo && <img src={p.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 12, height: 12, objectFit: "contain" }} />}
                        <span style={{ fontSize: 13, color: "#e2e8f0" }}>{p.team}</span>
                        {secondary && <span style={{ fontSize: 12, color: "#444", marginLeft: 4 }}>· {secondary}</span>}
                      </div>
                    </div>
                    {/* Stat value */}
                    <div style={{ fontSize: isTop3 ? 28 : 20, fontWeight: 900, color: "#4ade80", minWidth: 36, textAlign: "right", flexShrink: 0 }}>
                      {getStatValue(p)}
                    </div>
                  </div>
                );
              })}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── TEAM STATS GRAPHIC ──────────────────────────────────────────────────────
function TeamStatsGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("pl");
  const [teamSearch, setTeamSearch] = useState("");
  const [teamSuggestions, setTeamSuggestions] = useState([]);
  const [selectedTeam, setSelectedTeam] = useState(null); // { id, name, logo }
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [shots, setShots] = useState(null); // null | "loading" | "error" | { total, on, against, onAgainst, games }

  // The team statistics endpoint has no shots, so they are added up from each match (about one request per match).
  // Each finished match is kept in the browser, so the next load only asks for new matches.
  const loadShots = async (d, team) => {
    setShots("loading");
    try {
      const base = `/api/team-stats?mode=teamshots&leagueId=${leagueId}&teamId=${team.id}`;
      const lr = await fetch(`${base}&season=${d.seasonUsed}`);
      const list = await lr.json();
      if (!lr.ok || !Array.isArray(list.fixtures)) throw new Error(list.error || "team-stats.js is out of date");
      const lsKey = `d433_shots_${leagueId}_${team.id}_${d.seasonUsed}`;
      let cache = {};
      try { cache = JSON.parse(localStorage.getItem(lsKey) || "{}"); } catch {}
      const pending = list.fixtures.filter(id => !(id in cache));
      for (let i = 0; i < pending.length; i += 12) {
        const r = await fetch(`${base}&ids=${pending.slice(i, i + 12).join(",")}&t=${Date.now()}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Could not load shots");
        Object.assign(cache, j.stats || {});
        try { localStorage.setItem(lsKey, JSON.stringify(cache)); } catch {}
      }
      const rows = list.fixtures.map(id => cache[id]).filter(Boolean);
      const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0);
      setShots({ total: sum(0), on: sum(1), against: sum(2), onAgainst: sum(3), games: rows.length });
    } catch { setShots("error"); }
  };

  const searchTeams = async (query) => {
    if (query.length < 3) { setTeamSuggestions([]); return; }
    setSearching(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setTeamSuggestions(d.teams || []);
    } catch {}
    setSearching(false);
  };

  const fetch_ = async () => {
    if (!selectedTeam) return;
    setLoading(true); setError(""); setData(null); setShots(null);
    try {
      const r = await fetch(`/api/team-stats?leagueId=${leagueId}&teamId=${selectedTeam.id}`);
      const d = await r.json();
      if (!d.available) throw new Error("No stats available for this team in this competition");
      setData(d);
      loadShots(d, selectedTeam);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-team-stats-${data?.team}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const formDot = (r) => (
    <div style={{ width: 18, height: 18, borderRadius: "50%", background: r === "W" ? "#4ade80" : r === "D" ? "#a78bfa" : "#f87171", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 900, color: "#0a0a0f", flexShrink: 0 }}>{r}</div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.slice(1).map(l => (
          <button key={l.id} onClick={() => { setLeagueId(l.id); setData(null); }} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      {/* Team search */}
      <div style={{ position: "relative" }}>
        <input
          placeholder="Search team name e.g. Arsenal, Barcelona..."
          value={selectedTeam ? selectedTeam.name : teamSearch}
          onChange={e => {
            setTeamSearch(e.target.value);
            setSelectedTeam(null);
            setData(null);
            searchTeams(e.target.value);
          }}
          style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${selectedTeam ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 17, padding: "10px 14px", outline: "none", fontFamily: "inherit" }}
        />
        {searching && <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", fontSize: 14, color: "#e2e8f0" }}>Searching...</div>}
        {teamSuggestions.length > 0 && !selectedTeam && (
          <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 10, marginTop: 4, maxHeight: 200, overflowY: "auto" }}>
            {teamSuggestions.map(t => (
              <div key={t.id} onClick={() => { setSelectedTeam(t); setTeamSearch(t.name); setTeamSuggestions([]); }} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
                {t.logo && <img src={t.logo} alt="" style={{ width: 24, height: 24, objectFit: "contain" }} />}
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{t.name}</div>
                  <div style={{ fontSize: 14, color: "#e2e8f0" }}>{t.country}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedTeam && (
        <button onClick={fetch_} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
          {loading ? "Loading..." : `Load ${selectedTeam.name} Stats`}
        </button>
      )}

      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {data && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "52px 18px 16px" }}>
              {(() => {
                const league = LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label;
                const yy = parseInt(data.seasonUsed);
                const seasonLbl = `${yy}/${String((yy + 1) % 100).padStart(2, "0")}`;
                const pos = data.position;
                const ord = pos ? (pos % 100 >= 11 && pos % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[pos % 10] || "th")) : "";
                const pts = (data.wins || 0) * 3 + (data.draws || 0);
                const gd = (data.goalsFor || 0) - (data.goalsAgainst || 0);
                const shotsOk = shots && typeof shots === "object";
                const shotsVal = v => (shotsOk ? v : shots === "loading" ? "…" : undefined);
                const Tile = ({ label, value, color }) => (
                  <div style={{ background: "#13131f", border: "1px solid #22222f", borderRadius: 8, padding: "7px 2px 6px", textAlign: "center" }}>
                    <div style={{ fontSize: 21, fontWeight: 900, color, lineHeight: 1.1 }}>{value ?? "—"}</div>
                    <div style={{ fontSize: 10, color: "#cbd5e1", marginTop: 3, textTransform: "uppercase", letterSpacing: 0.3, fontWeight: 700, lineHeight: 1.15, minHeight: 23 }}>{label}</div>
                  </div>
                );
                const Section = ({ title, tiles }) => (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: "#fbbf24", textTransform: "uppercase", letterSpacing: 2.5, marginBottom: 6 }}>{title}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6 }}>
                      {tiles.filter(t => t.show !== false).map(t => <Tile key={t.label} {...t} />)}
                    </div>
                  </div>
                );
                const acc = shotsOk && shots.total ? `${Math.round((shots.on / shots.total) * 100)}%` : undefined;
                const penTxt = data.penalty?.total ? `${data.penalty.scored ?? 0}/${data.penalty.total}` : data.penalty ? "0" : undefined;
                return (
                  <>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10, marginTop: 0 }}>
                      {data.logo && <img src={data.logo} alt="" crossOrigin="anonymous" style={{ width: 44, height: 44, objectFit: "contain" }} />}
                      <div>
                        <div style={{ fontSize: 22, fontWeight: 900, color: "#f0f0f0", lineHeight: 1.1 }}>{data.team} {data.isCurrentSeason ? "this Season" : `${seasonLbl} Season`}</div>
                        <div style={{ fontSize: 13, color: "#fbbf24", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5, marginTop: 3 }}>{league} · {seasonLbl}</div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "stretch", gap: 10, background: "linear-gradient(135deg,#1f1706 0%,#12121c 100%)", border: "1.5px solid #fbbf24", borderRadius: 12, padding: "9px 14px", marginBottom: 10 }}>
                      {pos && (
                        <div style={{ textAlign: "center", paddingRight: 14, borderRight: "1px solid #3a2f10", minWidth: 124 }}>
                          <div style={{ fontSize: 68, fontWeight: 900, color: "#fbbf24", lineHeight: 0.95, letterSpacing: -2 }}>{pos}<span style={{ fontSize: 28, letterSpacing: 0 }}>{ord}</span></div>
                          <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, marginTop: 6 }}>In the league</div>
                        </div>
                      )}
                      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", gap: 7 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                          <span style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 700, letterSpacing: 1.5 }}>POINTS</span>
                          <span style={{ fontSize: 28, fontWeight: 900, color: "#f0f0f0", lineHeight: 1 }}>{pts}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                          <span style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 700, letterSpacing: 1.5 }}>GOAL DIFF</span>
                          <span style={{ fontSize: 22, fontWeight: 900, color: gd >= 0 ? "#4ade80" : "#f87171", lineHeight: 1 }}>{gd >= 0 ? "+" : ""}{gd}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                          <span style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 700, letterSpacing: 1.5 }}>{data.played} PLAYED</span>
                          <span style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0", lineHeight: 1 }}>{data.wins}W {data.draws}D {data.losses}L</span>
                        </div>
                      </div>
                    </div>

                    {data.form && (
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: "#fbbf24", textTransform: "uppercase", letterSpacing: 2.5, marginBottom: 6 }}>Last {Math.min(data.form.length, 10)} matches</div>
                        <div style={{ display: "flex", gap: 5 }}>
                          {data.form.slice(-10).split("").map((r, i) => (
                            <div key={i} style={{ flex: 1, height: 22, borderRadius: 6, background: r === "W" ? "#16a34a" : r === "D" ? "#6d5bd0" : "#dc2626", color: "#fff", fontSize: 13, fontWeight: 900, textAlign: "center", lineHeight: "22px" }}>{r}</div>
                          ))}
                        </div>
                      </div>
                    )}

                    <Section title="Attack" tiles={[
                      { label: "Goals For", value: data.goalsFor, color: "#4ade80" },
                      { label: "Avg Scored", value: data.avgGoalsFor, color: "#4ade80" },
                      { label: "Failed to Score", value: data.failedToScore, color: "#f87171" },
                      { label: "Late Goals 75+", value: data.lateGoalsFor, color: "#4ade80" },
                      { label: "Shots", value: shotsVal(shotsOk && shots.total), color: "#f0f0f0", show: shots !== "error" },
                      { label: "On Target", value: shotsVal(shotsOk && shots.on), color: "#f0f0f0", show: shots !== "error" },
                      { label: "Shot Accuracy", value: shotsOk ? acc : shotsVal(), color: "#4ade80", show: shots !== "error" },
                      { label: "Penalties", value: penTxt, color: "#60a5fa" },
                    ]} />

                    <Section title="Defence" tiles={[
                      { label: "Goals Against", value: data.goalsAgainst, color: "#f87171" },
                      { label: "Avg Conceded", value: data.avgGoalsAgainst, color: "#f87171" },
                      { label: "Clean Sheets", value: data.cleanSheets, color: "#60a5fa" },
                      { label: "Late Conceded", value: data.lateGoalsAgainst, color: "#f87171" },
                      { label: "Shots Faced", value: shotsVal(shotsOk && shots.against), color: "#f0f0f0", show: shots !== "error" },
                      { label: "Faced On Target", value: shotsVal(shotsOk && shots.onAgainst), color: "#f0f0f0", show: shots !== "error" },
                      { label: "Yellow Cards", value: data.cards?.yellow, color: "#facc15" },
                      { label: "Red Cards", value: data.cards?.red, color: "#ef4444" },
                    ]} />

                    {data.home && data.away && (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 8 }}>
                        {[["Home", data.home], ["Away", data.away]].map(([lbl, h]) => (
                          <div key={lbl} style={{ background: "#13131f", border: "1px solid #22222f", borderRadius: 8, padding: "7px 8px", textAlign: "center" }}>
                            <div style={{ fontSize: 10, color: "#fbbf24", textTransform: "uppercase", letterSpacing: 1.5, fontWeight: 800 }}>{lbl}</div>
                            <div style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0", marginTop: 2 }}>{h.wins ?? 0}W {h.draws ?? 0}D {h.losses ?? 0}L</div>
                            <div style={{ fontSize: 11, color: "#e2e8f0", marginTop: 2 }}>{h.goalsFor ?? 0} for · {h.goalsAgainst ?? 0} against</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {(data.biggestWin || data.biggestLoss) && (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        {data.biggestWin && <div style={{ background: "#4ade8011", border: "1px solid #4ade8033", borderRadius: 8, padding: "6px 8px", textAlign: "center", display: "flex", justifyContent: "center", alignItems: "baseline", gap: 8 }}>
                          <span style={{ fontSize: 10, color: "#4ade80", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1 }}>Biggest win</span>
                          <span style={{ fontSize: 17, fontWeight: 900, color: "#4ade80" }}>{data.biggestWin}</span>
                        </div>}
                        {data.biggestLoss && <div style={{ background: "#f8717111", border: "1px solid #f8717133", borderRadius: 8, padding: "6px 8px", textAlign: "center", display: "flex", justifyContent: "center", alignItems: "baseline", gap: 8 }}>
                          <span style={{ fontSize: 10, color: "#f87171", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1 }}>Biggest loss</span>
                          <span style={{ fontSize: 17, fontWeight: 900, color: "#f87171" }}>{data.biggestLoss}</span>
                        </div>}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── RECAP POINTS STRIP ──────────────────────────────────────────────────────
// Shows what each type of correct call is worth for this final score, worked out
// from the score alone (5 exact score, 3 correct outcome, +1 Over/Under 2.5).
function RecapPointsStrip({ score, home, away }) {
  const [h, a] = (score || "").split("-").map(n => parseInt(n));
  if (Number.isNaN(h) || Number.isNaN(a)) return null;
  const outcome = h > a ? `${home} win` : a > h ? `${away} win` : "Draw";
  const ou = (h + a) > 2.5 ? "Over 2.5" : "Under 2.5";
  const chips = [
    { pts: "5 pts", label: `Exact score ${h}-${a}`, color: "#4ade80" },
    { pts: "3 pts", label: `Outcome: ${outcome}`, color: "#f59e0b" },
    { pts: "+1 pt", label: ou, color: "#818cf8" },
  ];
  return (
    <div style={{ background: "#0d0d18", border: "1px solid #1e1e30", borderRadius: 10, padding: "8px 10px" }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1, textAlign: "center", marginBottom: 6 }}>Points for this result</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {chips.map(c => (
          <div key={c.label} style={{ background: "#13131f", borderRadius: 8, padding: "6px 4px", textAlign: "center" }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: c.color, lineHeight: 1.1 }}>{c.pts}</div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "#e2e8f0", marginTop: 2, lineHeight: 1.2 }}>{c.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── RECAP CARD ──────────────────────────────────────────────────────────────
function RecapGraphic({ history = [], supabase }) {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [variant, setVariant] = useState("square");
  const [downloading, setDownloading] = useState(false);
  const [matchData, setMatchData] = useState(null);
  const [error, setError] = useState("");
  // The points strip only shows for curated leaderboard matches. Matched by
  // lower-cased, trimmed team names, the same way the leaderboard matches them.
  const [isCurated, setIsCurated] = useState(false);

  const isLandscape = variant === "landscape";

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setError("");
    setMatchData(null);
    setIsCurated(false);
    if (supabase) {
      supabase.from("leaderboard_fixtures").select("home_team, away_team").then(({ data }) => {
        const k = (h, a) => `${(h || "").trim().toLowerCase()}|${(a || "").trim().toLowerCase()}`;
        const mine = k(f.home, f.away);
        setIsCurated((data || []).some(x => k(x.home_team, x.away_team) === mine));
      }).catch(() => setIsCurated(false));
    }
    const fs = (f.score?.home != null && f.score?.away != null)
      ? `${f.score.home}-${f.score.away}` : null;
    if (!fs) { setError("No final score available — match may not be finished yet."); return; }
    const norm = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const pred = history.find(h =>
      (norm(h.home_team) === norm(f.home) && norm(h.away_team) === norm(f.away)) ||
      (norm(h.home_team) === norm(f.away) && norm(h.away_team) === norm(f.home))
    );

    // Fetch goalscorers from match stats
    let homeGoals = [];
    let awayGoals = [];
    let keyStat = null;

    if (f.fixtureId) {
      try {
        // Fetch match stats and events in parallel
        const [statsRes, eventsRes] = await Promise.all([
          fetch(`/api/fixture-data?type=stats&fixtureId=${f.fixtureId}`),
          fetch(`/api/fixture-data?type=events&fixtureId=${f.fixtureId}`),
        ]);
        const statsData = await statsRes.json();
        const eventsData = await eventsRes.json();

        // Extract goals (excluding missed penalties) and cards
        (eventsData.events || [])
          .filter(e => {
            if (e.type === "Goal" && e.detail === "Missed Penalty") return false;
            return e.type === "Goal" || e.type === "Card";
          })
          .forEach(e => {
            // Scorer is before the bracket e.g. "Kane (Bellingham)" -> "Kane"
            const scorerFull = e.label?.split("(")[0]?.trim() || "";
            const surname = scorerFull.split(" ").slice(-1)[0]?.trim();
            const min = parseInt(e.minute) || 0;
            // Label extra time clearly — ET starts at 91', second ET half from 106'
            const time = min > 90 ? `ET ${min - 90}'` : `${min}'`;
            const entry = `${e.icon} ${surname} ${time}`;
            if (norm(e.team) === norm(f.home)) homeGoals.push(entry);
            else awayGoals.push(entry);
          });

        // Generate key stat from match stats
        if (statsData.available) {
          const home = statsData.home;
          const away = statsData.away;
          const homePoss = parseFloat(home.stats?.possession) || 0;
          const awayPoss = parseFloat(away.stats?.possession) || 0;
          const homeShotsOn = home.stats?.shotsOnGoal || 0;
          const awayShotsOn = away.stats?.shotsOnGoal || 0;
          const homeSaves = home.stats?.saves || 0;
          const awaySaves = away.stats?.saves || 0;

          // Pick the most interesting stat
          if (homePoss >= 65) keyStat = `${home.team} had ${homePoss}% of the ball`;
          else if (awayPoss >= 65) keyStat = `${away.team} had ${awayPoss}% of the ball`;
          else if (awaySaves >= 5) keyStat = `${away.team} keeper made ${awaySaves} saves`;
          else if (homeSaves >= 5) keyStat = `${home.team} keeper made ${homeSaves} saves`;
          else if (homeShotsOn + awayShotsOn <= 4) keyStat = `Only ${homeShotsOn + awayShotsOn} shots on target — a tight affair`;
          else if (homeShotsOn >= 8) keyStat = `${home.team} fired ${homeShotsOn} shots on target`;
          else if (awayShotsOn >= 8) keyStat = `${away.team} fired ${awayShotsOn} shots on target`;
          else keyStat = `${home.team} ${homePoss}% · ${away.team} ${awayPoss}% possession`;
        }
      } catch {}
    }

    setMatchData({
      finalScore: fs,
      regulationScore: (f.fulltimeScore?.home != null && f.fulltimeScore?.away != null)
        ? `${f.fulltimeScore.home}-${f.fulltimeScore.away}`
        : fs, // fall back to aggregate if fulltime data unavailable
      yourPrediction: pred?.user_prediction || null,
      aiPrediction: pred?.ai_prediction || null,
      homeGoals,
      awayGoals,
      keyStat,
      competition: f.leagueLabel || "Match",
      round: f.round || "",
    });
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-recap-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const fs = matchData?.finalScore || "0-0";
  const regScore = matchData?.regulationScore || fs;
  const [rs0, rs1] = regScore.split("-").map(n => parseInt(n) || 0);
  const [fs0, fs1] = fs.split("-").map(n => parseInt(n) || 0);
  const wentToExtraTime = regScore !== fs;
  const yourPrediction = matchData?.yourPrediction;
  const aiPrediction = matchData?.aiPrediction;
  const finalScore = matchData?.finalScore;

  const getOutcome = (pred) => {
    if (!pred || !matchData?.finalScore) return null;
    const [p0, p1] = pred.split("-").map(n => parseInt(n) || 0);
    // Grade against the 90-minute regulation score — that's what predictions are actually judged on
    if (p0 === rs0 && p1 === rs1) return { icon: "✅", label: "Exact", color: "#4ade80" };
    const homeWon = rs0 > rs1;
    const awayWon = rs1 > rs0;
    const draw = rs0 === rs1;
    const correct = (homeWon && p0 > p1) || (awayWon && p1 > p0) || (draw && p0 === p1);
    if (correct) return { icon: "🟡", label: "Outcome ✓", color: "#f59e0b" };
    return { icon: "❌", label: "Missed", color: "#f87171" };
  };

  const yourResult = getOutcome(yourPrediction);
  const aiResult = getOutcome(aiPrediction);

  const CardContent = () => (
    <div style={{
      width: isLandscape ? Math.min(760, window.innerWidth - 32) : Math.min(480, window.innerWidth - 32),
      aspectRatio: isLandscape ? "16/9" : "1/1",
      background: "linear-gradient(145deg, #0a0a0f 0%, #0d0d1a 60%, #0a0f0a 100%)",
      borderRadius: 14, overflow: "hidden", position: "relative",
      display: "flex", flexDirection: isLandscape ? "row" : "column",
      border: "1px solid #1e1e30", fontFamily: "'Inter',sans-serif",
    }}>
      {/* Brand bar */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />

      {isLandscape ? (
        <>
          {/* Left: final score hero */}
          <div style={{ width: "50%", padding: "36px 20px 20px", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", borderRight: "1px solid #1a1a2a", position: "relative", zIndex: 1 }}>
            {/* Enhanced header */}
            <div style={{ textAlign: "center", marginBottom: 12 }}>
              <div style={{ fontSize: 14, color: "#e2e8f0", letterSpacing: 2, textTransform: "uppercase" }}>{matchData?.competition}</div>
              <div style={{ fontSize: 16, color: "#f0f0f0", letterSpacing: 2, textTransform: "uppercase", fontWeight: 900 }}>{formatRound(selectedFixture?.round)}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 8 }}>
              {selectedFixture?.homeLogo && <img src={selectedFixture.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 44, height: 44, objectFit: "contain" }} />}
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 14, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Full Time{wentToExtraTime ? " (AET)" : ""}</div>
                <div style={{ fontSize: 56, fontWeight: 900, color: "#f0f0f0", lineHeight: 1, letterSpacing: -1 }}>{fs0}-{fs1}</div>
              </div>
              {selectedFixture?.awayLogo && <img src={selectedFixture.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 44, height: 44, objectFit: "contain" }} />}
            </div>
            {/* Team names + goalscorers */}
            <div style={{ display: "flex", justifyContent: "space-between", width: "100%", gap: 8, position: "relative" }}>
              {/* Watermark centered between the two team columns */}
              <div style={{ textAlign: "left", flex: 1, position: "relative", zIndex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#4ade80" }}>{selectedFixture?.home}</div>
                {matchData?.homeGoals?.map((g, i) => <div key={i} style={{ fontSize: 15, color: "#e2e8f0", marginTop: 3, fontWeight: 600 }}>{g}</div>)}
              </div>
              <div style={{ textAlign: "right", flex: 1, position: "relative", zIndex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#f59e0b" }}>{selectedFixture?.away}</div>
                {matchData?.awayGoals?.map((g, i) => <div key={i} style={{ fontSize: 15, color: "#e2e8f0", marginTop: 3, fontWeight: 600 }}>{g}</div>)}
              </div>
            </div>
          </div>
          {/* Right: predictions */}
          <div style={{ flex: 1, padding: "36px 20px 12px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 12, position: "relative", zIndex: 1 }}>
            {isCurated && <RecapPointsStrip score={regScore} home={selectedFixture?.home} away={selectedFixture?.away} />}
            <div style={{ background: "#0d0d18", borderRadius: 8, padding: "8px 12px", textAlign: "center" }}>
              {matchData?.keyStat && (
                <div style={{ marginBottom: selectedFixture?.venue ? 4 : 0 }}>
                  <span style={{ fontSize: 16, color: "#818cf8", fontWeight: 700 }}>📊 </span>
                  <span style={{ fontSize: 12, color: "#ccc", fontWeight: 600 }}>{matchData.keyStat}</span>
                </div>
              )}
              {selectedFixture?.venue && (
                <div style={{ fontSize: 11, color: "#bbb", fontWeight: 600 }}>📍 {selectedFixture.venue}{selectedFixture.city ? ", " + selectedFixture.city : ""}</div>
              )}
            </div>
          </div>
        </>
      ) : (
        <div style={{ flex: 1, padding: "20px", display: "flex", flexDirection: "column", gap: 12, paddingTop: 32, position: "relative", zIndex: 1 }}>
          {/* Enhanced header + final score */}
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 14, color: "#e2e8f0", letterSpacing: 2, textTransform: "uppercase", marginBottom: 2 }}>{matchData?.competition}</div>
            <div style={{ fontSize: 15, color: "#f0f0f0", letterSpacing: 2, textTransform: "uppercase", marginBottom: 8, fontWeight: 900 }}>{formatRound(selectedFixture?.round)}</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginBottom: 6 }}>
              {selectedFixture?.homeLogo && <img src={selectedFixture.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 40, height: 40, objectFit: "contain" }} />}
              <div>
                <div style={{ fontSize: 14, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1, marginBottom: 2 }}>Full Time{wentToExtraTime ? " (AET)" : ""}</div>
                <div style={{ fontSize: 56, fontWeight: 900, color: "#f0f0f0", lineHeight: 1, letterSpacing: -1 }}>{fs0}-{fs1}</div>
              </div>
              {selectedFixture?.awayLogo && <img src={selectedFixture.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 40, height: 40, objectFit: "contain" }} />}
            </div>
            {/* Team names + goalscorers */}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4, position: "relative" }}>
              <div style={{ textAlign: "left", flex: 1, position: "relative", zIndex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#4ade80" }}>{selectedFixture?.home}</div>
                {matchData?.homeGoals?.map((g, i) => <div key={i} style={{ fontSize: 15, color: "#e2e8f0", marginTop: 3, fontWeight: 600 }}>{g}</div>)}
              </div>
              <div style={{ textAlign: "right", flex: 1, position: "relative", zIndex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#f59e0b" }}>{selectedFixture?.away}</div>
                {matchData?.awayGoals?.map((g, i) => <div key={i} style={{ fontSize: 15, color: "#e2e8f0", marginTop: 3, fontWeight: 600 }}>{g}</div>)}
              </div>
            </div>
          </div>
          <div style={{ height: 1, background: "#1a1a2a" }} />
          {/* Predictions */}
          {isCurated && <RecapPointsStrip score={regScore} home={selectedFixture?.home} away={selectedFixture?.away} />}
          {/* Key stat + venue banner */}
          <div style={{ background: "#0d0d18", borderRadius: 8, padding: "8px 12px", textAlign: "center" }}>
            {matchData?.keyStat && (
              <div style={{ marginBottom: selectedFixture?.venue ? 4 : 0 }}>
                <span style={{ fontSize: 16, color: "#818cf8", fontWeight: 700 }}>📊 </span>
                <span style={{ fontSize: 12, color: "#ccc", fontWeight: 600 }}>{matchData.keyStat}</span>
              </div>
            )}
            {selectedFixture?.venue && (
              <div style={{ fontSize: 11, color: "#bbb", fontWeight: 600 }}>📍 {selectedFixture.venue}{selectedFixture.city ? ", " + selectedFixture.city : ""}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 18, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setMatchData(null); setIsCurated(false); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, padding: "4px 10px" }}>Change</button>
          </div>

          {error && <div style={{ color: "#f87171", fontSize: 18 }}>{error}</div>}

          {matchData && (
            <>
              <div style={{ display: "flex", gap: 8 }}>
                {["square", "landscape"].map(v => (
                  <button key={v} onClick={() => setVariant(v)} style={{ flex: 1, background: variant === v ? "#4ade8022" : "none", border: `1px solid ${variant === v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: variant === v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 700, padding: "8px" }}>
                    {v === "square" ? "1:1 Square" : "16:9 Landscape"}
                  </button>
                ))}
              </div>

              <div ref={cardRef}>
                <CardContent />
              </div>

              <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 19, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download Recap Card"}
              </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── PREDICTIONS LOCKED IN CARD ──────────────────────────────────────────────
// Live count of predictions that count towards the round (curated matches only,
// made on or after the round start, admin accounts left out). Keep the start in
// step with the other round-start cutoffs when a new round begins.
const LOCKED_IN_ROUND_START_ISO = new Date("2026-10-30T00:00:00Z").toISOString();

// UK calendar day for a kick-off time (used to split the card by match day).
const ukDayKey = d => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
const ukDayLabel = key => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" }).format(new Date(key + "T12:00:00Z"));

function LockedInCardBody({ data, roundLabel, endsText, dayLabel, part = 1, parts = 1 }) {
  // Up to 10 matches: the original roomy list (matches with picks only).
  // More than 10 (a full match day): list every match in a compact layout.
  const allRows = data.rows || [];
  const compact = allRows.length > 10;
  const shown = compact ? allRows : allRows.filter(r => r.n > 0).slice(0, 10);
  const maxN = Math.max(1, ...shown.map(r => r.n));
  const rest = compact ? 0 : Math.max(0, (data.matches || 0) - shown.length);
  return (
    <div style={{ padding: "44px 22px 22px" }}>
      <div style={{ textAlign: "center", fontSize: 12, fontWeight: 800, color: "#94a3b8", letterSpacing: 2.5, textTransform: "uppercase" }}>{roundLabel}{dayLabel ? ` · ${dayLabel}` : ""}</div>
      <div style={{ textAlign: "center", marginTop: 6 }}>
        <span style={{
          fontSize: 84, fontWeight: 900, lineHeight: 1, letterSpacing: -2,
          background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
        }}>{data.total}</span>
      </div>
      <div style={{ textAlign: "center", fontSize: 17, fontWeight: 900, color: "#f0f0f0", textTransform: "uppercase", letterSpacing: 1.5, marginTop: 2 }}>🔒 Predictions locked in</div>
      <div style={{ textAlign: "center", fontSize: 13, fontWeight: 600, color: "#e2e8f0", marginTop: 6 }}>
        {data.players} {data.players === 1 ? "player" : "players"} · {data.matches} leaderboard {data.matches === 1 ? "match" : "matches"}{dayLabel ? "" : " open"}
      </div>
      {parts > 1 && <div style={{ textAlign: "center", fontSize: 11, fontWeight: 800, color: "#fbbf24", letterSpacing: 1.5, textTransform: "uppercase", marginTop: 6 }}>Part {part} of {parts}</div>}

      {shown.length > 0 && (
        <div style={{ marginTop: 20, background: "#0d0d18", border: "1px solid #1e1e30", borderRadius: 12, padding: "12px 14px" }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: "#94a3b8", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>{compact ? "Predictions by match" : "Most predicted matches"}</div>
          {shown.map(r => (
            <div key={r.label} style={{ marginBottom: compact ? 6 : 9 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <span style={{ fontSize: compact ? 11 : 13, fontWeight: 700, color: r.n > 0 ? "#f0f0f0" : "#94a3b8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
                <span style={{ fontSize: compact ? 12 : 14, fontWeight: 900, color: r.n > 0 ? "#4ade80" : "#94a3b8", flexShrink: 0 }}>{r.n}</span>
              </div>
              <div style={{ height: compact ? 4 : 6, background: "#1a1a2e", borderRadius: 3, marginTop: compact ? 2 : 4, overflow: "hidden" }}>
                <div style={{ width: `${(r.n / maxN) * 100}%`, height: "100%", borderRadius: 3, background: "linear-gradient(90deg,#4ade80,#818cf8)" }} />
              </div>
            </div>
          ))}
          {rest > 0 && <div style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8", textAlign: "center" }}>+{rest} more {rest === 1 ? "match" : "matches"}</div>}
        </div>
      )}

      <div style={{ marginTop: 18, textAlign: "center" }}>
        {endsText && <div style={{ fontSize: 12, fontWeight: 600, color: "#94a3b8", marginTop: 3 }}>{endsText}</div>}
      </div>
    </div>
  );
}

function LockedInGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [raw, setRaw] = useState(null);
  const [selDay, setSelDay] = useState("");
  const [part, setPart] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [roundLabel, setRoundLabel] = useState(boardRoundLabel());
  const [endsText, setEndsText] = useState(boardEndsText());

  const load = async () => {
    setLoading(true); setError("");
    try {
      const key = (h, a) => `${(h || "").trim().toLowerCase()}|${(a || "").trim().toLowerCase()}`;
      const { data: fx, error: fxErr } = await supabase.from(boardFxTable()).select("home_team, away_team, kickoff");
      if (fxErr) throw fxErr;
      const curated = new Map((fx || []).map(f => [key(f.home_team, f.away_team), { label: `${f.home_team} v ${f.away_team}`, day: f.kickoff ? ukDayKey(f.kickoff) : "none" }]));

      // Page through predictions so a busy round is never cut off at 1000 rows.
      let all = [];
      for (let from = 0; from < 50000; from += 1000) {
        const { data: page, error: pe } = await supabase
          .from("predictions")
          .select("user_id, home_team, away_team")
          .gte("created_at", boardStartIso())
          .order("created_at", { ascending: true })
          .range(from, from + 999);
        if (pe) throw pe;
        all = all.concat(page || []);
        if (!page || page.length < 1000) break;
      }
      const mine = all.filter(p => curated.has(key(p.home_team, p.away_team)));
      const ids = [...new Set(mine.map(p => p.user_id))];
      const roleById = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data: pr } = await supabase.from("profiles").select("id, role").in("id", ids.slice(i, i + 200));
        (pr || []).forEach(p => { roleById[p.id] = p.role; });
      }
      const counted = mine.filter(p => roleById[p.user_id] !== "admin");
      const picks = counted.map(p => ({ user_id: p.user_id, label: curated.get(key(p.home_team, p.away_team)).label, day: curated.get(key(p.home_team, p.away_team)).day }));
      const fixtures = [...curated.values()];
      setRaw({ picks, fixtures });
      // Default to today's match day (UK) when there are fixtures for it, else the whole round.
      const today = ukDayKey(new Date());
      setSelDay(prev => prev || (fixtures.some(f => f.day === today) ? today : "all"));
    } catch (e) {
      setError("Could not load the numbers: " + ((e && e.message) || "unknown error"));
    }
    setLoading(false);
  };

  useEffect(() => { if (supabase) load(); }, []);

  const dayOptions = raw ? [...new Set(raw.fixtures.map(f => f.day).filter(d => d !== "none"))].sort() : [];
  let data = null;
  if (raw) {
    const inDay = d => selDay === "all" || d === selDay;
    const fx = raw.fixtures.filter(f => inDay(f.day));
    const picks = raw.picks.filter(p => inDay(p.day));
    const rows = fx.map(f => ({ label: f.label, n: picks.filter(p => p.label === f.label).length })).sort((a, b) => b.n - a.n);
    data = { total: picks.length, players: new Set(picks.map(p => p.user_id)).size, matches: rows.length, rows };
  }
  const dayLabel = selDay && selDay !== "all" ? ukDayLabel(selDay) : "";
  // A big match day is split into cards of up to 15 matches so each stays readable on X.
  const PER_CARD = 15;
  const parts = data ? Math.max(1, Math.ceil(data.rows.length / PER_CARD)) : 1;
  const partIdx = Math.min(part, parts - 1);
  const cardData = data ? { ...data, rows: parts > 1 ? data.rows.slice(partIdx * PER_CARD, (partIdx + 1) * PER_CARD) : data.rows } : null;

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, parts > 1 ? `deep433-predictions-locked-in-part${partIdx + 1}.png` : "deep433-predictions-locked-in.png", "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Live count of predictions locked in for the round (leaderboard matches only, admin accounts left out). Refresh before you download.</div>
      {raw && dayOptions.length > 0 && (
        <select value={selDay} onChange={e => { setSelDay(e.target.value); setPart(0); }} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}>
          <option value="all">All match days (whole round)</option>
          {dayOptions.map(d => <option key={d} value={d}>{ukDayLabel(d)}</option>)}
        </select>
      )}
      <input value={roundLabel} onChange={e => setRoundLabel(e.target.value)} placeholder="Round label" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
      <input value={endsText} onChange={e => setEndsText(e.target.value)} placeholder="Line at the bottom, e.g. Ends Sunday 23:59" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
      <button onClick={load} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "🔄 Refresh numbers"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}
      {data && (
        <>
          {parts > 1 && (
            <div style={{ display: "flex", gap: 8 }}>
              {Array.from({ length: parts }, (_, i) => (
                <button key={i} onClick={() => setPart(i)} style={{ flex: 1, background: i === partIdx ? "linear-gradient(135deg,#fbbf24,#f59e0b)" : "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: i === partIdx ? "#1a1000" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "8px" }}>
                  Part {i + 1} of {parts}
                </button>
              ))}
            </div>
          )}
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <LockedInCardBody data={cardData} roundLabel={roundLabel} endsText={endsText} dayLabel={dayLabel} part={partIdx + 1} parts={parts} />
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── MATCH RESULTS CARD (how the locked-in predictions went) ─────────────────
// After full time: how many predictions for a leaderboard match came through
// or failed. Same counting rules as the leaderboard (curated matches only,
// made on/after the round start, admin accounts left out). No player names.
function ResultsCardBody({ stat, home, away, score, roundLabel }) {
  const total = stat.total;
  const pct = n => (total ? Math.round((n / total) * 100) : 0);
  const came = stat.exact + stat.outcomeOnly;
  const tiles = [
    { icon: "🎯", label: "Exact score", n: stat.exact, pts: "5 pts", color: "#4ade80" },
    { icon: "✅", label: "Right result", n: stat.outcomeOnly, pts: "3 pts", color: "#818cf8" },
    { icon: "❌", label: "Missed", n: stat.missed, pts: "0 pts", color: "#f87171" },
  ];
  return (
    <div style={{ padding: "44px 22px 22px" }}>
      <div style={{ textAlign: "center", fontSize: 12, fontWeight: 800, color: "#94a3b8", letterSpacing: 2.5, textTransform: "uppercase" }}>{roundLabel} · Full time</div>
      <div style={{ textAlign: "center", marginTop: 10, fontSize: 17, fontWeight: 800, color: "#f0f0f0" }}>{home}</div>
      <div style={{ textAlign: "center", fontSize: 54, fontWeight: 900, lineHeight: 1.1, color: "#fbbf24", letterSpacing: 2 }}>{score}</div>
      <div style={{ textAlign: "center", fontSize: 17, fontWeight: 800, color: "#f0f0f0" }}>{away}</div>

      <div style={{ textAlign: "center", marginTop: 14, fontSize: 13, fontWeight: 700, color: "#e2e8f0" }}>
        🔒 {total} {total === 1 ? "prediction" : "predictions"} locked in
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        {tiles.map(t => (
          <div key={t.label} style={{ flex: 1, background: "#0d0d18", border: `1px solid ${t.color}55`, borderRadius: 12, padding: "12px 6px", textAlign: "center" }}>
            <div style={{ fontSize: 16 }}>{t.icon}</div>
            <div style={{ fontSize: 34, fontWeight: 900, color: t.color, lineHeight: 1.1 }}>{t.n}</div>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#f0f0f0", marginTop: 2 }}>{t.label}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8" }}>{t.pts} · {pct(t.n)}%</div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", marginTop: 12, background: "#1a1a2e" }}>
        <div style={{ width: `${pct(stat.exact)}%`, background: "#4ade80" }} />
        <div style={{ width: `${pct(stat.outcomeOnly)}%`, background: "#818cf8" }} />
        <div style={{ width: `${pct(stat.missed)}%`, background: "#f87171" }} />
      </div>
      <div style={{ textAlign: "center", fontSize: 13, fontWeight: 800, color: "#f0f0f0", marginTop: 8 }}>
        {came} of {total} got the result right ({pct(came)}%)
      </div>

      <div style={{ marginTop: 12, background: "#0d0d18", border: "1px solid #1e1e30", borderRadius: 12, padding: "10px 14px", fontSize: 12, fontWeight: 700, color: "#e2e8f0" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>⚽ {Number(score.split("-")[0]) + Number(score.split("-")[1]) > 2.5 ? "Over 2.5" : "Under 2.5"} goals called right</span>
          <span style={{ color: "#4ade80", fontWeight: 900 }}>{stat.ouHits} · +1 pt</span>
        </div>
        {stat.topScore && (
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
            <span>🔥 Most predicted scoreline</span>
            <span style={{ color: "#fbbf24", fontWeight: 900 }}>{stat.topScore} ({stat.topCount})</span>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
          <span>🏅 Points handed out</span>
          <span style={{ color: "#818cf8", fontWeight: 900 }}>{stat.points}</span>
        </div>
      </div>

    </div>
  );
}

function ResultsGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [selKey, setSelKey] = useState("");
  const [manualScore, setManualScore] = useState("");
  const [roundLabel, setRoundLabel] = useState(boardRoundLabel());

  const load = async () => {
    setLoading(true); setError("");
    try {
      const key = (h, a) => `${(h || "").trim().toLowerCase()}|${(a || "").trim().toLowerCase()}`;
      const { data: fx, error: fxErr } = await supabase.from(boardFxTable()).select("home_team, away_team");
      if (fxErr) throw fxErr;
      const curated = new Map((fx || []).map(f => [key(f.home_team, f.away_team), { home: f.home_team, away: f.away_team, preds: [] }]));

      let all = [];
      for (let from = 0; from < 50000; from += 1000) {
        const { data: page, error: pe } = await supabase
          .from("predictions")
          .select("user_id, home_team, away_team, user_prediction, user_outcome, user_over_under, actual_score")
          .gte("created_at", boardStartIso())
          .order("created_at", { ascending: true })
          .range(from, from + 999);
        if (pe) throw pe;
        all = all.concat(page || []);
        if (!page || page.length < 1000) break;
      }
      const mine = all.filter(p => curated.has(key(p.home_team, p.away_team)));
      const ids = [...new Set(mine.map(p => p.user_id))];
      const roleById = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data: pr } = await supabase.from("profiles").select("id, role").in("id", ids.slice(i, i + 200));
        (pr || []).forEach(p => { roleById[p.id] = p.role; });
      }
      mine.filter(p => roleById[p.user_id] !== "admin").forEach(p => curated.get(key(p.home_team, p.away_team)).preds.push(p));
      const list = [...curated.entries()]
        .map(([k, m]) => ({ k, ...m, n: m.preds.length, resolved: (m.preds.find(p => p.actual_score) || {}).actual_score || "" }))
        .filter(m => m.n > 0)
        .sort((a, b) => b.n - a.n);
      setMatches(list);
      if (list.length && !list.some(m => m.k === selKey)) { setSelKey(list[0].k); setManualScore(""); }
    } catch (e) {
      setError("Could not load the numbers: " + ((e && e.message) || "unknown error"));
    }
    setLoading(false);
  };

  useEffect(() => { if (supabase) load(); }, []);

  const sel = matches.find(m => m.k === selKey);
  const scoreStr = (manualScore.trim() || (sel && sel.resolved) || "").replace(/\s+/g, "");
  const parts = scoreStr.split("-").map(n => parseInt(n));
  const validScore = parts.length === 2 && parts.every(n => !Number.isNaN(n));

  let stat = null;
  if (sel && validScore) {
    const [ah, aa] = parts;
    const outcome = ah > aa ? "Home Win" : aa > ah ? "Away Win" : "Draw";
    const ou = (ah + aa) > 2.5 ? "Over 2.5" : "Under 2.5";
    stat = { total: sel.n, exact: 0, outcomeOnly: 0, missed: 0, ouHits: 0, points: 0, topScore: "", topCount: 0 };
    const freq = {};
    sel.preds.forEach(p => {
      let pts = 0;
      if (p.user_prediction === `${ah}-${aa}`) { stat.exact += 1; pts += 5; }
      else if (p.user_outcome && p.user_outcome === outcome) { stat.outcomeOnly += 1; pts += 3; }
      else stat.missed += 1;
      if (p.user_over_under && p.user_over_under === ou) { stat.ouHits += 1; pts += 1; }
      stat.points += pts;
      if (p.user_prediction) freq[p.user_prediction] = (freq[p.user_prediction] || 0) + 1;
    });
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
    if (top) { stat.topScore = top[0]; stat.topCount = top[1]; }
  }

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, "deep433-match-results.png", "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const inputStyle = { width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>After full time: how many locked-in predictions for a leaderboard match came through or failed. No player names. The final score fills in once the match is resolved; type it below if not.</div>
      <button onClick={load} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "🔄 Refresh numbers"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}
      {matches.length > 0 && (
        <>
          <select value={selKey} onChange={e => { setSelKey(e.target.value); setManualScore(""); }} style={inputStyle}>
            {matches.map(m => (
              <option key={m.k} value={m.k}>{m.home} v {m.away} · {m.n} predictions{m.resolved ? ` · FT ${m.resolved}` : " · result pending"}</option>
            ))}
          </select>
          <input value={manualScore} onChange={e => setManualScore(e.target.value)} placeholder={sel && sel.resolved ? `Final score (auto: ${sel.resolved}), type to override` : "Final score, e.g. 2-1"} style={inputStyle} />
          <input value={roundLabel} onChange={e => setRoundLabel(e.target.value)} placeholder="Round label" style={inputStyle} />
        </>
      )}
      {sel && !validScore && <div style={{ color: "#fbbf24", fontSize: 13 }}>No final score yet for this match. Type it above (e.g. 2-1) or resolve the match first.</div>}
      {sel && stat && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <ResultsCardBody stat={stat} home={sel.home} away={sel.away} score={`${parts[0]}-${parts[1]}`} roundLabel={roundLabel} />
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── RESULTS ROUNDUP CARD (up to 10 finished matches on one card) ────────────
// Final scores plus how the locked-in predictions went, ranked by points the
// predictions earned. Shows the highest and lowest scoring matches together.
// Same counting rules as the leaderboard (curated matches only, made on/after
// the round start, admin accounts left out). No player names.
function RoundupCardBody({ rows, roundLabel, dayLabel, part = 1, parts = 1, groups = false, topN = 5, totals }) {
  const rowEl = (r, flag) => {
    const pct = n => (r.n ? (n / r.n) * 100 : 0);
    return (
      <div key={r.k} style={{ background: "#0d0d18", border: "1px solid #1e1e30", borderRadius: 10, padding: "7px 11px", marginBottom: 5 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{flag ? flag + " " : ""}{r.home} v {r.away}</span>
          <span style={{ fontSize: 17, fontWeight: 900, color: "#fbbf24", flexShrink: 0, letterSpacing: 1 }}>{r.score}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginTop: 2 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: "#94a3b8" }}>🔒 {r.n} · 🎯 {r.exact} · ✅ {r.outcomeOnly} · ❌ {r.missed}</span>
          <span style={{ fontSize: 11, fontWeight: 900, color: "#818cf8", flexShrink: 0 }}>{r.points} pts · {r.avg.toFixed(1)} avg</span>
        </div>
        <div style={{ display: "flex", height: 4, borderRadius: 2, overflow: "hidden", marginTop: 4, background: "#1a1a2e" }}>
          <div style={{ width: `${pct(r.exact)}%`, background: "#4ade80" }} />
          <div style={{ width: `${pct(r.outcomeOnly)}%`, background: "#818cf8" }} />
          <div style={{ width: `${pct(r.missed)}%`, background: "#f87171" }} />
        </div>
      </div>
    );
  };
  const heading = (txt, color) => (
    <div style={{ fontSize: 11, fontWeight: 800, color, textTransform: "uppercase", letterSpacing: 1.2, margin: "10px 0 6px" }}>{txt}</div>
  );
  return (
    <div style={{ padding: "44px 20px 20px" }}>
      <div style={{ textAlign: "center", fontSize: 12, fontWeight: 800, color: "#94a3b8", letterSpacing: 2.5, textTransform: "uppercase" }}>{roundLabel}{dayLabel ? ` · ${dayLabel}` : ""}</div>
      <div style={{ textAlign: "center", marginTop: 6, fontSize: 24, fontWeight: 900, color: "#f0f0f0", textTransform: "uppercase", letterSpacing: 1 }}>📊 How predictions went</div>
      <div style={{ textAlign: "center", fontSize: 12, fontWeight: 600, color: "#e2e8f0", marginTop: 4 }}>
        {totals.matches} {totals.matches === 1 ? "match" : "matches"} · {totals.preds} predictions · {totals.points} points handed out
      </div>
      {parts > 1 && <div style={{ textAlign: "center", fontSize: 11, fontWeight: 800, color: "#fbbf24", letterSpacing: 1.5, textTransform: "uppercase", marginTop: 6 }}>Part {part} of {parts}</div>}

      <div style={{ marginTop: 8 }}>
        {groups ? (
          <>
            {heading("🔥 Most points handed out", "#4ade80")}
            {rows.slice(0, topN).map(r => rowEl(r))}
            {heading("🥶 Toughest to predict", "#f87171")}
            {rows.slice(topN).map(r => rowEl(r))}
          </>
        ) : (
          rows.map((r, i) => rowEl(r, rows.length > 2 && i === 0 ? "🔥" : rows.length > 2 && i === rows.length - 1 ? "🥶" : ""))
        )}
      </div>

      <div style={{ marginTop: 12, display: "flex", justifyContent: "center", gap: 12, fontSize: 10, fontWeight: 700, color: "#94a3b8" }}>
        <span>🎯 Exact 5</span><span>✅ Right result 3</span><span>⚽ Over/Under +1</span>
      </div>
    </div>
  );
}

function RoundupGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [raw, setRaw] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [roundLabel, setRoundLabel] = useState(boardRoundLabel());
  const [selDay, setSelDay] = useState("all");
  const [mode, setMode] = useState("extremes");
  const [rankBy, setRankBy] = useState("avg");
  const [part, setPart] = useState(0);

  const load = async () => {
    setLoading(true); setError("");
    try {
      const key = (h, a) => `${(h || "").trim().toLowerCase()}|${(a || "").trim().toLowerCase()}`;
      const { data: fx, error: fxErr } = await supabase.from(boardFxTable()).select("home_team, away_team, kickoff");
      if (fxErr) throw fxErr;
      const curated = new Map((fx || []).map(f => [key(f.home_team, f.away_team), { home: f.home_team, away: f.away_team, day: f.kickoff ? ukDayKey(f.kickoff) : "none", preds: [] }]));
      let all = [];
      for (let from = 0; from < 50000; from += 1000) {
        const { data: page, error: pe } = await supabase
          .from("predictions")
          .select("user_id, home_team, away_team, user_prediction, user_outcome, user_over_under, actual_score")
          .gte("created_at", boardStartIso())
          .order("created_at", { ascending: true })
          .range(from, from + 999);
        if (pe) throw pe;
        all = all.concat(page || []);
        if (!page || page.length < 1000) break;
      }
      const mine = all.filter(p => curated.has(key(p.home_team, p.away_team)));
      const ids = [...new Set(mine.map(p => p.user_id))];
      const roleById = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data: pr } = await supabase.from("profiles").select("id, role").in("id", ids.slice(i, i + 200));
        (pr || []).forEach(p => { roleById[p.id] = p.role; });
      }
      mine.filter(p => roleById[p.user_id] !== "admin").forEach(p => curated.get(key(p.home_team, p.away_team)).preds.push(p));
      const list = [...curated.entries()]
        .map(([k, m]) => ({ k, ...m, n: m.preds.length, resolved: ((m.preds.find(p => p.actual_score) || {}).actual_score || "").replace(/\s+/g, "") }))
        .filter(m => m.n > 0);
      setRaw(list);
    } catch (e) {
      setError("Could not load the numbers: " + ((e && e.message) || "unknown error"));
    }
    setLoading(false);
  };

  useEffect(() => { if (supabase) load(); }, []);

  // Score every finished match with the leaderboard rules.
  const scored = (raw || []).map(m => {
    const parts = m.resolved.split("-").map(n => parseInt(n));
    if (!(parts.length === 2 && parts.every(n => !Number.isNaN(n)))) return null;
    const [ah, aa] = parts;
    const outcome = ah > aa ? "Home Win" : aa > ah ? "Away Win" : "Draw";
    const ou = (ah + aa) > 2.5 ? "Over 2.5" : "Under 2.5";
    const r = { k: m.k, home: m.home, away: m.away, day: m.day, score: `${ah}-${aa}`, n: m.n, exact: 0, outcomeOnly: 0, missed: 0, points: 0 };
    m.preds.forEach(p => {
      if (p.user_prediction === `${ah}-${aa}`) { r.exact += 1; r.points += 5; }
      else if (p.user_outcome && p.user_outcome === outcome) { r.outcomeOnly += 1; r.points += 3; }
      else r.missed += 1;
      if (p.user_over_under && p.user_over_under === ou) r.points += 1;
    });
    r.avg = r.n ? r.points / r.n : 0;
    return r;
  }).filter(Boolean);

  const dayOptions = [...new Set(scored.map(r => r.day).filter(d => d !== "none"))].sort();
  const inDay = r => selDay === "all" || r.day === selDay;
  const finished = scored.filter(inDay)
    .sort((a, b) => rankBy === "total" ? (b.points - a.points) || (b.avg - a.avg) : (b.avg - a.avg) || (b.points - a.points));
  const pendingCount = (raw || []).filter(m => (selDay === "all" || m.day === selDay) && !scored.some(s => s.k === m.k)).length;

  const PER = 10;
  let cardRows = finished, groups = false, parts = 1;
  if (mode === "extremes") {
    if (finished.length > PER) { cardRows = [...finished.slice(0, 5), ...finished.slice(-5)]; groups = true; }
  } else {
    parts = Math.max(1, Math.ceil(finished.length / PER));
    cardRows = finished.slice(Math.min(part, parts - 1) * PER, Math.min(part, parts - 1) * PER + PER);
  }
  const partIdx = Math.min(part, parts - 1);
  const totals = {
    matches: finished.length,
    preds: finished.reduce((s, r) => s + r.n, 0),
    points: finished.reduce((s, r) => s + r.points, 0),
  };
  const dayLabel = selDay && selDay !== "all" ? ukDayLabel(selDay) : "";

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, parts > 1 ? `deep433-results-roundup-part${partIdx + 1}.png` : "deep433-results-roundup.png", "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const inputStyle = { width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Up to 10 finished matches on one card: final scores and how the locked-in predictions went, ranked by points. Default shows the 5 highest and 5 lowest scoring matches. No player names. Only matches with a resolved result are included.</div>
      <button onClick={load} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "🔄 Refresh numbers"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}
      {raw && (
        <>
          <select value={selDay} onChange={e => { setSelDay(e.target.value); setPart(0); }} style={inputStyle}>
            <option value="all">All match days (whole round)</option>
            {dayOptions.map(d => <option key={d} value={d}>{ukDayLabel(d)}</option>)}
          </select>
          <select value={mode} onChange={e => { setMode(e.target.value); setPart(0); }} style={inputStyle}>
            <option value="extremes">Highest and lowest scoring (5 + 5)</option>
            <option value="all">All finished matches (10 per card)</option>
          </select>
          <select value={rankBy} onChange={e => { setRankBy(e.target.value); setPart(0); }} style={inputStyle}>
            <option value="avg">Rank by average points per prediction</option>
            <option value="total">Rank by total points handed out</option>
          </select>
          <input value={roundLabel} onChange={e => setRoundLabel(e.target.value)} placeholder="Round label" style={inputStyle} />
          {pendingCount > 0 && <div style={{ color: "#fbbf24", fontSize: 12 }}>{pendingCount} {pendingCount === 1 ? "match is" : "matches are"} still waiting on a result and left off the card.</div>}
        </>
      )}
      {raw && finished.length === 0 && <div style={{ color: "#fbbf24", fontSize: 13 }}>No finished matches with a resolved result yet.</div>}
      {parts > 1 && (
        <div style={{ display: "flex", gap: 6 }}>
          {Array.from({ length: parts }, (_, i) => (
            <button key={i} onClick={() => setPart(i)} style={{ flex: 1, background: i === partIdx ? "#818cf8" : "none", border: "1px solid #818cf8", borderRadius: 8, color: i === partIdx ? "#0a0a12" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "7px" }}>Part {i + 1}</button>
          ))}
        </div>
      )}
      {finished.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <RoundupCardBody rows={cardRows} roundLabel={roundLabel} dayLabel={dayLabel} part={partIdx + 1} parts={parts} groups={groups} totals={totals} />
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── BRACKET GRAPHIC ─────────────────────────────────────────────────────────
function BracketGraphic({ history = [] }) {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("wc2026");
  const [rounds, setRounds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // 3 manual selectors: 2 SF + 1 Final (down to the Final Four)
  const [sel, setSel] = useState({ sf1:"", sf2:"", fin:"" });
  // Since SF winners aren't confirmed yet, let Joseph manually pick who advances
  const [finalist1, setFinalist1] = useState(""); // "home" or "away" of sf1 match
  const [finalist2, setFinalist2] = useState(""); // "home" or "away" of sf2 match
  const [predictedChampion, setPredictedChampion] = useState(""); // "1" or "2"
  const setS = (key) => (val) => setSel(prev => ({ ...prev, [key]: val }));

  const CUP_LEAGUES = [
    { id: "wc2026", label: "FIFA World Cup 2026" },
    { id: "ucl",    label: "Champions League" },
    { id: "uel",    label: "Europa League" },
    { id: "facup",  label: "FA Cup" },
    { id: "copadelrey", label: "Copa del Rey" },
    { id: "afcon",  label: "AFCON" },
    { id: "copamerica", label: "Copa America" },
  ];

  useEffect(() => {
    setLoading(true); setRounds([]);
    setSel({ sf1:"", sf2:"", fin:"" });
    setFinalist1(""); setFinalist2(""); setPredictedChampion("");
    fetch(`/api/bracket?leagueId=${leagueId}`)
      .then(r => r.json())
      .then(d => setRounds(d.rounds || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [leagueId]);

  const norm = s => (s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const getUserPred = (m) => m && history.find(h =>
    (norm(h.home_team) === norm(m.home) && norm(h.away_team) === norm(m.away)) ||
    (norm(h.home_team) === norm(m.away) && norm(h.away_team) === norm(m.home))
  );

  const getMatch = (val) => {
    if (!val) return null;
    const [roundName, mi] = val.split(":::");
    const r = rounds.find(r => r.round === roundName);
    return r?.matches[parseInt(mi)] || null;
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-bracket-${leagueId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const TrophyIcon = ({ size = 24 }) => (
    <svg width={size} height={size} viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg">
      {/* Globe/top of trophy */}
      <circle cx="50" cy="22" r="11" fill="#FFD700" stroke="#B8860B" strokeWidth="1.5" />
      <circle cx="50" cy="19" r="4" fill="#FFF3B0" opacity="0.7" />
      {/* Spiral bands rising from base to globe — FIFA trophy's signature look */}
      <path d="M38 78 C 30 68, 30 58, 40 50 C 50 42, 50 34, 44 28"
            fill="none" stroke="#FFD700" strokeWidth="6" strokeLinecap="round" />
      <path d="M62 78 C 70 68, 70 58, 60 50 C 50 42, 50 34, 56 28"
            fill="none" stroke="#FFD700" strokeWidth="6" strokeLinecap="round" />
      <path d="M50 80 C 50 68, 50 58, 50 50 C 50 42, 50 36, 50 30"
            fill="none" stroke="#FFD700" strokeWidth="6" strokeLinecap="round" />
      {/* Outline strokes for depth */}
      <path d="M38 78 C 30 68, 30 58, 40 50 C 50 42, 50 34, 44 28"
            fill="none" stroke="#B8860B" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M62 78 C 70 68, 70 58, 60 50 C 50 42, 50 34, 56 28"
            fill="none" stroke="#B8860B" strokeWidth="1.2" strokeLinecap="round" />
      {/* Base cone widening down */}
      <path d="M35 80 L65 80 L58 96 L42 96 Z" fill="#FFD700" stroke="#B8860B" strokeWidth="1.5" />
      {/* Pedestal */}
      <rect x="38" y="96" width="24" height="6" fill="#2a2a3a" />
      <rect x="32" y="102" width="36" height="8" rx="2" fill="#1a1a2a" stroke="#333" strokeWidth="1" />
      {/* Shine accents */}
      <path d="M46 32 C 44 40, 44 48, 48 54" fill="none" stroke="#FFF3B0" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
    </svg>
  );

  const Node = ({ val, w = 155 }) => {
    const m = getMatch(val);
    const pred = getUserPred(m);
    const isF = m?.status === "finished";
    const isL = m?.status === "live";
    const hw = isF && m.score.home > m.score.away;
    const aw = isF && m.score.away > m.score.home;

    if (!m) return (
      <div style={{ width: w, background: "#161622", border: "1px dashed #2a2a3a", borderRadius: 8, padding: "14px 8px", textAlign: "center" }}>
        <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 600 }}>Select match</span>
      </div>
    );

    return (
      <div style={{ width: w, background: "#181826", border: `2px solid ${pred ? "#4ade80" : isL ? "#ef4444" : "#333"}`, borderRadius: 8, overflow: "hidden", boxShadow: pred ? "0 0 10px rgba(74,222,128,0.35)" : "none", flexShrink: 0 }}>
        {isL && <div style={{ height: 2, background: "#ef4444" }} />}
        {[{ name: m.home, logo: m.homeLogo, score: m.score?.home, won: hw }, { name: m.away, logo: m.awayLogo, score: m.score?.away, won: aw }].map((t, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 8px", background: t.won ? "#4ade8020" : "transparent", borderBottom: i === 0 ? "1px solid #26263a" : "none" }}>
            {t.logo ? <img src={t.logo} alt="" crossOrigin="anonymous" style={{ width: 18, height: 18, objectFit: "contain", flexShrink: 0 }} /> : <div style={{ width: 18, height: 18, background: "#26263a", borderRadius: "50%", flexShrink: 0 }} />}
            <span style={{ fontSize: 14, fontWeight: t.won ? 900 : 700, color: t.won ? "#4ade80" : "#f5f5f5", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name || "TBD"}</span>
            {(isF || isL) && <span style={{ fontSize: 16, fontWeight: 900, color: t.won ? "#4ade80" : "#ccc" }}>{t.score ?? 0}</span>}
          </div>
        ))}
        <div style={{ padding: "3px 8px", background: "#0d0d18", display: "flex", justifyContent: "space-between" }}>
          <span style={{ fontSize: 11, color: isL ? "#ff6b6b" : "#e2e8f0", fontWeight: 700 }}>
            {isL ? "🔴 LIVE" : isF ? m.statusRaw : new Date(m.kickoff).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
          </span>
          {pred && <span style={{ fontSize: 11, color: "#4ade80", fontWeight: 700 }}>✓ {pred.user_prediction}</span>}
        </div>
      </div>
    );
  };

  const Arr = () => (
    <div style={{ display: "flex", alignItems: "center", padding: "0 4px", flexShrink: 0 }}>
      <div style={{ width: 10, height: 2, background: "#4a4a5a" }} />
      <span style={{ fontSize: 16, color: "#e2e8f0", fontWeight: 900 }}>›</span>
    </div>
  );

  const DropDown = ({ label, skey }) => (
    <div>
      <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>{label}</div>
      <select value={sel[skey]} onChange={e => setS(skey)(e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 15, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}>
        <option value="">— Select —</option>
        {rounds.map(r => (
          <optgroup key={r.round} label={formatRound(r.round)}>
            {r.matches.map((m, i) => (
              <option key={m.fixtureId} value={`${r.round}:::${i}`}>
                {m.home || "TBD"} vs {m.away || "TBD"} {m.status === "finished" ? `(${m.score.home}-${m.score.away})` : ""}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );

  const hasAny = Object.values(sel).some(v => v) || finalist1 || finalist2 || predictedChampion;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {CUP_LEAGUES.map(l => (
          <button key={l.id} onClick={() => setLeagueId(l.id)} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading...</div>}

      {!loading && rounds.length > 0 && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <DropDown label="Semi-Final 1" skey="sf1" />
            <DropDown label="Semi-Final 2" skey="sf2" />
          </div>

          {/* All finalist/champion pickers always visible — no gating */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(() => {
              const m = getMatch(sel.sf1);
              return (
                <div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>Who advances? (SF1)</div>
                  <select value={finalist1} onChange={e => setFinalist1(e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 15, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}>
                    <option value="">— Select —</option>
                    {m?.home && <option value="home">{m.home}</option>}
                    {m?.away && <option value="away">{m.away}</option>}
                  </select>
                </div>
              );
            })()}
            {(() => {
              const m = getMatch(sel.sf2);
              return (
                <div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>Who advances? (SF2)</div>
                  <select value={finalist2} onChange={e => setFinalist2(e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 15, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}>
                    <option value="">— Select —</option>
                    {m?.home && <option value="home">{m.home}</option>}
                    {m?.away && <option value="away">{m.away}</option>}
                  </select>
                </div>
              );
            })()}
          </div>

          {(() => {
            const m1 = getMatch(sel.sf1);
            const m2 = getMatch(sel.sf2);
            const f1Name = finalist1 === "home" ? m1?.home : finalist1 === "away" ? m1?.away : null;
            const f2Name = finalist2 === "home" ? m2?.home : finalist2 === "away" ? m2?.away : null;
            return (
              <div>
                <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 }}>🏆 Predicted Champion</div>
                <select value={predictedChampion} onChange={e => setPredictedChampion(e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 15, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}>
                  <option value="">— Select —</option>
                  {f1Name && <option value="1">{f1Name}</option>}
                  {f2Name && <option value="2">{f2Name}</option>}
                </select>
              </div>
            );
          })()}

          <div ref={cardRef} style={{ background: "linear-gradient(145deg, #0a0a0f 0%, #0d0d1a 60%, #0a0f0a 100%)", border: "1px solid #1e1e30", borderRadius: 14, overflow: "hidden", position: "relative", padding: "28px 16px 16px", fontFamily: "'Inter',sans-serif" }}>
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />
            <div style={{ textAlign: "center", marginBottom: 14 }}>
              <div style={{ fontSize: 16, color: "#f0f0f0", fontWeight: 900, textTransform: "uppercase", letterSpacing: 2 }}>
                {CUP_LEAGUES.find(l => l.id === leagueId)?.label}
              </div>
            </div>

            <div style={{ position: "relative", width: "100%", maxWidth: 420, margin: "0 auto", padding: "10px 0" }}>

              {/* Semi-Finals side by side */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ fontSize: 12, color: "#c084fc", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Semi-Final</div>
                  <Node val={sel.sf1} w={165} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ fontSize: 12, color: "#c084fc", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Semi-Final</div>
                  <Node val={sel.sf2} w={165} />
                </div>
              </div>

              {/* Down arrows into Final */}
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 20, color: "#4a4a5a", fontWeight: 900 }}>▼</span>
              </div>

              {/* Final — built from manual finalist picks */}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 20 }}>
                <div style={{ fontSize: 13, color: "#fbbf24", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8 }}>Final</div>
                {(() => {
                  const m1 = getMatch(sel.sf1);
                  const m2 = getMatch(sel.sf2);
                  const f1Name = finalist1 === "home" ? m1?.home : finalist1 === "away" ? m1?.away : null;
                  const f1Logo = finalist1 === "home" ? m1?.homeLogo : finalist1 === "away" ? m1?.awayLogo : null;
                  const f2Name = finalist2 === "home" ? m2?.home : finalist2 === "away" ? m2?.away : null;
                  const f2Logo = finalist2 === "home" ? m2?.homeLogo : finalist2 === "away" ? m2?.awayLogo : null;

                  if (!f1Name || !f2Name) {
                    return (
                      <div style={{ width: 190, background: "#161622", border: "1px dashed #2a2a3a", borderRadius: 8, padding: "14px 8px", textAlign: "center" }}>
                        <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 600 }}>Pick both finalists above</span>
                      </div>
                    );
                  }
                  return (
                    <div style={{ width: 190, background: "#181826", border: "2px solid #333", borderRadius: 8, overflow: "hidden" }}>
                      {[{ name: f1Name, logo: f1Logo }, { name: f2Name, logo: f2Logo }].map((t, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", gap: 5, padding: "8px 10px", borderBottom: i === 0 ? "1px solid #26263a" : "none" }}>
                          {t.logo ? <img src={t.logo} alt="" crossOrigin="anonymous" style={{ width: 20, height: 20, objectFit: "contain", flexShrink: 0 }} /> : <div style={{ width: 20, height: 20, background: "#26263a", borderRadius: "50%", flexShrink: 0 }} />}
                          <span style={{ fontSize: 15, fontWeight: 700, color: "#f5f5f5", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Champion reveal — from predicted champion pick */}
              {(() => {
                const m1 = getMatch(sel.sf1);
                const m2 = getMatch(sel.sf2);
                const f1Name = finalist1 === "home" ? m1?.home : finalist1 === "away" ? m1?.away : null;
                const f1Logo = finalist1 === "home" ? m1?.homeLogo : finalist1 === "away" ? m1?.awayLogo : null;
                const f2Name = finalist2 === "home" ? m2?.home : finalist2 === "away" ? m2?.away : null;
                const f2Logo = finalist2 === "home" ? m2?.homeLogo : finalist2 === "away" ? m2?.awayLogo : null;
                const champion = predictedChampion === "1" ? { name: f1Name, logo: f1Logo } : predictedChampion === "2" ? { name: f2Name, logo: f2Logo } : null;
                return (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                    <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}>
                      <span style={{ fontSize: 20, color: "#4a4a5a", fontWeight: 900 }}>▼</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                      <TrophyIcon size={22} />
                      <span style={{ fontSize: 15, color: "#fbbf24", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5 }}>Champion</span>
                    </div>
                    {champion ? (
                      <div style={{
                        display: "flex", alignItems: "center", gap: 12,
                        background: "linear-gradient(135deg, rgba(255,215,0,0.12), rgba(255,215,0,0.02))",
                        border: "1px solid rgba(255,215,0,0.3)", borderRadius: 12, padding: "16px 28px",
                      }}>
                        {champion.logo && <img src={champion.logo} alt="" crossOrigin="anonymous" style={{ width: 44, height: 44, objectFit: "contain" }} />}
                        <span style={{ fontSize: 22, fontWeight: 900, color: "#FFD700" }}>{champion.name}</span>
                      </div>
                    ) : (
                      <div style={{ width: 190, background: "#161622", border: "1px dashed #2a2a3a", borderRadius: 8, padding: "18px 8px", textAlign: "center" }}>
                        <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 600 }}>Pick your Champion above</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div style={{ textAlign: "center", marginTop: 10 }}>
              <span style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 600 }}>🟢 Green border = your prediction</span>
            </div>
          </div>

          <button onClick={download} disabled={downloading || !hasAny} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%", opacity: !hasAny ? 0.4 : 1 }}>
            {downloading ? "Generating..." : "⬇ Download Bracket Card"}
          </button>
        </>
      )}
    </div>
  );
}



// ─── DEEP INSIGHTS GRAPHIC ───────────────────────────────────────────────────
function DeepInsightsGraphic({ history = [] }) {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [insights, setInsights] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setInsights(null);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-insights?fixtureId=${f.fixtureId}&home=${encodeURIComponent(f.home)}&away=${encodeURIComponent(f.away)}`);
      const d = await r.json();
      if (!d.comparison) throw new Error("No insights available for this fixture yet");
      setInsights(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-insights-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const norm100 = (a, b) => {
    const av = parseFloat(a) || 0;
    const bv = parseFloat(b) || 0;
    const total = av + bv || 1;
    return { a: Math.round((av / total) * 100), b: Math.round((bv / total) * 100) };
  };

  const StatBar = ({ label, homeVal, awayVal, home, away }) => {
    const { a, b } = norm100(homeVal, awayVal);
    return (
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
          <span style={{ fontSize: 22, fontWeight: 900, color: "#4ade80" }}>{a}%</span>
          <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>{label}</span>
          <span style={{ fontSize: 22, fontWeight: 900, color: "#f59e0b" }}>{b}%</span>
        </div>
        <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden" }}>
          <div style={{ width: `${a}%`, background: "#4ade80" }} />
          <div style={{ width: `${b}%`, background: "#f59e0b", opacity: 0.6 }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 9, fontSize: 13, color: "#e2e8f0" }}>
          <span style={{ color: "#4ade80", fontWeight: 600 }}>{home?.split(" ")[0]}</span><span style={{ color: "#f59e0b", fontWeight: 600 }}>{away?.split(" ")[0]}</span>
        </div>
      </div>
    );
  };

  const dotColor = (r) => r === "W" ? "#4ade80" : r === "D" ? "#60a5fa" : "#f87171";

  const H2HRow = ({ team, results, ppg, logo }) => (
    <div style={{ background: "#0d0d18", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {logo && <img src={logo} alt="" crossOrigin="anonymous" style={{ width: 20, height: 20, objectFit: "contain" }} />}
          <span style={{ fontSize: 15, fontWeight: 800, color: "#f0f0f0" }}>{team}</span>
        </div>
        <span style={{ fontSize: 13, color: "#e2e8f0" }}>PPG: <span style={{ color: "#f0f0f0", fontWeight: 700 }}>{ppg}</span></span>
      </div>
      <div style={{ display: "flex", gap: 5 }}>
        {results.map((r, i) => (
          <div key={i} style={{ width: 24, height: 24, borderRadius: 4, background: dotColor(r), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 900, color: "#0a0a0f" }}>{r}</div>
        ))}
        <div style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#4ade80" }}>W {results.filter(r => r === "W").length}</span>
          <span style={{ fontSize: 13, color: "#60a5fa" }}>D {results.filter(r => r === "D").length}</span>
          <span style={{ fontSize: 13, color: "#f87171" }}>L {results.filter(r => r === "L").length}</span>
        </div>
      </div>
    </div>
  );

  const parseH2H = (h2h, homeTeam, awayTeam) => {
    const norm = s => (s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    return h2h.map(r => {
      const parts = r.match(/^(.+?)\s+(\d+)-(\d+)\s+(.+)$/);
      if (!parts) return { result: "D" };
      const matchHome = parts[1].trim();
      const hg = parseInt(parts[2]);
      const ag = parseInt(parts[3]);
      if (hg === ag) return "D";
      const homeTeamWon = (norm(matchHome) === norm(homeTeam) && hg > ag) || (norm(matchHome) !== norm(homeTeam) && ag > hg);
      return homeTeamWon ? "W" : "L";
    });
  };

  const home = selectedFixture?.home;
  const away = selectedFixture?.away;
  const h2hResults = insights?.h2h?.length ? parseH2H(insights.h2h, home, away) : [];
  const awayResults = h2hResults.map(r => r === "W" ? "L" : r === "L" ? "W" : "D");
  const homePPG = h2hResults.length ? (h2hResults.reduce((a, r) => a + (r === "W" ? 3 : r === "D" ? 1 : 0), 0) / h2hResults.length).toFixed(2) : "0.00";
  const awayPPG = awayResults.length ? (awayResults.reduce((a, r) => a + (r === "W" ? 3 : r === "D" ? 1 : 0), 0) / awayResults.length).toFixed(2) : "0.00";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setInsights(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading insights...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {insights && (
            <>
              <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
                <div style={{ padding: "44px 18px 18px" }}>
                  {/* Competition label — top padding bumped from 22px to
                      44px, matching the convention used elsewhere in this
                      file. GraphicCard places its Deep433 watermark logo at
                      top:10 with a 28px height, so anything closer than
                      ~40px of top padding collides directly with it — this
                      row was sitting right on top of that watermark before. */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 10 }}>
                    {LEAGUE_LOGOS[selectedFixture.leagueId] && (
                      <img src={LEAGUE_LOGOS[selectedFixture.leagueId]} alt="" crossOrigin="anonymous" style={{ width: 18, height: 18, objectFit: "contain" }} />
                    )}
                    <span style={{ fontSize: 12, color: "#ccc", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1 }}>{selectedFixture.leagueLabel || "Match"}</span>
                  </div>
                  {/* Match header — round text removed entirely (it was
                      cramming the already-narrow middle column between two
                      team blocks); the middle "vs" slot now gets a fixed
                      width and its own breathing room instead of squeezing
                      in wherever space is left over. */}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 16, marginTop: 8 }}>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      {selectedFixture.homeLogo && <img src={selectedFixture.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain", flexShrink: 0 }} />}
                      <span style={{ fontSize: 17, fontWeight: 900, color: "#4ade80", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{home}</span>
                    </div>
                    <div style={{ flexShrink: 0, width: 36, textAlign: "center" }}>
                      <span style={{ fontSize: 15, color: "#666", fontWeight: 800 }}>vs</span>
                    </div>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, minWidth: 0, justifyContent: "flex-end" }}>
                      <span style={{ fontSize: 17, fontWeight: 900, color: "#f59e0b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "right" }}>{away}</span>
                      {selectedFixture.awayLogo && <img src={selectedFixture.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain", flexShrink: 0 }} />}
                    </div>
                  </div>

                  {(() => {
                    const norm = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                    const pred = selectedFixture.status !== "finished"
                      ? history.find(h =>
                          (norm(h.home_team) === norm(home) && norm(h.away_team) === norm(away)) ||
                          (norm(h.home_team) === norm(away) && norm(h.away_team) === norm(home))
                        )
                      : null;
                    return (
                      <DeepInsightsPanel
                        insights={insights}
                        homeTeam={home}
                        awayTeam={away}
                        aiPrediction={pred?.ai_prediction}
                        userPrediction={pred?.user_prediction}
                        userOutcome={pred?.user_outcome}
                        userOverUnder={pred?.user_over_under}
                        leagueId={selectedFixture.leagueId}
                      />
                    );
                  })()}
                </div>
              </GraphicCard>
              <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download PNG"}
              </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── MATCH PITCH VIEW GRAPHIC ────────────────────────────────────────────────
// ─── LINEUP, SUBS & SUSPENSIONS (at-a-glance summary card) ──────────────────
// Complements MatchPitchViewGraphic (which draws the starting XI on a pitch
// diagram) by covering what that card doesn't: the bench, the coach, and
// who's genuinely unavailable. Real data only — starting XI and substitutes
// come from /api/match-lineup (only populated once lineups are officially
// confirmed), injuries/suspensions from /api/injuries. Neither is guessed
// or filled in before the API actually has it.
function LineupSubsSuspensionsGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [lineup, setLineup] = useState(null);
  const [injuries, setInjuries] = useState(null);
  const [injuriesFailed, setInjuriesFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [showRawInjuries, setShowRawInjuries] = useState(false);
  const [showRawLineup, setShowRawLineup] = useState(false);
  const [lastRawResponse, setLastRawResponse] = useState(null);

  // silent=true is used by the background poll below — it updates state on
  // success but doesn't show a loading spinner or an error for "not out
  // yet", since that's the expected, normal state while waiting.
  const fetchTeamNews = async (fixtureId, homeTeam, awayTeam, { silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({ fixtureId });
      if (homeTeam) params.set("homeTeam", homeTeam);
      if (awayTeam) params.set("awayTeam", awayTeam);
      const lineupRes = await fetch(`/api/match-lineup?${params}`).then(r => r.json());
      // Captured every time, success or failure — this is what actually
      // lets a "not confirmed yet" message be diagnosed. Previously the
      // raw response was only kept on success, so the exact moment
      // something needs checking (a stubborn "not confirmed" that other
      // sites have already moved past) had nothing to inspect at all.
      setLastRawResponse(lineupRes);
      if (!lineupRes.available || !lineupRes.home?.players?.length) {
        if (!silent) setError("Lineup not confirmed yet — check back closer to kickoff");
        return;
      }
      setLineup(lineupRes);
      setError("");

      // Fetched separately from the lineup, with its own error state — a
      // failed injuries fetch is NOT the same thing as "no injuries
      // reported", and silently treating them the same (the previous
      // behavior) made it impossible to tell whether an empty section meant
      // a clean team news sheet or a fetch that quietly broke.
      try {
        const injuriesRes = await fetch(`/api/injuries?fixtureId=${fixtureId}`).then(r => r.json());
        setInjuries(injuriesRes);
        setInjuriesFailed(false);
      } catch {
        setInjuries(null);
        setInjuriesFailed(true);
      }
    } catch (e) {
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleSelect = (f) => {
    setSelectedFixture(f);
    setLineup(null);
    setInjuries(null);
    setInjuriesFailed(false);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    fetchTeamNews(f.fixtureId, f.home, f.away);
  };

  // Background auto-check — lineups are typically published by clubs/
  // broadcasters around an hour before kickoff, but the exact moment is set
  // by API-Football's own upstream source, not by this app, so it can vary.
  // Rather than requiring a manual refresh, this quietly re-checks every 90
  // seconds once a fixture's selected, but only actually calls the endpoint
  // inside a sensible window around kickoff (2 hours before through 15
  // minutes after) — so a fixture picked days in advance doesn't poll
  // uselessly the whole time, and polling stops once the lineup's found or
  // kickoff has clearly passed.
  useEffect(() => {
    if (!selectedFixture?.fixtureId || lineup || !selectedFixture.kickoff) return;
    const kickoff = new Date(selectedFixture.kickoff).getTime();
    const interval = setInterval(() => {
      const now = Date.now();
      const withinWindow = now >= kickoff - 2 * 60 * 60 * 1000 && now <= kickoff + 15 * 60 * 1000;
      if (!withinWindow) return;
      fetchTeamNews(selectedFixture.fixtureId, selectedFixture.home, selectedFixture.away, { silent: true });
    }, 90 * 1000);
    return () => clearInterval(interval);
  }, [selectedFixture, lineup]);

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-teamnews-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };

  const TeamColumn = ({ team, color }) => (
    <div style={{
      flex: 1, minWidth: 0, textAlign: "center",
      background: `linear-gradient(180deg, ${color}18, ${color}05)`,
      border: `1px solid ${color}33`, borderRadius: 12, padding: "12px 8px",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 8 }}>
        {team.logo && <img src={team.logo} alt="" crossOrigin="anonymous" style={{ width: 26, height: 26, objectFit: "contain", flexShrink: 0 }} />}
        <span style={{ fontSize: 16, fontWeight: 900, color, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{team.team}</span>
      </div>
      {team.formation && (
        <div style={{ display: "inline-block", background: color + "22", borderRadius: 20, padding: "2px 10px", fontSize: 12, color, fontWeight: 700, marginBottom: 6 }}>
          {team.formation}
        </div>
      )}
      {team.coach && <div style={{ fontSize: 12, color: "#94a3b8" }}>Manager: <span style={{ color: "#e2e8f0", fontWeight: 600 }}>{team.coach}</span></div>}
    </div>
  );

  const SectionHeader = ({ text }) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "18px 0 10px" }}>
      <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg, transparent, #2a2a3a)" }} />
      <span style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.2, whiteSpace: "nowrap" }}>{text}</span>
      <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg, #2a2a3a, transparent)" }} />
    </div>
  );

  const PlayerList = ({ players, color, align = "left" }) => (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
      {(players || []).map((p, i) => {
        const badge = (
          <span style={{
            background: color + "22", color, fontWeight: 900, fontSize: 11,
            width: 20, height: 20, borderRadius: "50%", display: "flex",
            alignItems: "center", justifyContent: "center",
          }}>{p.number ?? "-"}</span>
        );
        const name = (
          <span style={{ textAlign: align === "right" ? "right" : "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
        );
        return (
          // Grid, not flex — the badge lives in its own fixed 20px track
          // regardless of which side it's on, so its position is locked to
          // that track and never shifts based on how long the name next to
          // it happens to be. Flex-based anchoring (tried previously) can't
          // do this: it treats badge+name as one variable-width block, so
          // the badge still drifts row to row even when the whole block is
          // pinned to an edge.
          <div key={i} style={{
            fontSize: 13.5, color: "#e2e8f0", display: "grid",
            gridTemplateColumns: align === "right" ? "1fr 20px" : "20px 1fr",
            alignItems: "center", gap: 8, width: "100%",
          }}>
            {align === "right" ? <>{name}{badge}</> : <>{badge}{name}</>}
          </div>
        );
      })}
      {(!players || !players.length) && <span style={{ fontSize: 12.5, color: "#444", fontStyle: "italic", textAlign: "center", display: "block" }}>None listed</span>}
    </div>
  );

  const InjuryList = ({ list, color }) => (
    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, textAlign: "center" }}>
      {(list || []).map((p, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#e2e8f0" }}>{p.name}</span>
          <span style={{
            fontSize: 10.5, color: "#f59e0b", background: "#f59e0b1a",
            border: "1px solid #f59e0b33", borderRadius: 20, padding: "1px 8px", fontWeight: 700,
          }}>{p.reason}</span>
        </div>
      ))}
      {(!list || !list.length) && <span style={{ fontSize: 12.5, color: "#444", fontStyle: "italic" }}>None reported</span>}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Confirmed lineup, bench, and injuries/suspensions in one card — only shows once the official lineup is out.</div>
      <FixturePicker onSelect={handleSelect} />

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading team news...</div>}
      {error && (
        <div style={{ color: "#f87171", fontSize: 16 }}>
          {error}
          {selectedFixture?.kickoff && (
            <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4, fontStyle: "italic" }}>
              Checking automatically as kickoff gets closer — no need to keep refreshing.
            </div>
          )}
        </div>
      )}
      {/* Visible during the "not confirmed" state too, not just on
          success — this is precisely when it's needed: if other sites
          already have the lineup but this still says "not confirmed",
          this shows exactly what API-Football is actually returning right
          now, so it's clear whether the data itself isn't published yet
          upstream, or something else is going wrong. */}
      {lastRawResponse && !lineup && (
        <button onClick={() => setShowRawLineup(v => !v)} style={{ background: "none", border: "1px dashed #f87171", borderRadius: 6, color: "#f87171", cursor: "pointer", fontFamily: "inherit", fontSize: 12, padding: "6px 10px", width: "100%" }}>
          🐛 {showRawLineup ? "Hide" : "Show"} What The API Actually Returned
        </button>
      )}
      {showRawLineup && !lineup && (
        <pre style={{ background: "#0a0a12", border: "1px solid #23232f", borderRadius: 8, padding: 10, fontSize: 10, color: "#94a3b8", overflowX: "auto", whiteSpace: "pre-wrap" }}>
          {JSON.stringify(lastRawResponse, null, 2)}
        </pre>
      )}

      {lineup && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 22px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{
                  fontSize: 13, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>📋 Confirmed Team News</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 5, marginBottom: 18 }}>
                {LEAGUE_LOGOS[selectedFixture?.leagueId] && (
                  <img src={LEAGUE_LOGOS[selectedFixture.leagueId]} alt="" crossOrigin="anonymous" style={{ width: 16, height: 16, objectFit: "contain" }} />
                )}
                <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>{selectedFixture?.leagueLabel}</span>
              </div>

              <div style={{ display: "flex", gap: 12, marginBottom: 4 }}>
                <TeamColumn team={lineup.home} color="#4ade80" />
                <TeamColumn team={lineup.away || {}} color="#f59e0b" />
              </div>

              <SectionHeader text="Starting XI" />
              <div style={{ display: "flex", gap: 14, marginBottom: 6 }}>
                <PlayerList players={lineup.home?.players} color="#4ade80" />
                <PlayerList players={lineup.away?.players} color="#f59e0b" align="right" />
              </div>

              <SectionHeader text="🪑 Substitutes" />
              <div style={{ display: "flex", gap: 14, marginBottom: 6 }}>
                <PlayerList players={lineup.home?.substitutes} color="#4ade80" />
                <PlayerList players={lineup.away?.substitutes} color="#f59e0b" align="right" />
              </div>

              <SectionHeader text="🩹 Injuries & Suspensions" />
              {injuriesFailed ? (
                <div style={{ fontSize: 13, color: "#f59e0b", fontStyle: "italic", textAlign: "center" }}>Couldn't load injury data — try refreshing.</div>
              ) : (
                <div style={{ display: "flex", gap: 14 }}>
                  <InjuryList list={injuries?.home} color="#4ade80" />
                  <InjuryList list={injuries?.away} color="#f59e0b" />
                </div>
              )}
            </div>
          </GraphicCard>
          {injuries && !injuriesFailed && (
            <button onClick={() => setShowRawInjuries(v => !v)} style={{ background: "none", border: "1px dashed #444", borderRadius: 6, color: "#818cf8", cursor: "pointer", fontFamily: "inherit", fontSize: 12, padding: "6px 10px", width: "100%" }}>
              🐛 {showRawInjuries ? "Hide" : "Show"} Raw Injuries Data
            </button>
          )}
          {showRawInjuries && (
            <pre style={{ background: "#0a0a12", border: "1px solid #23232f", borderRadius: 8, padding: 10, fontSize: 10, color: "#94a3b8", overflowX: "auto", whiteSpace: "pre-wrap" }}>
              {JSON.stringify(injuries, null, 2)}
            </pre>
          )}
          {lineup?._raw && (
            <button onClick={() => setShowRawLineup(v => !v)} style={{ background: "none", border: "1px dashed #444", borderRadius: 6, color: "#818cf8", cursor: "pointer", fontFamily: "inherit", fontSize: 12, padding: "6px 10px", width: "100%" }}>
              🐛 {showRawLineup ? "Hide" : "Show"} Raw Lineup Data
            </button>
          )}
          {showRawLineup && (
            <pre style={{ background: "#0a0a12", border: "1px solid #23232f", borderRadius: 8, padding: 10, fontSize: 10, color: "#94a3b8", overflowX: "auto", whiteSpace: "pre-wrap" }}>
              {JSON.stringify(lineup._raw, null, 2)}
            </pre>
          )}
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function MatchPitchViewGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [lineup, setLineup] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setLineup(null);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }

    setLoading(true);
    try {
      const params = new URLSearchParams({ fixtureId: f.fixtureId });
      if (f.home) params.set("homeTeam", f.home);
      if (f.away) params.set("awayTeam", f.away);
      const r = await fetch(`/api/match-lineup?${params}`);
      const d = await r.json();
      if (!d.available || !d.home?.players?.length) throw new Error("Lineup not confirmed yet — check back closer to kickoff");
      setLineup(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-lineup-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, "#0a3d1f", transparent);
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };

  // Grid format from API: "row:col" where row=depth, col=horizontal position
  const groupByRow = (players) => {
    const rows = {};
    (players || []).forEach(p => {
      if (!p.grid) return;
      const parts = p.grid.split(":");
      const row = parseInt(parts[0]);
      const col = parseInt(parts[1]);
      if (!rows[row]) rows[row] = [];
      rows[row].push({ ...p, col });
    });
    return Object.entries(rows)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, players]) => players.sort((a, b) => a.col - b.col));
  };

  const PlayerNode = ({ player, color }) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, width: 52 }}>
      <div style={{ position: "relative" }}>
        {player.photo ? (
          <img
            src={player.photo}
            alt=""
            crossOrigin="anonymous"
            style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: `2px solid ${color}`, display: "block" }}
          />
        ) : (
          <div style={{ width: 36, height: 36, borderRadius: "50%", background: color + "22", border: `2px solid ${color}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: 16, fontWeight: 900, color }}>{player.number}</span>
          </div>
        )}
        {player.photo && (
          <div style={{ position: "absolute", bottom: -2, right: -2, background: color, borderRadius: "50%", width: 16, height: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: 10, fontWeight: 900, color: "#0a0a0f" }}>{player.number}</span>
          </div>
        )}
      </div>
      <div style={{ fontSize: 11, fontWeight: 700, color: "#f0f0f0", textAlign: "center", lineHeight: 1.2, maxWidth: 52, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {player.name?.split(" ").slice(-1)[0]}
      </div>
    </div>
  );

  const TeamRows = ({ players, color, reverse = false }) => {
    const rows = groupByRow(players);
    const displayRows = reverse ? [...rows].reverse() : rows;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 0" }}>
        {displayRows.map((row, ri) => (
          <div key={ri} style={{
            display: "flex", justifyContent: "space-around", alignItems: "center",
            opacity: 0,
            animation: `pitchRowReveal 0.4s ease-out ${ri * 0.3}s forwards`,
          }}>
            {row.map((p, pi) => <PlayerNode key={pi} player={p} color={color} />)}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setLineup(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading lineup...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {lineup && (
            <>
              <div
                ref={cardRef}
                style={{
                  position: "relative",
                  width: "100%",
                  maxWidth: 420,
                  margin: "0 auto",
                  borderRadius: 14,
                  overflow: "hidden",
                  fontFamily: "'Inter',sans-serif",
                }}
              >
                <style>{`
                  @keyframes pitchRowReveal {
                    from { opacity: 0; transform: translateY(10px); }
                    to { opacity: 1; transform: translateY(0); }
                  }
                `}</style>
                {/* Pitch background SVG */}
                <svg viewBox="0 0 420 680" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                  {/* Pitch */}
                  <rect width="420" height="680" fill="#0a3d1f" />
                  {/* Pitch outline */}
                  <rect x="20" y="20" width="380" height="640" fill="none" stroke="#1a6b3a" strokeWidth="2" rx="2" />
                  {/* Centre line */}
                  <line x1="20" y1="340" x2="400" y2="340" stroke="#1a6b3a" strokeWidth="2" />
                  {/* Centre circle */}
                  <circle cx="210" cy="340" r="55" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  <circle cx="210" cy="340" r="3" fill="#1a6b3a" />
                  {/* Top penalty area */}
                  <rect x="100" y="20" width="220" height="90" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  <rect x="155" y="20" width="110" height="40" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  <circle cx="210" cy="95" r="4" fill="#1a6b3a" />
                  {/* Top penalty arc */}
                  <path d="M 170 110 A 55 55 0 0 1 250 110" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  {/* Bottom penalty area */}
                  <rect x="100" y="570" width="220" height="90" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  <rect x="155" y="640" width="110" height="40" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  <circle cx="210" cy="585" r="4" fill="#1a6b3a" />
                  {/* Bottom penalty arc */}
                  <path d="M 170 570 A 55 55 0 0 0 250 570" fill="none" stroke="#1a6b3a" strokeWidth="2" />
                  {/* Grass stripes */}
                  {[0,1,2,3,4,5,6].map(i => (
                    <rect key={i} x="20" y={20 + i * 91} width="380" height="45" fill={i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent"} />
                  ))}
                </svg>

                {/* Players overlaid on pitch */}
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", padding: "24px 8px" }}>
                  {/* Brand */}
                  <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />

                  {/* Home team flag — positioned beside keeper, right side of box (top) */}
                  {selectedFixture.homeLogo && (
                    <div style={{ position: "absolute", top: "9%", right: "18%", zIndex: 0, opacity: 0.6 }}>
                      <img src={selectedFixture.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />
                    </div>
                  )}
                  {/* Away team flag — positioned beside keeper, right side of box (bottom) */}
                  {selectedFixture.awayLogo && (
                    <div style={{ position: "absolute", bottom: "9%", right: "18%", zIndex: 0, opacity: 0.6 }}>
                      <img src={selectedFixture.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />
                    </div>
                  )}


                  {/* Home team header */}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4, paddingLeft: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#4ade80" }}>{selectedFixture.home}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>{lineup.home?.formation}</span>
                  </div>

                  {/* Home team players */}
                  <div style={{ flex: 1 }}>
                    <TeamRows players={lineup.home?.players} color="#4ade80" reverse={false} />
                  </div>

                  {/* Centre line label */}
                  <div style={{ textAlign: "center", padding: "4px 0" }}>
                    <span style={{ fontSize: 11, color: "#1a6b3a", fontWeight: 700, letterSpacing: 2 }}>· · · · · · · · · · · · · ·</span>
                  </div>

                  {/* Away team players */}
                  <div style={{ flex: 1 }}>
                    <TeamRows players={lineup.away?.players} color="#f59e0b" reverse={true} />
                  </div>

                  {/* Away team header */}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, paddingLeft: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#f59e0b" }}>{selectedFixture.away}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>{lineup.away?.formation}</span>
                  </div>
                </div>
              </div>

              <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download Pitch View PNG"}
              </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── PLAYER HEAD-TO-HEAD GRAPHIC ─────────────────────────────────────────────
  function PlayerSearchBox({ label, search, setSearch, suggestions, setSuggestions, player, setPlayer, searching, slot, color, onSearch }) {
  return (
    <div style={{ position: "relative" }}>
      <div style={{ fontSize: 13, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{label}</div>
      <input
        placeholder="Search player..."
        value={player ? player.name : search}
        onChange={e => {
          setSearch(e.target.value);
          setPlayer(null);
          onSearch(e.target.value, slot);
        }}
        style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${player ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 16, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      />
      {searching && <div style={{ position: "absolute", right: 10, top: 38, fontSize: 13, color: "#e2e8f0" }}>...</div>}
      {suggestions.length > 0 && !player && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 20, marginTop: 4, maxHeight: 220, overflowY: "auto" }}>
          {suggestions.map(p => (
            <div key={p.id} onClick={() => { setPlayer(p); setSearch(p.name); setSuggestions([]); }} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
              {p.photo && <img src={p.photo} alt="" style={{ width: 24, height: 24, borderRadius: "50%", objectFit: "cover" }} />}
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{p.name}</div>
                <div style={{ fontSize: 13, color: "#e2e8f0" }}>{p.team}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PlayerH2HGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);

  const [search1, setSearch1] = useState("");
  const [suggestions1, setSuggestions1] = useState([]);
  const [team1, setTeam1] = useState(null);
  const [searching1, setSearching1] = useState(false);
  const [squad1, setSquad1] = useState([]);
  const [playerId1, setPlayerId1] = useState("");
  const [player1, setPlayer1] = useState(null);

  const [search2, setSearch2] = useState("");
  const [suggestions2, setSuggestions2] = useState([]);
  const [team2, setTeam2] = useState(null);
  const [searching2, setSearching2] = useState(false);
  const [squad2, setSquad2] = useState([]);
  const [playerId2, setPlayerId2] = useState("");
  const [player2, setPlayer2] = useState(null);

  const [loadingSquad, setLoadingSquad] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [rawData1, setRawData1] = useState(null);
  const [rawData2, setRawData2] = useState(null);
  const [showRawData, setShowRawData] = useState(false);

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === 1 ? setSuggestions1([]) : setSuggestions2([]);
      return;
    }
    slot === 1 ? setSearching1(true) : setSearching2(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === 1 ? setSuggestions1(d.teams || []) : setSuggestions2(d.teams || []);
    } catch {}
    slot === 1 ? setSearching1(false) : setSearching2(false);
  };

  const selectTeam = async (t, slot) => {
    setLoadingSquad(true);
    if (slot === 1) { setTeam1(t); setSuggestions1([]); setSearch1(t.name); setPlayerId1(""); setPlayer1(null); setSquad1([]); }
    else { setTeam2(t); setSuggestions2([]); setSearch2(t.name); setPlayerId2(""); setPlayer2(null); setSquad2([]); }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      if (slot === 1) setSquad1(d.players || []);
      else setSquad2(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayer = async (playerId, slot) => {
    if (slot === 1) setPlayerId1(playerId); else setPlayerId2(playerId);
    const squad = slot === 1 ? squad1 : squad2;
    const basePlayer = squad.find(p => String(p.id) === String(playerId));
    if (!basePlayer) return;
    const teamInfo = slot === 1 ? team1 : team2;

    setLoadingStats(true);
    try {
      const wcFilter = isWorldCup ? "&onlyLeagueId=1" : "";
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}${wcFilter}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, team: teamInfo?.name, teamLogo: teamInfo?.logo }
        : { ...basePlayer, team: teamInfo?.name, teamLogo: teamInfo?.logo };
      if (slot === 1) setPlayer1(enriched); else setPlayer2(enriched);

      // Separately fetch the per-competition breakdown (debug mode), so the
      // "Show Raw Data" section can show exactly what's being summed —
      // useful for players who moved clubs mid-season or played across
      // multiple competitions, where the single combined total can obscure
      // the real picture.
      try {
        const rawR = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}${wcFilter}&debug=true`);
        const rawD = await rawR.json();
        if (slot === 1) setRawData1(rawD.entries || null);
        else setRawData2(rawD.entries || null);
      } catch {
        if (slot === 1) setRawData1(null); else setRawData2(null);
      }
    } catch {
      if (slot === 1) setPlayer1(basePlayer); else setPlayer2(basePlayer);
    }
    setLoadingStats(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-h2h-${player1?.name}-vs-${player2?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const CompareRow = ({ label, val1, val2, higherIsBetter = true }) => {
    const v1 = parseFloat(val1) || 0;
    const v2 = parseFloat(val2) || 0;
    const p1Better = higherIsBetter ? v1 > v2 : v1 < v2;
    const p2Better = higherIsBetter ? v2 > v1 : v2 < v1;
    return (
      <div style={{ display: "flex", alignItems: "center", padding: "6px 0", borderBottom: "1px solid #0f0f1a" }}>
        <span style={{ flex: 1, textAlign: "right", fontSize: 20, fontWeight: p1Better ? 900 : 700, color: "#4ade80", opacity: p1Better ? 1 : 0.65, paddingRight: 12 }}>{val1 ?? "—"}</span>
        <span style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.2, width: 108, textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
        <span style={{ flex: 1, textAlign: "left", fontSize: 20, fontWeight: p2Better ? 900 : 700, color: "#f59e0b", opacity: p2Better ? 1 : 0.65, paddingLeft: 12 }}>{val2 ?? "—"}</span>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Compare any two players, any teams, any leagues worldwide.</div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamThenPlayerPicker label="🆚 Player 1" search={search1} setSearch={setSearch1} suggestions={suggestions1} team={team1} searching={searching1} slot={1} color="#4ade80" squad={squad1} playerId={playerId1} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayer} onClearTeam={() => setTeam1(null)} />
        <TeamThenPlayerPicker label="🆚 Player 2" search={search2} setSearch={setSearch2} suggestions={suggestions2} team={team2} searching={searching2} slot={2} color="#f59e0b" squad={squad2} playerId={playerId2} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayer} onClearTeam={() => setTeam2(null)} />
      </div>

      {(loadingSquad || loadingStats) && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      {player1 && player2 && (() => {
        // Overall "standout" verdict, computed purely for display — none of
        // the underlying stat values are touched, this just tallies which
        // player leads in more of the shown categories (rating breaks ties)
        // so one clear badge can sit on the card without re-deriving numbers
        // the person can already see in the rows below.
        const categories = [
          ["goals", true], ["assists", true], ["shots", true], ["shotsOnTarget", true],
          ["keyPasses", true], ["dribbles", true], ["tackles", true],
          ["interceptions", true], ["duelsWon", true], ["yellowCards", false],
        ];
        let wins1 = 0, wins2 = 0;
        categories.forEach(([key, higherIsBetter]) => {
          const v1 = parseFloat(player1[key]);
          const v2 = parseFloat(player2[key]);
          if (isNaN(v1) || isNaN(v2)) return;
          if (higherIsBetter ? v1 > v2 : v1 < v2) wins1++;
          else if (higherIsBetter ? v2 > v1 : v2 < v1) wins2++;
        });
        if (wins1 === wins2) {
          const r1 = parseFloat(player1.rating), r2 = parseFloat(player2.rating);
          if (!isNaN(r1) && !isNaN(r2) && r1 !== r2) { if (r1 > r2) wins1++; else wins2++; }
        }
        const standout = wins1 > wins2 ? 1 : wins2 > wins1 ? 2 : null;

        const PlayerAvatar = ({ photo, name, color }) => (
          photo
            ? <img src={photo} alt="" crossOrigin="anonymous" style={{ width: 60, height: 60, borderRadius: "50%", objectFit: "cover", border: `2.5px solid ${color}`, margin: "0 auto 8px", display: "block" }} />
            : (
              <div style={{
                width: 60, height: 60, borderRadius: "50%", border: `2.5px solid ${color}`, margin: "0 auto 8px",
                background: "#1a1a28", display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 22, fontWeight: 900, color,
              }}>{(name || "?").trim().charAt(0).toUpperCase()}</div>
            )
        );

        return (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "42px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 12 }}>
                <span style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5 }}>
                  {isWorldCup ? "🌍 World Cup 2026" : `📅 ${season}/${(season + 1).toString().slice(-2)} Season`}
                </span>
              </div>
              {/* Player headers — VS badge sits in its own fixed-width centre
                  column, and both photo slots reserve identical space (real
                  photo or an initial-letter fallback) so the header stays
                  visually balanced even when one player has no photo. */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 64px 1fr", alignItems: "center", marginBottom: 18, marginTop: 8, position: "relative" }}>
                <div style={{ textAlign: "center" }}>
                  <PlayerAvatar photo={player1.photo} name={player1.name} color="#4ade80" />
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#4ade80" }}>{player1.name}</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", marginTop: 2 }}>{player1.team}</div>
                  {standout === 1 && (
                    <div style={{ display: "inline-block", marginTop: 6, background: "linear-gradient(135deg,#fbbf24,#f59e0b)", borderRadius: 20, padding: "2px 10px" }}>
                      <span style={{ fontSize: 10, fontWeight: 900, color: "#0a0f0a", letterSpacing: 0.3 }}>🏆 STANDOUT</span>
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <div style={{
                    width: 46, height: 46, borderRadius: "50%",
                    background: "linear-gradient(135deg, #1a1a28, #0d0d16)",
                    border: "2px solid #3a3a4a", boxShadow: "0 0 14px rgba(129,140,248,0.35)",
                    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                  }}>
                    <span style={{ fontSize: 15, fontWeight: 900, color: "#818cf8", letterSpacing: 0.5 }}>VS</span>
                  </div>
                </div>
                <div style={{ textAlign: "center" }}>
                  <PlayerAvatar photo={player2.photo} name={player2.name} color="#f59e0b" />
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#f59e0b" }}>{player2.name}</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", marginTop: 2 }}>{player2.team}</div>
                  {standout === 2 && (
                    <div style={{ display: "inline-block", marginTop: 6, background: "linear-gradient(135deg,#fbbf24,#f59e0b)", borderRadius: 20, padding: "2px 10px" }}>
                      <span style={{ fontSize: 10, fontWeight: 900, color: "#0a0f0a", letterSpacing: 0.3 }}>🏆 STANDOUT</span>
                    </div>
                  )}
                </div>
              </div>

              <div style={{ height: 1, background: "#1a1a2a", marginBottom: 10 }} />

              {/* HERO: Rating comparison */}
              <div style={{
                background: "linear-gradient(135deg, #4ade8014, #f59e0b0e)",
                border: "1px solid #4ade8033",
                borderRadius: 12, padding: "14px 16px", marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8, textAlign: "center" }}>⭐ Rating</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 32, fontWeight: 900, color: "#4ade80" }}>{player1.rating ? parseFloat(player1.rating).toFixed(2) : "—"}</span>
                  <span style={{ fontSize: 32, fontWeight: 900, color: "#f59e0b" }}>{player2.rating ? parseFloat(player2.rating).toFixed(2) : "—"}</span>
                </div>
              </div>

              {/* Bento sections — order depends on Player 1's position, so a
                  defender's card leads with defensive output rather than
                  attacking stats that aren't their actual job. */}
              {(() => {
                const pos = (player1.position || "").toLowerCase();
                const isDefender = pos.includes("defen");
                const isMidfielder = pos.includes("mid");
                // Attacker and Goalkeeper (no GK-specific stats available)
                // both fall through to the original default order.

                const attackSection = (
                  <BentoBox title="Attack" icon="🎯" color="#4ade80">
                    <CompareRow label="Goals" val1={player1.goals} val2={player2.goals} />
                    <CompareRow label="Assists" val1={player1.assists} val2={player2.assists} />
                    <CompareRow label="Shots" val1={player1.shots} val2={player2.shots} />
                    <CompareRow label="On Target" val1={player1.shotsOnTarget} val2={player2.shotsOnTarget} />
                  </BentoBox>
                );
                const creativitySection = (
                  <BentoBox title="Creativity" icon="🎨" color="#60a5fa">
                    <CompareRow label="Key Passes" val1={player1.keyPasses} val2={player2.keyPasses} />
                    <CompareRow label="Dribbles" val1={player1.dribbles} val2={player2.dribbles} />
                    <CompareRow label="Apps" val1={player1.appearances} val2={player2.appearances} />
                  </BentoBox>
                );
                const defenseSection = (
                  <BentoBox title="Defensive Actions" icon="🛡️" color="#f87171">
                    <CompareRow label="Tackles" val1={player1.tackles} val2={player2.tackles} />
                    <CompareRow label="Interceptions" val1={player1.interceptions} val2={player2.interceptions} />
                    <CompareRow label="Duels Won" val1={player1.duelsWon} val2={player2.duelsWon} />
                  </BentoBox>
                );
                const workrateSection = (
                  <BentoBox title="Workrate & Caution" icon="⚔️" color="#c084fc">
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                      <CompareRow label="Tackles" val1={player1.tackles} val2={player2.tackles} />
                      <CompareRow label="Cards" val1={player1.yellowCards} val2={player2.yellowCards} higherIsBetter={false} />
                    </div>
                  </BentoBox>
                );

                if (isDefender) {
                  // Defensive output leads, full width. Creativity and
                  // Attack pair up in row two to keep the card compact.
                  // Caution stays small and inline rather than its own box.
                  return (
                    <>
                      <div style={{ marginBottom: 10 }}>{defenseSection}</div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                        {creativitySection}
                        <BentoBox title="Attack" icon="🎯" color="#4ade80">
                          <CompareRow label="Goals" val1={player1.goals} val2={player2.goals} />
                          <CompareRow label="Assists" val1={player1.assists} val2={player2.assists} />
                        </BentoBox>
                      </div>
                      <BentoBox title="Caution" icon="🟨" color="#fbbf24">
                        <CompareRow label="Yellow Cards" val1={player1.yellowCards} val2={player2.yellowCards} higherIsBetter={false} />
                        <CompareRow label="Red Cards" val1={player1.redCards} val2={player2.redCards} higherIsBetter={false} />
                      </BentoBox>
                    </>
                  );
                }

                if (isMidfielder) {
                  // Creativity leads for midfielders. Defensive Actions stays
                  // full width below it, not squeezed into a half-width
                  // column — "Interceptions" is too long a label to fit
                  // comfortably at half the card's width.
                  return (
                    <>
                      <div style={{ marginBottom: 10 }}>{creativitySection}</div>
                      <div style={{ marginBottom: 10 }}>{defenseSection}</div>
                      <BentoBox title="Attack" icon="🎯" color="#4ade80">
                        <CompareRow label="Goals" val1={player1.goals} val2={player2.goals} />
                        <CompareRow label="Assists" val1={player1.assists} val2={player2.assists} />
                      </BentoBox>
                    </>
                  );
                }

                // Default (Attacker, Goalkeeper, or unrecognized position) —
                // original order, unchanged.
                return (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                      {attackSection}
                      {creativitySection}
                    </div>
                    {workrateSection}
                  </>
                );
              })()}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
          <button onClick={() => setShowRawData(!showRawData)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "8px", width: "100%", marginTop: 6 }}>
            {showRawData ? "▲ Hide Raw Data" : "▼ Show Raw Data"}
          </button>

          {showRawData && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {[{ player: player1, raw: rawData1, color: "#4ade80" }, { player: player2, raw: rawData2, color: "#f59e0b" }].map(({ player, raw, color }, pi) => {
                if (!raw || !player) return null;
                return (
                  <div key={pi} style={{ border: "1px solid #2a2a3a", borderRadius: 8, padding: 10, overflowX: "auto" }}>
                    <div style={{ fontSize: 12, fontWeight: 900, color, marginBottom: 8 }}>{player.name} — per competition</div>
                    <table style={{ borderCollapse: "collapse", fontSize: 10, width: "100%" }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Competition</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Apps</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Goals</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Assists</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Tackles</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Key P.</th>
                          <th style={{ textAlign: "right", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}>Duels</th>
                        </tr>
                      </thead>
                      <tbody>
                        {raw.map((entry, ei) => (
                          <tr key={ei} style={{ borderTop: "1px solid #1e1830" }}>
                            <td style={{ padding: "4px 8px", color: "#e2e8f0", whiteSpace: "nowrap" }}>{entry.league}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.appearances ?? "—"}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.goals ?? "—"}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.assists ?? "—"}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.tackles ?? "—"}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.keyPasses ?? "—"}</td>
                            <td style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{entry.duelsWon ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          )}
        </>
        );
      })()}
    </div>
  );
}

// ─── MATCH FIXTURE GRAPHIC (results + upcoming projections) ─────────────────
// Presentational core, matches the spec's TypeScript interface exactly:
//   Team { code, logoUrl }, MatchScore { home, away },
//   MatchProjection { homeWinProb, drawProb, awayWinProb, predictedScore? },
//   MatchFixture { id, homeTeam, awayTeam, status, score?, kickoffTime?, projection? },
//   MatchResultsGraphicProps { title?, fixtures, showProjections? }
function MatchResultsGraphicCore({ title = "PREMIER LEAGUE", fixtures = [], showProjections = true }) {
  const pct = (v) => `${Math.round((v || 0) * 100)}%`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ textAlign: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 15, fontWeight: 900, color: "#f0f0f0", letterSpacing: 1 }}>{title}</span>
      </div>
      {fixtures.map((f) => {
        const finished = f.status === "FINISHED";
        return (
          <div key={f.id} style={{
            display: "grid",
            gridTemplateColumns: showProjections ? "1fr 90px 1fr" : "1fr 60px 1fr",
            alignItems: "center", gap: 6,
            background: "#13131f", border: "1px solid #1e1e30", borderRadius: 10,
            padding: "10px 12px",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
              {f.homeTeam.logoUrl && <img src={f.homeTeam.logoUrl} alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, objectFit: "contain", flexShrink: 0 }} />}
              <span style={{ fontSize: 13, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.homeTeam.code}</span>
            </div>

            <div style={{ textAlign: "center" }}>
              {finished ? (
                <span style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0" }}>{f.score?.home ?? 0} - {f.score?.away ?? 0}</span>
              ) : (
                <>
                  <div style={{ fontSize: 10, color: "#94a3b8", fontWeight: 700, marginBottom: 2 }}>{f.kickoffTime || "TBD"}</div>
                  {showProjections && f.projection && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                      {f.projection.predictedScore && (
                        <span style={{ fontSize: 12, fontWeight: 900, color: "#fbbf24" }}>{f.projection.predictedScore}</span>
                      )}
                      <div style={{ display: "flex", gap: 3, justifyContent: "center", fontSize: 8.5, fontWeight: 700 }}>
                        <span style={{ color: "#4ade80" }}>{pct(f.projection.homeWinProb)}</span>
                        <span style={{ color: "#94a3b8" }}>{pct(f.projection.drawProb)}</span>
                        <span style={{ color: "#f59e0b" }}>{pct(f.projection.awayWinProb)}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, justifyContent: "flex-end" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "right" }}>{f.awayTeam.code}</span>
              {f.awayTeam.logoUrl && <img src={f.awayTeam.logoUrl} alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, objectFit: "contain", flexShrink: 0 }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Tool wrapper: picks a league + matchday, fetches real fixtures/scores, and
// lets projections be filled in manually per upcoming fixture (there's no
// batch win/draw/loss endpoint wired yet — predict.js works per single
// fixtureId — so this stays an optional, user-supplied field per the spec
// rather than inventing a data source).
// ─── PREDICTION CONTEST CARD (pick 4 categories per match) ──────────────────
// Promotes the live prediction contest for a specific fixture. No prize
// amounts shown anywhere on this card — categories only, since the actual
// naira figures raised an unresolved X policy question. A pool of category
// options is available; exactly 4 are picked per match via dropdowns, and
// each dropdown excludes whatever's already chosen in the other three.
const PREDICTION_CATEGORY_POOL = [
  { icon: "⚽", name: "Correct Score?" },
  { icon: "🎯", name: "First Goal Scorer?" },
  { icon: "🟨", name: "Total Yellow Cards?" },
  { icon: "🚩", name: "Total Corners?" },
  { icon: "🔥", name: "Over 3 Goals?" },
  { icon: "🚫", name: "No Goals?" },
  { icon: "🧊", name: "Under 2 Goals?" },
  { icon: "⏱️", name: "Team to Win First Half?" },
  { icon: "⏰", name: "Goal in Last 80-90 Mins?" },
];

// ─── AWARD RACE COMPARISON (up to 10 named nominees, season stats) ─────────
// For comparing named award nominees (Goalkeeper of the Year, Ballon d'Or
// shortlists, etc.) side by side on real season numbers — search each
// player via their team, same proven flow as the Battle and Transfer
// Alerts cards, then pull real season stats for each one automatically.
// ─── WEEKLY NOTICE BOARD (mix of live Space matches + offline predictions) ──
// A single schedule graphic for the week — each entry tagged as either a
// live Space prediction match or an offline (X-only) prediction, free text
// per entry so any fixture, time, or note can be added flexibly.
// ─── LEADERBOARD SHARE CARD (downloadable standings graphic) ───────────────
// Reuses the same scoring rules as the in-app Leaderboard tab (exact score
// 5pts, correct outcome only 3pts, correct Over/Under +1pt, curated
// matches only), but renders as a clean, shareable card for posting
// standings publicly, rather than a live in-app management view.
// Shares its scoring logic exactly with Top5ExplainedGraphic below — kept
// as one shared implementation (same table layout, same legend), only the
// row count and default title differ. Two separate near-identical copies
// of this logic is exactly what caused them to silently drift apart and
// disagree earlier (one had a bug fix the other never received) — this
// mirrors Top5ExplainedGraphic deliberately so that can't happen again.
function LeaderboardGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState(boardTitle("Top 10 Leaderboard"));
  const [topCount, setTopCount] = useState(10); // 0 = everyone
  const [rows, setRows] = useState([]);
  const [roundLabel, setRoundLabel] = useState("");
  const [savingRound, setSavingRound] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  // Stores the loaded standings as a finished round so the "Last Two Rounds"
  // comparison (here and on the site) picks it up automatically. Does not
  // touch predictions, scoring or the leaderboard itself.
  const saveRound = async () => {
    const label = roundLabel.trim();
    if (!label) { setSaveMsg("Type a round name first."); return; }
    setSavingRound(true); setSaveMsg("");
    try {
      const { data: existing, error: exErr } = await supabase.from("leaderboard_round_results").select("round_label, round_order");
      if (exErr) throw exErr;
      if ((existing || []).some(r => (r.round_label || "").toLowerCase() === label.toLowerCase())) {
        setSaveMsg("A round with that name is already saved."); setSavingRound(false); return;
      }
      const nextOrder = Math.max(0, ...(existing || []).map(r => r.round_order || 0)) + 1;
      const payload = rows.map(r => ({
        round_label: label, round_order: nextOrder, player_name: r.name,
        points: r.points, exact: r.exact, outcome_only: r.outcomeOnly, ou_hits: r.overUnderHits, preds: r.total,
      }));
      const { error } = await supabase.from("leaderboard_round_results").insert(payload);
      if (error) throw error;
      setSaveMsg(`Saved "${label}" with ${payload.length} players.`);
    } catch (e) {
      setSaveMsg("Could not save: " + ((e && e.message) || "unknown error") + ". Has the leaderboard_round_results table been created?");
    }
    setSavingRound(false);
  };

  const loadStandings = async () => {
    setLoading(true);
    try {
      // Fixed round-start date — no longer auto-advances to the 1st of
      // the current month, that silently excluded every September
      // prediction for this still-ongoing round the moment it became
      // October. Only moves when deliberately changed for a new round.
      const LEADERBOARD_START_DATE = new Date(boardStartIso());
      const cutoff = LEADERBOARD_START_DATE.toISOString();

      // Supabase caps a request at 1000 rows, which silently dropped the newest predictions. Load every page.
      let preds = [];
      for (let from = 0; ; from += 1000) {
        const { data: page } = await supabase
          .from("predictions")
          .select("id, user_id, home_team, away_team, user_prediction, user_outcome, user_over_under, actual_score")
          .gte("created_at", cutoff)
          .not("actual_score", "is", null)
          .order("id", { ascending: true })
          .range(from, from + 999);
        preds = preds.concat(page || []);
        if (!page || page.length < 1000) break;
      }
      if (!preds || preds.length === 0) { setRows([]); setLoading(false); return; }

      const { data: fixturesData } = await supabase.from(boardFxTable()).select("home_team, away_team");
      const eligibleKeys = new Set((fixturesData || []).map(f => `${f.home_team.trim().toLowerCase()}|${f.away_team.trim().toLowerCase()}`));
      const eligiblePreds = preds.filter(p => eligibleKeys.has(`${(p.home_team || "").trim().toLowerCase()}|${(p.away_team || "").trim().toLowerCase()}`));
      if (eligiblePreds.length === 0) { setRows([]); setLoading(false); return; }

      const byUser = {};
      eligiblePreds.forEach(p => {
        if (!byUser[p.user_id]) byUser[p.user_id] = { total: 0, points: 0, exact: 0, outcomeOnly: 0, overUnderHits: 0 };
        byUser[p.user_id].total += 1;
        const [ah, aa] = (p.actual_score || "").split("-").map(n => parseInt(n));
        const hasActual = !Number.isNaN(ah) && !Number.isNaN(aa);
        const actualOutcome = hasActual ? (ah > aa ? "Home Win" : aa > ah ? "Away Win" : "Draw") : null;
        const actualOverUnder = hasActual ? ((ah + aa) > 2.5 ? "Over 2.5" : "Under 2.5") : null;
        let points = 0;
        if (p.user_prediction === p.actual_score) { points += 5; byUser[p.user_id].exact += 1; }
        else if (p.user_outcome && actualOutcome && p.user_outcome === actualOutcome) { points += 3; byUser[p.user_id].outcomeOnly += 1; }
        if (p.user_over_under && actualOverUnder && p.user_over_under === actualOverUnder) { points += 1; byUser[p.user_id].overUnderHits += 1; }
        byUser[p.user_id].points += points;
      });

      const userIds = Object.keys(byUser);
      const bonusById = await fetchBonusById(supabase);
      const { data: profilesData } = await supabase.from("profiles").select("id, username, role").in("id", userIds);
      const nameById = {}, roleById = {};
      (profilesData || []).forEach(p => { nameById[p.id] = p.username; roleById[p.id] = p.role; });

      const finalRows = userIds
        .map(id => ({ name: nameById[id], role: roleById[id], ...byUser[id], headStart: boardHeadStart(id), bonus: bonusById[id] || 0, points: byUser[id].points + (boardHeadStart(id)) + (bonusById[id] || 0) }))
        .filter(r => r.name && r.role !== "admin")
        .sort((a, b) => b.points - a.points)
        .slice(0, topCount || undefined);
      setRows(finalRows);
    } catch {}
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-leaderboard.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Top 10 standings with each person's scoring breakdown, plus a plain legend underneath explaining E, O, OU and Pts for anyone new.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <label style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Players to show
        <select value={topCount} onChange={e => { const n = parseInt(e.target.value); setTopCount(n); setTitle(boardTitle(n ? `Top ${n} Leaderboard` : "Full Leaderboard")); }} style={{ marginLeft: 8, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "6px 8px" }}>
          <option value={5}>Top 5</option><option value={10}>Top 10</option><option value={20}>Top 20</option><option value={0}>Everyone</option>
        </select>
      </label>

      <button onClick={loadStandings} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading standings..." : (topCount ? `Load Top ${topCount}` : "Load full board")}
      </button>

      {rows.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "40px 22px 28px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{
                  fontSize: 26, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.2,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>🏅 {title}</span>
              </div>
              <div style={{ textAlign: "center", fontSize: 12, color: "#e2e8f0", fontWeight: 700, marginBottom: 22 }}>
                Exact: 5pts · Outcome only: 3pts · O/U: +1pt · {bonusWord()}: from X
              </div>

              <div style={{ border: "1px solid #23232f", borderRadius: 12, overflow: "hidden" }}>
                <div style={{
                  display: "grid", gridTemplateColumns: `28px minmax(0,1fr) 30px 30px 30px 30px ${bonusColW()} 46px`,
                  background: "#1a1a28", padding: "10px 12px", gap: 4,
                }}>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase" }}>Pos</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase" }}>Player</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase", textAlign: "center" }}>P</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#4ade80", textTransform: "uppercase", textAlign: "center" }}>E</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#818cf8", textTransform: "uppercase", textAlign: "center" }}>O</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#fbbf24", textTransform: "uppercase", textAlign: "center" }}>OU</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#F5C518", textTransform: "uppercase", textAlign: "center" }}>{bonusLabel()}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#e2e8f0", textTransform: "uppercase", textAlign: "center" }}>Pts</span>
                </div>
                {rows.map((r, i) => {
                  const top5 = tieRank(rows, i) <= boardWinners();
                  const cut = i > 0 && !top5 && tieRank(rows, i - 1) <= boardWinners();
                  return (
                  <React.Fragment key={i}>
                  {cut && (
                    <div style={{ position: "relative", height: 18, background: "#0a0a12" }}>
                      <div style={{ position: "absolute", left: 0, right: 0, top: 9, borderTop: "2px dashed #F5C518" }} />
                      <span style={{ position: "absolute", left: "50%", top: 0, transform: "translateX(-50%)", background: "#0a0a12", padding: "0 10px", fontSize: 10, lineHeight: "18px", fontWeight: 900, letterSpacing: 1, textTransform: "uppercase", color: "#F5C518", whiteSpace: "nowrap" }}>{boardWinBadge()}</span>
                    </div>
                  )}
                  <div style={{
                    display: "grid", gridTemplateColumns: `28px minmax(0,1fr) 30px 30px 30px 30px ${bonusColW()} 46px`,
                    alignItems: "center", gap: 4, padding: "12px 12px",
                    background: top5 ? "linear-gradient(rgba(245,197,24,0.06),rgba(245,197,24,0.06)), " + (i % 2 === 0 ? "#13131f" : "#0f0f18") : (i % 2 === 0 ? "#13131f" : "#0f0f18"),
                    borderTop: cut ? "none" : "1px solid #1e1e2a",
                    boxShadow: top5 ? "inset 3px 0 0 #F5C518" : "none",
                  }}>
                    <span style={{ fontSize: 15, fontWeight: 900, color: rankColour(tieRank(rows, i)) }}>{tieRank(rows, i)}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "#94a3b8", textAlign: "center" }}>{r.total}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#4ade80", textAlign: "center" }}>{r.exact}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#818cf8", textAlign: "center" }}>{r.outcomeOnly}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#fbbf24", textAlign: "center" }}>{r.overUnderHits}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: r.bonus > 0 ? "#F5C518" : "#475569", textAlign: "center" }}>{r.bonus > 0 ? `+${r.bonus}` : "-"}</span>
                    <span style={top5
                      ? { fontSize: 18, fontWeight: 900, color: "#0A0F14", textAlign: "center", background: "#F5C518", borderRadius: 8, padding: "3px 0", boxShadow: "0 0 10px rgba(245,197,24,0.45)" }
                      : { fontSize: 18, fontWeight: 900, color: "#ffffff", textAlign: "center", background: "#5B4BDB", borderRadius: 8, padding: "3px 0" }}>{r.points}</span>
                  </div>
                  </React.Fragment>
                  );
                })}
              </div>

              <div style={{ marginTop: 24, background: "#13131f", border: "1px solid #23232f", borderRadius: 12, padding: "14px 16px" }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 10, textAlign: "center" }}>What the letters mean</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#4ade80", border: "1px solid #4ade80", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>E</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Exact scoreline correct — 5 points each</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#818cf8", border: "1px solid #818cf8", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>O</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Outcome only correct, score wrong — 3 points each</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#fbbf24", border: "1px solid #fbbf24", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>OU</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Over/Under goals correct — +1 point each, always additive</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#F5C518", background: "#F5C51820", border: "1px solid #F5C51844", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>{bonusLabel()}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>{BONUS_COLUMN === "Bonus" ? "Bonus match points from X (5 for the right result), already counted in Pts" : BONUS_COLUMN === "Prem+Bonus" ? "Premium points from X (exact 10, outcome 5, O/U 3) and Bonus match points (5), already counted in Pts" : "Premium match points from X (exact 10, outcome 5, O/U 3), already counted in Pts"}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0A0F14", background: "#F5C518", border: "1px solid #F5C518", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>{boardWinners() === 1 ? "Winner" : `Top ${boardWinners()}`}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Gold bar, gold points and dashed line mark {boardWinners() === 1 ? "the leader who wins" : `the top ${boardWinners()} who win`}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#fbbf24", border: "1px solid #fbbf24", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>Pts</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Total points{rows.some(r => r.headStart > 0) ? ", including any head start from the last league round" : ""} — the number that decides the ranking</span>
                  </div>
                </div>
              </div>

              <div style={{ textAlign: "center", marginTop: 20 }}>
                <span style={{ fontSize: 11.5, color: "#e2e8f0", fontWeight: 700 }}>Predict smartly. Look closely at the stats.</span>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
          <div style={{ background: "#0d0d18", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12, marginTop: 6 }}>
            <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 800, marginBottom: 6 }}>Round finished? Save these standings</div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 8 }}>Do this before changing the cutoff date for the next round. It feeds the Last Two Rounds comparison.</div>
            <input value={roundLabel} onChange={e => setRoundLabel(e.target.value)} placeholder="Round name, e.g. October league round" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "8px 10px", outline: "none", fontFamily: "inherit", marginBottom: 8 }} />
            <button onClick={saveRound} disabled={savingRound} style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px", width: "100%" }}>
              {savingRound ? "Saving..." : "💾 Save this round"}
            </button>
            {saveMsg && <div style={{ fontSize: 12, color: saveMsg.startsWith("Saved") ? "#4ade80" : "#f87171", marginTop: 8 }}>{saveMsg}</div>}
          </div>
        </>
      )}
    </div>
  );
}

// ─── TOP 5 EXPLAINED (downloadable, with a legend for newcomers) ───────────
// Same live scoring as the main Leaderboard Share Card, but limited to the
// top 5 and with each person's exact/outcome/O-U breakdown shown alongside
// their points, plus a plain-language legend underneath so someone new to
// the leaderboard can understand what E, O, OU and Pts actually mean
// without having to ask.
function Top5ExplainedGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState(boardTitle("Top 5 Leaderboard"));
  const [rows, setRows] = useState([]);

  const loadStandings = async () => {
    setLoading(true);
    try {
      // Fixed round-start date — no longer auto-advances to the 1st of
      // the current month, that silently excluded every September
      // prediction for this still-ongoing round the moment it became
      // October. Only moves when deliberately changed for a new round.
      const LEADERBOARD_START_DATE = new Date(boardStartIso());
      const cutoff = LEADERBOARD_START_DATE.toISOString();

      // Supabase caps a request at 1000 rows, which silently dropped the newest predictions. Load every page.
      let preds = [];
      for (let from = 0; ; from += 1000) {
        const { data: page } = await supabase
          .from("predictions")
          .select("id, user_id, home_team, away_team, user_prediction, user_outcome, user_over_under, actual_score")
          .gte("created_at", cutoff)
          .not("actual_score", "is", null)
          .order("id", { ascending: true })
          .range(from, from + 999);
        preds = preds.concat(page || []);
        if (!page || page.length < 1000) break;
      }
      if (!preds || preds.length === 0) { setRows([]); setLoading(false); return; }

      const { data: fixturesData } = await supabase.from(boardFxTable()).select("home_team, away_team");
      const eligibleKeys = new Set((fixturesData || []).map(f => `${f.home_team.trim().toLowerCase()}|${f.away_team.trim().toLowerCase()}`));
      const eligiblePreds = preds.filter(p => eligibleKeys.has(`${(p.home_team || "").trim().toLowerCase()}|${(p.away_team || "").trim().toLowerCase()}`));
      if (eligiblePreds.length === 0) { setRows([]); setLoading(false); return; }

      const byUser = {};
      eligiblePreds.forEach(p => {
        if (!byUser[p.user_id]) byUser[p.user_id] = { total: 0, points: 0, exact: 0, outcomeOnly: 0, overUnderHits: 0 };
        byUser[p.user_id].total += 1;
        const [ah, aa] = (p.actual_score || "").split("-").map(n => parseInt(n));
        const hasActual = !Number.isNaN(ah) && !Number.isNaN(aa);
        const actualOutcome = hasActual ? (ah > aa ? "Home Win" : aa > ah ? "Away Win" : "Draw") : null;
        const actualOverUnder = hasActual ? ((ah + aa) > 2.5 ? "Over 2.5" : "Under 2.5") : null;
        let points = 0;
        if (p.user_prediction === p.actual_score) { points += 5; byUser[p.user_id].exact += 1; }
        else if (p.user_outcome && actualOutcome && p.user_outcome === actualOutcome) { points += 3; byUser[p.user_id].outcomeOnly += 1; }
        if (p.user_over_under && actualOverUnder && p.user_over_under === actualOverUnder) { points += 1; byUser[p.user_id].overUnderHits += 1; }
        byUser[p.user_id].points += points;
      });

      const userIds = Object.keys(byUser);
      const bonusById = await fetchBonusById(supabase);
      const { data: profilesData } = await supabase.from("profiles").select("id, username, role").in("id", userIds);
      const nameById = {}, roleById = {};
      (profilesData || []).forEach(p => { nameById[p.id] = p.username; roleById[p.id] = p.role; });

      const finalRows = userIds
        .map(id => ({ name: nameById[id], role: roleById[id], ...byUser[id], headStart: boardHeadStart(id), bonus: bonusById[id] || 0, points: byUser[id].points + (boardHeadStart(id)) + (bonusById[id] || 0) }))
        .filter(r => r.name && r.role !== "admin")
        .sort((a, b) => b.points - a.points)
        .slice(0, 5);
      setRows(finalRows);
    } catch {}
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-top5-explained.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Top 5 standings with each person's scoring breakdown, plus a plain legend underneath explaining E, O, OU and Pts for anyone new.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <button onClick={loadStandings} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading standings..." : "Load Top 5"}
      </button>

      {rows.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "40px 22px 28px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{
                  fontSize: 26, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.2,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>🏅 {title}</span>
              </div>
              <div style={{ textAlign: "center", fontSize: 12, color: "#e2e8f0", fontWeight: 700, marginBottom: 22 }}>
                Exact: 5pts · Outcome only: 3pts · O/U: +1pt · {bonusWord()}: from X
              </div>

              <div style={{ border: "1px solid #23232f", borderRadius: 12, overflow: "hidden" }}>
                <div style={{
                  display: "grid", gridTemplateColumns: `28px minmax(0,1fr) 30px 30px 30px 30px ${bonusColW()} 46px`,
                  background: "#1a1a28", padding: "10px 12px", gap: 4,
                }}>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase" }}>Pos</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase" }}>Player</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#94a3b8", textTransform: "uppercase", textAlign: "center" }}>P</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#4ade80", textTransform: "uppercase", textAlign: "center" }}>E</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#818cf8", textTransform: "uppercase", textAlign: "center" }}>O</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#fbbf24", textTransform: "uppercase", textAlign: "center" }}>OU</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#F5C518", textTransform: "uppercase", textAlign: "center" }}>{bonusLabel()}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 900, color: "#e2e8f0", textTransform: "uppercase", textAlign: "center" }}>Pts</span>
                </div>
                {rows.map((r, i) => {
                  const top5 = tieRank(rows, i) <= boardWinners();
                  const cut = i > 0 && !top5 && tieRank(rows, i - 1) <= boardWinners();
                  return (
                  <React.Fragment key={i}>
                  {cut && (
                    <div style={{ position: "relative", height: 18, background: "#0a0a12" }}>
                      <div style={{ position: "absolute", left: 0, right: 0, top: 9, borderTop: "2px dashed #F5C518" }} />
                      <span style={{ position: "absolute", left: "50%", top: 0, transform: "translateX(-50%)", background: "#0a0a12", padding: "0 10px", fontSize: 10, lineHeight: "18px", fontWeight: 900, letterSpacing: 1, textTransform: "uppercase", color: "#F5C518", whiteSpace: "nowrap" }}>{boardWinBadge()}</span>
                    </div>
                  )}
                  <div style={{
                    display: "grid", gridTemplateColumns: `28px minmax(0,1fr) 30px 30px 30px 30px ${bonusColW()} 46px`,
                    alignItems: "center", gap: 4, padding: "12px 12px",
                    background: top5 ? "linear-gradient(rgba(245,197,24,0.06),rgba(245,197,24,0.06)), " + (i % 2 === 0 ? "#13131f" : "#0f0f18") : (i % 2 === 0 ? "#13131f" : "#0f0f18"),
                    borderTop: cut ? "none" : "1px solid #1e1e2a",
                    boxShadow: top5 ? "inset 3px 0 0 #F5C518" : "none",
                  }}>
                    <span style={{ fontSize: 15, fontWeight: 900, color: rankColour(tieRank(rows, i)) }}>{tieRank(rows, i)}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "#94a3b8", textAlign: "center" }}>{r.total}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#4ade80", textAlign: "center" }}>{r.exact}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#818cf8", textAlign: "center" }}>{r.outcomeOnly}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#fbbf24", textAlign: "center" }}>{r.overUnderHits}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: r.bonus > 0 ? "#F5C518" : "#475569", textAlign: "center" }}>{r.bonus > 0 ? `+${r.bonus}` : "-"}</span>
                    <span style={top5
                      ? { fontSize: 18, fontWeight: 900, color: "#0A0F14", textAlign: "center", background: "#F5C518", borderRadius: 8, padding: "3px 0", boxShadow: "0 0 10px rgba(245,197,24,0.45)" }
                      : { fontSize: 18, fontWeight: 900, color: "#ffffff", textAlign: "center", background: "#5B4BDB", borderRadius: 8, padding: "3px 0" }}>{r.points}</span>
                  </div>
                  </React.Fragment>
                  );
                })}
              </div>

              <div style={{ marginTop: 24, background: "#13131f", border: "1px solid #23232f", borderRadius: 12, padding: "14px 16px" }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 10, textAlign: "center" }}>What the letters mean</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#4ade80", border: "1px solid #4ade80", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>E</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Exact scoreline correct — 5 points each</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#818cf8", border: "1px solid #818cf8", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>O</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Outcome only correct, score wrong — 3 points each</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#fbbf24", border: "1px solid #fbbf24", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>OU</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Over/Under goals correct — +1 point each, always additive</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#F5C518", background: "#F5C51820", border: "1px solid #F5C51844", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>{bonusLabel()}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>{BONUS_COLUMN === "Bonus" ? "Bonus match points from X (5 for the right result), already counted in Pts" : BONUS_COLUMN === "Prem+Bonus" ? "Premium points from X (exact 10, outcome 5, O/U 3) and Bonus match points (5), already counted in Pts" : "Premium match points from X (exact 10, outcome 5, O/U 3), already counted in Pts"}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0A0F14", background: "#F5C518", border: "1px solid #F5C518", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>{boardWinners() === 1 ? "Winner" : `Top ${boardWinners()}`}</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Gold bar, gold points and dashed line mark {boardWinners() === 1 ? "the leader who wins" : `the top ${boardWinners()} who win`}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: "#0b0f1a", background: "#fbbf24", border: "1px solid #fbbf24", borderRadius: 6, padding: "3px 8px", flexShrink: 0 }}>Pts</span>
                    <span style={{ fontSize: 12, color: "#e2e8f0" }}>Total points{rows.some(r => r.headStart > 0) ? ", including any head start from the last league round" : ""} — the number that decides the ranking</span>
                  </div>
                </div>
              </div>

              <div style={{ textAlign: "center", marginTop: 20 }}>
                <span style={{ fontSize: 11.5, color: "#e2e8f0", fontWeight: 700 }}>Predict smartly. Look closely at the stats.</span>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── CURATED MATCHES CARDS (downloadable, up to 4 cards, date/time + league) ─
// Reads the curated list straight from the leaderboard_fixtures table (no
// fixture-API calls) and splits it evenly across up to four tall cards, so
// 60 matches stay readable at a large font instead of being crammed onto one
// image. Needs the kickoff and league_label columns — matches added before
// those existed show under "Date to be confirmed".
// ── Curated Matches card — STANDARD TEMPLATE ───────────────────────────────
// Native 1080x1350 (4:5). Only the date, part number and match list change between cards.
// Layout budget (px): header 290 + footer 140 + rows area 904 (9 matches on one date, each extra date bar costs 72).
const CM_LABEL_FIX = {
  "GIL Vicente": "Gil Vicente", "Gil vicente": "Gil Vicente",
  "Segunda Division": "Segunda División", "SEGUNDA DIVISION": "Segunda División",
};
const cmFix = (t) => CM_LABEL_FIX[(t || "").trim()] || (t || "").trim();
const cmInitials = (name) => (name || "?").replace(/[^A-Za-zÀ-ÿ0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
const CM_CREST_CACHE = {};

function CMCrest({ name, url, size = 44 }) {
  const [bad, setBad] = useState(false);
  if (url && !bad) {
    return <img src={url} alt="" crossOrigin="anonymous" onError={() => setBad(true)} style={{ width: size, height: size, objectFit: "contain", flexShrink: 0 }} />;
  }
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: "#1B2633", border: "1px solid #2A3848", color: "#9FB0C3", fontSize: size * 0.4, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      {cmInitials(name)}
    </div>
  );
}

const CMIconCalendar = ({ size = 26, color = "#F5C518" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
);
const CMIconTrophy = ({ size = 20, color = "#8B8CF8" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0V4z" /><path d="M8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4" /></svg>
);

function CuratedMatchCard({ cardRef, groups, partNo, partTotal, startNo, count, title, tzLabel, eyebrow, crests, timeOf, winNote, bonus }) {
  let matchNo = startNo;
  const BONUS_H = 104;
  return (
    <div ref={cardRef} style={{
      width: 1080, height: 1350, boxSizing: "border-box", position: "relative", overflow: "hidden",
      fontFamily: "'Inter','Montserrat',sans-serif", color: "#fff",
      background: "radial-gradient(ellipse 760px 420px at 50% 0%, rgba(46,230,107,0.20), rgba(46,230,107,0) 70%), #0A0F14",
    }}>
      {/* faint pitch lines */}
      <div style={{ position: "absolute", inset: 0, opacity: 0.05, backgroundImage: "repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 90px), repeating-linear-gradient(90deg, #fff 0 1px, transparent 1px 90px)" }} />
      <div style={{ position: "absolute", left: 540 - 260, top: 675 - 260, width: 520, height: 520, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.045)" }} />
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 6, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />

      <div style={{ position: "relative", padding: "34px 56px 0", height: 1350, boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
        {/* HEADER (290) */}
        <div style={{ height: 256, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, height: 96 }}>
            <img src="/deep433.jpg" alt="Deep433" crossOrigin="anonymous" style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover" }} />
            <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: 1 }}>DEEP<span style={{ color: "#2EE66B" }}>433</span></div>
          </div>
          <div style={{ textAlign: "center", marginTop: 8 }}>
            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 2, color: "#8A99AA", textTransform: "uppercase" }}>{eyebrow}</div>
            <div style={{ fontSize: 76, lineHeight: "84px", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1, background: "linear-gradient(90deg,#2EE66B,#22D3EE)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>{title}</div>
            <div style={{ display: "inline-block", marginTop: 6, padding: "7px 26px", borderRadius: 999, background: "#111820", border: "1px solid #1F2A36", fontSize: 22, fontWeight: 700, color: "#C9D4E0" }}>
              {partTotal > 1 ? `Part ${partNo} of ${partTotal} · Matches ${startNo}–${startNo + count - 1}` : `${count} match${count === 1 ? "" : "es"}`} · Count toward the leaderboard
            </div>
          </div>
        </div>

        {/* ROWS (904) */}
        <div style={{ height: 904 + 34 - (bonus ? BONUS_H : 0), flexShrink: 0, overflow: "hidden", paddingTop: 34 }}>
          {groups.map((g, gi) => (
            <div key={gi}>
              <div style={{ height: 56, marginBottom: 16, borderRadius: 999, border: "1.5px solid rgba(245,197,24,0.55)", background: "rgba(245,197,24,0.07)", display: "flex", alignItems: "center", justifyContent: "center", gap: 14, boxSizing: "border-box" }}>
                <CMIconCalendar />
                <span style={{ fontSize: 28, fontWeight: 800, color: "#F5C518", textTransform: "uppercase", letterSpacing: 1.5 }}>{g.label}</span>
              </div>
              {g.items.map((r, ri) => {
                const t = r.kickoff ? timeOf(r.kickoff) : "--:--";
                const prev = ri > 0 ? g.items[ri - 1] : null;
                const next = ri < g.items.length - 1 ? g.items[ri + 1] : null;
                const sameAsPrev = prev && prev.kickoff && r.kickoff && timeOf(prev.kickoff) === t;
                const sameAsNext = next && next.kickoff && r.kickoff && timeOf(next.kickoff) === t;
                const home = cmFix(r.home_team), away = cmFix(r.away_team);
                const league = cmFix(r.league_label) || "Fixture";
                matchNo++;
                return (
                  <div key={ri} style={{ height: 74, marginBottom: 12, borderRadius: 16, background: "#111820", border: "1px solid #1F2A36", display: "flex", alignItems: "center", padding: "0 18px 0 14px", gap: 18, boxSizing: "border-box", position: "relative" }}>
                    <div style={{ width: 104, flexShrink: 0, display: "flex", justifyContent: "center", position: "relative", height: "100%", alignItems: "center" }}>
                      {sameAsPrev ? (
                        <div style={{ width: 3, height: "100%", background: "rgba(46,230,107,0.45)", position: "absolute", left: "50%", top: 0, bottom: sameAsNext ? -12 : "50%", transform: "translateX(-50%)" }} />
                      ) : (
                        <div style={{ padding: "8px 0", width: 104, textAlign: "center", borderRadius: 12, background: "#10291F", border: "1px solid #1D4A33", color: "#2EE66B", fontSize: 32, fontWeight: 800, position: "relative", zIndex: 1 }}>{t}</div>
                      )}
                      {sameAsPrev && <div style={{ width: 14, height: 14, borderRadius: "50%", background: "#2EE66B", position: "relative", zIndex: 1 }} />}
                      {!sameAsPrev && sameAsNext && <div style={{ width: 3, background: "rgba(46,230,107,0.45)", position: "absolute", left: "50%", top: "50%", bottom: -12, transform: "translateX(-50%)", zIndex: 0 }} />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, height: 40 }}>
                        <CMCrest name={home} url={crests[home]} size={36} />
                        <span style={{ fontSize: 30, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, flexShrink: 1 }}>{home}</span>
                        <span style={{ fontSize: 20, fontWeight: 700, color: "#6B7A8C", flexShrink: 0 }}>vs</span>
                        <CMCrest name={away} url={crests[away]} size={36} />
                        <span style={{ fontSize: 30, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, flexShrink: 1 }}>{away}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, height: 22, marginTop: 2 }}>
                        <CMIconTrophy size={18} />
                        <span style={{ fontSize: 18, fontWeight: 800, color: "#8B8CF8", textTransform: "uppercase", letterSpacing: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{league}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {bonus && (
          <div style={{ height: BONUS_H - 14, marginTop: 14, borderRadius: 16, border: "2px solid #F0ABFC", background: "linear-gradient(135deg, #A855F7 0%, #D946EF 38%, #F0ABFC 52%, #C026D3 70%, #A855F7 100%)", boxShadow: "0 0 26px rgba(217,70,239,0.55)", position: "relative", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", gap: 18, padding: "0 22px", boxSizing: "border-box", width: "100%", marginLeft: "auto", marginRight: "auto" }}>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: "-10%", width: "55%", background: "linear-gradient(110deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.38) 45%, rgba(255,255,255,0) 75%)", transform: "skewX(-18deg)" }} />
            <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: "46%", background: "linear-gradient(180deg, rgba(255,255,255,0.28), rgba(255,255,255,0))" }} />
            <div style={{ flex: 1, minWidth: 0, position: "relative", textAlign: "center" }}>
              <div style={{ fontSize: 30, fontWeight: 900, color: "#1E0A33", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Bonus match: {bonus.home} <span style={{ color: "#4A1D6B", fontSize: 20 }}>vs</span> {bonus.away}</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: "#3B0764", marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{[bonus.when, "Comment home win, draw or away win · 5 points", bonus.closes ? `Comments close ${bonus.closes}` : ""].filter(Boolean).join(" · ")}</div>
            </div>
          </div>
        )}

        {/* FOOTER (140) */}
        <div style={{ position: "absolute", left: 56, right: 56, bottom: 0, height: 140, borderTop: "1px solid #1F2A36", textAlign: "center", paddingTop: 16, boxSizing: "border-box" }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#fff" }}>Only these matches count toward the leaderboard.</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: "#8A99AA", marginTop: 4 }}>All times shown in {tzLabel}</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 10 }}>
            <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 30, height: 30, borderRadius: "50%", objectFit: "cover" }} />
            {winNote && <span style={{ fontSize: 20, fontWeight: 800, color: "#C9D4E0" }}>{winNote}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

function CuratedMatchesGraphic({ supabase }) {
  const cardRefs = useRef([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState([]);
  const [title, setTitle] = useState("Curated Matches");
  const [tz, setTz] = useState("Europe/London");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [bonusOn, setBonusOn] = useState(false);
  const [bonusPick, setBonusPick] = useState(false);
  const [bonusHome, setBonusHome] = useState("");
  const [bonusAway, setBonusAway] = useState("");
  const [bonusWhen, setBonusWhen] = useState("");
  const [bonusCloses, setBonusCloses] = useState("");
  const [source, setSource] = useState("euro"); // "weekly" | "euro" | "monday" | "daily" | "both"

  const MAX_CARDS = 8;
  const [crests, setCrests] = useState({});

  const loadMatches = async () => {
    setLoading(true); setError(""); setLoaded(false);
    try {
      const tables = source === "both" ? ["leaderboard_fixtures", "euro_fixtures", "monday_fixtures", "daily_fixtures"] : source === "euro" ? ["euro_fixtures"] : source === "monday" ? ["monday_fixtures"] : source === "daily" ? ["daily_fixtures"] : ["leaderboard_fixtures"];
      let data = [], err = null;
      for (const t of tables) {
        const r = await supabase.from(t).select("home_team, away_team, kickoff, league_label");
        if (r.error) { err = r.error; if (!/kickoff|league_label|column/i.test(r.error.message || "")) break; }
        else data = data.concat(r.data || []);
      }
      if (err && /kickoff|league_label|column/i.test(err.message || "")) {
        // Columns not created yet — still show the matches, but say why
        // there are no dates instead of failing with a blank card.
        const retry = await supabase.from("leaderboard_fixtures").select("home_team, away_team");
        data = retry.data; err = retry.error;
        if (!err) setError("The kickoff and league_label columns don't exist in Supabase yet, so no dates or leagues can show. Run the SQL, then re-add the matches.");
      }
      if (err) { setError(err.message || "Couldn't load the curated matches."); setRows([]); }
      else setRows(data || []);
      setLoaded(true);
    } catch (e) {
      setError(e.message || "Couldn't load the curated matches.");
    }
    setLoading(false);
  };

  const dayKeyOf = (k) => new Date(k).toLocaleDateString("en-CA", { timeZone: tz });
  const dayLabelOf = (k) => new Date(k).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: tz });
  const timeOf = (k) => new Date(k).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });

  // Filter by date range (in the chosen time zone), soonest first, undated last.
  const filtered = rows
    .filter(r => {
      if (!r.kickoff) return !fromDate && !toDate;
      const dk = dayKeyOf(r.kickoff);
      if (fromDate && dk < fromDate) return false;
      if (toDate && dk > toDate) return false;
      return true;
    })
    .sort((a, b) => {
      if (!a.kickoff && !b.kickoff) return 0;
      if (!a.kickoff) return 1;
      if (!b.kickoff) return -1;
      return new Date(a.kickoff) - new Date(b.kickoff);
    });

  // Pack matches into cards by height so every card keeps the identical 1080x1350 layout.
  // 9 matches on one date fill a card; extra dates on the same card cost one date bar each.
  const CARD_AVAIL = 904, ROW_H = 86, BAR_H = 72;
  const cards = [];
  {
    let cur = [], used = 0, lastKey = null;
    for (const r of filtered) {
      const key = r.kickoff ? dayKeyOf(r.kickoff) : "tbc";
      const cost = ROW_H + (key !== lastKey ? BAR_H : 0);
      if (cur.length > 0 && used + cost > CARD_AVAIL - (cards.length === 0 && bonusOn && bonusHome && bonusAway ? 104 : 0)) {
        cards.push(cur); cur = []; used = 0; lastKey = null;
      }
      const c = ROW_H + (key !== lastKey ? BAR_H : 0);
      cur.push(r); used += c; lastKey = key;
    }
    if (cur.length) cards.push(cur);
  }
  const shownCards = cards.slice(0, MAX_CARDS);
  const capped = shownCards.flat();
  const cardCount = shownCards.length;
  cards.length = 0; shownCards.forEach(c => cards.push(c));
  const undated = rows.filter(r => !r.kickoff).length;

  const downloadOne = async (i) => {
    await downloadCardImage(cardRefs.current[i], `deep433-curated-${i + 1}-of-${cards.length}.png`, "#0A0F14", false, 1);
  };
  const downloadAll = async () => {
    setDownloading(true);
    try {
      for (let i = 0; i < cards.length; i++) {
        await downloadOne(i);
        await new Promise(r => setTimeout(r, 600));
      }
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const tzLabel = tz === "Africa/Lagos" ? "Nigeria time (WAT)" : "UK time";

  // Crests: look each team up once (exact/near-exact name match only, otherwise the card shows initials).
  const crestKey = filtered.map(r => `${r.home_team}|${r.away_team}`).join(";");
  useEffect(() => {
    let cancelled = false;
    const names = [...new Set(filtered.flatMap(r => [cmFix(r.home_team), cmFix(r.away_team)]))].filter(Boolean);
    (async () => {
      const found = {};
      for (const n of names) {
        if (n in CM_CREST_CACHE) { if (CM_CREST_CACHE[n]) found[n] = CM_CREST_CACHE[n]; continue; }
        if (n.length < 3) { CM_CREST_CACHE[n] = null; continue; }
        try {
          const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(n)}`);
          const d = await r.json();
          const q = n.toLowerCase();
          const norm = (x) => (x || "").toLowerCase();
          const hit = (d.teams || []).find(t => norm(t.name) === q)
            || (d.teams || []).find(t => !/ (w|u\d+|ii)$/i.test(t.name || "") && (norm(t.name).startsWith(q) || q.startsWith(norm(t.name))) && norm(t.name).length >= 4);
          CM_CREST_CACHE[n] = hit?.logo || null;
          if (hit?.logo) found[n] = hit.logo;
        } catch { /* leave initials */ }
        if (cancelled) return;
      }
      if (!cancelled) setCrests(c => ({ ...c, ...found }));
    })();
    return () => { cancelled = true; };
  }, [crestKey]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>
        Every curated match with its date, kickoff time and league, split across up to {MAX_CARDS} cards so it stays readable at a large font. Reads the live curated list, so add the matches in the Leaderboard tab first.
      </div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label style={{ fontSize: 11, color: "#94a3b8", flex: 1, minWidth: 120 }}>From date
          <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} style={{ display: "block", width: "100%", marginTop: 3, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 8px", fontFamily: "inherit" }} />
        </label>
        <label style={{ fontSize: 11, color: "#94a3b8", flex: 1, minWidth: 120 }}>To date
          <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} style={{ display: "block", width: "100%", marginTop: 3, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 8px", fontFamily: "inherit" }} />
        </label>
        <label style={{ fontSize: 11, color: "#94a3b8", flex: 1, minWidth: 120 }}>Matches from
          <select value={source} onChange={e => { setSource(e.target.value); setLoaded(false); }} style={{ display: "block", width: "100%", marginTop: 3, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "8px 8px", fontFamily: "inherit" }}>
            <option value="euro">Euro Cups board</option>
            <option value="weekly">Weekly league</option>
            <option value="monday">Monday Night board</option>
            <option value="daily">Daily board</option>
            <option value="both">All boards</option>
          </select>
        </label>
        <label style={{ fontSize: 11, color: "#94a3b8", flex: 1, minWidth: 120 }}>Show times in
          <select value={tz} onChange={e => setTz(e.target.value)} style={{ display: "block", width: "100%", marginTop: 3, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "8px 8px", fontFamily: "inherit" }}>
            <option value="Europe/London">UK time</option>
            <option value="Africa/Lagos">Nigeria time (WAT)</option>
          </select>
        </label>
      </div>
      <div style={{ fontSize: 11, color: "#94a3b8" }}>Leave both dates empty to include every curated match. Set them to this round's Friday–Sunday to leave out older matches still on the list.</div>

      <label style={{ fontSize: 12, color: "#D8B4FE", fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" checked={bonusOn} onChange={e => setBonusOn(e.target.checked)} /> Add a bonus match strip (comment only, 5 points)
      </label>
      {bonusOn && (
        <button type="button" onClick={() => setBonusPick(v => !v)} style={{ alignSelf: "flex-start", background: "#1a1a24", border: "1.5px solid #D946EF", borderRadius: 8, color: "#F0ABFC", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 800, padding: "7px 12px" }}>{bonusPick ? "Close fixture list" : "📡 Pull bonus match from API"}</button>
      )}
      {bonusOn && bonusPick && (
        <FixturePicker onSelect={f => { const k = ukKickoff(f.kickoff); setBonusHome(f.home); setBonusAway(f.away); setBonusWhen(`${k.date} · ${k.time} UK`); setBonusPick(false); }} />
      )}
      {bonusOn && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[["Home team", bonusHome, setBonusHome], ["Away team", bonusAway, setBonusAway], ["When (e.g. Tue 3 Nov · 20:00 UK)", bonusWhen, setBonusWhen], ["Comments close (e.g. 19:55 UK, optional)", bonusCloses, setBonusCloses]].map(([ph, v, set]) => (
            <input key={ph} value={v} onChange={e => set(e.target.value)} placeholder={ph} style={{ flex: 1, minWidth: 160, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", padding: "8px 10px", fontSize: 12, fontFamily: "inherit" }} />
          ))}
        </div>
      )}

      <button onClick={loadMatches} disabled={loading} style={{ background: "linear-gradient(135deg,#818cf8,#6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading matches..." : "Load Curated Matches"}
      </button>

      {error && <div style={{ fontSize: 12, color: "#f87171", fontWeight: 600 }}>⚠️ {error}</div>}

      {loaded && (
        <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>
          {filtered.length} match{filtered.length === 1 ? "" : "es"} in range · {cards.length} card{cards.length === 1 ? "" : "s"}
          {filtered.length > capped.length ? ` · showing the first ${capped.length}, the rest don't fit in ${MAX_CARDS} cards` : ""}
          {undated > 0 ? ` · ${undated} on the list ${undated === 1 ? "has" : "have"} no date saved${(fromDate || toDate) ? ` and ${undated === 1 ? "is" : "are"} hidden while a date range is set` : ""}` : ""}
        </div>
      )}
      {loaded && filtered.length === 0 && !error && (
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Nothing to show. Add matches in the Leaderboard tab, or widen the date range.</div>
      )}

      {cards.map((card, ci) => {
        const groups = [];
        card.forEach(r => {
          const key = r.kickoff ? dayKeyOf(r.kickoff) : "tbc";
          const last = groups[groups.length - 1];
          if (last && last.key === key) last.items.push(r);
          else groups.push({ key, label: r.kickoff ? dayLabelOf(r.kickoff).toUpperCase() : "DATE TO BE CONFIRMED", items: [r] });
        });
        const startNo = cards.slice(0, ci).reduce((n, c) => n + c.length, 0) + 1;
        const firstK = card.find(r => r.kickoff)?.kickoff;
        const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: tz });
        const eyebrow = firstK
          ? (dayKeyOf(firstK) === todayKey ? "TODAY'S" : `${new Date(firstK).toLocaleDateString("en-GB", { weekday: "long", timeZone: tz }).toUpperCase()}'S`)
          : "THIS ROUND'S";
        const scale = typeof window !== "undefined" ? Math.min(1, (window.innerWidth - 32) / 1080) : 0.4;
        const common = { groups, partNo: ci + 1, partTotal: cards.length, startNo, count: card.length, title: (title || "Curated Matches").toUpperCase(), tzLabel, eyebrow, crests, timeOf,
          // Only the Daily board says who wins on the card, and never an amount.
          winNote: source === "daily" ? "One winner takes all, check Telegram for details" : "",
          bonus: ci === 0 && bonusOn && bonusHome && bonusAway ? { home: bonusHome, away: bonusAway, when: bonusWhen, closes: bonusCloses } : null };
        return (
          <div key={ci}>
            {/* Visible preview (scaled). The download uses the hidden full-size copy below. */}
            <div style={{ width: 1080 * scale, height: 1350 * scale, margin: "0 auto", overflow: "hidden", borderRadius: 12 }}>
              <div style={{ width: 1080, height: 1350, transform: `scale(${scale})`, transformOrigin: "top left" }}>
                <CuratedMatchCard {...common} />
              </div>
            </div>
            <div style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }} aria-hidden="true">
              <CuratedMatchCard {...common} cardRef={el => (cardRefs.current[ci] = el)} />
            </div>
            <div style={{ fontSize: 13, color: "#e2e8f0", textAlign: "center", marginTop: 8 }}>{`Card ${ci + 1} of ${cards.length}`}</div>
            <button onClick={async () => { setDownloading(true); try { await downloadOne(ci); } catch { alert("Download failed"); } setDownloading(false); }} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 800, padding: "10px", width: "100%", marginTop: 8 }}>
              {downloading ? "Generating..." : `⬇ Download card ${ci + 1}`}
            </button>
          </div>
        );
      })}

      {cards.length > 1 && (
        <button onClick={downloadAll} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "10px", width: "100%" }}>
          {downloading ? "Generating..." : `⬇ Download all ${cards.length} cards`}
        </button>
      )}
    </div>
  );
}

// ───────── PREMIUM MATCH CARD (standard) ─────────
const PM_FORM_COL = { W: "#22c55e", D: "#94a3b8", L: "#ef4444" };
const PM_EMPTY_SIDE = { pos: "", pts: "", gd: "", form: "", gf: "", ga: "", cs: "", avgFor: "", avgAgainst: "" };

function PremiumMatchCard({ cardRef, d }) {
  const h = d.home_stats, a = d.away_stats;
  const formDots = (f) => (f || "").toUpperCase().replace(/[^WDL]/g, "").split("").slice(0, 5).map((x, i) => (
    <span key={i} style={{ display: "inline-block", width: 26, height: 26, lineHeight: "26px", borderRadius: "50%", fontSize: 15, fontWeight: 900, color: "#fff", margin: "0 3px", background: PM_FORM_COL[x] }}>{x}</span>
  ));
  const rows = [
    ["League position", h.pos, a.pos],
    ["Points", h.pts, a.pts],
    ["Goal difference", h.gd, a.gd],
    ["Last 5", formDots(h.form), formDots(a.form)],
    ["Goals for - against", `${h.gf}-${h.ga}`, `${a.gf}-${a.ga}`],
    ["Clean sheets", h.cs, a.cs],
    ["Avg scored / conceded", `${h.avgFor} / ${h.avgAgainst}`, `${a.avgFor} / ${a.avgAgainst}`],
  ];
  const notes = (d.notes || "").split("\n").map(x => x.trim()).filter(Boolean).slice(0, 4);
  const window = d.opens && d.closes ? `${d.opens} - ${d.closes}` : (d.opens ? `from ${d.opens}` : "");
  const Y = "#F5C518";
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1350, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -240, left: 160, width: 760, height: 760, borderRadius: "50%", background: "radial-gradient(circle, rgba(245,197,24,0.22), rgba(245,197,24,0) 65%)" }} />
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "28px 64px 0" }}>
        <div style={{ fontWeight: 900, fontSize: 34, letterSpacing: 2 }}>DEEP<span style={{ color: "#22c55e" }}>433</span></div>
        <div style={{ fontSize: 20, color: "#9fb0c8", letterSpacing: 3, textTransform: "uppercase" }}>{d.board}</div>
      </div>
      <div style={{ marginTop: 20, background: Y, color: "#111827", textAlign: "center", padding: "18px 0 16px", position: "relative" }}>
        <div style={{ fontSize: 22, letterSpacing: 12 }}>★ ★ ★</div>
        <div style={{ fontSize: 60, lineHeight: 1, fontWeight: 900, letterSpacing: 4, marginTop: 4 }}>PREMIUM MATCH</div>
        <div style={{ fontSize: 25, fontWeight: 800, marginTop: 8, letterSpacing: 1 }}>{d.date} · {d.ko} UK</div>
      </div>
      <div style={{ textAlign: "center", marginTop: 22, position: "relative" }}>
        <div style={{ fontSize: 22, color: Y, letterSpacing: 4, textTransform: "uppercase", fontWeight: 800 }}>{d.league}</div>
        <div style={{ fontSize: 62, fontWeight: 900, lineHeight: 1.04, marginTop: 6, letterSpacing: -1 }}>{d.home || "Home"}</div>
        <div style={{ fontSize: 26, color: "#6b7f9e", fontWeight: 800, letterSpacing: 8, marginTop: 4 }}>VS</div>
        <div style={{ fontSize: 62, fontWeight: 900, lineHeight: 1.04, marginTop: 4, letterSpacing: -1 }}>{d.away || "Away"}</div>
      </div>
      <div style={{ display: "flex", gap: 16, margin: "20px 64px 0", position: "relative" }}>
        {[["10", "Exact score"], ["5", "Outcome"], ["3", "Over/Under 2.5"]].map(([n, l]) => (
          <div key={l} style={{ flex: 1, background: "#121b2e", border: `1px solid ${Y}`, borderRadius: 18, padding: 8, textAlign: "center", fontSize: 20, color: "#cfe0f7", fontWeight: 600 }}>
            <div style={{ fontSize: 44, lineHeight: 1.05, color: Y, fontWeight: 900 }}>{n}</div>{l}
          </div>
        ))}
      </div>
      <div style={{ textAlign: "center", marginTop: 8, fontSize: 21, color: "#9fb0c8", position: "relative" }}>Exact score + Over/Under = <b style={{ color: "#fff" }}>13 points max</b></div>
      {d.showStats && (
        <div style={{ margin: "16px 64px 0", background: "#121b2e", border: "1px solid #1f2d47", borderRadius: 18, overflow: "hidden", position: "relative" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 250px 1fr", background: "#1a2640", padding: "8px 16px", fontSize: 21, fontWeight: 900, textAlign: "center" }}>
            <div>{d.home}</div><div style={{ color: Y, fontSize: 15, letterSpacing: 2, textTransform: "uppercase", alignSelf: "center" }}>{d.statsTitle}</div><div>{d.away}</div>
          </div>
          {rows.map(([l, hv, av]) => (
            <div key={l} style={{ display: "grid", gridTemplateColumns: "1fr 250px 1fr", alignItems: "center", padding: "0 16px", height: 36, borderTop: "1px solid #1d2a44", textAlign: "center" }}>
              <div style={{ fontSize: 22, fontWeight: 900 }}>{hv}</div>
              <div style={{ fontSize: 15, color: "#9fb0c8", fontWeight: 700, letterSpacing: 0.5 }}>{l}</div>
              <div style={{ fontSize: 22, fontWeight: 900 }}>{av}</div>
            </div>
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <div style={{ margin: "12px 64px 0", position: "relative" }}>
          <div style={{ fontSize: 17, letterSpacing: 3, textTransform: "uppercase", color: Y, marginBottom: 6, fontWeight: 800 }}>Soft edges</div>
          {notes.map((n, i) => (
            <div key={i} style={{ fontSize: 21, lineHeight: 1.25, fontWeight: 600, color: "#e2e8f0", padding: "4px 0 4px 24px", position: "relative" }}>
              <span style={{ position: "absolute", left: 0, top: 12, width: 10, height: 10, borderRadius: "50%", background: Y }} />{n}
            </div>
          ))}
        </div>
      )}
      <div style={{ margin: "12px 64px 0", background: "#121b2e", border: "1px solid #1f2d47", borderRadius: 18, padding: "12px 20px", textAlign: "center", fontSize: 24, lineHeight: 1.3, fontWeight: 700, position: "relative" }}>
        {window && <div style={{ fontSize: 30, fontWeight: 900, color: "#0A0F14", background: Y, borderRadius: 12, padding: "8px 10px", marginBottom: 12, letterSpacing: 0.5 }}>PREDICTIONS OPEN {window} UK</div>}
        Drop your scoreline <span style={{ color: Y }}>and your reason</span> in the comments{window ? "" : " before kickoff"}
      </div>
      <div style={{ position: "absolute", left: 64, right: 64, bottom: 14, textAlign: "center", fontSize: 21, color: "#9fb0c8" }}>Register on <b style={{ color: "#22c55e" }}>Deep433</b> so your points count</div>
    </div>
  );
}

function PremiumMatchGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [f, setF] = useState(() => {
    try { const x = JSON.parse(localStorage.getItem("d433_premium_card") || "null"); if (x) return x; } catch {}
    return { home: "", away: "", league: "", date: "", ko: "", board: "Daily", opens: "", closes: "", showStats: true, statsTitle: "League 2026/27", notes: "", home_stats: { ...PM_EMPTY_SIDE }, away_stats: { ...PM_EMPTY_SIDE } };
  });
  useEffect(() => { try { localStorage.setItem("d433_premium_card", JSON.stringify(f)); } catch {} }, [f]);
  const [pickOpen, setPickOpen] = useState(false);
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const pullMatch = fx => {
    const k = ukKickoff(fx.kickoff);
    setF(p => ({ ...p, home: fx.home, away: fx.away, league: fx.leagueLabel || p.league, date: k.date, ko: k.time }));
    setPickOpen(false);
  };
  const setSide = (side, k, v) => setF(p => ({ ...p, [side]: { ...p[side], [k]: v } }));
  const inp = { background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", padding: "7px 9px", fontSize: 12, fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
  const scale = typeof window !== "undefined" ? Math.min(1, (window.innerWidth - 32) / 1080) : 0.4;
  const statRows = [["pos", "Position"], ["pts", "Points"], ["gd", "Goal diff"], ["form", "Form (e.g. WWDLW)"], ["gf", "Goals for"], ["ga", "Goals against"], ["cs", "Clean sheets"], ["avgFor", "Avg scored"], ["avgAgainst", "Avg conceded"]];
  const download = async () => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, `deep433-premium-${(f.home || "home").replace(/\W+/g, "-")}-v-${(f.away || "away").replace(/\W+/g, "-")}.png`, "#0b1220", false, 1); } catch { alert("Download failed"); }
    setDownloading(false);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Standard Premium match card: 10 / 5 / 3 points, optional stats table, soft-edge notes and the predictions open and close times. No money on the card. Your entries are remembered on this device.</div>
      <button type="button" onClick={() => setPickOpen(v => !v)} style={{ alignSelf: "flex-start", background: "#1a1a24", border: "1.5px solid #F5C518", borderRadius: 8, color: "#F5C518", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 800, padding: "7px 12px" }}>{pickOpen ? "Close fixture list" : "📡 Pull match from API (teams, league, date, kick-off)"}</button>
      {pickOpen && <FixturePicker onSelect={pullMatch} />}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Home team" value={f.home} onChange={e => set("home", e.target.value)} />
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Away team" value={f.away} onChange={e => set("away", e.target.value)} />
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="League (e.g. Champions League)" value={f.league} onChange={e => set("league", e.target.value)} />
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Date (e.g. Tue 3 Nov)" value={f.date} onChange={e => set("date", e.target.value)} />
        <input style={{ ...inp, flex: 1, minWidth: 100 }} placeholder="Kick-off (e.g. 17:45)" value={f.ko} onChange={e => set("ko", e.target.value)} />
        <select style={{ ...inp, flex: 1, minWidth: 100 }} value={f.board} onChange={e => set("board", e.target.value)}>
          {["Daily", "Weekly", "Euro Cups", "Monday Night"].map(b => <option key={b}>{b}</option>)}
        </select>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Predictions open (e.g. 16:45)" value={f.opens} onChange={e => set("opens", e.target.value)} />
        <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Predictions close (e.g. 17:40)" value={f.closes} onChange={e => set("closes", e.target.value)} />
      </div>
      <label style={{ fontSize: 12, color: "#e2e8f0", display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" checked={f.showStats} onChange={e => set("showStats", e.target.checked)} /> Show the stats table
      </label>
      {f.showStats && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <input style={inp} placeholder="Table title (e.g. Champions League 2026/27)" value={f.statsTitle} onChange={e => set("statsTitle", e.target.value)} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, alignItems: "center" }}>
            <div />
            <div style={{ fontSize: 11, color: "#F5C518", fontWeight: 700 }}>{f.home || "Home"}</div>
            <div style={{ fontSize: 11, color: "#F5C518", fontWeight: 700 }}>{f.away || "Away"}</div>
            {statRows.map(([k, l]) => (
              <React.Fragment key={k}>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>{l}</div>
                <input style={inp} value={f.home_stats[k]} onChange={e => setSide("home_stats", k, e.target.value)} />
                <input style={inp} value={f.away_stats[k]} onChange={e => setSide("away_stats", k, e.target.value)} />
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
      <textarea style={{ ...inp, minHeight: 80 }} placeholder={"Soft edges, one per line (2 to 4 short facts)"} value={f.notes} onChange={e => set("notes", e.target.value)} />
      <div style={{ width: 1080 * scale, height: 1350 * scale, margin: "0 auto", overflow: "hidden", borderRadius: 12 }}>
        <div style={{ width: 1080, height: 1350, transform: `scale(${scale})`, transformOrigin: "top left" }}><PremiumMatchCard d={f} /></div>
      </div>
      <div style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }} aria-hidden="true"><PremiumMatchCard d={f} cardRef={cardRef} /></div>
      <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#F5C518,#d4a017)", border: "none", borderRadius: 8, color: "#111", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "10px 14px" }}>{downloading ? "Generating..." : "⬇ Download Premium card"}</button>
    </div>
  );
}

// ───────── PLAYER STAT OF THE DAY (data from /api/player-board) ─────────
const inLeague = l => (/^(Premier|Championship|Champions|Europa|Conference|Scottish|Belgian|Austrian|Swiss|Danish|Czech|Croatian|Serbian|Ukrainian)/.test(l) ? `the ${l}` : l);
const per90 = (v, mn) => (mn ? (v / mn) * 90 : 0);
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
const f2 = v => (Math.round(v * 100) / 100).toFixed(2);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
// val = ranked number, show = how the number reads, sub = small line, min = extra qualifier, gk/outfield = who is eligible.
const PS_STATS = {
  goals: { title: "TOP SCORERS", name: "goals", unit: "goals", dir: 1, val: p => p.g, show: v => v, sub: p => `${f2(per90(p.g, p.mn))} per 90 · ${p.ap} apps`, verb: "has scored the most goals" },
  assists: { title: "TOP ASSISTS", name: "assists", unit: "goals set up for teammates", dir: 1, val: p => p.a, show: v => v, sub: p => `${f2(per90(p.a, p.mn))} per 90 · ${p.ap} apps`, verb: "has the most assists" },
  ga: { title: "GOALS + ASSISTS", name: "goal contributions", unit: "goal contributions", dir: 1, val: p => p.g + p.a, show: v => v, sub: p => `${p.g} goals · ${p.a} assists`, verb: "has the most goal contributions" },
  g90: { title: "SCORING RATE", name: "goals per 90", unit: "goals per 90 minutes", dir: 1, val: p => per90(p.g, p.mn), show: f2, sub: p => `${p.g} goals in ${p.mn} mins`, verb: "scores most often per 90", needsMin: true },
  shots: { title: "MOST SHOTS", name: "shots", unit: "attempts at goal", dir: 1, val: p => p.sh, show: v => v, sub: p => `${p.so} on target · ${p.g} goals`, verb: "has taken the most shots" },
  sot: { title: "SHOTS ON TARGET", name: "shots on target", unit: "efforts that tested the keeper", dir: 1, val: p => p.so, show: v => v, sub: p => `${pct(p.so, p.sh)}% of ${p.sh} shots`, verb: "has the most shots on target" },
  kp: { title: "KEY PASSES", name: "passes that led to a shot", unit: "passes that led to a shot", dir: 1, val: p => p.kp, show: v => v, sub: p => `${f2(per90(p.kp, p.mn))} per 90`, verb: "has created the most chances" },
  passes: { title: "BUSIEST PASSERS", name: "passes", unit: "passes played", dir: 1, val: p => p.ps, show: v => v, sub: p => `${Math.round(per90(p.ps, p.mn))} per 90`, verb: "has played the most passes" },
  dribbles: { title: "SUCCESSFUL TAKE-ONS", name: "successful take-ons", unit: "defenders beaten on the ball", dir: 1, val: p => p.ds, show: v => v, sub: p => `${p.ds} of ${p.dr} take-ons`, verb: "has completed the most take-ons" },
  tackles: { title: "MOST TACKLES", name: "tackles", unit: "challenges for the ball", dir: 1, val: p => p.tk, show: v => v, sub: p => `${f1(per90(p.tk, p.mn))} per 90`, verb: "has made the most tackles" },
  inter: { title: "MOST INTERCEPTIONS", name: "interceptions", unit: "passes cut out", dir: 1, val: p => p.ic, show: v => v, sub: p => `${f1(per90(p.ic, p.mn))} per 90`, verb: "has made the most interceptions" },
  duels: { title: "MOST DUELS WON", name: "duels won", unit: "battles won", dir: 1, val: p => p.dw, show: v => v, sub: p => `${pct(p.dw, p.du)}% of ${p.du} duels`, verb: "has won the most duels" },
  duelpct: { title: "BEST DUEL WIN RATE", name: "% of duels won (60+ duels)", unit: "% of duels won (60+ duels)", dir: 1, val: p => (p.du >= 60 ? pct(p.dw, p.du) : -1), show: v => `${v}%`, sub: p => `${p.dw} of ${p.du} duels`, verb: "wins the highest share of duels", needsMin: true },
  fouls: { title: "MOST FOULS", name: "fouls committed", unit: "fouls committed", dir: 1, val: p => p.fc, show: v => v, sub: p => `${f1(per90(p.fc, p.mn))} per 90`, verb: "has committed the most fouls" },
  fouled: { title: "MOST FOULED", name: "fouls won", unit: "fouls won", dir: 1, val: p => p.fd, show: v => v, sub: p => `${f1(per90(p.fd, p.mn))} per 90`, verb: "has been fouled the most" },
  yellow: { title: "MOST BOOKED", name: "yellow cards", unit: "yellow cards", dir: 1, val: p => p.y, show: v => v, sub: p => `${p.ap} apps · ${p.fc} fouls`, verb: "has picked up the most yellow cards" },
  red: { title: "SENT OFF", name: "red cards", unit: "red cards", dir: 1, val: p => p.r, show: v => v, sub: p => `${p.y} yellows too`, verb: "has the most red cards" },
  rating: { title: "HIGHEST RATED", name: "average rating", unit: "average rating", dir: 1, val: p => p.rt, show: f2, sub: p => `${p.ap} apps · ${p.mn} mins`, verb: "has the highest average rating", needsMin: true },
  minutes: { title: "MOST MINUTES", name: "minutes played", unit: "minutes played", dir: 1, val: p => p.mn, show: v => v, sub: p => `${p.ap} apps`, verb: "has played the most minutes" },
  pens: { title: "SPOT-KICK SPECIALISTS", name: "penalties scored", unit: "penalties scored", dir: 1, val: p => p.pn, show: v => v, sub: p => `${p.pm} missed`, verb: "has scored the most penalties" },
  saves: { title: "MOST SAVES", name: "saves", unit: "shots stopped", dir: 1, val: p => p.sv, show: v => v, sub: p => `${f1(per90(p.sv, p.mn))} per 90`, verb: "has made the most saves", gk: true },
  conceded: { title: "FEWEST GOALS CONCEDED", name: "goals conceded (keepers)", unit: "goalkeepers only", dir: -1, val: p => p.cn, show: v => v, sub: p => `${f2(per90(p.cn, p.mn))} per 90 · ${p.ap} apps`, verb: "has conceded the fewest goals", gk: true, needsMin: true },
};
const PS_ORDER = ["goals", "assists", "ga", "g90", "shots", "sot", "kp", "passes", "dribbles", "tackles", "inter", "duels", "duelpct", "fouls", "fouled", "yellow", "red", "rating", "minutes", "pens", "saves", "conceded"];
const PS_POS = [["all", "All positions"], ["Goalkeeper", "Goalkeepers"], ["Defender", "Defenders"], ["Midfielder", "Midfielders"], ["Attacker", "Attackers"]];

function eligiblePlayers(players, key, minMins, pos) {
  const def = PS_STATS[key];
  return players.filter(p => {
    if (def.gk && p.pos !== "Goalkeeper") return false;
    if (pos !== "all" && p.pos !== pos) return false;
    if ((def.needsMin || def.gk) && p.mn < minMins) return false;
    return true;
  });
}
function rankPlayers(players, key, n, minMins, pos) {
  const def = PS_STATS[key];
  const list = eligiblePlayers(players, key, minMins, pos).filter(p => def.val(p) >= 0);
  const sorted = list.sort((a, b) => (def.val(b) - def.val(a)) * def.dir || a.mn - b.mn);
  let end = Math.min(n, sorted.length);
  while (end < sorted.length && end < n + 4 && def.val(sorted[end]) === def.val(sorted[end - 1])) end++; // keep anyone tied with the last shown
  let rank = 0, prev = null;
  return sorted.slice(0, end).map((p, i) => {
    const v = def.val(p);
    if (v !== prev) { rank = i + 1; prev = v; }
    return { rank, name: p.n, photo: p.ph, team: p.tm, logo: p.lg, pos: p.pos, v, shown: def.show(v), sub: def.sub(p) };
  });
}
// A player's rank on one stat among everyone eligible (ties share a rank).
function playerRank(players, key, player, minMins) {
  const def = PS_STATS[key];
  const list = eligiblePlayers(players, key, minMins, "all").filter(p => def.val(p) >= 0);
  const mine = def.val(player);
  const better = list.filter(p => (def.dir === 1 ? def.val(p) > mine : def.val(p) < mine)).length;
  return { rank: better + 1, of: list.length };
}

function PlayerBoardCard({ cardRef, league, statKey, rows, season, calendar, minMins, pos }) {
  const def = PS_STATS[statKey];
  const G = "#22c55e";
  const max = Math.max(1e-9, ...rows.map(r => r.v));
  const cols = rows.length > 10 ? 2 : 1;
  const perCol = Math.max(1, Math.ceil(rows.length / cols));
  const rowH = Math.min(104, Math.floor(980 / perCol) - 8);
  const f = rowH / 104;
  const wide = cols === 1;
  const chunks = cols === 1 ? [rows] : [rows.slice(0, perCol), rows.slice(perCol)];
  const posLabel = pos === "all" ? "" : ` · ${PS_POS.find(x => x[0] === pos)?.[1]}`;
  const qual = (def.needsMin || def.gk) ? ` · ${minMins}+ mins` : "";
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1350, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -260, left: 140, width: 800, height: 800, borderRadius: "50%", background: "radial-gradient(circle, rgba(34,197,94,0.20), rgba(34,197,94,0) 65%)" }} />
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "30px 64px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontWeight: 900, fontSize: 36, letterSpacing: 2 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ fontSize: 20, color: "#9fb0c8", letterSpacing: 3, textTransform: "uppercase" }}>Player stat of the day</div>
      </div>
      <div style={{ position: "relative", textAlign: "center", marginTop: 30, padding: "0 64px" }}>
        <div style={{ fontSize: 60, lineHeight: 1, fontWeight: 900, letterSpacing: 1 }}>{league}</div>
        <div style={{ fontSize: 20, color: G, letterSpacing: 6, textTransform: "uppercase", fontWeight: 800, marginTop: 10 }}>{seasonText(season, calendar)}{posLabel}</div>
        <div style={{ fontSize: 70, lineHeight: 1.02, fontWeight: 900, letterSpacing: -1, marginTop: 14 }}>{def.title}</div>
        <div style={{ fontSize: 24, color: "#9fb0c8", marginTop: 10, fontWeight: 600 }}>{def.unit}{qual}</div>
      </div>
      <div style={{ position: "relative", margin: "26px 64px 0", display: "flex", gap: 14, alignItems: "flex-start" }}>
        {chunks.map((chunk, ci) => (
          <div key={ci} style={{ flex: 1, minWidth: 0 }}>
            {chunk.map((r, i) => {
              const top = r.rank === 1;
              const frac = Math.max(0.12, r.v / max);
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", height: rowH, marginBottom: 8, background: top ? "rgba(34,197,94,0.14)" : "#121b2e", border: `1.5px solid ${top ? G : "#1f2d47"}`, borderRadius: wide ? 18 : 14, padding: wide ? "0 20px" : "0 10px", boxSizing: "border-box", overflow: "hidden", position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.round(frac * 100)}%`, background: top ? "rgba(34,197,94,0.18)" : "rgba(99,102,241,0.14)" }} />
                  <div style={{ position: "relative", width: wide ? 50 : 34, fontSize: Math.round((wide ? 36 : 26) * f), fontWeight: 900, color: top ? G : "#9fb0c8", flexShrink: 0 }}>{r.rank}</div>
                  <div style={{ position: "relative", width: Math.round(rowH * 0.74), height: Math.round(rowH * 0.74), marginRight: wide ? 16 : 8, flexShrink: 0, borderRadius: "50%", overflow: "hidden", background: "#1f2d47", border: `2px solid ${top ? G : "#2a3a5a"}`, boxSizing: "border-box" }}>
                    {r.photo && <img src={r.photo} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                  </div>
                  <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ fontSize: Math.max(15, Math.round((wide ? 33 : 24) * f)), fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
                      {r.logo && <img src={r.logo} alt="" crossOrigin="anonymous" style={{ width: Math.round(rowH * 0.32), height: Math.round(rowH * 0.32), objectFit: "contain", flexShrink: 0 }} />}
                    </div>
                    <div style={{ fontSize: Math.max(12, Math.round((wide ? 19 : 14) * f)), color: "#9fb0c8", fontWeight: 600, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{wide ? `${r.team} · ${r.sub}` : r.sub}</div>
                  </div>
                  <div style={{ position: "relative", fontSize: Math.max(20, Math.round((wide ? 52 : 36) * f)), fontWeight: 900, color: top ? G : "#fff", marginLeft: 8, flexShrink: 0 }}>{r.shown}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 64, right: 64, bottom: 20, textAlign: "center", fontSize: 21, color: "#9fb0c8" }}>Season stats so far · only on <b style={{ color: G }}>Deep433</b></div>
    </div>
  );
}

// One player, every key stat with his rank in the league. 1080 x 1080. Crest-led, bold, stats can be hidden.
const PS_PROFILE = ["goals", "assists", "shots", "kp", "dribbles", "tackles", "duels", "fouls", "yellow", "rating"];
const PS_PROFILE_GK = ["saves", "conceded", "rating", "minutes", "passes", "yellow"];
const psProfileKeys = (player, hide) => (player.pos === "Goalkeeper" ? PS_PROFILE_GK : PS_PROFILE).filter(k => !(hide || []).includes(k));
function PlayerProfileCard({ cardRef, league, season, calendar, player, players, minMins, hide }) {
  const G = "#22c55e";
  const [tc] = cxiTeamColors(player.tm || "", "");
  const keys = psProfileKeys(player, hide);
  const tiles = keys.map(k => {
    const def = PS_STATS[k];
    const v = def.val(player);
    const rk = playerRank(players, k, player, minMins);
    return { k, title: def.title.split(" ").map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(" "), shown: def.show(v), rk, first: rk.rank === 1 && v > 0, hot: rk.rank <= 3 && v > 0 };
  });
  const rows = Math.max(1, Math.ceil(tiles.length / 3));
  const gap = 14, areaH = 548;
  const tileH = Math.min(200, Math.floor((areaH - (rows - 1) * gap) / rows));
  const tileW = Math.floor((968 - 2 * gap) / 3);
  const numFs = Math.round(tileH * 0.52), lblFs = Math.max(18, Math.round(tileH * 0.135)), rkFs = Math.max(18, Math.round(tileH * 0.135));
  const nm = player.n || "";
  const nameFs = nm.length > 18 ? 54 : nm.length > 14 ? 64 : nm.length > 10 ? 76 : 92;
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1080, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -200, left: -120, width: 1100, height: 900, borderRadius: "50%", background: `radial-gradient(circle, ${cxiRgba(tc, 0.5)}, ${cxiRgba(tc, 0)} 68%)` }} />
      {player.lg && <img src={player.lg} alt="" crossOrigin="anonymous" style={{ position: "absolute", right: -150, top: 40, width: 640, height: 640, objectFit: "contain", opacity: 0.1 }} />}
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "26px 56px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 54, height: 54, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontWeight: 900, fontSize: 32, letterSpacing: 2 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ fontSize: 40, color: "#ffffff", fontWeight: 900, letterSpacing: 4, textTransform: "uppercase" }}>{league}</div>
      </div>
      <div style={{ position: "relative", height: 330, margin: "14px 56px 0" }}>
        <div style={{ position: "absolute", left: -20, top: -10, width: 360, height: 360, borderRadius: "50%", background: `radial-gradient(circle, ${cxiRgba("#ffffff", 0.16)}, ${cxiRgba("#ffffff", 0)} 68%)` }} />
        {player.lg && <img src={player.lg} alt="" crossOrigin="anonymous" style={{ position: "absolute", left: 0, top: 6, width: 310, height: 310, objectFit: "contain" }} />}
        <div style={{ position: "absolute", left: 200, top: 168, width: 168, height: 168, borderRadius: "50%", overflow: "hidden", background: "#1f2d47", border: "6px solid #ffffff", boxSizing: "border-box" }}>
          {player.ph && <img src={player.ph} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        </div>
        <div style={{ position: "absolute", left: 400, right: 0, top: 18 }}>
          <div style={{ fontSize: nameFs, fontWeight: 900, lineHeight: 1, letterSpacing: -1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nm}</div>
          <div style={{ fontSize: 38, fontWeight: 800, color: "#ffffff", marginTop: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{player.tm}</div>
          <div style={{ display: "inline-block", marginTop: 18, background: G, color: "#04120a", fontSize: 24, fontWeight: 900, letterSpacing: 3, textTransform: "uppercase", padding: "8px 18px", borderRadius: 10 }}>{player.pos}</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#e2e8f0", marginTop: 16 }}>{player.ap} apps · {player.mn} mins · {seasonText(season, calendar)}</div>
        </div>
      </div>
      <div style={{ position: "relative", margin: "18px 56px 0", display: "flex", flexWrap: "wrap", justifyContent: "center", gap }}>
        {tiles.map(t => (
          <div key={t.k} style={{ width: tileW, height: tileH, background: t.first ? G : t.hot ? "rgba(34,197,94,0.22)" : "rgba(18,27,46,0.92)", border: `2.5px solid ${t.hot ? G : "#2a3a5a"}`, borderRadius: 20, boxSizing: "border-box", textAlign: "center", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", overflow: "hidden" }}>
            <div style={{ fontSize: t.title.length > 15 ? Math.round(lblFs * 0.8) : lblFs, color: t.first ? "#04120a" : "#cbd5e1", fontWeight: 800, letterSpacing: 1, textTransform: "uppercase", whiteSpace: "nowrap", maxWidth: "94%", overflow: "hidden", textOverflow: "ellipsis" }}>{t.title}</div>
            <div style={{ fontSize: numFs, fontWeight: 900, lineHeight: 1.05, color: t.first ? "#04120a" : t.hot ? G : "#fff" }}>{t.shown}</div>
            <div style={{ fontSize: rkFs, color: t.first ? "#04120a" : t.hot ? G : "#e2e8f0", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1 }}>{ordinal(t.rk.rank)} of {t.rk.of}</div>
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 56, right: 56, bottom: 16, textAlign: "center", fontSize: 19, color: "#9fb0c8" }}>Ranked among players with {minMins}+ minutes · only on <b style={{ color: G }}>Deep433</b></div>
    </div>
  );
}

// Head to head: two players, same stats side by side. 1080 x 1080.
const PS_CMP = ["goals", "assists", "shots", "sot", "kp", "dribbles", "tackles", "inter", "duels", "fouls", "yellow", "rating"];
const PS_CMP_GK = ["saves", "conceded", "rating", "minutes", "passes", "yellow"];
const PS_NEUTRAL = ["fouls", "yellow", "red", "minutes", "pens"]; // more is not "better"
const PS_CMP_LABEL = { goals: "Goals", assists: "Assists", shots: "Shots", sot: "Shots on target", kp: "Key passes", dribbles: "Successful take-ons", tackles: "Tackles", inter: "Interceptions", duels: "Duels won", fouls: "Fouls committed", yellow: "Yellow cards", rating: "Average rating", saves: "Saves", conceded: "Goals conceded", minutes: "Minutes", passes: "Passes" };
function cmpKeys(a, b) { return a.pos === "Goalkeeper" && b.pos === "Goalkeeper" ? PS_CMP_GK : PS_CMP; }
function PlayerCompareCard({ cardRef, league, season, calendar, a, b }) {
  const G = "#22c55e", B = "#60a5fa";
  const keys = cmpKeys(a, b);
  const rowH = Math.min(66, Math.floor(600 / keys.length) - 6);
  const head = (p, col, right) => (
    <div style={{ flex: 1, minWidth: 0, textAlign: "center" }}>
      <div style={{ width: 150, height: 150, borderRadius: "50%", overflow: "hidden", background: "#1f2d47", border: `4px solid ${col}`, boxSizing: "border-box", margin: "0 auto" }}>
        {p.ph && <img src={p.ph} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
      </div>
      <div style={{ fontSize: 34, fontWeight: 900, marginTop: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.n}</div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 4 }}>
        {p.lg && <img src={p.lg} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
        <div style={{ fontSize: 20, color: "#cbd5e1", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.tm}</div>
      </div>
      <div style={{ fontSize: 16, color: col, fontWeight: 800, letterSpacing: 2, textTransform: "uppercase", marginTop: 4 }}>{p.pos}{p.ag > 0 ? ` · Age ${p.ag}` : ""} · {p.ap} apps · {p.mn} mins</div>
    </div>
  );
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1080, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -240, left: 140, width: 800, height: 800, borderRadius: "50%", background: "radial-gradient(circle, rgba(34,197,94,0.16), rgba(34,197,94,0) 65%)" }} />
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "26px 56px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontWeight: 900, fontSize: 30, letterSpacing: 2 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ textAlign: "right" }}><div style={{ fontSize: 40, color: "#ffffff", fontWeight: 900, letterSpacing: 4, textTransform: "uppercase", lineHeight: 1 }}>{league}</div><div style={{ fontSize: 18, color: "#9fb0c8", letterSpacing: 3, marginTop: 4 }}>{seasonText(season, calendar)}</div></div>
      </div>
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, margin: "20px 56px 0" }}>
        {head(a, G)}
        <div style={{ fontSize: 40, fontWeight: 900, color: "#9fb0c8", flexShrink: 0 }}>VS</div>
        {head(b, B)}
      </div>
      <div style={{ position: "relative", margin: "20px 56px 0" }}>
        {keys.map(k => {
          const def = PS_STATS[k];
          const va = def.val(a), vb = def.val(b);
          const neutral = PS_NEUTRAL.includes(k) || va === vb;
          const aWin = !neutral && (def.dir === 1 ? va > vb : va < vb);
          const bWin = !neutral && (def.dir === 1 ? vb > va : vb < va);
          const tot = (va + vb) || 1;
          const fa = def.dir === 1 ? va / tot : vb / tot;
          const label = PS_CMP_LABEL[k] || def.title.split(" ").map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
          return (
            <div key={k} style={{ height: rowH, marginBottom: 6, display: "flex", alignItems: "center", gap: 14, background: "#121b2e", border: "1.5px solid #1f2d47", borderRadius: 14, padding: "0 20px", boxSizing: "border-box", position: "relative", overflow: "hidden" }}>
              <div style={{ position: "absolute", left: 0, bottom: 0, height: 5, width: `${Math.round(fa * 100)}%`, background: G, opacity: 0.8 }} />
              <div style={{ position: "absolute", right: 0, bottom: 0, height: 5, width: `${Math.round((1 - fa) * 100)}%`, background: B, opacity: 0.8 }} />
              <div style={{ width: 150, textAlign: "left", fontSize: 36, fontWeight: 900, color: aWin ? G : "#fff" }}>{def.show(va)}</div>
              <div style={{ flex: 1, textAlign: "center", fontSize: 20, color: "#9fb0c8", fontWeight: 700 }}>{label}</div>
              <div style={{ width: 150, textAlign: "right", fontSize: 36, fontWeight: 900, color: bWin ? B : "#fff" }}>{def.show(vb)}</div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 56, right: 56, bottom: 16, textAlign: "center", fontSize: 19, color: "#9fb0c8" }}>Season stats so far · only on <b style={{ color: G }}>Deep433</b></div>
    </div>
  );
}

// One player, this season v last season on one stat, framed as progress or regress. 1080 x 1080.
const sameP = (x, y) => (x.ph && y.ph ? x.ph === y.ph : x.n === y.n);
const PS_RATELIKE = ["g90", "duelpct", "rating"]; // already a rate, not a count
const PS_OF = { dribbles: p => [p.ds, p.dr], sot: p => [p.so, p.sh], duels: p => [p.dw, p.du] }; // successes out of attempts
const psRate = (key, p) => (PS_RATELIKE.includes(key) ? PS_STATS[key].val(p) : per90(PS_STATS[key].val(p), p.mn));
function psRateRank(players, key, p, minMins) {
  const def = PS_STATS[key];
  const list = eligiblePlayers(players, key, minMins, "all").filter(x => def.val(x) >= 0);
  const mine = psRate(key, p);
  const better = list.filter(x => (def.dir === 1 ? psRate(key, x) > mine : psRate(key, x) < mine)).length;
  return { rank: better + 1, of: list.length };
}
// Everything the card and the note need, in one place.
function psProgress(key, cur, prev, curAll, prevAll, minMins) {
  const def = PS_STATS[key];
  const rc = psRate(key, cur), ra = prev ? psRate(key, prev) : null;
  const chg = ra && ra > 0 ? ((rc - ra) / ra) * 100 : null;
  const good = chg === null ? null : def.dir === 1 ? chg : -chg;
  const early = cur.mn < minMins || (prev && prev.mn < minMins);
  const verdict = good === null ? "NEW" : early ? "EARLY DAYS" : good >= 10 ? "PROGRESSING" : good <= -10 ? "REGRESSING" : "HOLDING STEADY";
  const kc = psRateRank(curAll, key, cur, minMins);
  const ka = prev ? psRateRank(prevAll, key, prev, minMins) : null;
  const pace = !PS_RATELIKE.includes(key) && prev ? Math.round((rc / 90) * prev.mn) : null;
  const of = PS_OF[key];
  const sc = of ? [cur, of(cur)] : null, sa = of && prev ? of(prev) : null;
  return { def, rc, ra, chg, good, verdict, kc, ka, pace, rankMove: ka ? ka.rank - kc.rank : null,
    pcC: sc && sc[1][1] ? Math.round((sc[1][0] / sc[1][1]) * 100) : null, pcA: sa && sa[1] ? Math.round((sa[0] / sa[1]) * 100) : null };
}
const psFmtRate = (key, v) => (key === "duelpct" ? `${Math.round(v)}%` : f2(v));
function PlayerSeasonCard({ cardRef, league, season, calendar, cur, prev, curAll, prevAll, statKey, minMins }) {
  const G = "#22c55e", B = "#60a5fa", R = "#f87171", N = "#fbbf24";
  const P = psProgress(statKey, cur, prev, curAll, prevAll, minMins);
  const vc = P.verdict === "PROGRESSING" ? G : P.verdict === "REGRESSING" ? R : P.verdict === "NEW" ? B : N;
  const arrow = P.verdict === "PROGRESSING" ? "▲" : P.verdict === "REGRESSING" ? "▼" : P.verdict === "NEW" ? "★" : P.verdict === "EARLY DAYS" ? "●" : "►";
  const unitRate = PS_RATELIKE.includes(statKey) ? P.def.name : `${P.def.name} per 90`;
  const prevLabel = seasonText(season - 1, calendar), curLabel = seasonText(season, calendar);
  const fmtChg = P.chg === null ? "" : `${P.chg > 0 ? "+" : ""}${Math.round(P.chg)}%`;
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1080, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -240, left: 140, width: 800, height: 800, borderRadius: "50%", background: `radial-gradient(circle, ${vc}30, ${vc}00 65%)` }} />
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "26px 56px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontWeight: 900, fontSize: 30, letterSpacing: 2 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ fontSize: 40, color: "#ffffff", fontWeight: 900, letterSpacing: 4, textTransform: "uppercase" }}>{league}</div>
      </div>
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 24, margin: "20px 56px 0" }}>
        <div style={{ width: 120, height: 120, borderRadius: "50%", overflow: "hidden", background: "#1f2d47", border: `3px solid ${vc}`, boxSizing: "border-box", flexShrink: 0 }}>
          {cur.ph && <img src={cur.ph} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 46, fontWeight: 900, lineHeight: 1.05, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cur.n}</div>
          <div style={{ fontSize: 24, color: "#cbd5e1", fontWeight: 700, marginTop: 6 }}>{cur.tm}{cur.ag > 0 ? ` · Age ${cur.ag}` : ""}</div>
        </div>
      </div>
      <div style={{ position: "relative", textAlign: "center", marginTop: 26 }}>
        <div style={{ display: "inline-block", fontSize: 34, fontWeight: 900, letterSpacing: 6, color: "#04120a", background: vc, borderRadius: 40, padding: "10px 40px" }}>{arrow} {P.verdict}</div>
        {P.chg !== null && <div style={{ fontSize: 230, fontWeight: 900, lineHeight: 1, marginTop: 14, color: vc }}>{fmtChg}</div>}
        <div style={{ fontSize: 30, color: "#cbd5e1", fontWeight: 700, marginTop: 4 }}>{P.chg !== null ? unitRate : `No ${league} numbers in ${prevLabel} to compare`}</div>
      </div>
      {P.ka && (
        <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", gap: 40, margin: "70px 56px 0" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 30, color: B, fontWeight: 800, letterSpacing: 3 }}>{prevLabel}</div>
            <div style={{ fontSize: 150, fontWeight: 900, lineHeight: 1.05, color: B }}>{psFmtRate(statKey, P.ra)}</div>
          </div>
          <div style={{ fontSize: 80, color: "#9fb0c8", fontWeight: 900 }}>→</div>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 30, color: G, fontWeight: 800, letterSpacing: 3 }}>{curLabel}</div>
            <div style={{ fontSize: 150, fontWeight: 900, lineHeight: 1.05, color: G }}>{psFmtRate(statKey, P.rc)}</div>
          </div>
        </div>
      )}
      <div style={{ position: "absolute", left: 56, right: 56, bottom: 18, textAlign: "center", fontSize: 19, color: "#9fb0c8" }}>
        {curLabel} so far: {cur.ap} apps, {cur.mn} mins · only on <b style={{ color: G }}>Deep433</b>
      </div>
    </div>
  );
}

// Pull any pages that failed the first time, merge them in, up to two more tries.
async function fillMissingPlayers(json, leagueId, season) {
  let out = json;
  for (let k = 0; k < 2 && out.missingPages?.length; k++) {
    try {
      const res = await fetch(`/api/stat-board?type=players&leagueId=${leagueId}${season ? `&season=${season}` : ""}&pages=${out.missingPages.join(",")}&t=${Date.now()}`);
      const part = await res.json();
      if (!res.ok || !part.players) break;
      const key = p => p.id || `${p.ph}|${p.n}`;
      const m = new Map(out.players.map(p => [key(p), p]));
      part.players.forEach(p => m.set(key(p), p));
      out = { ...out, players: [...m.values()], missingPages: part.missingPages || [] };
    } catch { break; }
  }
  return out;
}

function PlayerBoardGraphic() {
  const cardRef = useRef(null);
  const [league, setLeague] = useState("pl");
  const [statKey, setStatKey] = useState("goals");
  const [count, setCount] = useState(10);
  const [minMins, setMinMins] = useState(360);
  const [pos, setPos] = useState("all");
  const [mode, setMode] = useState("board"); // "board" = league top list, "profile" = one player
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState("");
  const [query2, setQuery2] = useState("");
  const [prevData, setPrevData] = useState(null);
  const [prevLoading, setPrevLoading] = useState(false);
  const [prevErr, setPrevErr] = useState("");
  const [sStat, setSStat] = useState("dribbles");
  const [pick2, setPick2] = useState("");
  const [profHide, setProfHide] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async (force) => {
    setLoading(true); setErr("");
    const lsKey = `d433_playerboard_${league}`;
    try {
      if (!force) {
        const c = JSON.parse(localStorage.getItem(lsKey) || "null");
        if (c && Date.now() - c.t < 3 * 3600 * 1000) { setData(c.data); setLoading(false); return; }
      }
    } catch {}
    try {
      const res = await fetch(`/api/stat-board?type=players&leagueId=${league}${force ? `&t=${Date.now()}` : ""}`);
      const json = await res.json();
      if (!res.ok || json.available === false) {
        setData(null); setErr(json.error ? `${json.error}${json.detail ? ": " + json.detail : ""}` : "No player stats available for this league yet.");
      } else {
        const full = await fillMissingPlayers(json, league, 0);
        setData(full);
        if (!full.missingPages?.length) { try { localStorage.setItem(lsKey, JSON.stringify({ t: Date.now(), data: full })); } catch {} }
      }
    } catch (e) { setData(null); setErr("Could not load players: " + e.message); }
    setLoading(false);
  };
  useEffect(() => { load(false); setPick(""); setPick2(""); setPrevData(null); setPrevErr(""); /* eslint-disable-next-line */ }, [league]);

  const players = data?.players || [];
  const def = PS_STATS[statKey];
  const rows = players.length ? rankPlayers(players, statKey, count, minMins, pos) : [];
  const note = rows.length && data
    ? (() => {
        const top = rows.filter(r => r.rank === 1);
        const who = top.length > 1 ? top.map(r => r.name).join(" and ") : top[0].name;
        const lines = rows.slice(0, 3).map(r => `${r.rank}. ${r.name} (${r.team}) ${r.shown}`).join("\n");
        return `📊 ${def.title.charAt(0) + def.title.slice(1).toLowerCase()} in ${inLeague(data.league)}\n\n${who} ${def.verb}: ${rows[0].shown} ${def.name}${top.length > 1 ? " each" : ""} (${rows[0].sub}).\n\n${lines}\n\nWho else belongs on this list? 👇`;
      })()
    : "";
  const matches = players.filter(p => p.n && p.n.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => b.mn - a.mn).slice(0, 60);
  const loadPrev = async (force) => {
    if (!data) return;
    setPrevLoading(true); setPrevErr("");
    const lsKey = `d433_playerboard_${league}_prev`;
    try {
      if (!force) {
        const c = JSON.parse(localStorage.getItem(lsKey) || "null");
        if (c && c.data?.season === data.season - 1 && Date.now() - c.t < 24 * 3600 * 1000) { setPrevData(c.data); setPrevLoading(false); return; }
      }
    } catch {}
    try {
      const res = await fetch(`/api/stat-board?type=players&leagueId=${league}&season=${data.season - 1}${force ? `&t=${Date.now()}` : ""}`);
      const json = await res.json();
      if (!res.ok || json.available === false) { setPrevData(null); setPrevErr(json.error || "No data for last season."); }
      else {
        const full = await fillMissingPlayers(json, league, data.season - 1);
        setPrevData(full);
        if (!full.missingPages?.length) { try { localStorage.setItem(lsKey, JSON.stringify({ t: Date.now(), data: full })); } catch {} }
      }
    } catch (e) { setPrevData(null); setPrevErr("Could not load last season: " + e.message); }
    setPrevLoading(false);
  };
  const player = players.find(p => `${p.n}|${p.tm}` === pick);
  const prevPlayers = prevData?.players || [];
  const prevMatch = player ? prevPlayers.find(x => sameP(x, player)) : null;
  const seasonNote = player && prevData && data
    ? (() => {
        const P = psProgress(sStat, player, prevMatch, players, prevPlayers, minMins);
        const d = P.def, unit = PS_RATELIKE.includes(sStat) ? d.name : `${d.name} per 90`;
        if (!prevMatch || P.chg === null) return `📊 ${player.n}: ${psFmtRate(sStat, P.rc)} ${unit} so far this season in ${inLeague(data.league)}, ${ordinal(P.kc.rank)} in the league. No ${data.league} numbers last season to compare.\n\nWhat do you make of it? 👇`;
        const who = player.ag > 0 ? `${player.n} (${player.ag})` : player.n;
        const head = P.verdict === "EARLY DAYS" ? `👀 Early days for ${who}.` : P.verdict === "PROGRESSING" ? `📈 ${who} is progressing.` : P.verdict === "REGRESSING" ? `📉 ${who} has gone backwards.` : `➡️ ${who} is holding steady.`;
        const rk = P.rankMove > 0 ? `up from ${ordinal(P.ka.rank)} to ${ordinal(P.kc.rank)} in ${inLeague(data.league)}` : P.rankMove < 0 ? `down from ${ordinal(P.ka.rank)} to ${ordinal(P.kc.rank)} in ${inLeague(data.league)}` : `${ordinal(P.kc.rank)} in ${inLeague(data.league)} both seasons`;
        const pc = P.pcA !== null && P.pcC !== null ? ` Success rate ${P.pcA}% to ${P.pcC}%.` : "";
        return `${head}\n\n${d.title.charAt(0) + d.title.slice(1).toLowerCase()}: ${psFmtRate(sStat, P.ra)} to ${psFmtRate(sStat, P.rc)} ${unit} (${P.chg > 0 ? "+" : ""}${Math.round(P.chg)}%), ${rk}.${pc}${d.val(player) < d.val(prevMatch) && P.verdict === "PROGRESSING" ? "\n\nThe raw total looks smaller only because the season is young." : ""}\n\n${P.verdict === "PROGRESSING" ? "Real progress or just a hot start? 👇" : P.verdict === "REGRESSING" ? "Blip or a real decline? 👇" : "What do you make of it? 👇"}`;
      })()
    : "";
  const matches2 = players.filter(p => p.n && p.n.toLowerCase().includes(query2.trim().toLowerCase())).sort((a, b) => b.mn - a.mn).slice(0, 60);
  const player2 = players.find(p => `${p.n}|${p.tm}` === pick2);
  const cmpNote = player && player2 && data
    ? (() => {
        const keys = cmpKeys(player, player2).filter(k => !PS_NEUTRAL.includes(k));
        let wa = 0, wb = 0;
        const lines = keys.map(k => { const d = PS_STATS[k], x = d.val(player), y = d.val(player2); if (x === y) return null; const aw = d.dir === 1 ? x > y : x < y; aw ? wa++ : wb++; return null; });
        const lead = wa === wb ? "Dead level" : `${wa > wb ? player.n : player2.n} leads ${Math.max(wa, wb)} to ${Math.min(wa, wb)}`;
        const g = k => `${PS_STATS[k].show(PS_STATS[k].val(player))} v ${PS_STATS[k].show(PS_STATS[k].val(player2))}`;
        const [k1, k2] = player.pos === "Goalkeeper" && player2.pos === "Goalkeeper" ? ["saves", "conceded"] : ["goals", "assists"];
        return `⚔️ ${player.n} v ${player2.n}, ${data.league} this season\n\n${lead} on the key stats.\n${PS_STATS[k1].name}: ${g(k1)}\n${PS_STATS[k2].name}: ${g(k2)}\n\nWho would you pick? 👇`;
      })()
    : "";
  const profileNote = player && data
    ? (() => {
        const keys = psProfileKeys(player, profHide);
        const best = keys.map(k => ({ k, v: PS_STATS[k].val(player), rk: playerRank(players, k, player, minMins) })).filter(x => x.v > 0).sort((a, b) => a.rk.rank - b.rk.rank).slice(0, 3);
        const parts = best.map(x => `${ordinal(x.rk.rank)} for ${PS_STATS[x.k].name} (${PS_STATS[x.k].show(x.v)})`).join(", ");
        return `📊 ${player.n} (${player.tm}) in ${inLeague(data.league)}\n\n${player.ap} appearances, ${player.mn} minutes. ${parts}.\n\nWhere does he rank for you? 👇`;
      })()
    : "";
  const scale = typeof window !== "undefined" ? Math.min(1, (window.innerWidth - 32) / 1080) : 0.4;
  const inp = { background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", padding: "8px 10px", fontSize: 12, fontFamily: "inherit" };
  const cardW = 1080, cardH = mode === "board" ? 1350 : 1080;
  const ready = mode === "profile" ? !!player : mode === "compare" ? !!(player && player2) : mode === "seasons" ? !!(player && prevData) : rows.length > 0;
  const download = async () => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, mode === "profile" ? `deep433-player-${player.n.replace(/\W+/g, "-")}.png` : mode === "seasons" ? `deep433-${player.n.replace(/\W+/g, "-")}-${sStat}-season-v-season.png` : mode === "compare" ? `deep433-${player.n.replace(/\W+/g, "-")}-v-${player2.n.replace(/\W+/g, "-")}.png` : `deep433-players-${league}-${statKey}.png`, "#0b1220", false, 1); } catch { alert("Download failed"); }
    setDownloading(false);
  };
  const copy = async txt => { try { await navigator.clipboard.writeText(txt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };
  const shownNote = mode === "profile" ? profileNote : mode === "compare" ? cmpNote : mode === "seasons" ? seasonNote : note;
  const sel = { ...inp, flex: 1, minWidth: 140 };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Every player in a league, loaded once and kept for 24 hours (about 25 to 30 API requests the first time). After that, switching stats, positions and players is free.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select style={sel} value={league} onChange={e => setLeague(e.target.value)}>
          {SB_LEAGUES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <button onClick={() => { if (window.confirm("Refresh from the API? This uses about 25 to 30 requests.")) load(true); }} disabled={loading} style={{ ...inp, cursor: "pointer" }}>↻ Refresh</button>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        {[["board", "League top list"], ["profile", "Single player"], ["compare", "Compare two"], ["seasons", "This season v last"]].map(([m, l]) => (
          <button key={m} onClick={() => setMode(m)} style={{ ...inp, cursor: "pointer", borderColor: mode === m ? "#22c55e" : "#2a2a3a", color: mode === m ? "#22c55e" : "#f0f0f0" }}>{l}</button>
        ))}
      </div>
      {mode === "board" ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select style={sel} value={statKey} onChange={e => setStatKey(e.target.value)}>
            {PS_ORDER.map(k => <option key={k} value={k}>{PS_STATS[k].title}</option>)}
          </select>
          <select style={{ ...inp, width: 150 }} value={pos} onChange={e => setPos(e.target.value)}>
            {PS_POS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select style={{ ...inp, width: 90 }} value={count} onChange={e => setCount(Number(e.target.value))}>
            {[5, 8, 10, 15, 20].map(n => <option key={n} value={n}>Top {n}</option>)}
          </select>
          <select style={{ ...inp, width: 120 }} value={minMins} onChange={e => setMinMins(Number(e.target.value))}>
            {[0, 180, 360, 540, 720, 900].map(n => <option key={n} value={n}>{n}+ mins</option>)}
          </select>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder={mode === "compare" ? "Search player 1" : "Search a player"} value={query} onChange={e => setQuery(e.target.value)} />
          <select style={sel} value={pick} onChange={e => setPick(e.target.value)}>
            <option value="">{matches.length} players{query ? " found" : " (most minutes first)"}</option>
            {matches.map(p => <option key={`${p.n}|${p.tm}`} value={`${p.n}|${p.tm}`}>{p.n} · {p.tm}</option>)}
          </select>
          {mode === "profile" && <select style={{ ...inp, width: 120 }} value={minMins} onChange={e => setMinMins(Number(e.target.value))}>
            {[0, 180, 360, 540, 720, 900].map(n => <option key={n} value={n}>Rank vs {n}+ mins</option>)}
          </select>}
          {mode === "seasons" && (
            <>
              <select style={sel} value={sStat} onChange={e => setSStat(e.target.value)}>
                {PS_ORDER.map(k => <option key={k} value={k}>{PS_STATS[k].title}</option>)}
              </select>
              <select style={{ ...inp, width: 120 }} value={minMins} onChange={e => setMinMins(Number(e.target.value))}>
                {[0, 180, 360, 540, 720, 900].map(n => <option key={n} value={n}>Rank vs {n}+ mins</option>)}
              </select>
              <button onClick={() => { if (!prevData || window.confirm("Reload last season from the API? About 25 to 30 requests.")) loadPrev(!!prevData); }} disabled={prevLoading || !data} style={{ ...inp, cursor: "pointer", fontWeight: 700 }}>{prevLoading ? "Loading…" : prevData ? "↻ Reload last season" : "Load last season"}</button>
            </>
          )}
          {mode === "compare" && (
            <>
              <input style={{ ...inp, flex: 1, minWidth: 140 }} placeholder="Search player 2" value={query2} onChange={e => setQuery2(e.target.value)} />
              <select style={sel} value={pick2} onChange={e => setPick2(e.target.value)}>
                <option value="">Player 2: {matches2.length} players{query2 ? " found" : ""}</option>
                {matches2.map(p => <option key={`${p.n}|${p.tm}`} value={`${p.n}|${p.tm}`}>{p.n} · {p.tm}</option>)}
              </select>
            </>
          )}
        </div>
      )}
      {mode === "profile" && player && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "#94a3b8" }}>Stats on card (tap to remove):</span>
          {(player.pos === "Goalkeeper" ? PS_PROFILE_GK : PS_PROFILE).map(k => {
            const off = profHide.includes(k);
            return <button key={k} onClick={() => setProfHide(off ? profHide.filter(x => x !== k) : [...profHide, k])} style={{ ...inp, padding: "5px 9px", fontSize: 11, cursor: "pointer", fontWeight: 700, opacity: off ? 0.45 : 1, textDecoration: off ? "line-through" : "none", borderColor: off ? "#2a2a3a" : "#22c55e", color: off ? "#94a3b8" : "#22c55e" }}>{PS_STATS[k].title.split(" ").map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(" ")}</button>;
          })}
        </div>
      )}
      {mode === "board" && (def.needsMin || def.gk) && <div style={{ fontSize: 11, color: "#fbbf24" }}>This stat only counts players with {minMins}+ minutes, so part-timers don't top it.</div>}
      {mode === "seasons" && !prevData && !prevLoading && <div style={{ fontSize: 11, color: "#fbbf24" }}>Pick a player, then press "Load last season" (about 25 to 30 API requests once, then kept for 24 hours). Players who changed league won't have last season's numbers here.</div>}
      {mode === "seasons" && prevLoading && <div style={{ fontSize: 12, color: "#fbbf24" }}>Loading last season… can take 10 to 20 seconds.</div>}
      {mode === "seasons" && prevErr && <div style={{ fontSize: 12, color: "#f87171" }}>{prevErr}</div>}
      {mode === "seasons" && player && prevData && !prevMatch && <div style={{ fontSize: 12, color: "#fbbf24" }}>{player.n} has no {data.league} numbers last season, so the card shows this season only.</div>}
      {mode === "seasons" && prevData?.missingPages?.length > 0 && <div style={{ fontSize: 12, color: "#f87171" }}>Warning: {prevData.missingPages.length} page(s) of last season's players failed, so ranks could be off. Press Reload.</div>}
      {loading && <div style={{ fontSize: 12, color: "#fbbf24" }}>Loading players… the first time for a league can take 10 to 20 seconds.</div>}
      {err && <div style={{ fontSize: 12, color: "#f87171" }}>{err}</div>}
      {data && data.missingPages?.length > 0 && <div style={{ fontSize: 12, color: "#f87171" }}>Warning: {data.missingPages.length} page(s) of players failed to load (about {data.missingPages.length * 20} players missing), so some ranks could be wrong. Wait a minute and press Refresh.</div>}
      {data && <div style={{ fontSize: 11, color: "#94a3b8" }}>{players.length} players · data from {new Date(data.generatedAt).toLocaleString("en-GB")}</div>}
      {ready && (
        <>
          <div style={{ width: cardW * scale, height: cardH * scale, margin: "0 auto", overflow: "hidden", borderRadius: 12 }}>
            <div style={{ width: cardW, height: cardH, transform: `scale(${scale})`, transformOrigin: "top left" }}>
              {mode === "seasons"
                ? <PlayerSeasonCard league={data.league} season={data.season} calendar={data.calendar} cur={player} prev={prevMatch} curAll={players} prevAll={prevPlayers} statKey={sStat} minMins={minMins} />
                : mode === "compare"
                ? <PlayerCompareCard league={data.league} season={data.season} calendar={data.calendar} a={player} b={player2} />
                : mode === "profile"
                ? <PlayerProfileCard league={data.league} season={data.season} calendar={data.calendar} player={player} players={players} minMins={minMins} hide={profHide} />
                : <PlayerBoardCard league={data.league} statKey={statKey} rows={rows} season={data.season} calendar={data.calendar} minMins={minMins} pos={pos} />}
            </div>
          </div>
          <div style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }} aria-hidden="true">
            {mode === "seasons"
              ? <PlayerSeasonCard cardRef={cardRef} league={data.league} season={data.season} calendar={data.calendar} cur={player} prev={prevMatch} curAll={players} prevAll={prevPlayers} statKey={sStat} minMins={minMins} />
              : mode === "compare"
              ? <PlayerCompareCard cardRef={cardRef} league={data.league} season={data.season} calendar={data.calendar} a={player} b={player2} />
              : mode === "profile"
              ? <PlayerProfileCard cardRef={cardRef} league={data.league} season={data.season} calendar={data.calendar} player={player} players={players} minMins={minMins} hide={profHide} />
              : <PlayerBoardCard cardRef={cardRef} league={data.league} statKey={statKey} rows={rows} season={data.season} calendar={data.calendar} minMins={minMins} pos={pos} />}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#22c55e,#16a34a)", border: "none", borderRadius: 8, color: "#04120a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "10px 14px" }}>{downloading ? "Generating..." : "⬇ Download card"}</button>
            <button onClick={() => copy(shownNote)} style={{ ...inp, cursor: "pointer", fontWeight: 700 }}>{copied ? "Copied ✓" : "Copy note"}</button>
          </div>
          <textarea readOnly value={shownNote} style={{ ...inp, minHeight: 140 }} />
        </>
      )}
    </div>
  );
}

// ───────── STAT OF THE DAY (standard card, data from /api/stat-board) ─────────
const SB_LEAGUES = [
  ["pl", "Premier League"], ["championship", "Championship"], ["laliga", "La Liga"], ["seriea", "Serie A"],
  ["bundesliga", "Bundesliga"], ["ligue1", "Ligue 1"], ["ucl", "Champions League"], ["uel", "Europa League"],
  ["uecl", "Conference League"], ["scotprem", "Scottish Premiership"], ["primeiraliga", "Primeira Liga (Portugal)"],
  ["eredivisie", "Eredivisie (Netherlands)"], ["belgianpro", "Belgian Pro League"], ["superlig", "Süper Lig (Turkey)"],
  ["superleaguegr", "Super League Greece"], ["austrianbl", "Austrian Bundesliga"], ["swisssl", "Swiss Super League"],
  ["danishsl", "Danish Superliga"], ["eliteserien", "Eliteserien (Norway)"], ["czechfl", "Czech First League"],
  ["croatiahnl", "Croatian HNL"], ["serbiasl", "Serbian SuperLiga"], ["ukraine", "Ukrainian Premier League"],
  ["ligue2", "Ligue 2"], ["bundesliga2", "2. Bundesliga"], ["serieb", "Serie B"], ["segunda", "Segunda División"], ["npfl", "NPFL (Nigeria)"],
];
// "2026/27" for a season that spans two years, plain "2026" for a calendar-year league.
const seasonText = (season, calendar) => (calendar ? String(season) : `${season}/${String((season + 1) % 100).padStart(2, "0")}`);
const pg = (v, n) => (n ? (v / n).toFixed(1) : "0.0");
// dir: 1 = highest first, -1 = lowest first. val() is the ranked number, sub() the small line under it.
const SB_STATS = {
  attack:   { title: "BEST ATTACK", unit: "goals scored", dir: 1, val: t => t.goalsFor, sub: t => `${pg(t.goalsFor, t.played)} per game`, tie: t => -t.played, verb: "have scored the most goals" },
  defence:  { title: "BEST DEFENCE", unit: "goals conceded", dir: -1, val: t => t.goalsAgainst, sub: t => `${pg(t.goalsAgainst, t.played)} per game`, tie: t => t.played, verb: "have conceded the fewest goals" },
  clean:    { title: "CLEAN SHEET KINGS", unit: "clean sheets", dir: 1, val: t => t.cleanSheets, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have the most clean sheets" },
  late:     { title: "LATE GOAL SPECIALISTS", unit: "goals after the 75th minute", dir: 1, val: t => t.lateGoalsFor, sub: t => `${t.goalsFor ? Math.round((t.lateGoalsFor / t.goalsFor) * 100) : 0}% of their goals`, tie: t => -t.played, verb: "have scored the most goals after the 75th minute" },
  early:    { title: "SLOW STARTERS", unit: "goals conceded in the first 15", dir: 1, val: t => t.earlyGoalsAgainst, sub: t => `${t.goalsAgainst ? Math.round((t.earlyGoalsAgainst / t.goalsAgainst) * 100) : 0}% of goals conceded`, tie: t => -t.played, verb: "have conceded the most goals in the first 15 minutes" },
  lateConc: { field: "lateGoalsAgainst", title: "LATE GOALS CONCEDED", unit: "goals conceded after the 75th minute", dir: 1, val: t => t.lateGoalsAgainst || 0, sub: t => `${t.goalsAgainst ? Math.round(((t.lateGoalsAgainst || 0) / t.goalsAgainst) * 100) : 0}% of goals conceded`, tie: t => -t.played, verb: "have conceded the most goals after the 75th minute" },
  stoppage: { field: "stoppageGoalsFor", title: "STOPPAGE TIME GOALS", unit: "goals scored from the 91st minute", dir: 1, val: t => t.stoppageGoalsFor || 0, sub: t => `${t.goalsFor ? Math.round(((t.stoppageGoalsFor || 0) / t.goalsFor) * 100) : 0}% of their goals`, tie: t => -t.played, verb: "have scored the most goals in stoppage time" },
  preHt:    { field: "preHtGoalsAgainst", title: "LEAKY BEFORE THE BREAK", unit: "goals conceded from the 31st to the 45th minute", dir: 1, val: t => t.preHtGoalsAgainst || 0, sub: t => `${t.goalsAgainst ? Math.round(((t.preHtGoalsAgainst || 0) / t.goalsAgainst) * 100) : 0}% of goals conceded`, tie: t => -t.played, verb: "have conceded the most goals just before half-time" },
  restart:  { field: "restartGoalsAgainst", title: "LEAKY AFTER THE BREAK", unit: "goals conceded from the 46th to the 60th minute", dir: 1, val: t => t.restartGoalsAgainst || 0, sub: t => `${t.goalsAgainst ? Math.round(((t.restartGoalsAgainst || 0) / t.goalsAgainst) * 100) : 0}% of goals conceded`, tie: t => -t.played, verb: "have conceded the most goals just after half-time" },
  // Half-time boards: built from the finished match list (half-time and full-time scores), no extra requests.
  htTrail:  { needsFx: true, title: "TRAILING AT HALF-TIME", unit: "games losing at the break", dir: 1, val: t => t.htTrail || 0, sub: t => `${t.played ? Math.round(((t.htTrail || 0) / t.played) * 100) : 0}% of their games`, tie: t => -t.played, verb: "have trailed at half-time the most" },
  htDrop:   { needsFx: true, title: "THROWN AWAY LEADS", unit: "points lost from half-time leads", dir: 1, val: t => t.htDropPts || 0, sub: t => `from ${t.htLed || 0} half-time leads`, tie: t => -(t.htLed || 0), verb: "have lost the most points from half-time leads" },
  htComeback: { needsFx: true, title: "SECOND-HALF COMEBACKS", unit: "points won after trailing at half-time", dir: 1, val: t => t.htComebackPts || 0, sub: t => `from ${t.htTrail || 0} half-time deficits`, tie: t => -(t.htTrail || 0), verb: "have won the most points after trailing at half-time" },
  yellow:   { title: "MOST BOOKED", unit: "yellow cards", dir: 1, val: t => t.yellow, sub: t => `${pg(t.yellow, t.played)} per game`, tie: t => -t.played, verb: "have picked up the most yellow cards" },
  red:      { title: "MOST RED CARDS", unit: "red cards", dir: 1, val: t => t.red || 0, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have had the most players sent off" },
  home:     { title: "BEST HOME RECORD", unit: "home points", dir: 1, val: t => t.homePoints, sub: t => `from ${t.homePlayed} home games`, tie: t => t.homePlayed, verb: "have the best home record" },
  // Per-game versions, used on the two-team preview so a side with fewer games isn't ranked behind on raw points.
  homePpg:  { title: "HOME POINTS PER GAME", unit: "points per game", dir: 1, val: t => t.homePlayed ? Math.round(100 * t.homePoints / t.homePlayed) / 100 : 0, sub: t => `${t.homePoints} points from ${t.homePlayed} home games`, tie: t => -t.homePlayed, verb: "have the best home points per game" },
  awayPpg:  { title: "AWAY POINTS PER GAME", unit: "points per game", dir: 1, val: t => t.awayPlayed ? Math.round(100 * t.awayPoints / t.awayPlayed) / 100 : 0, sub: t => `${t.awayPoints} points from ${t.awayPlayed} away games`, tie: t => -t.awayPlayed, verb: "have the best away points per game" },
  away:     { title: "BEST AWAY RECORD", unit: "away points", dir: 1, val: t => t.awayPoints, sub: t => `from ${t.awayPlayed} away games`, tie: t => t.awayPlayed, verb: "have the best away record" },
  blank:    { title: "STRUGGLE TO SCORE", unit: "games without a goal", dir: 1, val: t => t.failedToScore, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have failed to score in the most games" },
  streak:   { title: "LONGEST WINNING RUN", unit: "wins in a row", dir: 1, val: t => t.winStreak, sub: t => `${t.played} played`, tie: t => -t.played, verb: "have the longest winning run" },
  // Shot boards: added up from every finished match (loaded once, then kept in the browser).
  shotsFor:   { needsShots: true, title: "MOST SHOTS", unit: "shots taken", dir: 1, val: t => t.shotsFor || 0, sub: t => `${t.shotsOnFor || 0} on target`, tie: t => -t.played, verb: "have taken the most shots" },
  shotsOnFor: { needsShots: true, title: "MOST SHOTS ON TARGET", unit: "shots on target", dir: 1, val: t => t.shotsOnFor || 0, sub: t => `${t.shotsFor ? Math.round(((t.shotsOnFor || 0) / t.shotsFor) * 100) : 0}% of ${t.shotsFor || 0} shots`, tie: t => -t.played, verb: "have had the most shots on target" },
  shotsAgainst: { needsShots: true, title: "FEWEST SHOTS FACED", unit: "shots faced", dir: -1, val: t => t.shotsAgainst || 0, sub: t => `${pg(t.shotsAgainst || 0, t.played)} per game`, tie: t => t.played, verb: "have faced the fewest shots" },
  shotsOnAgainst: { needsShots: true, title: "FEWEST SHOTS ON TARGET FACED", unit: "shots on target faced", dir: -1, val: t => t.shotsOnAgainst || 0, sub: t => `${pg(t.shotsOnAgainst || 0, t.played)} per game`, tie: t => t.played, verb: "have faced the fewest shots on target" },
  // VAR boards: built from the match events feed (loaded once, then kept in the browser).
  varGoalsOut:  { needsVar: true, title: "GOALS RULED OUT BY VAR", unit: "goals disallowed after VAR review", dir: 1, val: t => t.varDis || 0, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have had the most goals ruled out by VAR" },
  varGoalsAgainst: { needsVar: true, title: "VAR SAVED THEM", unit: "opposition goals ruled out by VAR", dir: 1, val: t => t.varAgainst || 0, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have seen the most opposition goals ruled out by VAR" },
  varPens:      { needsVar: true, title: "VAR PENALTIES", unit: "penalties confirmed after VAR review", dir: 1, val: t => t.varPen || 0, sub: t => `in ${t.played} games`, tie: t => -t.played, verb: "have had the most penalties confirmed by VAR" },
  varBusy:      { needsVar: true, title: "VAR INTERVENTIONS", unit: "VAR interventions in their games", dir: 1, val: t => t.varAll || 0, sub: t => varTypesText(t.varTypes) || `${pg(t.varAll || 0, t.played)} per game`, tie: t => -t.played, verb: "have had the most VAR decisions" },
};
// Groups and search words for the stat picker, so a board can be found in two taps or by typing.
const SB_GROUPS = [
  ["Attack & Defence", ["attack", "defence", "clean", "blank", "shotsFor", "shotsOnFor", "shotsAgainst", "shotsOnAgainst"]],
  ["Timing", ["late", "stoppage", "early", "lateConc", "preHt", "restart"]],
  ["Half-time", ["htTrail", "htDrop", "htComeback"]],
  ["Discipline", ["yellow", "red"]],
  ["Home & Away", ["home", "away"]],
  ["Runs", ["streak"]],
  ["VAR", ["varGoalsOut", "varGoalsAgainst", "varPens", "varBusy"]],
];
const SB_WORDS = {
  attack: "goals scored best attack", defence: "goals conceded best defence", clean: "clean sheets shutout",
  blank: "failed to score struggle goalless", shotsFor: "shots attempts total shots most shots", shotsOnFor: "shots on target accuracy sot", shotsAgainst: "shots faced conceded fewest shots defence", shotsOnAgainst: "shots on target faced keeper tested", late: "late goals 75 clutch last minute winner", early: "slow starters early conceded first 15 minutes",
  lateConc: "late goals conceded 75 collapse last minute", stoppage: "stoppage time injury time added time 90+ last gasp", preHt: "before half time 31 45 conceded",
  restart: "after half time second half restart 46 60 conceded", htTrail: "half time losing behind trailing going behind", htDrop: "half time leads thrown away dropped points blown",
  htComeback: "comeback second half fight back recovered", yellow: "yellow cards booked bookings discipline", red: "red cards sent off dismissals",
  home: "home record points fortress", away: "away record points travel", streak: "winning run streak form", varGoalsOut: "var goals disallowed ruled out",
  varGoalsAgainst: "var saved opposition goals ruled out", varPens: "var penalties", varBusy: "var interventions decisions",
};
const SB_ORDER = ["attack", "defence", "clean", "shotsFor", "shotsOnFor", "shotsAgainst", "shotsOnAgainst", "late", "early", "lateConc", "stoppage", "preHt", "restart", "htTrail", "htDrop", "htComeback", "yellow", "red", "home", "away", "blank", "streak", "varGoalsOut", "varGoalsAgainst", "varPens", "varBusy"];

// Turn the saved VAR events into per-team counts. Goal and penalty wording is matched loosely (cancel/disallow/confirm)
// so small differences in the feed's detail text do not matter.
// Plain-English label for one VAR event, so the card can say what the interventions were for.
function varLabel(detail) {
  const d = String(detail || "").toLowerCase();
  if (/goal/.test(d) && /(cancel|disallow)/.test(d)) return "goal ruled out";
  if (/goal/.test(d) && /confirm/.test(d)) return "goal checked";
  if (/penalty/.test(d) && /confirm/.test(d)) return "penalty given";
  if (/penalty/.test(d) && /(cancel|no |not )/.test(d)) return "penalty overturned";
  if (/card/.test(d)) return "card review";
  return d ? d.replace(/\s+/g, " ").trim() : "other";
}
function varTypesText(types) {
  const e = Object.entries(types || {}).sort((a, b) => b[1] - a[1]);
  if (!e.length) return "";
  return e.slice(0, 3).map(([k, v]) => `${v} ${k}`).join(" · ");
}
// Keeps only matches where both teams are in the league table: qualifying and play-off rounds are always against teams that are not.
const tableOnly = (fixtures, teams) => { const names = new Set((teams || []).map(t => t.team)); return fixtures.filter(f => names.has(f.h) && names.has(f.a)); };
// Half-time boards: points lost from half-time leads, points won from half-time deficits, games trailing at the break.
function aggregateHT(fixtures) {
  const by = {};
  const row = n => (by[n] = by[n] || { htTrail: 0, htLed: 0, htDropPts: 0, htComebackPts: 0 });
  fixtures.forEach(f => {
    const [h1, a1] = f.ht || [], [h2, a2] = f.ft || [];
    if ([h1, a1, h2, a2].some(v => v == null)) return;
    [[f.h, h1, a1, h2, a2], [f.a, a1, h1, a2, h2]].forEach(([name, myHt, oppHt, myFt, oppFt]) => {
      if (!name) return;
      const pts = myFt > oppFt ? 3 : myFt === oppFt ? 1 : 0, r = row(name);
      if (myHt > oppHt) { r.htLed++; r.htDropPts += 3 - pts; }
      if (myHt < oppHt) { r.htTrail++; r.htComebackPts += pts; }
    });
  });
  return by;
}
function aggregateVar(fixtures, events) {
  const by = {}, seen = {};
  const bump = (team, k) => { if (!team) return; (by[team] = by[team] || { varDis: 0, varAgainst: 0, varPen: 0, varAll: 0, varTypes: {} })[k]++; };
  fixtures.forEach(f => {
    const ev = events[f.id];
    if (!ev) return;
    const nameOf = id => (id === f.hid ? f.h : id === f.aid ? f.a : null);
    ev.forEach(e => {
      const d = String(e.d || "").toLowerCase();
      seen[e.d || "(blank)"] = (seen[e.d || "(blank)"] || 0) + 1;
      const team = nameOf(e.t), opp = team === f.h ? f.a : team === f.a ? f.h : null;
      bump(team, "varAll");
      if (team) { const lb = varLabel(e.d); by[team].varTypes[lb] = (by[team].varTypes[lb] || 0) + 1; }
      if (/goal/.test(d) && /(cancel|disallow)/.test(d)) { bump(team, "varDis"); bump(opp, "varAgainst"); }
      if (/penalty/.test(d) && /confirm/.test(d)) bump(team, "varPen");
    });
  });
  return { by, seen };
}

function rankTeams(teamsIn, key, n) {
  const def = SB_STATS[key];
  // Teams the API gave only table-level data for (thin) can still be ranked on boards built from the table or from matches.
  const thinOk = def.needsVar || def.needsFx || def.needsShots || ["attack", "defence", "home", "away", "homePpg", "awayPpg", "clean", "blank"].includes(key);
  // Stats the API mixes qualifying matches into cannot be corrected, so those teams are left out of such boards.
  const teams = thinOk ? teamsIn : teamsIn.filter(t => !t.thin && !t.qualMix);
  const sorted = [...teams].sort((a, b) => (def.val(b) - def.val(a)) * def.dir || def.tie(a) - def.tie(b));
  let end = Math.min(n, sorted.length);
  // Everyone level with the last team shown is included too, so nobody tied is left off the card.
  const tieCap = n >= 99 ? sorted.length : 14;
  while (end < sorted.length && end < tieCap && def.val(sorted[end]) === def.val(sorted[end - 1])) end++;
  const rows = sorted.slice(0, end);
  // Equal values share a rank number.
  let rank = 0, prev = null;
  return rows.map((t, i) => {
    const v = def.val(t);
    if (v !== prev) { rank = i + 1; prev = v; }
    return { rank, team: t.team, logo: t.logo, v, sub: def.sub(t) };
  });
}

function StatBoardCard({ cardRef, league, statKey, rows, season, calendar }) {
  const def = SB_STATS[statKey];
  const G = "#22c55e";
  const max = Math.max(1, ...rows.map(r => r.v));
  const min = Math.min(...rows.map(r => r.v));
  const lowerIsBetter = def.dir === -1;
  // Rows shrink a little when ties add extra teams, so the card always fits.
  // More than 12 teams switches to two columns so a whole league fits on one card.
  const cols = rows.length > 12 ? 2 : 1;
  const perCol = Math.max(1, Math.ceil(rows.length / cols));
  // The title always sits on one line (long ones are scaled down), so the header height is fixed and the
  // rows can never run into the footer. VAR boards carry a small VAR badge, which takes a little extra height.
  const titleSize = Math.max(44, Math.min(76, Math.floor(952 / (def.title.length * 0.7))));
  const rowsBudget = def.needsVar ? 900 : 960;
  const rowH = Math.min(98, Math.floor(rowsBudget / perCol) - 8);
  const f = rowH / 98;
  const showSub = rowH >= 64;
  const wide = cols === 1;
  const chunks = cols === 1 ? [rows] : [rows.slice(0, perCol), rows.slice(perCol)];
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1350, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "#0b1220", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: -260, left: 140, width: 800, height: 800, borderRadius: "50%", background: "radial-gradient(circle, rgba(34,197,94,0.20), rgba(34,197,94,0) 65%)" }} />
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "30px 64px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontWeight: 900, fontSize: 36, letterSpacing: 2 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ fontSize: 20, color: "#9fb0c8", letterSpacing: 3, textTransform: "uppercase" }}>Stat of the day</div>
      </div>
      <div style={{ position: "relative", textAlign: "center", marginTop: 30, padding: "0 64px" }}>
        <div style={{ fontSize: 30, letterSpacing: 4, textTransform: "uppercase", fontWeight: 900 }}><span style={{ color: "#fff" }}>{league}</span><span style={{ color: G, fontWeight: 800 }}> · {seasonText(season, calendar)}</span></div>
        {def.needsVar && (
          <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
            {/* VAR screen icon: a monitor with the letters VAR, plain boxes so it downloads cleanly */}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <div style={{ width: 92, height: 50, boxSizing: "border-box", border: `4px solid ${G}`, borderRadius: 10, background: "#0f2a1c", color: G, fontWeight: 900, fontSize: 30, letterSpacing: 3, lineHeight: "42px", textAlign: "center" }}>VAR</div>
              <div style={{ width: 8, height: 7, background: G }} />
              <div style={{ width: 40, height: 5, background: G, borderRadius: 3 }} />
            </div>
          </div>
        )}
        <div style={{ fontSize: titleSize, lineHeight: 1.02, fontWeight: 900, letterSpacing: -1, marginTop: 10, whiteSpace: "nowrap" }}>{def.title}</div>
        <div style={{ fontSize: 26, color: "#9fb0c8", marginTop: 12, fontWeight: 600 }}>{def.unit}</div>
      </div>
      <div style={{ position: "relative", margin: "30px 64px 0", display: "flex", gap: 14, alignItems: "flex-start" }}>
        {chunks.map((chunk, ci) => (
          <div key={ci} style={{ flex: 1, minWidth: 0 }}>
            {chunk.map((r, i) => {
              const frac = lowerIsBetter ? (r.v === 0 ? 1 : Math.max(0.18, min / r.v)) : r.v / max;
              const top = r.rank === 1;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", height: rowH, marginBottom: 8, background: top ? "rgba(34,197,94,0.14)" : "#121b2e", border: `1.5px solid ${top ? G : "#1f2d47"}`, borderRadius: wide ? 18 : 14, padding: wide ? "0 22px" : "0 12px", boxSizing: "border-box", overflow: "hidden", position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.round(frac * 100)}%`, background: top ? "rgba(34,197,94,0.18)" : "rgba(99,102,241,0.14)" }} />
                  <div style={{ position: "relative", width: wide ? 56 : 40, fontSize: Math.round((wide ? 38 : 30) * f), fontWeight: 900, color: top ? G : "#9fb0c8", flexShrink: 0 }}>{r.rank}</div>
                  <div style={{ position: "relative", width: Math.round(rowH * 0.66), height: Math.round(rowH * 0.66), marginRight: wide ? 18 : 10, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {r.logo && <img src={r.logo} alt="" crossOrigin="anonymous" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />}
                  </div>
                  <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: Math.max(16, Math.round((wide ? 36 : 29) * f)), fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.team}</div>
                    {showSub && <div style={{ fontSize: Math.max(14, Math.round((wide ? 20 : 16) * f)), color: "#9fb0c8", fontWeight: 600, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.sub}</div>}
                  </div>
                  <div style={{ position: "relative", fontSize: Math.max(20, Math.round((wide ? 54 : 40) * f)), fontWeight: 900, color: top ? G : "#fff", marginLeft: 8, flexShrink: 0 }}>{r.v}</div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 64, right: 64, bottom: 20, textAlign: "center", fontSize: 21, color: "#9fb0c8" }}>Season stats so far · only on <b style={{ color: G }}>Deep433</b></div>
    </div>
  );
}

const ordinal = n => { const v = n % 100; return n + (["th", "st", "nd", "rd"][(v - 20) % 10] || ["th", "st", "nd", "rd"][v] || "th"); };

// Home side's home record and away side's away record for the stats that have a home/away split, shown on the two-team card.
const VENUE = {
  attack: { home: t => t.homeGoalsFor, away: t => t.awayGoalsFor, text: (v, n, s) => `${v} goals in ${n} ${s} games` },
  defence: { home: t => t.homeGoalsAgainst, away: t => t.awayGoalsAgainst, text: (v, n, s) => `${v} conceded in ${n} ${s} games` },
  clean: { home: t => t.homeCleanSheets, away: t => t.awayCleanSheets, text: (v, n, s) => `${v} clean sheets in ${n} ${s} games` },
  blank: { home: t => t.homeFailedToScore, away: t => t.awayFailedToScore, text: (v, n, s) => `${v} without a goal in ${n} ${s} games` },
};
// Two teams head to head on one stat, for a match preview. Kick-off and bookmaker odds are optional.
// Compact 1080 x 1080 card. Kept to plain colours, borders and shadows so html2canvas draws it faithfully.
function TwoTeamStatCard({ cardRef, league, season, calendar, statKey, a, b, total, ko, odds }) {
  const mixed = statKey === "home" || statKey === "away"; // home side shows home record, away side shows away record
  const def = mixed ? { ...SB_STATS.home, title: "HOME v AWAY RECORD", unit: "points per game" } : SB_STATS[statKey];
  const G = "#22c55e", GOLD = "#E8C766", MUTED = "#8fa3c0";
  const level = mixed ? a.v === b.v : a.rank === b.rank;
  const aWin = level || (mixed ? a.v > b.v : a.rank < b.rank), bWin = level || (mixed ? b.v > a.v : b.rank < a.rank);
  const gap = Math.abs(a.v - b.v);
  const hasOdds = odds && (odds.h || odds.d || odds.a);
  const ven = mixed ? null : VENUE[statKey];
  const venueLine = (t, side) => {
    const v = ven && ven[side](t), n = t[side + "Played"];
    return v == null || n == null ? null : `${side === "home" ? "At home" : "Away"}: ${ven.text(v, n, side)}`;
  };
  const Panel = ({ t, win, side }) => (
    <div style={{ flex: 1, minWidth: 0, textAlign: "center", padding: "26px 14px 24px", borderRadius: 28, boxSizing: "border-box", background: win ? "linear-gradient(180deg, rgba(34,197,94,0.20), rgba(34,197,94,0.06))" : "linear-gradient(180deg, rgba(148,163,184,0.10), rgba(148,163,184,0.03))", border: `1.5px solid ${win ? "rgba(34,197,94,0.75)" : "rgba(148,163,184,0.22)"}`, boxShadow: win ? "0 10px 40px rgba(34,197,94,0.18)" : "0 10px 30px rgba(0,0,0,0.25)" }}>
      <div style={{ height: ven ? 104 : 124, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {t.logo && <img src={t.logo} alt="" crossOrigin="anonymous" style={{ maxWidth: ven ? 104 : 124, maxHeight: ven ? 104 : 124, objectFit: "contain" }} />}
      </div>
      <div style={{ fontSize: 33, fontWeight: 800, letterSpacing: 0.5, marginTop: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.team}</div>
      <div style={{ fontSize: 112, lineHeight: 1, fontWeight: 900, letterSpacing: -2, marginTop: 6, color: win ? G : "#f1f5f9" }}>{mixed ? Number(t.v).toFixed(2) : t.v}</div>
      <div style={{ fontSize: 22, color: MUTED, fontWeight: 600, letterSpacing: 1, marginTop: 4 }}>{t.sub}</div>
      {venueLine(t, side) && <div style={{ fontSize: 21, color: GOLD, fontWeight: 800, marginTop: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{venueLine(t, side)}</div>}
      <div style={{ display: "inline-block", marginTop: 16, padding: "9px 22px", borderRadius: 999, fontSize: 19, fontWeight: 900, letterSpacing: 3, textTransform: "uppercase", background: win ? G : "transparent", color: win ? "#04120a" : "#cbd5e1", border: win ? "none" : "1.5px solid rgba(148,163,184,0.4)" }}>{mixed ? (t.side === "at home" ? "Home record" : "Away record") : `${ordinal(t.rank)} in the league`}</div>
    </div>
  );
  return (
    <div ref={cardRef} style={{ width: 1080, height: 1080, boxSizing: "border-box", position: "relative", overflow: "hidden", background: "linear-gradient(180deg, #0a1020 0%, #0b1426 55%, #08101d 100%)", color: "#fff", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 5, background: "linear-gradient(90deg, #22c55e, #E8C766, #22c55e)" }} />
      <div style={{ position: "absolute", top: -300, left: 190, width: 700, height: 700, borderRadius: "50%", background: "radial-gradient(circle, rgba(34,197,94,0.20), rgba(34,197,94,0) 65%)" }} />

      <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "34px 64px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover", border: "2px solid rgba(232,199,102,0.7)" }} />
          <div style={{ fontWeight: 900, fontSize: 32, letterSpacing: 3 }}>DEEP<span style={{ color: G }}>433</span></div>
        </div>
        <div style={{ fontSize: 18, color: GOLD, letterSpacing: 5, textTransform: "uppercase", fontWeight: 700 }}>Stat of the day</div>
      </div>

      <div style={{ position: "relative", textAlign: "center", marginTop: 26, padding: "0 64px" }}>
        <div style={{ fontSize: 60, lineHeight: 1, fontWeight: 900, letterSpacing: 1, color: "#fff" }}>{league}</div>
        <div style={{ fontSize: 20, color: GOLD, letterSpacing: 6, textTransform: "uppercase", fontWeight: 700, marginTop: 10 }}>{seasonText(season, calendar)}</div>
        <div style={{ fontSize: 46, lineHeight: 1, fontWeight: 900, letterSpacing: 2, marginTop: 16, color: G }}>{def.title}</div>
        <div style={{ width: 90, height: 3, background: GOLD, margin: "14px auto 0", borderRadius: 2 }} />
        <div style={{ fontSize: 34, fontWeight: 800, marginTop: 16, color: "#f1f5f9" }}>
          {a.team} <span style={{ color: MUTED, fontWeight: 500, padding: "0 6px" }}>v</span> {b.team}
          {ko ? <span style={{ color: GOLD, fontWeight: 800 }}> · {ko}</span> : null}
        </div>
        <div style={{ fontSize: 20, color: MUTED, marginTop: 8, fontWeight: 600, letterSpacing: 3, textTransform: "uppercase" }}>{def.unit}</div>
      </div>

      <div style={{ position: "relative", display: "flex", gap: 28, margin: "26px 64px 0" }}>
        <Panel t={a} win={aWin} side="home" />
        <Panel t={b} win={bWin} side="away" />
        <div style={{ position: "absolute", left: "50%", top: "50%", marginLeft: -30, marginTop: -30, width: 60, height: 60, borderRadius: "50%", background: "#0a1020", border: `2px solid ${GOLD}`, color: GOLD, fontSize: 20, fontWeight: 900, letterSpacing: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>VS</div>
      </div>

      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 18, margin: "22px 64px 0" }}>
        <div style={{ flex: 1, height: 1, background: "rgba(232,199,102,0.35)" }} />
        <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 3, textTransform: "uppercase", color: "#e2e8f0" }}>{gap === 0 ? "Level on this stat" : `${mixed ? gap.toFixed(2) : gap} apart · ${def.unit}`}</div>
        <div style={{ flex: 1, height: 1, background: "rgba(232,199,102,0.35)" }} />
      </div>

      {hasOdds && (
        <div style={{ position: "relative", display: "flex", margin: "20px 64px 0", borderRadius: 20, border: "1.5px solid rgba(232,199,102,0.45)", background: "rgba(232,199,102,0.06)", overflow: "hidden" }}>
          {[[a.team, odds.h], ["Draw", odds.d], [b.team, odds.a]].map(([l, v], i) => (
            <div key={i} style={{ flex: 1, minWidth: 0, textAlign: "center", padding: "14px 6px 12px", borderLeft: i ? "1px solid rgba(232,199,102,0.3)" : "none" }}>
              <div style={{ fontSize: 17, color: MUTED, fontWeight: 700, letterSpacing: 3, textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l}</div>
              <div style={{ fontSize: 33, fontWeight: 900, color: GOLD, marginTop: 4 }}>{v || "-"}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ position: "absolute", left: 64, right: 64, bottom: 22, textAlign: "center", fontSize: 18, color: MUTED, letterSpacing: 1.5 }}>{hasOdds ? "Bookmaker average odds · " : ""}Season stats so far · only on <b style={{ color: G }}>Deep433</b></div>
    </div>
  );
}

function StatBoardGraphic() {
  const cardRef = useRef(null);
  const [league, setLeague] = useState("pl");
  const [statKey, setStatKey] = useState("attack");
  const [count, setCount] = useState(99);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState("table"); // "table" = whole league, "two" = two teams head to head
  const [teamA, setTeamA] = useState("");
  const [teamB, setTeamB] = useState("");
  const [ko, setKo] = useState("");
  const [oddsH, setOddsH] = useState("");
  const [oddsD, setOddsD] = useState("");
  const [oddsA, setOddsA] = useState("");
  const [pulling, setPulling] = useState(false);
  const [pullMsg, setPullMsg] = useState("");
  const [varMsg, setVarMsg] = useState("");
  const varBusy = useRef(false);
  const [sbCat, setSbCat] = useState("All");
  const [sbQuery, setSbQuery] = useState("");
  const [sbRecent, setSbRecent] = useState(() => { try { return JSON.parse(localStorage.getItem("d433_sb_recent") || "[]").filter(k => SB_STATS[k]); } catch { return []; } });
  const pickStat = k => {
    setStatKey(k);
    const next = [k, ...sbRecent.filter(x => x !== k)].slice(0, 3);
    setSbRecent(next);
    try { localStorage.setItem("d433_sb_recent", JSON.stringify(next)); } catch {}
  };
  const sbCats = ["All", ...(sbRecent.length ? ["Recent"] : []), ...SB_GROUPS.map(g => g[0])];
  const sbShown = (() => {
    const q = sbQuery.trim().toLowerCase();
    if (q) return SB_ORDER.filter(k => q.split(/\s+/).every(w => (SB_STATS[k].title + " " + SB_STATS[k].unit + " " + SB_WORDS[k]).toLowerCase().includes(w)));
    if (sbCat === "Recent") return sbRecent;
    if (sbCat === "All") return SB_ORDER;
    return (SB_GROUPS.find(g => g[0] === sbCat) || [0, SB_ORDER])[1];
  })();

  // VAR events: one list call, then 30 matches at a time. Each finished match is kept in the browser for good,
  // so after the first load only new matches cost API requests.
  const loadVar = async () => {
    if (varBusy.current || !data?.teams?.length) return;
    varBusy.current = true;
    const lsKey = `d433_var_${league}_${data.season}`;
    try {
      setVarMsg("Loading VAR data…");
      const lres = await fetch(`/api/stat-board?type=var&leagueId=${league}`);
      const list = await lres.json();
      if (!lres.ok) throw new Error(list.error || "Could not load matches");
      // An old stat-board.js ignores type=var and answers with the normal team table, which has no match list.
      if (!Array.isArray(list.fixtures)) throw new Error("the server file stat-board.js is out of date, so it cannot return matches. Deploy the latest stat-board.js and reload");
      const fixtures = tableOnly(list.fixtures, data.teams);
      if (!fixtures.length) throw new Error("the API returned no finished matches for this league and season");
      let cache = {};
      try { cache = JSON.parse(localStorage.getItem(lsKey) || "{}").events || {}; } catch {}
      const pending = fixtures.filter(f => !(f.id in cache)).map(f => f.id);
      let failedCount = 0;
      for (let i = 0; i < pending.length; i += 30) {
        setVarMsg(`Loading VAR data… ${Math.min(i, pending.length)} of ${pending.length} new matches`);
        const r = await fetch(`/api/stat-board?type=var&leagueId=${league}&ids=${pending.slice(i, i + 30).join(",")}&t=${Date.now()}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Could not load VAR events");
        Object.assign(cache, j.events || {});
        failedCount += (j.failed || []).length;
        try { localStorage.setItem(lsKey, JSON.stringify({ events: cache })); } catch {}
      }
      const { by, seen } = aggregateVar(fixtures, cache);
      const total = Object.values(seen).reduce((a, b) => a + b, 0);
      setData(d => d && ({ ...d, varReady: true, varFixtures: fixtures.length, varFailed: failedCount, varSeen: seen, teams: d.teams.map(t => ({ ...t, varDis: 0, varAgainst: 0, varPen: 0, varAll: 0, ...(by[t.team] || {}) })) }));
      setVarMsg(total ? "" : `Checked ${fixtures.length} finished matches and the API returned no VAR events for any of them. It may not record VAR for this league, so this board would be empty.`);
    } catch (e) { setVarMsg("Could not load VAR data: " + e.message); }
    varBusy.current = false;
  };
  useEffect(() => { if (SB_STATS[statKey]?.needsVar && data?.teams?.length && !data.varReady) loadVar(); /* eslint-disable-next-line */ }, [statKey, league, data?.generatedAt]);

  const loadFx = async () => {
    if (varBusy.current || !data?.teams?.length) return;
    varBusy.current = true;
    try {
      setVarMsg("Loading half-time scores…");
      const lres = await fetch(`/api/stat-board?type=var&leagueId=${league}&t=${Date.now()}`);
      const list = await lres.json();
      if (!lres.ok) throw new Error(list.error || "Could not load matches");
      if (!Array.isArray(list.fixtures) || (list.fixtures.length && !list.fixtures[0].ht)) throw new Error("the server file stat-board.js is out of date, so it has no half-time scores. Deploy the latest stat-board.js and reload");
      if (!list.fixtures.length) throw new Error("the API returned no finished matches for this league and season");
      const by = aggregateHT(tableOnly(list.fixtures, data.teams));
      setData(d => d && ({ ...d, fxReady: true, fxFixtures: list.fixtures.length, teams: d.teams.map(t => ({ ...t, htTrail: 0, htLed: 0, htDropPts: 0, htComebackPts: 0, ...(by[t.team] || {}) })) }));
      setVarMsg("");
    } catch (e) { setVarMsg("Could not load half-time data: " + e.message); }
    varBusy.current = false;
  };
  useEffect(() => { if (SB_STATS[statKey]?.needsFx && data?.teams?.length && !data.fxReady) loadFx(); /* eslint-disable-next-line */ }, [statKey, league, data?.generatedAt]);

  const loadShotsBoard = async () => {
    if (varBusy.current || !data?.teams?.length) return;
    varBusy.current = true;
    const lsKey = `d433_shotsboard_${league}_${data.season}`;
    try {
      setVarMsg("Loading shots data…");
      const lres = await fetch(`/api/stat-board?type=var&leagueId=${league}`);
      const list = await lres.json();
      if (!lres.ok) throw new Error(list.error || "Could not load matches");
      if (!Array.isArray(list.fixtures)) throw new Error("the server file stat-board.js is out of date. Deploy the latest stat-board.js and reload");
      const fixtures = tableOnly(list.fixtures, data.teams);
      if (!fixtures.length) throw new Error("the API returned no finished matches for this league and season");
      let cache = {};
      try { cache = JSON.parse(localStorage.getItem(lsKey) || "{}"); } catch {}
      const pending = fixtures.filter(f => !(f.id in cache)).map(f => f.id);
      let failedCount = 0;
      for (let i = 0; i < pending.length; i += 12) {
        setVarMsg(`Loading shots data… ${Math.min(i, pending.length)} of ${pending.length} new matches`);
        const r = await fetch(`/api/stat-board?type=var&kind=shots&leagueId=${league}&ids=${pending.slice(i, i + 12).join(",")}&t=${Date.now()}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Could not load shots");
        if (!j.shots) throw new Error("the server file stat-board.js is out of date. Deploy the latest stat-board.js and reload");
        Object.assign(cache, j.shots);
        failedCount += (j.failed || []).length;
        try { localStorage.setItem(lsKey, JSON.stringify(cache)); } catch {}
      }
      const by = {};
      const row = n => (by[n] = by[n] || { shotsFor: 0, shotsOnFor: 0, shotsAgainst: 0, shotsOnAgainst: 0, shotGames: 0 });
      fixtures.forEach(f => {
        const c = cache[f.id]; if (!c || !c[f.hid] || !c[f.aid]) return;
        const [hs, ho] = c[f.hid], [as, ao] = c[f.aid];
        const h = row(f.h), a = row(f.a);
        h.shotsFor += hs; h.shotsOnFor += ho; h.shotsAgainst += as; h.shotsOnAgainst += ao; h.shotGames++;
        a.shotsFor += as; a.shotsOnFor += ao; a.shotsAgainst += hs; a.shotsOnAgainst += ho; a.shotGames++;
      });
      setData(d => d && ({ ...d, shotsReady: true, shotsFailed: failedCount, teams: d.teams.map(t => ({ ...t, shotsFor: 0, shotsOnFor: 0, shotsAgainst: 0, shotsOnAgainst: 0, shotGames: 0, ...(by[t.team] || {}) })) }));
      setVarMsg(failedCount ? `${failedCount} matches had no shots data from the API, so those teams' totals may be a little low.` : "");
    } catch (e) { setVarMsg("Could not load shots data: " + e.message); }
    varBusy.current = false;
  };
  useEffect(() => { if (SB_STATS[statKey]?.needsShots && data?.teams?.length && !data.shotsReady) loadShotsBoard(); /* eslint-disable-next-line */ }, [statKey, league, data?.generatedAt]);

  // Finds the fixture for the two chosen teams, then fills in kick-off and bookmaker-average odds.
  // Costs 1 request for the fixture list (cached for a few minutes) and 1 for the odds.
  const pullFixture = async () => {
    if (!teamA || !teamB || teamA === teamB) return;
    setPulling(true); setPullMsg("");
    try {
      const r = await fetch(`/api/fixtures?leagueId=${league}`);
      const d = await r.json();
      const list = d.fixtures || [];
      let f = list.find(x => x.home === teamA && x.away === teamB);
      let swapped = false;
      if (!f) { f = list.find(x => x.home === teamB && x.away === teamA); swapped = !!f; }
      if (!f) { setPullMsg("No fixture between these two teams in the next few weeks in this league. Enter the kick-off and odds by hand."); setPulling(false); return; }
      if (swapped) { setTeamA(teamB); setTeamB(teamA); }
      const dt = new Date(f.kickoff);
      const time = dt.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
      const dayKey = x => x.toLocaleDateString("en-GB", { timeZone: "Europe/London" });
      const isToday = dayKey(dt) === dayKey(new Date());
      setKo(isToday ? `${time} UK` : `${dt.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" })} · ${time} UK`);
      let msg = swapped ? "Kick-off found (teams swapped so the home side is first). " : "Kick-off found. ";
      try {
        const o = await (await fetch(`/api/fixture-data?type=odds&fixtureId=${f.fixtureId}`)).json();
        if (o && o.available && o.implied) {
          const dec = o.odds || {};
          const fmt = (pct, price) => `${pct}%${typeof price === "number" ? ` · ${price.toFixed(2)}` : ""}`;
          setOddsH(fmt(o.implied.home, dec.home)); setOddsD(fmt(o.implied.draw, dec.draw)); setOddsA(fmt(o.implied.away, dec.away));
          msg += "Odds found (bookmaker average).";
        } else {
          setOddsH(""); setOddsD(""); setOddsA("");
          msg += "No odds from the API for this match, so the odds bar is hidden. You can type them in.";
        }
      } catch { msg += "Could not load odds."; }
      setPullMsg(msg);
    } catch (e) { setPullMsg("Could not load the fixture: " + e.message); }
    setPulling(false);
  };

  const load = async (force) => {
    setLoading(true); setErr("");
    const lsKey = `d433_statboard_v2_${league}`;
    try {
      if (!force) {
        const c = JSON.parse(localStorage.getItem(lsKey) || "null");
        if (c && Date.now() - c.t < 3 * 3600 * 1000) { setData(c.data); setLoading(false); return; }
      }
    } catch {}
    try {
      // Refresh adds a timestamp so it skips the shared cache (this costs about 20 API requests).
      const res = await fetch(`/api/stat-board?leagueId=${league}${force ? `&t=${Date.now()}` : ""}`);
      const json = await res.json();
      if (!res.ok || json.available === false) {
        setData(null); setErr(json.error ? `${json.error}${json.detail ? ": " + json.detail : ""}` : "No stats available for this league yet.");
      } else {
        setData(json);
        try { localStorage.setItem(lsKey, JSON.stringify({ t: Date.now(), data: json })); } catch {}
      }
    } catch (e) { setData(null); setErr("Could not load stats: " + e.message); }
    setLoading(false);
  };
  useEffect(() => { load(false); /* eslint-disable-next-line */ }, [league]);

  const def = SB_STATS[statKey];
  const stale = !!def.field && !!data?.teams?.length && data.teams.every(t => t[def.field] === undefined);
  const ready = !stale && (!def.needsVar || !!data?.varReady) && (!def.needsFx || !!data?.fxReady) && (!def.needsShots || !!data?.shotsReady);
  const rows = ready && data?.teams?.length ? rankTeams(data.teams, statKey, count) : [];
  const note = rows.length && data
    ? (() => {
        const top = rows.filter(r => r.rank === 1).map(r => r.team);
        const who = top.length > 1 ? top.join(" and ") : top[0];
        return `📊 ${def.title.charAt(0) + def.title.slice(1).toLowerCase()} in ${inLeague(data.league)}\n\n${who} ${def.verb}: ${rows[0].v} ${def.unit}${top.length > 1 ? " each" : ""} (${rows[0].sub}).\n\n${data.teams.length === rows.length ? `Every team in ${inLeague(data.league)} is on the card` : `Everyone in the top ${rows.length} is on the card`} 👇`;
      })()
    : "";
  const allRanked = ready && data?.teams?.length ? rankTeams(data.teams, statKey, 99) : [];
  const mixedRank = statKey === "home" || statKey === "away";
  const homeRanked = mixedRank && data?.teams?.length ? rankTeams(data.teams, "homePpg", 99) : [];
  const awayRanked = mixedRank && data?.teams?.length ? rankTeams(data.teams, "awayPpg", 99) : [];
  const rowA = mixedRank ? (() => { const r = homeRanked.find(x => x.team === teamA); return r && { ...r, side: "at home" }; })() : allRanked.find(r => r.team === teamA);
  const rowB = mixedRank ? (() => { const r = awayRanked.find(x => x.team === teamB); return r && { ...r, side: "away" }; })() : allRanked.find(r => r.team === teamB);
  const twoReady = mode === "two" && rowA && rowB && rowA.team !== rowB.team;
  const twoNote = twoReady
    ? (mixedRank
      ? `📊 Home v away record in ${inLeague(data.league)}\n\n${rowA.team} at home: ${rowA.v.toFixed(2)} points per game (${rowA.sub})\n${rowB.team} away: ${rowB.v.toFixed(2)} points per game (${rowB.sub})\n\nDoes this decide ${ko ? "tonight's game" : "the game"}? Drop your scoreline 👇`
      : `📊 ${def.title.charAt(0) + def.title.slice(1).toLowerCase()} in ${inLeague(data.league)}\n\n${rowA.team}: ${rowA.v} ${def.unit} (${rowA.sub}), ${ordinal(rowA.rank)}\n${rowB.team}: ${rowB.v} ${def.unit} (${rowB.sub}), ${ordinal(rowB.rank)}\n\nDoes this decide ${ko ? "tonight's game" : "the game"}? Drop your scoreline 👇`)
    : "";
  const scale = typeof window !== "undefined" ? Math.min(1, (window.innerWidth - 32) / 1080) : 0.4;
  const inp = { background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", padding: "8px 10px", fontSize: 12, fontFamily: "inherit" };
  const download = async () => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, `deep433-stat-${league}-${statKey}.png`, "#0b1220", false, 1); } catch { alert("Download failed"); }
    setDownloading(false);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Pick a league and a stat. Stats are loaded once per league and kept for 24 hours (about 20 API requests the first time), so switching stats is free.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select style={{ ...inp, flex: 1, minWidth: 150 }} value={league} onChange={e => setLeague(e.target.value)}>
          {SB_LEAGUES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <select style={{ ...inp, width: 90 }} value={count} onChange={e => setCount(Number(e.target.value))}>
          <option value={99}>All teams</option>
          {[5, 8, 10].map(n => <option key={n} value={n}>Top {n}</option>)}
        </select>
        <button onClick={() => { if (window.confirm("Refresh from the API? This uses about 20 requests.")) load(true); }} disabled={loading} style={{ ...inp, cursor: "pointer" }}>↻ Refresh</button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <input style={inp} value={sbQuery} onChange={e => setSbQuery(e.target.value)} placeholder="Search stats: late, comeback, VAR, half-time…" />
        {!sbQuery && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {sbCats.map(c => (
              <button key={c} onClick={() => setSbCat(c)} style={{ padding: "4px 10px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: "1px solid " + (sbCat === c ? "#fbbf24" : "#334155"), background: sbCat === c ? "#fbbf24" : "transparent", color: sbCat === c ? "#0b0b13" : "#e2e8f0", fontWeight: sbCat === c ? 700 : 500 }}>{c === "Recent" ? "⏱ Recent" : c}</button>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {sbShown.length ? sbShown.map(k => (
            <button key={k} onClick={() => pickStat(k)} style={{ padding: "5px 10px", borderRadius: 8, fontSize: 12, cursor: "pointer", border: "1px solid " + (statKey === k ? "#fbbf24" : "#334155"), background: statKey === k ? "rgba(251,191,36,0.15)" : "#0f172a", color: statKey === k ? "#fbbf24" : "#e2e8f0", fontWeight: statKey === k ? 700 : 500 }}>{SB_STATS[k].title}</button>
          )) : <div style={{ fontSize: 12, color: "#94a3b8" }}>No stat matches "{sbQuery}".</div>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        {[["table", "Whole league"], ["two", "Two teams (match preview)"]].map(([m, l]) => (
          <button key={m} onClick={() => setMode(m)} style={{ ...inp, cursor: "pointer", borderColor: mode === m ? "#22c55e" : "#2a2a3a", color: mode === m ? "#22c55e" : "#f0f0f0" }}>{l}</button>
        ))}
      </div>
      {mode === "two" && data?.teams?.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[["Home team", teamA, setTeamA], ["Away team", teamB, setTeamB]].map(([ph, v, set]) => (
            <select key={ph} style={{ ...inp, flex: 1, minWidth: 140 }} value={v} onChange={e => set(e.target.value)}>
              <option value="">{ph}</option>
              {[...data.teams].map(t => t.team).sort().map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          ))}
          <button onClick={pullFixture} disabled={pulling || !teamA || !teamB || teamA === teamB} style={{ ...inp, cursor: "pointer", fontWeight: 700, color: "#22c55e", borderColor: "#22c55e" }}>{pulling ? "Pulling…" : "⚡ Pull kick-off and odds"}</button>
          <input style={{ ...inp, width: 150 }} placeholder="Kick-off (e.g. 20:00 UK)" value={ko} onChange={e => setKo(e.target.value)} />
          <input style={{ ...inp, flex: 1, minWidth: 110 }} placeholder="Home odds (56% · 1.69)" value={oddsH} onChange={e => setOddsH(e.target.value)} />
          <input style={{ ...inp, flex: 1, minWidth: 110 }} placeholder="Draw (24% · 4.03)" value={oddsD} onChange={e => setOddsD(e.target.value)} />
          <input style={{ ...inp, flex: 1, minWidth: 110 }} placeholder="Away odds (20% · 4.83)" value={oddsA} onChange={e => setOddsA(e.target.value)} />
        </div>
      )}
      {mode === "two" && pullMsg && <div style={{ fontSize: 12, color: "#e2e8f0" }}>{pullMsg}</div>}
      {data?.qualMix > 0 && !(def.needsVar || def.needsFx || def.needsShots || ["attack", "defence", "home", "away", "clean", "blank"].includes(statKey)) && <div style={{ fontSize: 12, color: "#f59e0b" }}>⚠ {data.qualMix} teams are left out of this board because the API adds their qualifying matches to this stat. Played, goals, clean sheets, home and away, and the shot boards are rebuilt from league-stage matches and include every team.</div>}
      {data?.missing?.length > 0 && <div style={{ fontSize: 12, color: "#f59e0b" }}>⚠ {data.missing.length} team(s) could not be loaded and are missing from this table: {data.missing.join(", ")}. Press Refresh to try again before posting.</div>}
      {data && data.expected && data.teams.length < data.expected && !(data.missing?.length) && <div style={{ fontSize: 12, color: "#f59e0b" }}>⚠ Only {data.teams.length} of {data.expected} teams loaded. Press Refresh before posting.</div>}
      {loading && <div style={{ fontSize: 12, color: "#9fb0c8" }}>Loading stats…</div>}
      {err && <div style={{ fontSize: 12, color: "#f87171" }}>{err}</div>}
      {stale && <div style={{ fontSize: 12, color: "#f59e0b" }}>This stat is missing from the saved data. Deploy the latest stat-board.js, then press Refresh to reload this league (about 20 API requests).</div>}
      {(SB_STATS[statKey]?.needsVar || SB_STATS[statKey]?.needsFx || SB_STATS[statKey]?.needsShots) && varMsg && <div style={{ fontSize: 12, color: "#f59e0b" }}>{varMsg}</div>}
      {SB_STATS[statKey]?.needsVar && data?.varReady && (
        <div style={{ fontSize: 11, color: "#9fb0c8" }}>
          VAR data from {data.varFixtures} finished matches. Event types seen: {Object.entries(data.varSeen || {}).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"}.
          {data.varFailed > 0 && <span style={{ color: "#f59e0b" }}> {data.varFailed} match(es) failed to load, reopen this stat to retry.</span>}
          {" "}Check one known match before posting.
        </div>
      )}
      {data?.generatedAt && <div style={{ fontSize: 11, color: "#9fb0c8" }}>Data from {new Date(data.generatedAt).toLocaleString("en-GB")} · {data.teams.length} teams{data.cupFix ? " · league-stage fix live" : ""}</div>}
      {mode === "two" && !twoReady && data && <div style={{ fontSize: 12, color: "#9fb0c8" }}>Pick two different teams to build the card.</div>}
      {twoReady && (
        <>
          <div style={{ width: 1080 * scale, height: 1080 * scale, margin: "0 auto", overflow: "hidden", borderRadius: 12 }}>
            <div style={{ width: 1080, height: 1080, transform: `scale(${scale})`, transformOrigin: "top left" }}><TwoTeamStatCard league={data.league} season={data.season} calendar={data.calendar} statKey={statKey} a={{ ...rowA, logo: data.teams.find(t => t.team === rowA.team)?.logo }} b={{ ...rowB, logo: data.teams.find(t => t.team === rowB.team)?.logo }} total={allRanked.length} ko={ko} odds={{ h: oddsH, d: oddsD, a: oddsA }} /></div>
          </div>
          <div style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }} aria-hidden="true"><TwoTeamStatCard cardRef={cardRef} league={data.league} season={data.season} calendar={data.calendar} statKey={statKey} a={{ ...rowA, logo: data.teams.find(t => t.team === rowA.team)?.logo }} b={{ ...rowB, logo: data.teams.find(t => t.team === rowB.team)?.logo }} total={allRanked.length} ko={ko} odds={{ h: oddsH, d: oddsD, a: oddsA }} /></div>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#22c55e,#16a34a)", border: "none", borderRadius: 8, color: "#04120a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "10px 14px" }}>{downloading ? "Generating..." : "⬇ Download two-team card"}</button>
          <textarea readOnly value={twoNote} style={{ ...inp, minHeight: 130, width: "100%", boxSizing: "border-box" }} />
          <button onClick={() => { try { navigator.clipboard.writeText(twoNote); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }} style={{ ...inp, cursor: "pointer" }}>{copied ? "Copied ✓" : "Copy note"}</button>
        </>
      )}
      {mode === "table" && rows.length > 0 && (
        <>
          <div style={{ width: 1080 * scale, height: 1350 * scale, margin: "0 auto", overflow: "hidden", borderRadius: 12 }}>
            <div style={{ width: 1080, height: 1350, transform: `scale(${scale})`, transformOrigin: "top left" }}><StatBoardCard league={data.league} statKey={statKey} rows={rows} season={data.season} calendar={data.calendar} /></div>
          </div>
          <div style={{ position: "fixed", left: -20000, top: 0, pointerEvents: "none" }} aria-hidden="true"><StatBoardCard cardRef={cardRef} league={data.league} statKey={statKey} rows={rows} season={data.season} calendar={data.calendar} /></div>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#22c55e,#16a34a)", border: "none", borderRadius: 8, color: "#04120a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "10px 14px" }}>{downloading ? "Generating..." : "⬇ Download stat card"}</button>
          <textarea readOnly value={note} style={{ ...inp, minHeight: 110, width: "100%", boxSizing: "border-box" }} />
          <button onClick={() => { try { navigator.clipboard.writeText(note); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }} style={{ ...inp, cursor: "pointer" }}>{copied ? "Copied ✓" : "Copy note"}</button>
        </>
      )}
    </div>
  );
}

function NoticeBoardGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [title, setTitle] = useState("This Week on Deep433");
  const NUM_SLOTS = 10;
  // Each entry: { type, fixture } — fixture is the full object FixturePicker
  // returns (home, away, homeLogo, awayLogo, date, kickoff, leagueLabel),
  // not free text, so crest, date/time, and league all come from real data.
  const [entries, setEntries] = useState(Array(NUM_SLOTS).fill(null).map(() => ({ type: "live", fixture: null })));
  const [pickingSlot, setPickingSlot] = useState(null);

  const updateEntry = (i, patch) => {
    setEntries(prev => prev.map((e, idx) => idx === i ? { ...e, ...patch } : e));
  };

  const filledEntries = entries.filter(e => e.fixture);

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-notice-board.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const TYPE_META = {
    live: { icon: "🎙️", label: "Live Space", color: "#4ade80" },
    offline: { icon: "📋", label: "Offline Prediction", color: "#818cf8" },
  };

  const formatKickoff = (fixture) => {
    if (!fixture?.kickoff) return fixture?.date || "";
    const d = new Date(fixture.kickoff);
    const datePart = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    const timePart = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return `${datePart} · ${timePart}`;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Build the week's schedule — up to 10 real fixtures, each tagged as a live Space prediction match or an offline (X-only) prediction. Crest, date, time, and league all pull from real fixture data.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {entries.map((entry, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid #23232f", paddingBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, width: 18, flexShrink: 0 }}>{i + 1}.</span>
              <select
                value={entry.type}
                onChange={e => updateEntry(i, { type: e.target.value })}
                style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: TYPE_META[entry.type].color, fontSize: 12, padding: "9px 6px", outline: "none", fontFamily: "inherit", flexShrink: 0 }}
              >
                <option value="live">🎙️ Live Space</option>
                <option value="offline">📋 Offline</option>
              </select>
              {entry.fixture ? (
                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, padding: "6px 10px" }}>
                  {entry.fixture.homeLogo && <img src={entry.fixture.homeLogo} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />}
                  <span style={{ fontSize: 13, color: "#f0f0f0", fontWeight: 700, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.fixture.home} vs {entry.fixture.away}</span>
                  {entry.fixture.awayLogo && <img src={entry.fixture.awayLogo} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} />}
                  <button onClick={() => setPickingSlot(pickingSlot === i ? null : i)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontSize: 11, padding: "3px 8px", flexShrink: 0 }}>Change</button>
                </div>
              ) : (
                <button onClick={() => setPickingSlot(pickingSlot === i ? null : i)} style={{ flex: 1, background: "#1a1a24", border: "1.5px dashed #2a2a3a", borderRadius: 8, color: "#94a3b8", cursor: "pointer", fontSize: 13, padding: "9px 12px", fontFamily: "inherit", textAlign: "left" }}>
                  {pickingSlot === i ? "Pick a fixture below..." : "+ Add fixture"}
                </button>
              )}
            </div>
            {pickingSlot === i && (
              <div style={{ marginLeft: 26 }}>
                <FixturePicker onSelect={(f) => { updateEntry(i, { fixture: f }); setPickingSlot(null); }} />
              </div>
            )}
          </div>
        ))}
      </div>

      {filledEntries.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 22px 30px" }}>
              <div style={{ textAlign: "center", marginBottom: 22 }}>
                <span style={{
                  fontSize: 24, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.2,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>📌 {title}</span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {filledEntries.map((e, idx) => {
                  const meta = TYPE_META[e.type];
                  const f = e.fixture;
                  return (
                    <div key={idx} style={{
                      display: "flex", alignItems: "center", gap: 12, flexWrap: "nowrap",
                      background: `${meta.color}14`, border: `1.5px solid ${meta.color}44`,
                      borderRadius: 10, padding: "12px 16px",
                    }}>
                      <span style={{ fontSize: 20, flexShrink: 0 }}>{meta.icon}</span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 10, color: meta.color, fontWeight: 900, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>
                          {meta.label}{f.leagueLabel ? ` · ${f.leagueLabel}` : ""}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                          {f.homeLogo && <img src={f.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 20, height: 20, objectFit: "contain", flexShrink: 0 }} />}
                          <span style={{ fontSize: 14, color: "#f0f0f0", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.home} vs {f.away}</span>
                          {f.awayLogo && <img src={f.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 20, height: 20, objectFit: "contain", flexShrink: 0 }} />}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#e2e8f0", fontWeight: 700 }}>{formatKickoff(f)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ textAlign: "center", marginTop: 20 }}>
                <span style={{ fontSize: 11.5, color: "#e2e8f0", fontWeight: 700 }}>Predict smartly. Look closely at the stats.</span>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function AwardRaceGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [title, setTitle] = useState("Award Race — Season Numbers");
  const NUM_SLOTS = 10;

  const [searches, setSearches] = useState(Array(NUM_SLOTS).fill(""));
  const [suggestions, setSuggestions] = useState(Array(NUM_SLOTS).fill([]));
  const [teams, setTeams] = useState(Array(NUM_SLOTS).fill(null));
  const [squads, setSquads] = useState(Array(NUM_SLOTS).fill([]));
  const [playerIds, setPlayerIds] = useState(Array(NUM_SLOTS).fill(""));
  const [players, setPlayers] = useState(Array(NUM_SLOTS).fill(null));
  const [loadingSlot, setLoadingSlot] = useState(null);

  const searchTeam = async (query, i) => {
    setSearches(prev => prev.map((s, idx) => idx === i ? query : s));
    if (query.length < 3) {
      setSuggestions(prev => prev.map((s, idx) => idx === i ? [] : s));
      return;
    }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(prev => prev.map((s, idx) => idx === i ? (d.teams || []) : s));
    } catch {}
  };

  const selectTeam = async (t, i) => {
    setLoadingSlot(i);
    setTeams(prev => prev.map((x, idx) => idx === i ? t : x));
    setSuggestions(prev => prev.map((x, idx) => idx === i ? [] : x));
    setSearches(prev => prev.map((x, idx) => idx === i ? t.name : x));
    setPlayerIds(prev => prev.map((x, idx) => idx === i ? "" : x));
    setPlayers(prev => prev.map((x, idx) => idx === i ? null : x));
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquads(prev => prev.map((x, idx) => idx === i ? (d.players || []) : x));
    } catch {}
    setLoadingSlot(null);
  };

  const selectPlayer = async (playerId, i) => {
    setPlayerIds(prev => prev.map((x, idx) => idx === i ? playerId : x));
    const squadPlayer = squads[i].find(p => String(p.id) === String(playerId));
    if (!squadPlayer) return;
    setLoadingSlot(i);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=2026`);
      const d = await r.json();
      if (d.available) {
        setPlayers(prev => prev.map((x, idx) => idx === i ? d : x));
      }
    } catch {}
    setLoadingSlot(null);
  };

  const filledPlayers = players.filter(Boolean);

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-award-race.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Compare up to 10 named nominees on real season numbers. Search each one's team, pick them from the squad, their season stats load automatically.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title (e.g. Goalkeeper of the Year — Season Numbers)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {Array.from({ length: NUM_SLOTS }).map((_, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid #23232f", paddingBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, width: 18, flexShrink: 0 }}>{i + 1}.</span>
              <div style={{ position: "relative", flex: 1 }}>
                <input
                  value={searches[i]}
                  onChange={e => searchTeam(e.target.value, i)}
                  placeholder="Search their team..."
                  style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
                />
                {suggestions[i]?.length > 0 && (
                  <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
                    {suggestions[i].map(t => (
                      <div key={t.id} onClick={() => selectTeam(t, i)} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                        {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                        {t.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {teams[i] && (
              <select
                value={playerIds[i]}
                onChange={e => selectPlayer(e.target.value, i)}
                style={{ marginLeft: 26, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
              >
                <option value="">{squads[i].length ? "— Select player —" : "Loading squad..."}</option>
                {squads[i].map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            {loadingSlot === i && <span style={{ marginLeft: 26, fontSize: 11, color: "#94a3b8" }}>Loading...</span>}
          </div>
        ))}
      </div>

      {filledPlayers.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 20px 28px" }}>
              <div style={{ textAlign: "center", marginBottom: 22 }}>
                <span style={{
                  fontSize: 22, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>🏆 {title}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {filledPlayers.map((p, idx) => (
                  <div key={idx} style={{ display: "flex", alignItems: "center", gap: 12, background: "#13131f", border: "1px solid #23232f", borderRadius: 10, padding: "10px 14px", flexWrap: "nowrap" }}>
                    {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                    <div style={{ minWidth: 0, flex: "0 0 120px" }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: "#94a3b8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.team}</div>
                    </div>
                    <div style={{ display: "flex", gap: 10, flex: 1, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      {(p.position === "Goalkeeper") ? (
                        <>
                          <StatChip label="Saves" value={p.saves} />
                          <StatChip label="Conceded" value={p.goalsConceded} />
                          <StatChip label="Apps" value={p.appearances} />
                        </>
                      ) : (
                        <>
                          <StatChip label="Goals" value={p.goals} />
                          <StatChip label="Assists" value={p.assists} />
                          <StatChip label="Rating" value={p.rating != null ? parseFloat(p.rating).toFixed(1) : null} />
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function StatChip({ label, value }) {
  if (value == null) return null;
  return (
    <div style={{ textAlign: "center" }}>
      <div style={{ fontSize: 16, fontWeight: 900, color: "#4ade80" }}>{value}</div>
      <div style={{ fontSize: 10, color: "#94a3b8", textTransform: "uppercase" }}>{label}</div>
    </div>
  );
}

// ─── WEEKLY PICKS RESULTS (same up to 10 picks, hit/miss marked) ────────────
// Companion to WeeklyPicksGraphic, posted after the matches conclude —
// re-enter (or paste) the same picks and mark each one correct or missed,
// with a running tally shown on the card.
// Extracted to a real top-level component instead of being defined inside
// WeeklyPicksGraphic/WeeklyPicksResultsGraphic — a component defined inside
// another component's function body gets recreated on every render, which
// makes React treat it as a brand new component each time and forces a
// full unmount + remount of its DOM, including its <input>. That's exactly
// why typing a single character into this search box lost focus straight
// away: the input was being torn down and rebuilt after every keystroke.
function CrestSearch({ i, slot, team, search, suggestions, onSearch, onSelect }) {
  return (
    <div style={{ position: "relative", flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {team?.logo && <img src={team.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain", flexShrink: 0 }} />}
        <input
          value={search}
          onChange={e => onSearch(e.target.value, i, slot)}
          placeholder={slot === 1 ? "Team 1 crest (optional)..." : "Team 2 crest (optional)..."}
          style={{ flex: 1, background: "#141420", border: "1px solid #23232f", borderRadius: 6, color: "#e2e8f0", fontSize: 12, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
        />
      </div>
      {suggestions?.length > 0 && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
          {suggestions.map(t => (
            <div key={t.id} onClick={() => onSelect(t, i, slot)} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
              {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
              {t.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function WeeklyPicksResultsGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [title, setTitle] = useState("This Week's Results");
  const [picks, setPicks] = useState(Array(10).fill(""));
  const [hits, setHits] = useState(Array(10).fill(null)); // null = not set, true = hit, false = miss
  const [teams1, setTeams1] = useState(Array(10).fill(null));
  const [teamSearches1, setTeamSearches1] = useState(Array(10).fill(""));
  const [teamSuggestions1, setTeamSuggestions1] = useState(Array(10).fill([]));
  const [teams2, setTeams2] = useState(Array(10).fill(null));
  const [teamSearches2, setTeamSearches2] = useState(Array(10).fill(""));
  const [teamSuggestions2, setTeamSuggestions2] = useState(Array(10).fill([]));

  const updatePick = (i, value) => {
    setPicks(prev => prev.map((p, idx) => idx === i ? value : p));
  };
  const toggleHit = (i, value) => {
    setHits(prev => prev.map((h, idx) => idx === i ? value : h));
  };

  const searchTeamFor = async (query, i, slot) => {
    const setSearches = slot === 1 ? setTeamSearches1 : setTeamSearches2;
    const setSuggestions = slot === 1 ? setTeamSuggestions1 : setTeamSuggestions2;
    setSearches(prev => prev.map((s, idx) => idx === i ? query : s));
    if (query.length < 3) {
      setSuggestions(prev => prev.map((s, idx) => idx === i ? [] : s));
      return;
    }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(prev => prev.map((s, idx) => idx === i ? (d.teams || []) : s));
    } catch {}
  };

  const selectTeamFor = (team, i, slot) => {
    const setTeamsX = slot === 1 ? setTeams1 : setTeams2;
    const setSearches = slot === 1 ? setTeamSearches1 : setTeamSearches2;
    const setSuggestions = slot === 1 ? setTeamSuggestions1 : setTeamSuggestions2;
    setTeamsX(prev => prev.map((t, idx) => idx === i ? team : t));
    setSearches(prev => prev.map((s, idx) => idx === i ? team.name : s));
    setSuggestions(prev => prev.map((s, idx) => idx === i ? [] : s));
  };

  const filledPicks = picks
    .map((p, i) => ({ n: i + 1, text: p, hit: hits[i], team1: teams1[i], team2: teams2[i] }))
    .filter(p => p.text.trim());
  const scored = filledPicks.filter(p => p.hit !== null);
  const correctCount = filledPicks.filter(p => p.hit === true).length;

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-weekly-results.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Re-enter this week's picks, mark each one ✅ correct or ❌ missed, post once the matches have concluded. Optionally attach both teams' crests to each pick.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {picks.map((pick, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid #23232f", paddingBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 13, color: "#818cf8", fontWeight: 800, width: 20, flexShrink: 0 }}>{i + 1}.</span>
              <input
                value={pick}
                onChange={e => updatePick(i, e.target.value)}
                placeholder={`Pick ${i + 1}`}
                style={{ flex: 1, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
              />
              <button onClick={() => toggleHit(i, hits[i] === true ? null : true)} style={{ background: hits[i] === true ? "#4ade8022" : "none", border: `1.5px solid ${hits[i] === true ? "#4ade80" : "#2a2a3a"}`, borderRadius: 6, color: hits[i] === true ? "#4ade80" : "#666", cursor: "pointer", fontSize: 16, padding: "6px 10px", flexShrink: 0 }}>✅</button>
              <button onClick={() => toggleHit(i, hits[i] === false ? null : false)} style={{ background: hits[i] === false ? "#f8717122" : "none", border: `1.5px solid ${hits[i] === false ? "#f87171" : "#2a2a3a"}`, borderRadius: 6, color: hits[i] === false ? "#f87171" : "#666", cursor: "pointer", fontSize: 16, padding: "6px 10px", flexShrink: 0 }}>❌</button>
            </div>
            <div style={{ display: "flex", gap: 8, marginLeft: 28 }}>
              <CrestSearch i={i} slot={1} team={teams1[i]} search={teamSearches1[i]} suggestions={teamSuggestions1[i]} onSearch={searchTeamFor} onSelect={selectTeamFor} />
              <CrestSearch i={i} slot={2} team={teams2[i]} search={teamSearches2[i]} suggestions={teamSuggestions2[i]} onSearch={searchTeamFor} onSelect={selectTeamFor} />
            </div>
            {teams1[i] && teams2[i] && (
              <select
                onChange={e => { if (e.target.value) updatePick(i, e.target.value); e.target.value = ""; }}
                value=""
                style={{ marginLeft: 28, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#818cf8", fontSize: 12, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
              >
                <option value="">Quick fill an outcome...</option>
                <option value={`${teams1[i].name} to Win`}>{teams1[i].name} to Win</option>
                <option value={`${teams2[i].name} to Win`}>{teams2[i].name} to Win</option>
                <option value="Draw">Draw</option>
                <option value={`${teams1[i].name} to Win or Draw`}>{teams1[i].name} to Win or Draw</option>
                <option value={`${teams2[i].name} to Win or Draw`}>{teams2[i].name} to Win or Draw</option>
                <option value="Both Teams to Score">Both Teams to Score</option>
                <option value="Over 2.5 Goals">Over 2.5 Goals</option>
                <option value="Under 2.5 Goals">Under 2.5 Goals</option>
              </select>
            )}
          </div>
        ))}
      </div>

      {filledPicks.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 24px 32px" }}>
              <div style={{ textAlign: "center", marginBottom: 10 }}>
                <span style={{
                  fontSize: 27, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.4,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>📊 {title}</span>
              </div>

              {scored.length > 0 && (
                <div style={{ textAlign: "center", marginBottom: 26 }}>
                  <div style={{
                    display: "inline-block", background: "linear-gradient(135deg,#fbbf24,#f59e0b)",
                    borderRadius: 20, padding: "6px 20px",
                  }}>
                    <span style={{ fontSize: 20, fontWeight: 900, color: "#0a0f0a" }}>{correctCount} / {scored.length} correct</span>
                  </div>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {filledPicks.map(p => {
                  const border = p.hit === true ? "#4ade8066" : p.hit === false ? "#f8717166" : "#2a2a3a";
                  const bg = p.hit === true ? "linear-gradient(135deg, #4ade801c, transparent)" : p.hit === false ? "linear-gradient(135deg, #f8717118, transparent)" : "#13131f";
                  return (
                    <div key={p.n} style={{
                      display: "flex", alignItems: "center", gap: 16, flexWrap: "nowrap",
                      background: bg, border: `2px solid ${border}`, borderRadius: 14, padding: "16px 20px",
                    }}>
                      <div style={{
                        width: 38, height: 38, borderRadius: "50%",
                        background: "linear-gradient(135deg, #4ade8033, #4ade8014)",
                        border: "1.5px solid #4ade8055",
                        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                      }}>
                        <span style={{ fontSize: 18, fontWeight: 900, color: "#4ade80" }}>{p.n}</span>
                      </div>
                      {(p.team1?.logo || p.team2?.logo) && (
                        <div style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                          {p.team1?.logo && <img src={p.team1.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
                          {p.team1?.logo && p.team2?.logo && <span style={{ fontSize: 12, color: "#666", fontWeight: 700 }}>v</span>}
                          {p.team2?.logo && <img src={p.team2.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
                        </div>
                      )}
                      <span style={{ fontSize: 19, color: "#f0f0f0", fontWeight: 800, flex: 1, minWidth: 0, lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.text}</span>
                      <span style={{ fontSize: 26, flexShrink: 0 }}>{p.hit === true ? "✅" : p.hit === false ? "❌" : ""}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function WeeklyPicksGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [title, setTitle] = useState("This Week's Top Picks");
  const [picks, setPicks] = useState(Array(10).fill(""));
  // Two independent team slots per pick — a fixture has two sides, so one
  // crest was never going to be enough for matches like "Arsenal vs Chelsea".
  const [teams1, setTeams1] = useState(Array(10).fill(null));
  const [teamSearches1, setTeamSearches1] = useState(Array(10).fill(""));
  const [teamSuggestions1, setTeamSuggestions1] = useState(Array(10).fill([]));
  const [teams2, setTeams2] = useState(Array(10).fill(null));
  const [teamSearches2, setTeamSearches2] = useState(Array(10).fill(""));
  const [teamSuggestions2, setTeamSuggestions2] = useState(Array(10).fill([]));

  const updatePick = (i, value) => {
    setPicks(prev => prev.map((p, idx) => idx === i ? value : p));
  };

  const searchTeamFor = async (query, i, slot) => {
    const setSearches = slot === 1 ? setTeamSearches1 : setTeamSearches2;
    const setSuggestions = slot === 1 ? setTeamSuggestions1 : setTeamSuggestions2;
    setSearches(prev => prev.map((s, idx) => idx === i ? query : s));
    if (query.length < 3) {
      setSuggestions(prev => prev.map((s, idx) => idx === i ? [] : s));
      return;
    }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(prev => prev.map((s, idx) => idx === i ? (d.teams || []) : s));
    } catch {}
  };

  const selectTeamFor = (team, i, slot) => {
    const setTeamsX = slot === 1 ? setTeams1 : setTeams2;
    const setSearches = slot === 1 ? setTeamSearches1 : setTeamSearches2;
    const setSuggestions = slot === 1 ? setTeamSuggestions1 : setTeamSuggestions2;
    setTeamsX(prev => prev.map((t, idx) => idx === i ? team : t));
    setSearches(prev => prev.map((s, idx) => idx === i ? team.name : s));
    setSuggestions(prev => prev.map((s, idx) => idx === i ? [] : s));
  };

  const filledPicks = picks.map((p, i) => ({ n: i + 1, text: p, team1: teams1[i], team2: teams2[i] })).filter(p => p.text.trim());

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-weekly-picks.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Up to 10 of your own picks for the week, free text, in whatever format you like — "Arsenal to Win", "Barcelona Win/Draw", "Over 3 Goals", etc. Optionally attach both teams' crests to each pick.</div>

      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Card title" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {picks.map((pick, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid #23232f", paddingBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 13, color: "#818cf8", fontWeight: 800, width: 20, flexShrink: 0 }}>{i + 1}.</span>
              <input
                value={pick}
                onChange={e => updatePick(i, e.target.value)}
                placeholder={`Pick ${i + 1} (e.g. Arsenal to Win)`}
                style={{ flex: 1, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
              />
            </div>
            <div style={{ display: "flex", gap: 8, marginLeft: 28 }}>
              <CrestSearch i={i} slot={1} team={teams1[i]} search={teamSearches1[i]} suggestions={teamSuggestions1[i]} onSearch={searchTeamFor} onSelect={selectTeamFor} />
              <CrestSearch i={i} slot={2} team={teams2[i]} search={teamSearches2[i]} suggestions={teamSuggestions2[i]} onSearch={searchTeamFor} onSelect={selectTeamFor} />
            </div>
            {teams1[i] && teams2[i] && (
              <select
                onChange={e => { if (e.target.value) updatePick(i, e.target.value); e.target.value = ""; }}
                value=""
                style={{ marginLeft: 28, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#818cf8", fontSize: 12, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
              >
                <option value="">Quick fill an outcome...</option>
                <option value={`${teams1[i].name} to Win`}>{teams1[i].name} to Win</option>
                <option value={`${teams2[i].name} to Win`}>{teams2[i].name} to Win</option>
                <option value="Draw">Draw</option>
                <option value={`${teams1[i].name} to Win or Draw`}>{teams1[i].name} to Win or Draw</option>
                <option value={`${teams2[i].name} to Win or Draw`}>{teams2[i].name} to Win or Draw</option>
                <option value="Both Teams to Score">Both Teams to Score</option>
                <option value="Over 2.5 Goals">Over 2.5 Goals</option>
                <option value="Under 2.5 Goals">Under 2.5 Goals</option>
              </select>
            )}
          </div>
        ))}
      </div>

      {filledPicks.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 24px 32px" }}>
              <div style={{ textAlign: "center", marginBottom: 28 }}>
                <span style={{
                  fontSize: 27, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.4,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>🎯 {title}</span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {filledPicks.map(p => (
                  <div key={p.n} style={{
                    display: "flex", alignItems: "center", gap: 16, flexWrap: "nowrap",
                    background: "linear-gradient(135deg, #4ade801c, #818cf80f)",
                    border: "2px solid #4ade8044", borderRadius: 14, padding: "16px 20px",
                    boxShadow: "0 2px 10px rgba(74,222,128,0.08)",
                  }}>
                    <div style={{
                      width: 38, height: 38, borderRadius: "50%",
                      background: "linear-gradient(135deg, #4ade8033, #4ade8014)",
                      border: "1.5px solid #4ade8055",
                      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                    }}>
                      <span style={{ fontSize: 18, fontWeight: 900, color: "#4ade80" }}>{p.n}</span>
                    </div>
                    {(p.team1?.logo || p.team2?.logo) && (
                      <div style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                        {p.team1?.logo && <img src={p.team1.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
                        {p.team1?.logo && p.team2?.logo && <span style={{ fontSize: 12, color: "#666", fontWeight: 700 }}>v</span>}
                        {p.team2?.logo && <img src={p.team2.logo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
                      </div>
                    )}
                    <span style={{ fontSize: 19, color: "#f0f0f0", fontWeight: 800, flex: 1, minWidth: 0, lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.text}</span>
                  </div>
                ))}
              </div>

              <div style={{ textAlign: "center", marginTop: 24 }}>
                <span style={{ fontSize: 13.5, color: "#94a3b8", fontWeight: 600 }}>My own forecast for the week — not betting advice.</span>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function TransferAlertGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [loadingSquad, setLoadingSquad] = useState(false);

  // Same team -> squad -> player flow as the Battle (PlayerH2HGraphic),
  // reusing the same proven, working endpoints — the earlier version used
  // a bare global player-name search, which turned out to be unreliable
  // (API-Football is documented elsewhere in this file as requiring a
  // league or team alongside a name search), so this switches to the
  // exact mechanism that already works everywhere else in the app.
  const [search1, setSearch1] = useState("");
  const [suggestions1, setSuggestions1] = useState([]);
  const [team1, setTeam1] = useState(null);
  const [searching1, setSearching1] = useState(false);
  const [squad1, setSquad1] = useState([]);
  const [playerId1, setPlayerId1] = useState("");
  const [player1, setPlayer1] = useState(null);
  const [dest1, setDest1] = useState("");
  const [fee1, setFee1] = useState("");
  const [sellOnFee1, setSellOnFee1] = useState("");

  const [search2, setSearch2] = useState("");
  const [suggestions2, setSuggestions2] = useState([]);
  const [team2, setTeam2] = useState(null);
  const [searching2, setSearching2] = useState(false);
  const [squad2, setSquad2] = useState([]);
  const [playerId2, setPlayerId2] = useState("");
  const [player2, setPlayer2] = useState(null);
  const [dest2, setDest2] = useState("");
  const [fee2, setFee2] = useState("");
  const [sellOnFee2, setSellOnFee2] = useState("");

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === 1 ? setSuggestions1([]) : setSuggestions2([]);
      return;
    }
    slot === 1 ? setSearching1(true) : setSearching2(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === 1 ? setSuggestions1(d.teams || []) : setSuggestions2(d.teams || []);
    } catch {}
    slot === 1 ? setSearching1(false) : setSearching2(false);
  };

  const selectTeam = async (t, slot) => {
    setLoadingSquad(true);
    if (slot === 1) { setTeam1(t); setSuggestions1([]); setSearch1(t.name); setPlayerId1(""); setPlayer1(null); setSquad1([]); }
    else { setTeam2(t); setSuggestions2([]); setSearch2(t.name); setPlayerId2(""); setPlayer2(null); setSquad2([]); }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      if (slot === 1) setSquad1(d.players || []);
      else setSquad2(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayer = (playerId, slot) => {
    const squad = slot === 1 ? squad1 : squad2;
    const chosen = squad.find(p => String(p.id) === String(playerId));
    if (!chosen) return;
    if (slot === 1) { setPlayerId1(playerId); setPlayer1(chosen); }
    else { setPlayerId2(playerId); setPlayer2(chosen); }
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-transfer-${player1?.name}-${player2?.name}.png`, "#0a0a12", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const PlayerBlock = ({ player, team, dest, fee, sellOnFee, color }) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
      {player.photo && <img src={player.photo} alt="" crossOrigin="anonymous" style={{ width: 110, height: 110, borderRadius: "50%", objectFit: "cover", border: `3px solid ${color}` }} />}
      <span style={{ fontSize: 19, fontWeight: 900, color: "#f0f0f0", textAlign: "center" }}>{player.name}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {team?.logo && <img src={team.logo} alt="" crossOrigin="anonymous" style={{ width: 18, height: 18, objectFit: "contain" }} />}
        <span style={{ fontSize: 13, color: "#94a3b8" }}>{team?.name}</span>
      </div>
      {dest && <div style={{ fontSize: 14, color, fontWeight: 800 }}>→ {dest}</div>}
      {fee && <div style={{ fontSize: 13, color: "#fbbf24", fontWeight: 700 }}>Fee: {fee}</div>}
      {sellOnFee && <div style={{ fontSize: 11.5, color: "#94a3b8", fontWeight: 600 }}>Sell-on: {sellOnFee}</div>}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Two transfers, one card. Search the player's (old) team, pick them from the squad, then fill in their destination club, purchase fee, and sell-on fee.</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamThenPlayerPicker label="Player 1" search={search1} setSearch={setSearch1} suggestions={suggestions1} team={team1} searching={searching1} slot={1} color="#4ade80" squad={squad1} playerId={playerId1} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayer} onClearTeam={() => setTeam1(null)} />
        <TeamThenPlayerPicker label="Player 2" search={search2} setSearch={setSearch2} suggestions={suggestions2} team={team2} searching={searching2} slot={2} color="#f59e0b" squad={squad2} playerId={playerId2} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayer} onClearTeam={() => setTeam2(null)} />
      </div>

      {loadingSquad && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading squad...</div>}

      {player1 && player2 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <input value={dest1} onChange={e => setDest1(e.target.value)} placeholder="Destination club" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          <input value={dest2} onChange={e => setDest2(e.target.value)} placeholder="Destination club" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          <input value={fee1} onChange={e => setFee1(e.target.value)} placeholder="Purchase fee (e.g. £125m)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          <input value={fee2} onChange={e => setFee2(e.target.value)} placeholder="Purchase fee (e.g. £55.7m)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          <input value={sellOnFee1} onChange={e => setSellOnFee1(e.target.value)} placeholder="Sell-on fee (e.g. 15%)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          <input value={sellOnFee2} onChange={e => setSellOnFee2(e.target.value)} placeholder="Sell-on fee (e.g. 10%)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
        </div>
      )}

      {player1 && player2 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 20px 32px" }}>
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <span style={{
                  fontSize: 24, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>Transfer/Fee/Explained</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16 }}>
                <PlayerBlock player={player1} team={team1} dest={dest1} fee={fee1} sellOnFee={sellOnFee1} color="#4ade80" />
                <span style={{ fontSize: 28, fontWeight: 900, color: "#f0f0f0", flexShrink: 0 }}>&amp;</span>
                <PlayerBlock player={player2} team={team2} dest={dest2} fee={fee2} sellOnFee={sellOnFee2} color="#f59e0b" />
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

function MatchFixtureGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("pl");
  const [allFixtures, setAllFixtures] = useState([]);
  const [round, setRound] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [showProjections, setShowProjections] = useState(true);
  const [projections, setProjections] = useState({}); // fixtureId -> {home,draw,away,score}

  const fetchFixtures = async (id) => {
    setLoading(true); setError(""); setAllFixtures([]); setRound("");
    try {
      const r = await fetch(`/api/fixtures?leagueId=${id}&full=true`);
      const d = await r.json();
      const list = d.fixtures || [];
      if (!list.length) throw new Error("No fixtures available for this competition");
      setAllFixtures(list);
      const rounds = [...new Set(list.map(f => f.round).filter(Boolean))];
      if (rounds.length) setRound(rounds[rounds.length - 1]);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  useEffect(() => { fetchFixtures(leagueId); }, [leagueId]);

  const rounds = [...new Set(allFixtures.map(f => f.round).filter(Boolean))];
  const roundFixtures = allFixtures.filter(f => f.round === round);

  const codeFor = (name) => (name || "").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "—";

  const mapped = roundFixtures.map((f, i) => {
    const finished = f.status === "finished";
    const p = projections[f.fixtureId ?? i] || {};
    const hasProjection = p.home || p.draw || p.away || p.score;
    return {
      id: String(f.fixtureId ?? i),
      homeTeam: { code: codeFor(f.home), logoUrl: f.homeLogo },
      awayTeam: { code: codeFor(f.away), logoUrl: f.awayLogo },
      status: finished ? "FINISHED" : "UPCOMING",
      score: finished ? { home: f.score?.home ?? 0, away: f.score?.away ?? 0 } : undefined,
      kickoffTime: !finished && f.kickoff
        ? new Date(f.kickoff).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).toUpperCase()
        : undefined,
      projection: !finished && hasProjection ? {
        homeWinProb: (parseFloat(p.home) || 0) / 100,
        drawProb: (parseFloat(p.draw) || 0) / 100,
        awayWinProb: (parseFloat(p.away) || 0) / 100,
        predictedScore: p.score || undefined,
      } : undefined,
    };
  });

  const updateProjection = (fixtureId, field, value) => {
    setProjections(prev => ({ ...prev, [fixtureId]: { ...prev[fixtureId], [field]: value } }));
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-fixtures-${leagueId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Aggregates a matchday's results and upcoming fixtures in one card. Win/draw/loss projections are optional and entered manually per fixture below.</div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.map(l => (
          <button key={l.id} onClick={() => setLeagueId(l.id)} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading fixtures...</div>}
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {rounds.length > 0 && (
        <select
          value={round}
          onChange={e => setRound(e.target.value)}
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        >
          {rounds.map(r => <option key={r} value={r}>{r}</option>)}
        </select>
      )}

      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e2e8f0" }}>
        <input type="checkbox" checked={showProjections} onChange={e => setShowProjections(e.target.checked)} />
        Show projections column
      </label>

      {/* Manual projection entry — one row per upcoming fixture in this round */}
      {showProjections && roundFixtures.some(f => f.status !== "finished") && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, background: "#0f0f1a", borderRadius: 10, padding: 10 }}>
          <div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700, textTransform: "uppercase" }}>Projections (optional)</div>
          {roundFixtures.filter(f => f.status !== "finished").map((f, i) => {
            const key = f.fixtureId ?? i;
            const p = projections[key] || {};
            return (
              <div key={key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ fontSize: 12, color: "#e2e8f0" }}>{f.home} vs {f.away}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input placeholder="Home %" value={p.home || ""} onChange={e => updateProjection(key, "home", e.target.value)} style={{ flex: 1, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }} />
                  <input placeholder="Draw %" value={p.draw || ""} onChange={e => updateProjection(key, "draw", e.target.value)} style={{ flex: 1, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }} />
                  <input placeholder="Away %" value={p.away || ""} onChange={e => updateProjection(key, "away", e.target.value)} style={{ flex: 1, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }} />
                  <input placeholder="Score e.g. 2-1" value={p.score || ""} onChange={e => updateProjection(key, "score", e.target.value)} style={{ flex: 1.4, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mapped.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 14px 20px" }}>
              <MatchResultsGraphicCore
                title={LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label?.toUpperCase() || "PREMIER LEAGUE"}
                fixtures={mapped}
                showProjections={showProjections}
              />
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── GOLDEN GLOVE RACE (CLEAN SHEETS) ────────────────────────────────────────
function GoldenGloveGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("wc2026");
  const [standings, setStandings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const KNOCKOUT_LEAGUES = ["wc2026", "ucl", "uel", "facup", "copadelrey", "afcon", "copamerica"];

  const fetchCleanSheets = async () => {
    setLoading(true); setError(""); setStandings(null);
    try {
      const r = await fetch(`/api/fixtures?leagueId=${leagueId}&full=true`);
      const d = await r.json();
      const fixtures = (d.fixtures || []).filter(f => f.status === "finished");

      if (!fixtures.length) throw new Error("No completed fixtures yet for this competition");

      // Aggregate clean sheets per team
      const teamMap = {};
      fixtures.forEach(f => {
        const homeGoals = f.score?.home ?? 0;
        const awayGoals = f.score?.away ?? 0;

        if (!teamMap[f.home]) teamMap[f.home] = { name: f.home, logo: f.homeLogo, cleanSheets: 0, played: 0, goalsConceded: 0 };
        if (!teamMap[f.away]) teamMap[f.away] = { name: f.away, logo: f.awayLogo, cleanSheets: 0, played: 0, goalsConceded: 0 };

        teamMap[f.home].played++;
        teamMap[f.away].played++;
        teamMap[f.home].goalsConceded += awayGoals;
        teamMap[f.away].goalsConceded += homeGoals;

        if (awayGoals === 0) teamMap[f.home].cleanSheets++;
        if (homeGoals === 0) teamMap[f.away].cleanSheets++;
      });

      // For knockout competitions, filter to only currently-active teams
      let activeNames = null;
      if (KNOCKOUT_LEAGUES.includes(leagueId)) {
        try {
          const br = await fetch(`/api/bracket?leagueId=${leagueId}`);
          const bd = await br.json();
          const names = new Set();
          (bd.rounds || []).forEach(round => {
            round.matches.forEach(m => {
              if (m.home) names.add(m.home);
              if (m.away) names.add(m.away);
            });
          });
          if (names.size > 0) activeNames = names;
        } catch {}
      }

      let teams = Object.values(teamMap);
      if (activeNames) teams = teams.filter(t => activeNames.has(t.name));

      const sorted = teams
        .sort((a, b) => b.cleanSheets - a.cleanSheets || a.goalsConceded - b.goalsConceded)
        .slice(0, 10);

      setStandings(sorted);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-golden-glove-${leagueId}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.map(l => (
          <button key={l.id} onClick={() => { setLeagueId(l.id); setStandings(null); }} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      <button onClick={fetchCleanSheets} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "10px" }}>
        {loading ? "Loading..." : "Load Golden Glove Race"}
      </button>
      {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

      {standings && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18, marginTop: 8 }}>
                {LEAGUE_LOGOS[leagueId] && <img src={LEAGUE_LOGOS[leagueId]} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain" }} />}
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0" }}>Golden Glove Race</div>
                  <div style={{ fontSize: 13, color: "#e2e8f0" }}>{LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label}</div>
                </div>
                <div style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>Clean Sheets</div>
              </div>

              {(() => {
                const maxCS = Math.max(...standings.map(t => t.cleanSheets), 1);
                return standings.map((team, i) => {
                  const barPct = (team.cleanSheets / maxCS) * 100;
                  return (
                    <div key={team.name} style={{ marginBottom: 14 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                        {team.logo && <img src={team.logo} alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, objectFit: "contain", flexShrink: 0 }} />}
                        <span style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{team.name}</span>
                        <span style={{ fontSize: 20, fontWeight: 900, color: "#FFD700" }}>{team.cleanSheets}</span>
                      </div>
                      <div style={{ height: 8, background: "#1a1a24", borderRadius: 4, overflow: "hidden" }}>
                        <div style={{
                          width: `${Math.max(barPct, 4)}%`, height: "100%",
                          background: "linear-gradient(90deg, #B8860B, #FFD700)",
                          borderRadius: 4,
                        }} />
                      </div>
                      <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 3, fontWeight: 600 }}>{team.played} played · {team.goalsConceded} conceded</div>
                    </div>
                  );
                });
              })()}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── MATCH HEAD-TO-HEAD GRAPHIC ──────────────────────────────────────────────
// ─── MAN OF THE MATCH ─────────────────────────────────────────────────────
// Picks genuinely relevant stats per position — the previous fixed set
// (Goals/Assists/Shots/Dribbles/Tackles) suited attackers well, but left
// goalkeepers showing mostly zeros with no mention of saves, their actual
// contribution, and defenders missing interceptions/duels entirely.
function motmAllStats(player) {
  const pos = (player.position || "").toLowerCase().trim();
  const isGK = pos === "g" || pos.includes("goalkeeper") || pos.includes("keeper");
  const isDef = pos === "d" || pos.includes("defender") || pos.includes("back");
  const isMid = pos === "m" || pos.includes("midfielder");
  const pair = (won, total) => (won == null ? null : total != null && total >= won && total > 0 ? `${won}/${total}` : `${won}`);
  const passes = pair(player.passAccuracy, player.passesTotal); // accurate passes out of total
  const duels = pair(player.duelsWon, player.duelsTotal);
  const takeOns = pair(player.dribbles, player.dribblesAttempts);
  if (isGK) {
    return [
      { label: "Saves", value: player.saves },
      { label: "Goals Conceded", value: player.goalsConceded },
      { label: "Passes", value: passes },
      { label: "Duels Won", value: duels },
    ];
  }
  if (isDef) {
    return [
      { label: "Tackles", value: player.tackles },
      { label: "Interceptions", value: player.interceptions },
      { label: "Duels Won", value: duels },
      { label: "Blocks", value: player.blocks },
      { label: "Passes", value: passes },
      { label: "Key Passes", value: player.keyPasses },
      { label: "Take-ons", value: takeOns },
      { label: "Fouls Drawn", value: player.foulsDrawn },
    ];
  }
  if (isMid) {
    return [
      { label: "Key Passes", value: player.keyPasses },
      { label: "Assists", value: player.assists },
      { label: "Take-ons", value: takeOns },
      { label: "Tackles", value: player.tackles },
      { label: "Passes", value: passes },
      { label: "Duels Won", value: duels },
      { label: "Interceptions", value: player.interceptions },
      { label: "Fouls Drawn", value: player.foulsDrawn },
    ];
  }
  // Attacker / fallback for unrecognised positions
  return [
    { label: "Goals", value: player.goals },
    { label: "Assists", value: player.assists },
    { label: "Shots", value: player.shots },
    { label: "On Target", value: player.shotsOnGoal },
    { label: "Key Passes", value: player.keyPasses },
    { label: "Take-ons", value: takeOns },
    { label: "Duels Won", value: duels },
    { label: "Passes", value: passes },
  ];
}

// Only stats worth showing: a value of 1 or more (zeros, blanks and "0/2" style pairs are dropped), at most 8 tiles.
function motmStatsForPosition(player) {
  const has = v => v != null && v !== "" && parseFloat(String(v)) >= 1;
  return motmAllStats(player).filter(t => has(t.value)).slice(0, 8);
}
function motmSurname(name) { const t = String(name || "").trim().split(/\s+/); return t.length ? t[t.length - 1] : ""; }
function motmCols(n) { return n <= 4 ? Math.max(n, 1) : n <= 6 ? 3 : 4; }

// ─── Player Spotlight — massive photo + club crest watermark, season stats
// reduced to a single small caption line. A deliberately different register
// from the stat-dense cards elsewhere: this one is a poster, not a data card.
function PlayerSpotlightGraphic() {
  const cardRef = useRef(null);
  const [league, setLeague] = useState("pl");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [searching, setSearching] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSearch = async (q) => {
    setQuery(q);
    setError("");
    if (q.trim().length < 3) { setResults([]); return; }
    setSearching(true);
    try {
      // API-Football requires a league or team scope alongside a name
      // search — it rejects a bare, unscoped search entirely, which was
      // silently returning zero results before this fix.
      const r = await fetch(`/api/team-stats?mode=playersearch&query=${encodeURIComponent(q.trim())}&leagueId=${league}`);
      const d = await r.json();
      setResults(d.players || []);
    } catch { setError("Search failed"); }
    setSearching(false);
  };

  const selectPlayer = (p) => {
    setSelectedPlayer(p);
    setResults([]);
    setQuery("");
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-spotlight-${selectedPlayer?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedPlayer ? (
        <div>
          <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 8 }}>
            Search any player
          </div>
          <select
            value={league}
            onChange={e => { setLeague(e.target.value); setQuery(""); setResults([]); }}
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #818cf840", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit", marginBottom: 8 }}
          >
            {LEAGUE_OPTIONS.map(l => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>
          <input
            value={query}
            onChange={e => handleSearch(e.target.value)}
            placeholder="Type a player name..."
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #818cf840", borderRadius: 8, color: "#f0f0f0", fontSize: 15, padding: "10px 12px", outline: "none", fontFamily: "inherit" }}
          />
          {searching && <div style={{ color: "#94a3b8", fontSize: 14, marginTop: 8 }}>Searching...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 14, marginTop: 8 }}>{error}</div>}
          {results.length > 0 && (
            <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
              {results.map(p => (
                <button
                  key={p.id}
                  onClick={() => selectPlayer(p)}
                  style={{ display: "flex", alignItems: "center", gap: 10, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, padding: "8px 12px", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
                >
                  {p.teamLogo && <img src={p.teamLogo} alt="" style={{ width: 22, height: 22, objectFit: "contain" }} />}
                  <span style={{ color: "#f0f0f0", fontSize: 14, fontWeight: 600 }}>{p.name}</span>
                  <span style={{ color: "#94a3b8", fontSize: 13 }}>{p.team}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedPlayer.name}</span>
            <button onClick={() => setSelectedPlayer(null)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ position: "relative", overflow: "hidden", background: "#0a0a0f", minHeight: 480 }}>
              {selectedPlayer.teamLogo && (
                <img
                  src={selectedPlayer.teamLogo}
                  alt=""
                  crossOrigin="anonymous"
                  style={{
                    position: "absolute", top: "50%", left: "50%",
                    width: 520, height: 520,
                    transform: "translate(-50%, -50%)",
                    objectFit: "contain", opacity: 0.14, filter: "grayscale(20%)",
                  }}
                />
              )}
              <div style={{ position: "relative", zIndex: 1, padding: "36px 24px 28px", textAlign: "center" }}>
                {selectedPlayer.photo && (
                  <img
                    src={selectedPlayer.photo}
                    alt=""
                    crossOrigin="anonymous"
                    style={{ width: 260, height: 260, borderRadius: "50%", objectFit: "cover", border: "5px solid #4ade80", margin: "0 auto 20px", display: "block", boxShadow: "0 0 60px #4ade8033" }}
                  />
                )}
                <div style={{ fontSize: 34, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5, marginBottom: 6 }}>{selectedPlayer.name}</div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 28 }}>
                  {selectedPlayer.teamLogo && <img src={selectedPlayer.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 24, height: 24, objectFit: "contain" }} />}
                  <span style={{ fontSize: 16, color: "#94a3b8", fontWeight: 600 }}>{selectedPlayer.team}{selectedPlayer.position ? ` · ${selectedPlayer.position}` : ""}</span>
                </div>
                <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 600 }}>
                  {selectedPlayer.goals ?? 0} Goals · {selectedPlayer.assists ?? 0} Assists · {selectedPlayer.appearances ?? 0} Apps{selectedPlayer.rating ? ` · ${parseFloat(selectedPlayer.rating).toFixed(2)} Rating` : ""} — last season
                </div>
              </div>
            </div>
          </GraphicCard>

          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => download(false)} disabled={downloading} className="copy-btn" style={{ flex: 1 }}>{downloading ? "Saving..." : "⬇️ Download"}</button>
            <button onClick={() => download(true)} disabled={downloading} className="ghost-btn" style={{ flex: 1 }}>Transparent BG</button>
          </div>
        </>
      )}
    </div>
  );
}

function ManOfMatchGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  // Lets Joseph override the API's own rating with his own judgment call —
  // useful since API-Football's rating can favour goalkeepers heavily for
  // save counts in a way that doesn't always match the eye test. null means
  // "use the API's rating as-is"; any other value is a manual override.
  const [customRating, setCustomRating] = useState(null);
  const [motmNote, setMotmNote] = useState(""); // optional one-line reason shown on the card
  const [motmTitle, setMotmTitle] = useState("motm"); // card heading: Man of the Match, or "<Surname> by the Numbers" / "<Surname> Match Stats"

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setAllPlayers([]);
    setSelectedPlayer(null);
    setCustomRating(null);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-data?type=ratings&fixtureId=${f.fixtureId}`);
      const d = await r.json();
      if (!d.available) throw new Error("Player stats not available yet — check back after the match");
      // Combine both teams into one flat list, tagged with their team so
      // the card can show it, then auto-select the highest-rated player —
      // the genuine, data-backed "Man of the Match" pick.
      const combined = [
        ...(d.home.players || []).map(p => ({ ...p, team: d.home.team, teamLogo: d.home.logo })),
        ...(d.away.players || []).map(p => ({ ...p, team: d.away.team, teamLogo: d.away.logo })),
      ].filter(p => p.rating != null);
      setAllPlayers(combined);
      if (combined.length) {
        const top = [...combined].sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating))[0];
        setSelectedPlayer(top);
      }
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-motm-${selectedPlayer?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setAllPlayers([]); setSelectedPlayer(null); setCustomRating(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading player stats...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {allPlayers.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
                Auto-selected: highest rating. Override below if needed.
              </div>
              <select
                value={selectedPlayer?.name || ""}
                onChange={e => { setSelectedPlayer(allPlayers.find(p => p.name === e.target.value) || null); setCustomRating(null); }}
                style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #fbbf2440", borderRadius: 8, color: "#f0f0f0", fontSize: 15, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
              >
                {[...allPlayers].sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating)).map(p => (
                  <option key={p.name} value={p.name}>{p.name} — {p.team} ({parseFloat(p.rating).toFixed(1)})</option>
                ))}
              </select>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                <span style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Card title</span>
                <select value={motmTitle} onChange={e => setMotmTitle(e.target.value)} style={{ flex: 1, background: "#1a1a24", border: "1.5px solid #fbbf2440", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "8px 10px", outline: "none", fontFamily: "inherit" }}>
                  <option value="motm">Highest Rated Player</option>
                  <option value="numbers">{selectedPlayer ? motmSurname(selectedPlayer.name) : "Player"} by the Numbers</option>
                  <option value="stats">{selectedPlayer ? motmSurname(selectedPlayer.name) : "Player"} Match Stats</option>
                </select>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                <span style={{ fontSize: 12, color: "#e2e8f0", fontWeight: 700 }}>Rating on card</span>
                <input
                  type="number" step="0.01" min="0" max="10"
                  value={customRating != null ? customRating : (selectedPlayer?.rating != null ? parseFloat(selectedPlayer.rating).toFixed(2) : "")}
                  onChange={e => setCustomRating(e.target.value)}
                  style={{ width: 90, background: "#1a1a24", border: "1.5px solid #fbbf2440", borderRadius: 8, color: "#f0f0f0", fontSize: 15, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}
                />
              </div>
              <input
                value={motmNote} onChange={e => setMotmNote(e.target.value.slice(0, 80))}
                placeholder="Optional one-line reason on the card, e.g. Scored the winner and led the defence"
                style={{ width: "100%", boxSizing: "border-box", marginTop: 8, background: "#1a1a24", border: "1.5px solid #fbbf2440", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
              />
            </div>
          )}
        </>
      )}

      {selectedPlayer && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{
              padding: "52px 18px 26px", textAlign: "center", position: "relative", overflow: "hidden",
              background: "linear-gradient(160deg, #1f1700 0%, #0a0a12 58%)",
            }}>
              <div style={{ position: "absolute", top: -90, left: "50%", marginLeft: -190, width: 380, height: 380, borderRadius: "50%", background: "radial-gradient(circle, rgba(251,191,36,0.28), transparent 65%)", pointerEvents: "none" }} />
              <div style={{ position: "relative" }}>
                <div style={{ fontSize: motmTitle === "motm" ? 20 : 24, fontWeight: 900, textTransform: "uppercase", letterSpacing: motmTitle === "motm" ? 3 : 2, marginBottom: 4, color: "#fbbf24" }}>{motmTitle === "motm" ? "⭐ Highest Rated Player" : `${motmSurname(selectedPlayer.name)} ${motmTitle === "numbers" ? "by the Numbers" : "Match Stats"}`}</div>
                <div style={{ fontSize: 15, color: "#e2e8f0", fontWeight: 700, marginBottom: 3 }}>{selectedFixture.home} vs {selectedFixture.away}</div>
                {selectedFixture.leagueLabel && <div style={{ fontSize: 12, color: "#a5b4fc", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>{selectedFixture.leagueLabel}</div>}

                {selectedPlayer.photo && (
                  <div style={{ width: 96, height: 96, margin: "0 auto 8px" }}>
                    <img src={selectedPlayer.photo} alt="" crossOrigin="anonymous" style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover", border: "4px solid #fbbf24", background: "#13131f", boxShadow: "0 0 26px rgba(251,191,36,0.55)" }} />
                  </div>
                )}
                {motmTitle === "motm" && <div style={{ fontSize: 30, fontWeight: 900, color: "#fff", marginBottom: 6, lineHeight: 1.1 }}>{selectedPlayer.name}</div>}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                  {selectedPlayer.teamLogo && <img src={selectedPlayer.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 30, height: 30, objectFit: "contain" }} />}
                  <span style={{ fontSize: 16, color: "#e2e8f0", fontWeight: 700 }}>{selectedPlayer.team} · {selectedPlayer.position}</span>
                  {selectedPlayer.minutesPlayed != null && (
                    <span style={{ fontSize: 12, color: "#fbbf24", fontWeight: 800, background: "#fbbf2422", borderRadius: 6, padding: "2px 8px" }}>
                      ⏱ {selectedPlayer.minutesPlayed}&apos;
                    </span>
                  )}
                </div>

                {((selectedPlayer.goals || 0) > 0 || (selectedPlayer.assists || 0) > 0) && (
                  <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                    {(selectedPlayer.goals || 0) > 0 && <span style={{ background: "#22c55e", color: "#06210f", fontSize: 14, fontWeight: 900, borderRadius: 999, padding: "5px 14px", letterSpacing: 0.5 }}>⚽ {selectedPlayer.goals} {selectedPlayer.goals === 1 ? "GOAL" : "GOALS"}</span>}
                    {(selectedPlayer.assists || 0) > 0 && <span style={{ background: "#818cf8", color: "#0b0b24", fontSize: 14, fontWeight: 900, borderRadius: 999, padding: "5px 14px", letterSpacing: 0.5 }}>🎯 {selectedPlayer.assists} {selectedPlayer.assists === 1 ? "ASSIST" : "ASSISTS"}</span>}
                  </div>
                )}

                <div style={{ background: "#f5b414", borderRadius: 14, padding: "6px 0 6px", width: 180, margin: motmNote.trim() ? "0 auto 10px" : "0 auto 14px", textAlign: "center" }}>
                  <div style={{ fontSize: 11, color: "#0a0f0a", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, lineHeight: 1.2 }}>Match Rating</div>
                  <div style={{ fontSize: 34, fontWeight: 900, color: "#0a0f0a", lineHeight: 1.1 }}>{(customRating != null && customRating !== "") ? customRating : (selectedPlayer.rating != null ? parseFloat(selectedPlayer.rating).toFixed(2) : "-")}</div>
                </div>

                {motmNote.trim() && (
                  <div style={{ fontSize: 15, color: "#fde68a", fontWeight: 700, fontStyle: "italic", margin: "0 auto 12px", maxWidth: 360, lineHeight: 1.35 }}>&ldquo;{motmNote.trim()}&rdquo;</div>
                )}

                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, margin: "0 auto" }}>
                  {motmStatsForPosition(selectedPlayer).map(s => (
                    <div key={s.label} style={{
                      width: `calc((100% - ${(motmCols(motmStatsForPosition(selectedPlayer).length) - 1) * 8}px) / ${motmCols(motmStatsForPosition(selectedPlayer).length)})`, boxSizing: "border-box",
                      background: "linear-gradient(135deg, #fbbf2418, #13131f)",
                      border: "1px solid #fbbf2440", borderRadius: 12, padding: "9px 4px 8px", textAlign: "center",
                    }}>
                      <div style={{ fontSize: 23, fontWeight: 900, color: "#fbbf24", lineHeight: 1 }}>{s.value ?? "-"}</div>
                      <div style={{ fontSize: 10, color: "#e2e8f0", marginTop: 5, textTransform: "uppercase", fontWeight: 700, letterSpacing: 0.3, lineHeight: 1.15 }}>{s.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── BRILLIANT PERFORMANCES ───────────────────────────────────────────────
function BrilliantPerformancesGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
  const [threshold, setThreshold] = useState(7.5);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setAllPlayers([]);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-data?type=ratings&fixtureId=${f.fixtureId}`);
      const d = await r.json();
      if (!d.available) throw new Error("Player stats not available yet — check back after the match");
      const combined = [
        ...(d.home.players || []).map(p => ({ ...p, team: d.home.team, teamLogo: d.home.logo })),
        ...(d.away.players || []).map(p => ({ ...p, team: d.away.team, teamLogo: d.away.logo })),
      ].filter(p => p.rating != null);
      setAllPlayers(combined);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-brilliant-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const standouts = allPlayers
    .filter(p => parseFloat(p.rating) >= threshold)
    .sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setAllPlayers([]); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading player stats...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {allPlayers.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
                Rating Threshold: {threshold.toFixed(1)}+
              </div>
              <input
                type="range" min="6.0" max="9.5" step="0.1" value={threshold}
                onChange={e => setThreshold(parseFloat(e.target.value))}
                style={{ width: "100%" }}
              />
              <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{standouts.length} player{standouts.length !== 1 ? "s" : ""} at or above this rating</div>
            </div>
          )}
        </>
      )}

      {standouts.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 22px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 900, color: "#4ade80", textTransform: "uppercase", letterSpacing: 1.5 }}>✨ Brilliant Performances</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0", marginTop: 6 }}>{selectedFixture.home} vs {selectedFixture.away}</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{selectedFixture.leagueLabel || "Match"}</div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
                {standouts.map((p, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 10, padding: "8px 12px" }}>
                    {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0" }}>{p.name}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 1 }}>
                        {p.teamLogo && <img src={p.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 13, height: 13, objectFit: "contain" }} />}
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>{p.team} · {p.position}</span>
                      </div>
                    </div>
                    <div style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", borderRadius: 6, padding: "4px 10px", flexShrink: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 900, color: "#0a0f0a" }}>{parseFloat(p.rating).toFixed(1)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}

      {allPlayers.length > 0 && standouts.length === 0 && (
        <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14, padding: "20px 0" }}>No players reached this rating threshold — try lowering it.</div>
      )}
    </div>
  );
}


// ─── WORST PERFORMANCES ───────────────────────────────────────────────────
function WorstPerformancesGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [allPlayers, setAllPlayers] = useState([]);
  const [threshold, setThreshold] = useState(7.0);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setAllPlayers([]);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-data?type=ratings&fixtureId=${f.fixtureId}`);
      const d = await r.json();
      if (!d.available) throw new Error("Player stats not available yet — check back after the match");
      const combined = [
        ...(d.home.players || []).map(p => ({ ...p, team: d.home.team, teamLogo: d.home.logo })),
        ...(d.away.players || []).map(p => ({ ...p, team: d.away.team, teamLogo: d.away.logo })),
      ].filter(p => p.rating != null);
      setAllPlayers(combined);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-worst-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  // No lower bound — anyone at or below the threshold qualifies, however low.
  const flops = allPlayers
    .filter(p => parseFloat(p.rating) <= threshold)
    .sort((a, b) => parseFloat(a.rating) - parseFloat(b.rating));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setAllPlayers([]); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading player stats...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {allPlayers.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>
                Rating Threshold: {threshold.toFixed(1)} or below
              </div>
              <input
                type="range" min="4.0" max="8.0" step="0.1" value={threshold}
                onChange={e => setThreshold(parseFloat(e.target.value))}
                style={{ width: "100%" }}
              />
              <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>{flops.length} player{flops.length !== 1 ? "s" : ""} at or below this rating</div>
            </div>
          )}
        </>
      )}

      {flops.length > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 22px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <div style={{ fontSize: 15, fontWeight: 900, color: "#f87171", textTransform: "uppercase", letterSpacing: 1.5 }}>📉 Worst Performances</div>
                <div style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0", marginTop: 6 }}>{selectedFixture.home} vs {selectedFixture.away}</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>{selectedFixture.leagueLabel || "Match"}</div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
                {flops.map((p, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 10, padding: "8px 12px" }}>
                    {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0" }}>{p.name}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 1 }}>
                        {p.teamLogo && <img src={p.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 13, height: 13, objectFit: "contain" }} />}
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>{p.team} · {p.position}</span>
                      </div>
                    </div>
                    <div style={{ background: "linear-gradient(135deg,#f87171,#ef4444)", borderRadius: 6, padding: "4px 10px", flexShrink: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 900, color: "#fff" }}>{parseFloat(p.rating).toFixed(1)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#f87171,#ef4444)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}

      {allPlayers.length > 0 && flops.length === 0 && (
        <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14, padding: "20px 0" }}>No players fell at or below this rating — try raising the threshold.</div>
      )}
    </div>
  );
}


// ─── SQUAD DEPTH CHART ────────────────────────────────────────────────────
const DEPTH_POSITIONS = [
  { key: "gk", label: "GK" },
  { key: "rb", label: "RB" },
  { key: "cb1", label: "CB" },
  { key: "cb2", label: "CB" },
  { key: "lb", label: "LB" },
  { key: "cm1", label: "CM" },
  { key: "cam", label: "CAM" },
  { key: "cm2", label: "CM" },
  { key: "rw", label: "RW" },
  { key: "st", label: "ST" },
  { key: "lw", label: "LW" },
];

// Grid position for each slot within a 20-column x 6-row formation grid —
// finer than a 10-column grid so back-line positions (RB/CB/CB/LB) can be
// genuinely equal width instead of RB/LB being narrower than CB/CB, which
// was causing names to truncate unevenly. ST also gets its own row, slightly
// below RW/LW, so the front line reads like a real formation (centre-forward
// pushed higher up the pitch) rather than three names on a flat row.
const DEPTH_GRID = {
  gk:  { col: "8 / 14", row: 1 },
  rb:  { col: "1 / 6", row: 2 }, cb1: { col: "6 / 11", row: 2 }, cb2: { col: "11 / 16", row: 2 }, lb: { col: "16 / 21", row: 2 },
  cm1: { col: "1 / 7", row: 3 }, cam: { col: "7 / 15", row: 4 }, cm2: { col: "15 / 21", row: 3 },
  rw:  { col: "1 / 7", row: 5 }, st:  { col: "7 / 15", row: 6 }, lw:  { col: "15 / 21", row: 5 },
};

// Colors per position group, per the requested scheme. Positions not
// explicitly specified (RB/LB/RW/LW) default to yellow.
const POSITION_COLORS = {
  GK: { bg: "linear-gradient(180deg,#4ade80,#22c55e)", text: "#0a2e0f" },
  CB: { bg: "linear-gradient(180deg,#c084fc,#a855f7)", text: "#ffffff" },
  CM: { bg: "linear-gradient(180deg,#4ade80,#22c55e)", text: "#0a2e0f" },
  CAM: { bg: "linear-gradient(180deg,#4ade80,#22c55e)", text: "#0a2e0f" },
  ST: { bg: "linear-gradient(180deg,#fde047,#facc15)", text: "#0a0f2e" },
  DEFAULT: { bg: "linear-gradient(180deg,#fde047,#facc15)", text: "#0a0f2e" },
};

// Formats a full name down to "F. Surname" — shortens most names enough to
// fit the narrower columns (RB/LB/CB/GK) without truncating mid-word. Names
// already in this format (e.g. "W. Saliba" from some data sources) pass
// through unchanged.
function formatPlayerName(fullName) {
  if (!fullName) return "";
  const parts = fullName.trim().split(" ");
  if (parts.length === 1) return parts[0];
  // Already abbreviated (e.g. "W. Saliba") — leave as-is
  if (parts[0].length <= 2 && parts[0].endsWith(".")) return fullName;
  const surname = parts[parts.length - 1];
  const firstInitial = parts[0][0];
  return `${firstInitial}. ${surname}`;
}

function PositionColumn({ label, players }) {
  const filled = players.filter(p => p);
  if (!filled.length) return null;
  const colors = POSITION_COLORS[label] || POSITION_COLORS.DEFAULT;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ background: "#0a0f2e", color: "#fbbf24", fontSize: 11, fontWeight: 900, padding: "3px 10px", borderRadius: 6, marginBottom: 3, letterSpacing: 0.5 }}>{label}</div>
      <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
        {filled.map((player, i) => {
          const displayName = formatPlayerName(player.name);
          // Font-size clamp — shrinks names still long after abbreviation
          // (e.g. hyphenated surnames like "Lewis-Skelly") rather than
          // letting them get cut off or overflow the pill.
          const nameFontSize = displayName.length > 13 ? 9 : displayName.length > 10 ? 10 : 11;
          return (
            <div key={i} style={{
              background: colors.bg,
              color: colors.text,
              fontSize: nameFontSize,
              fontWeight: 800,
              padding: "5px 8px",
              display: "flex",
              alignItems: "center",
              gap: 5,
              borderBottom: i < filled.length - 1 ? "1px solid rgba(0,0,0,0.2)" : "none",
              borderRadius: i === 0 ? (filled.length === 1 ? "6px" : "6px 6px 0 0") : (i === filled.length - 1 ? "0 0 6px 6px" : "0"),
              boxShadow: "0 2px 3px rgba(0,0,0,0.3)",
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}>
              {player.photo && <img src={player.photo} alt="" crossOrigin="anonymous" style={{ width: 18, height: 18, borderRadius: "50%", objectFit: "cover", flexShrink: 0, border: "1px solid rgba(0,0,0,0.25)" }} />}
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, display: "block", flex: 1 }}>{displayName}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SquadDepthGraphic() {
  const cardRef = useRef(null);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [team, setTeam] = useState(null);
  const [squad, setSquad] = useState([]);
  const [squadLoading, setSquadLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // Each slot holds either null or a full player object { id, name, photo }
  const [depth, setDepth] = useState(
    Object.fromEntries(DEPTH_POSITIONS.map(p => [p.key, [null, null, null]]))
  );
  // Per-slot search text, keyed by `${posKey}-${slotIdx}`
  const [slotSearch, setSlotSearch] = useState({});
  const [openSlot, setOpenSlot] = useState(null);
  // Fallback results when a search finds nothing in the fetched squad list —
  // API-Football's squad endpoint is sometimes genuinely incomplete for a
  // team (e.g. missing established players like Kudus, Kulusevski at
  // Tottenham), so a live name search scoped to this team catches those.
  const [fallbackResults, setFallbackResults] = useState({});
  const [fallbackLoading, setFallbackLoading] = useState({});

  const searchFallback = async (slotKey, query, teamId) => {
    if (query.length < 3) { setFallbackResults(prev => ({ ...prev, [slotKey]: [] })); return; }
    setFallbackLoading(prev => ({ ...prev, [slotKey]: true }));
    try {
      const r = await fetch(`/api/team-stats?mode=playersearch&query=${encodeURIComponent(query)}&teamId=${teamId}&season=2026`);
      const d = await r.json();
      setFallbackResults(prev => ({ ...prev, [slotKey]: d.players || [] }));
    } catch {}
    setFallbackLoading(prev => ({ ...prev, [slotKey]: false }));
  };

  const searchTeam = async (query) => {
    setSearch(query);
    if (query.length < 3) { setSuggestions([]); return; }
    setSearching(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(d.teams || []);
    } catch {}
    setSearching(false);
  };

  const selectTeam = async (t) => {
    setTeam(t);
    setSuggestions([]);
    setSearch(t.name);
    setSquad([]);
    setSquadLoading(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquad(d.players || []);
    } catch {}
    setSquadLoading(false);
  };

  const selectPlayer = (posKey, slotIdx, player) => {
    setDepth(prev => ({
      ...prev,
      [posKey]: prev[posKey].map((v, i) => i === slotIdx ? player : v),
    }));
    setSlotSearch(prev => ({ ...prev, [`${posKey}-${slotIdx}`]: "" }));
    setOpenSlot(null);
  };

  const clearSlot = (posKey, slotIdx) => {
    setDepth(prev => ({
      ...prev,
      [posKey]: prev[posKey].map((v, i) => i === slotIdx ? null : v),
    }));
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-squad-depth-${team?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const hasAnyDepth = Object.values(depth).some(arr => arr.some(v => v));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Squad Depth Chart — pick players directly from the team's real squad, crests included automatically. Depth order (starter → backups) is up to you.</div>

      <div style={{ position: "relative" }}>
        <input
          value={search}
          onChange={e => searchTeam(e.target.value)}
          placeholder="Search team..."
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 14, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
        {suggestions.length > 0 && (
          <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, zIndex: 10, maxHeight: 200, overflowY: "auto" }}>
            {suggestions.map(t => (
              <div key={t.id} onClick={() => selectTeam(t)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", cursor: "pointer", borderBottom: "1px solid #2a2a3a" }}>
                {t.logo && <img src={t.logo} alt="" style={{ width: 20, height: 20, objectFit: "contain" }} />}
                <span style={{ fontSize: 13, color: "#f0f0f0" }}>{t.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {team && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            {team.logo && <img src={team.logo} alt="" style={{ width: 24, height: 24, objectFit: "contain" }} />}
            <span style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{team.name}</span>
          </div>

          {squadLoading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 14, padding: "10px 0" }}>Loading squad...</div>}

          {!squadLoading && squad.length > 0 && (
            <>
              <div style={{ fontSize: 11, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Depth Order (Starter → Backups)</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {DEPTH_POSITIONS.map(pos => (
                  <div key={pos.key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <div style={{ fontSize: 11, color: "#fbbf24", fontWeight: 700 }}>{pos.label}</div>
                    {[0, 1, 2].map(slotIdx => {
                      const slotKey = `${pos.key}-${slotIdx}`;
                      const selected = depth[pos.key][slotIdx];
                      const q = (slotSearch[slotKey] || "").toLowerCase();
                      // Position each slot's search actually cares about, so
                      // browsing without typing shows relevant players first
                      // instead of whatever order the API happens to return
                      // (which put every goalkeeper before any outfield player).
                      const relevantPosition = pos.key === "gk" ? "Goalkeeper"
                        : ["rb", "cb1", "cb2", "lb"].includes(pos.key) ? "Defender"
                        : ["cm1", "cam", "cm2"].includes(pos.key) ? "Midfielder"
                        : "Attacker";
                      const matches = q.length >= 1 ? squad.filter(p => p.name.toLowerCase().includes(q)) : squad;
                      const filtered = [...matches].sort((a, b) => {
                        const aMatch = a.position === relevantPosition ? 0 : 1;
                        const bMatch = b.position === relevantPosition ? 0 : 1;
                        return aMatch - bMatch;
                      });
                      return (
                        <div key={slotIdx} style={{ position: "relative" }}>
                          {selected ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 6, background: "#1a1a24", border: "1.5px solid #4ade8044", borderRadius: 6, padding: "5px 8px" }}>
                              {selected.photo && <img src={selected.photo} alt="" style={{ width: 16, height: 16, borderRadius: "50%", objectFit: "cover" }} />}
                              <span style={{ fontSize: 12, color: "#f0f0f0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{selected.name}</span>
                              <button onClick={() => clearSlot(pos.key, slotIdx)} style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer", fontSize: 12, padding: 0, fontFamily: "inherit" }}>✕</button>
                            </div>
                          ) : (
                            <input
                              value={slotSearch[slotKey] || ""}
                              onChange={e => {
                                const val = e.target.value;
                                setSlotSearch(prev => ({ ...prev, [slotKey]: val }));
                                setOpenSlot(slotKey);
                                // Only hit the live fallback once local squad
                                // search comes up empty for this text — keeps
                                // this from firing on every keystroke when the
                                // squad list already has the answer.
                                const localMatch = squad.some(p => p.name.toLowerCase().includes(val.toLowerCase()));
                                if (val.length >= 3 && !localMatch) searchFallback(slotKey, val, team.id);
                              }}
                              onFocus={() => setOpenSlot(slotKey)}
                              placeholder={slotIdx === 0 ? "Starter" : `Backup ${slotIdx}`}
                              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }}
                            />
                          )}
                          {openSlot === slotKey && !selected && (
                            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, marginTop: 2, zIndex: 20, maxHeight: 160, overflowY: "auto" }}>
                              {filtered.slice(0, 20).map(p => (
                                <div key={p.id} onClick={() => selectPlayer(pos.key, slotIdx, p)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", cursor: "pointer", borderBottom: "1px solid #2a2a3a" }}>
                                  {p.photo && <img src={p.photo} alt="" style={{ width: 16, height: 16, borderRadius: "50%", objectFit: "cover" }} />}
                                  <span style={{ fontSize: 12, color: "#f0f0f0" }}>{p.name}</span>
                                  {p.position && <span style={{ fontSize: 10, color: "#94a3b8", marginLeft: "auto" }}>{p.position}</span>}
                                </div>
                              ))}
                              {filtered.length === 0 && fallbackLoading[slotKey] && (
                                <div style={{ padding: "6px 8px", fontSize: 12, color: "#94a3b8" }}>Searching...</div>
                              )}
                              {filtered.length === 0 && !fallbackLoading[slotKey] && (fallbackResults[slotKey] || []).length > 0 && (
                                <>
                                  <div style={{ padding: "4px 8px", fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase" }}>Found via live search</div>
                                  {fallbackResults[slotKey].map(p => (
                                    <div key={p.id} onClick={() => selectPlayer(pos.key, slotIdx, p)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", cursor: "pointer", borderBottom: "1px solid #2a2a3a" }}>
                                      {p.photo && <img src={p.photo} alt="" style={{ width: 16, height: 16, borderRadius: "50%", objectFit: "cover" }} />}
                                      <span style={{ fontSize: 12, color: "#f0f0f0" }}>{p.name}</span>
                                      {p.position && <span style={{ fontSize: 10, color: "#94a3b8", marginLeft: "auto" }}>{p.position}</span>}
                                    </div>
                                  ))}
                                </>
                              )}
                              {filtered.length === 0 && !fallbackLoading[slotKey] && (fallbackResults[slotKey] || []).length === 0 && (slotSearch[slotKey] || "").length >= 3 && (
                                <div style={{ padding: "6px 8px", fontSize: 12, color: "#94a3b8" }}>No matches</div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {team && hasAnyDepth && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{
              padding: "44px 16px 20px",
              background: "repeating-linear-gradient(135deg, #1a1a24 0px, #1a1a24 20px, #1e1e2a 20px, #1e1e2a 40px)",
            }}>
              {/* Header */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", marginBottom: 20 }}>
                <div>{team.logo && <img src={team.logo} alt="" crossOrigin="anonymous" style={{ width: 36, height: 36, objectFit: "contain" }} />}</div>
                <div style={{ fontSize: 15, fontWeight: 900, color: "#f0f0f0", textAlign: "center", whiteSpace: "nowrap" }}>{team.name} Squad Depth</div>
                <div />
              </div>

              {/* Formation grid */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(20, 1fr)", gridAutoRows: "auto", rowGap: 16, columnGap: 4 }}>
                {DEPTH_POSITIONS.map(pos => (
                  <div key={pos.key} style={{ gridColumn: DEPTH_GRID[pos.key].col, gridRow: DEPTH_GRID[pos.key].row }}>
                    <PositionColumn label={pos.label} players={depth[pos.key]} />
                  </div>
                ))}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", border: "none", borderRadius: 8, color: "#0a0f2e", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


function MatchH2HGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [matchPlayers, setMatchPlayers] = useState(null);
  const [player1, setPlayer1] = useState(null);
  const [player2, setPlayer2] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setMatchPlayers(null);
    setPlayer1(null);
    setPlayer2(null);
    setError("");
    if (!f.fixtureId) { setError("No fixture ID available"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-data?type=ratings&fixtureId=${f.fixtureId}`);
      const d = await r.json();
      if (!d.available) throw new Error("Player stats not available yet — check back after the match");
      setMatchPlayers(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-matchh2h-${player1?.name}-vs-${player2?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const MatchCompareRow = ({ label, val1, val2, higherIsBetter = true, unit = "" }) => {
    const v1 = parseFloat(val1) || 0;
    const v2 = parseFloat(val2) || 0;
    const p1Better = higherIsBetter ? v1 > v2 : v1 < v2;
    const p2Better = higherIsBetter ? v2 > v1 : v2 < v1;
    return (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
        <span style={{ fontSize: 20, fontWeight: p1Better ? 900 : 700, color: "#4ade80", opacity: p1Better ? 1 : 0.65 }}>{val1 != null ? val1 + unit : "—"}</span>
        <span style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</span>
        <span style={{ fontSize: 20, fontWeight: p2Better ? 900 : 700, color: "#f59e0b", opacity: p2Better ? 1 : 0.65 }}>{val2 != null ? val2 + unit : "—"}</span>
      </div>
    );
  };

  const PlayerPicker = ({ team, selected, onSelect, color }) => (
    <div>
      <div style={{ fontSize: 13, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{team?.team}</div>
      <select
        value={selected?.name || ""}
        onChange={e => onSelect(team?.players?.find(p => p.name === e.target.value) || null)}
        style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${selected ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 16, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      >
        <option value="">— Select player —</option>
        {team?.players?.map(p => <option key={p.name} value={p.name}>{p.name} ({p.rating ? parseFloat(p.rating).toFixed(1) : "—"})</option>)}
      </select>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
            <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
            <button onClick={() => { setSelectedFixture(null); setMatchPlayers(null); setPlayer1(null); setPlayer2(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "4px 10px" }}>Change</button>
          </div>

          {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading player stats...</div>}
          {error && <div style={{ color: "#f87171", fontSize: 16 }}>{error}</div>}

          {matchPlayers && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <PlayerPicker team={matchPlayers.home} selected={player1} onSelect={setPlayer1} color="#4ade80" />
              <PlayerPicker team={matchPlayers.away} selected={player2} onSelect={setPlayer2} color="#f59e0b" />
            </div>
          )}
        </>
      )}

      {player1 && player2 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 12 }}>
                <div style={{ fontSize: 14, color: "#f0f0f0", fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 3 }}>
                  🏆 {selectedFixture.leagueLabel || "Match"}
                </div>
                <span style={{ fontSize: 12, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>
                  📋 {selectedFixture.home} vs {selectedFixture.away}
                </span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", marginBottom: 16 }}>
                <div style={{ textAlign: "center" }}>
                  {player1.photo && <img src={player1.photo} alt="" crossOrigin="anonymous" style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover", border: "2px solid #4ade80", margin: "0 auto 8px" }} />}
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#4ade80" }}>{player1.name}</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", marginTop: 2 }}>{matchPlayers.home.team}</div>
                </div>
                <div style={{ textAlign: "center", padding: "0 8px" }}>
                  <div style={{ fontSize: 18, fontWeight: 900, color: "#333" }}>VS</div>
                </div>
                <div style={{ textAlign: "center" }}>
                  {player2.photo && <img src={player2.photo} alt="" crossOrigin="anonymous" style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover", border: "2px solid #f59e0b", margin: "0 auto 8px" }} />}
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#f59e0b" }}>{player2.name}</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", marginTop: 2 }}>{matchPlayers.away.team}</div>
                </div>
              </div>

              <div style={{ height: 1, background: "#1a1a2a", marginBottom: 10 }} />

              {/* HERO: Rating comparison */}
              <div style={{
                background: "linear-gradient(135deg, #4ade8014, #f59e0b0e)",
                border: "1px solid #4ade8033",
                borderRadius: 12, padding: "14px 16px", marginBottom: 10,
              }}>
                <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8, textAlign: "center" }}>⭐ Match Rating</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 32, fontWeight: 900, color: "#4ade80" }}>{player1.rating ? parseFloat(player1.rating).toFixed(2) : "—"}</span>
                  <span style={{ fontSize: 32, fontWeight: 900, color: "#f59e0b" }}>{player2.rating ? parseFloat(player2.rating).toFixed(2) : "—"}</span>
                </div>
              </div>

              {/* Bento grid — 2x2 */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <BentoBox title="Attack" icon="🎯" color="#4ade80">
                  <MatchCompareRow label="Goals" val1={player1.goals} val2={player2.goals} />
                  <MatchCompareRow label="Assists" val1={player1.assists} val2={player2.assists} />
                  <MatchCompareRow label="Shots" val1={player1.shots} val2={player2.shots} />
                  <MatchCompareRow label="On Target" val1={player1.shotsOnGoal} val2={player2.shotsOnGoal} />
                </BentoBox>

                <BentoBox title="Creativity" icon="🎨" color="#818cf8">
                  <MatchCompareRow label="Key Passes" val1={player1.keyPasses} val2={player2.keyPasses} />
                  <MatchCompareRow label="Acc. Passes" val1={player1.passAccuracy} val2={player2.passAccuracy} />
                  <MatchCompareRow label="Dribbles" val1={player1.dribbles} val2={player2.dribbles} />
                </BentoBox>
              </div>

              <BentoBox title="Workrate & Caution" icon="⚔️" color="#c084fc">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  <MatchCompareRow label="Minutes" val1={player1.minutesPlayed} val2={player2.minutesPlayed} />
                  <MatchCompareRow label="Tackles" val1={player1.tackles} val2={player2.tackles} />
                </div>
                <MatchCompareRow label="Cards" val1={player1.yellowCards} val2={player2.yellowCards} higherIsBetter={false} />
              </BentoBox>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// Transfer Fit comparison card body: crest-led, head-to-head bars. Fixed px for the 460 wide card.
function TransferFitBody({ target, incumbent, tLogo, iLogo, season, isWorldCup, tag, per90 }) {
  const P = "#b66dff", Gn = "#4ade80", GOLD = "#fbbf24";
  const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const mA = num(target.minutes), mB = num(incumbent.minutes);
  const val = (v, m) => (per90 ? (m > 0 ? (num(v) / m) * 90 : 0) : num(v));
  const show = (v, m) => (per90 ? (m > 0 ? (num(v) / m * 90).toFixed(2) : "—") : (v ?? "—"));
  const rows = [
    ["Goals", target.goals, incumbent.goals, true],
    ["Assists", target.assists, incumbent.assists, true],
    ["Key passes", target.keyPasses, incumbent.keyPasses, true],
    ["Shots", target.shots, incumbent.shots, true],
    ["Take-ons", target.dribbles, incumbent.dribbles, true],
    ["Tackles", target.tackles, incumbent.tackles, true],
    ["Cards", target.yellowCards, incumbent.yellowCards, false],
  ];
  let wa = 0, wb = 0;
  rows.forEach(([, a, b, hi]) => { const x = val(a, mA), y = val(b, mB); if (x === y) return; ((hi ? x > y : x < y) ? wa++ : wb++); });
  const lead = wa === wb ? "ALL SQUARE" : `${(wa > wb ? target : incumbent).name} LEADS ${Math.max(wa, wb)} OF ${rows.length}`.toUpperCase();
  const leadCol = wa === wb ? GOLD : wa > wb ? P : Gn;
  const sub = `${tag ? tag.toUpperCase() + " · " : ""}${isWorldCup ? "2026 WORLD CUP" : `${season}/${String((season + 1) % 100).padStart(2, "0")}`}`;
  const [tcA] = cxiTeamColors(target.team || "", ""), [tcB] = cxiTeamColors(incumbent.team || "", "");
  const mins = m => `${Math.round(m).toLocaleString("en-GB")} MINS`;
  const side = (p, logo, col, tc, m) => {
    const nm = p.name || "";
    return (
      <div style={{ textAlign: "center", minWidth: 0, position: "relative" }}>
        <div style={{ position: "relative", width: 100, height: 100, margin: "0 auto" }}>
          <div style={{ position: "absolute", left: -26, top: -26, width: 152, height: 152, borderRadius: "50%", background: `radial-gradient(circle, ${cxiRgba(tc, 0.55)}, ${cxiRgba(tc, 0)} 68%)` }} />
          <div style={{ position: "absolute", left: 0, top: 0, width: 100, height: 100, borderRadius: "50%", overflow: "hidden", background: "#1f2d47", border: `5px solid ${col}`, boxSizing: "border-box" }}>
            {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
          </div>
          {logo && <div style={{ position: "absolute", right: -16, bottom: -6, width: 50, height: 50, borderRadius: "50%", background: "#0b1220", border: "3px solid #ffffff", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <img src={logo} alt="" crossOrigin="anonymous" style={{ width: 30, height: 30, objectFit: "contain" }} />
          </div>}
        </div>
        <div style={{ fontFamily: CXI_FONT, fontSize: nm.length > 13 ? 28 : 33, fontWeight: 900, color: col, lineHeight: 1, marginTop: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{nm}</div>
        <div style={{ fontFamily: CXI_FONT, fontSize: 19, fontWeight: 700, color: "#e2e8f0", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.team}{p.age ? ` · ${p.age}y` : ""}</div>
        <div style={{ display: "inline-block", marginTop: 6, border: `2px solid ${cxiRgba(col, 0.8)}`, background: cxiRgba(col, 0.16), color: "#ffffff", borderRadius: 999, padding: "1px 12px", fontFamily: CXI_FONT, fontSize: 18, fontWeight: 800, letterSpacing: 1.5 }}>{mins(m)}</div>
      </div>
    );
  };
  return (
    <div style={{ padding: "46px 18px 14px", fontFamily: CXI_FONT, position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 150, width: 230, height: 250, background: `linear-gradient(180deg, ${cxiRgba(P, 0)}, ${cxiRgba(P, 0.18)} 30%, ${cxiRgba(P, 0)})` }} />
      <div style={{ position: "absolute", right: 0, top: 150, width: 230, height: 250, background: `linear-gradient(180deg, ${cxiRgba(Gn, 0)}, ${cxiRgba(Gn, 0.16)} 30%, ${cxiRgba(Gn, 0)})` }} />
      {tLogo && <img src={tLogo} alt="" crossOrigin="anonymous" style={{ position: "absolute", left: -70, top: 140, width: 270, height: 270, objectFit: "contain", opacity: 0.09 }} />}
      {iLogo && <img src={iLogo} alt="" crossOrigin="anonymous" style={{ position: "absolute", right: -70, top: 140, width: 270, height: 270, objectFit: "contain", opacity: 0.09 }} />}
      <div style={{ position: "relative", textAlign: "center" }}>
        <div style={{ fontSize: 54, fontWeight: 900, color: "#ffffff", lineHeight: 1, letterSpacing: 2, textTransform: "uppercase" }}>Transfer Fit</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: GOLD, letterSpacing: 4, marginTop: 6, textTransform: "uppercase" }}>{sub}</div>
      </div>
      <div style={{ position: "relative", display: "grid", gridTemplateColumns: "1fr 54px 1fr", alignItems: "start", marginTop: 18 }}>
        {side(target, tLogo, P, tcA, mA)}
        <div style={{ marginTop: 26, width: 54, height: 54, borderRadius: "50%", background: GOLD, color: "#0b1220", fontSize: 28, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center" }}>VS</div>
        {side(incumbent, iLogo, Gn, tcB, mB)}
      </div>
      <div style={{ position: "relative", margin: "12px auto 6px", textAlign: "center" }}>
        <span style={{ display: "inline-block", background: leadCol, color: "#0b1220", fontSize: 22, fontWeight: 900, letterSpacing: 2, padding: "4px 20px", borderRadius: 999 }}>{lead}</span>
      </div>
      {per90 && <div style={{ position: "relative", textAlign: "center", fontSize: 16, fontWeight: 800, color: GOLD, letterSpacing: 3, marginBottom: 2 }}>EVERY STAT PER 90 MINUTES</div>}
      <div style={{ position: "relative" }}>
        {rows.map(([label, a, b, hi], ri) => {
          const x = val(a, mA), y = val(b, mB), tie = x === y;
          const aw = !tie && (hi ? x > y : x < y), bw = !tie && !aw;
          const tot = x + y, pa = tot ? Math.max(8, Math.min(92, (x / tot) * 100)) : 50;
          return (
            <div key={label} style={{ display: "grid", gridTemplateColumns: per90 ? "84px 1fr 84px" : "66px 1fr 66px", alignItems: "center", height: 40, padding: "0 10px", boxSizing: "border-box", borderRadius: 10, background: ri % 2 === 0 ? "rgba(255,255,255,0.05)" : "transparent" }}>
              <div style={{ fontSize: per90 ? (aw ? 34 : 28) : (aw ? 38 : 30), fontWeight: 900, lineHeight: 1, color: aw ? P : tie ? "#ffffff" : "#7c8aa5" }}>{show(a, mA)}</div>
              <div>
                <div style={{ fontSize: 17, fontWeight: 800, color: "#cbd5e1", letterSpacing: 2, textTransform: "uppercase", textAlign: "center", lineHeight: 1, marginBottom: 5 }}>{label}</div>
                <div style={{ display: "flex", gap: 4, height: 7 }}>
                  <div style={{ width: `${pa}%`, borderRadius: 3, background: aw || tie ? P : cxiRgba(P, 0.35) }} />
                  <div style={{ flex: 1, borderRadius: 3, background: bw || tie ? Gn : cxiRgba(Gn, 0.35) }} />
                </div>
              </div>
              <div style={{ fontSize: per90 ? (bw ? 34 : 28) : (bw ? 38 : 30), fontWeight: 900, lineHeight: 1, color: bw ? Gn : tie ? "#ffffff" : "#7c8aa5", textAlign: "right" }}>{show(b, mB)}</div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "relative", textAlign: "center", fontSize: 17, fontWeight: 700, color: "#94a3b8", letterSpacing: 3, marginTop: 6, textTransform: "uppercase" }}>Deep433 · only on Deep433</div>
    </div>
  );
}

// ─── TRANSFER FIT GRAPHIC ────────────────────────────────────────────────────
  function PlayerSearchSlot({ label, search, setSearch, suggestions, setSuggestions, player, searching, slot, color, onSelect, onClear, onSearch }) {
  return (
    <div style={{ position: "relative" }}>
      <div style={{ fontSize: 10, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{label}</div>
      <input
        placeholder="Search player..."
        value={player ? player.name : search}
        onChange={e => {
          setSearch(e.target.value);
          onClear();
          onSearch(e.target.value, slot);
        }}
        style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${player ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      />
      {searching && <div style={{ position: "absolute", right: 10, top: 38, fontSize: 10, color: "#e2e8f0" }}>...</div>}
      {suggestions.length > 0 && !player && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 20, marginTop: 4, maxHeight: 220, overflowY: "auto" }}>
          {suggestions.map(p => (
            <div key={p.id} onClick={() => onSelect(p, slot)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
              {p.photo && <img src={p.photo} alt="" style={{ width: 24, height: 24, borderRadius: "50%", objectFit: "cover" }} />}
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#f0f0f0" }}>{p.name}</div>
                <div style={{ fontSize: 10, color: "#e2e8f0" }}>{p.team}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── TEAM-THEN-PLAYER PICKER (standalone, avoids re-render focus bug) ───────
// ─── Solo stat row (no comparison, just one player's number) ────────────────
function SoloStatRow({ label, val }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
      <span style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</span>
      <span style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0" }}>{val ?? "—"}</span>
    </div>
  );
}

function TeamThenPlayerPicker({ label, search, setSearch, suggestions, team, searching, slot, color, squad, playerId, onSearchTeam, onSelectTeam, onSelectPlayer, onClearTeam }) {
  return (
    <div>
      <div style={{ position: "relative", marginBottom: 8 }}>
        <div style={{ fontSize: 10, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{label} — Team</div>
        <input
          placeholder="Search any team worldwide..."
          value={team ? team.name : search}
          onChange={e => {
            setSearch(e.target.value);
            onClearTeam();
            onSearchTeam(e.target.value, slot);
          }}
          style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${team ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
        {searching && <div style={{ position: "absolute", right: 10, top: 38, fontSize: 10, color: "#e2e8f0" }}>...</div>}
        {suggestions.length > 0 && !team && (
          <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 20, marginTop: 4, maxHeight: 220, overflowY: "auto" }}>
            {suggestions.map(t => (
              <div key={t.id} onClick={() => onSelectTeam(t, slot)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
                {t.logo && <img src={t.logo} alt="" style={{ width: 22, height: 22, objectFit: "contain" }} />}
                <span style={{ fontSize: 12, fontWeight: 700, color: "#f0f0f0" }}>{t.name}</span>
                <span style={{ fontSize: 10, color: "#e2e8f0" }}>{t.country}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {team && (
        <div>
          <div style={{ fontSize: 10, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{label} — Player</div>
          <select
            value={playerId}
            onChange={e => onSelectPlayer(e.target.value, slot)}
            style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${playerId ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          >
            <option value="">{squad.length ? "— Select player —" : "Loading squad..."}</option>
            {squad.map(p => <option key={p.id} value={p.id}>{p.name}{p.position ? ` (${p.position})` : ""}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

function TransferFitGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);

  // Target side
  const [searchTargetTeam, setSearchTargetTeam] = useState("");
  const [suggestTargetTeam, setSuggestTargetTeam] = useState([]);
  const [targetTeam, setTargetTeam] = useState(null);
  const [fitTag, setFitTag] = useState("January window");
  const [fitPer90, setFitPer90] = useState(false);
  const [searchingTargetTeam, setSearchingTargetTeam] = useState(false);
  const [targetSquad, setTargetSquad] = useState([]);
  const [targetPlayerId, setTargetPlayerId] = useState("");
  const [target, setTarget] = useState(null);
  const [targetPrice, setTargetPrice] = useState("");

  // Incumbent side
  const [searchIncumbentTeam, setSearchIncumbentTeam] = useState("");
  const [suggestIncumbentTeam, setSuggestIncumbentTeam] = useState([]);
  const [incumbentTeam, setIncumbentTeam] = useState(null);
  const [searchingIncumbentTeam, setSearchingIncumbentTeam] = useState(false);
  const [incumbentSquad, setIncumbentSquad] = useState([]);
  const [incumbentPlayerId, setIncumbentPlayerId] = useState("");
  const [incumbent, setIncumbent] = useState(null);
  const [incumbentPrice, setIncumbentPrice] = useState("");

  const [loadingSquad, setLoadingSquad] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [debugData, setDebugData] = useState(null);
  const [debugLoading, setDebugLoading] = useState(false);

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === "target" ? setSuggestTargetTeam([]) : setSuggestIncumbentTeam([]);
      return;
    }
    slot === "target" ? setSearchingTargetTeam(true) : setSearchingIncumbentTeam(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === "target" ? setSuggestTargetTeam(d.teams || []) : setSuggestIncumbentTeam(d.teams || []);
    } catch {}
    slot === "target" ? setSearchingTargetTeam(false) : setSearchingIncumbentTeam(false);
  };

  const selectTeam = async (t, slot) => {
    setLoadingSquad(true);
    if (slot === "target") {
      setTargetTeam(t); setSuggestTargetTeam([]); setSearchTargetTeam(t.name);
      setTargetPlayerId(""); setTarget(null); setTargetSquad([]);
    } else {
      setIncumbentTeam(t); setSuggestIncumbentTeam([]); setSearchIncumbentTeam(t.name);
      setIncumbentPlayerId(""); setIncumbent(null); setIncumbentSquad([]);
    }
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      if (slot === "target") setTargetSquad(d.players || []);
      else setIncumbentSquad(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayerFromSquad = async (playerId, slot) => {
    if (slot === "target") setTargetPlayerId(playerId); else setIncumbentPlayerId(playerId);
    const squad = slot === "target" ? targetSquad : incumbentSquad;
    const basePlayer = squad.find(p => String(p.id) === String(playerId));
    if (!basePlayer) return;

    const teamInfo = slot === "target" ? targetTeam : incumbentTeam;

    setLoadingStats(true);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}${isWorldCup ? '&onlyLeagueId=1' : ''}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, age: basePlayer.age, team: teamInfo?.name, teamLogo: teamInfo?.logo }
        : { ...basePlayer, team: teamInfo?.name, teamLogo: teamInfo?.logo };
      if (slot === "target") setTarget(enriched); else setIncumbent(enriched);
    } catch {
      if (slot === "target") setTarget(basePlayer); else setIncumbent(basePlayer);
    }
    setLoadingStats(false);
  };

  const fetchDebug = async () => {
    if (!target || !targetTeam) return;
    setDebugLoading(true);
    setDebugData(null);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${target.id}&season=${season}&teamId=${targetTeam.id}${isWorldCup ? '&onlyLeagueId=1' : ''}&debug=true`);
      const d = await r.json();
      setDebugData(d);
    } catch (e) {
      setDebugData({ error: e.message });
    }
    setDebugLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-transfer-fit-${target?.name}-vs-${incumbent?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const FitRow = ({ label, val1, val2, higherIsBetter = true, light = false }) => {
    const v1 = parseFloat(val1) || 0;
    const v2 = parseFloat(val2) || 0;
    const p1Better = higherIsBetter ? v1 > v2 : v1 < v2;
    const p2Better = higherIsBetter ? v2 > v1 : v2 < v1;
    return (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
        <span style={{ fontSize: 20, fontWeight: p1Better ? 900 : 700, color: light ? "#9333ea" : "#a855f7" }}>{val1 ?? "—"}</span>
        <span style={{ fontSize: 13, color: light ? "#e2e8f0" : "#e2e8f0", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5, opacity: light ? 0.85 : 0.7 }}>{label}</span>
        <span style={{ fontSize: 20, fontWeight: p2Better ? 900 : 700, color: light ? "#16a34a" : "#4ade80" }}>{val2 ?? "—"}</span>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 14, color: "#e2e8f0" }}>Compare any two players — same club, rival clubs, or a missed target vs the player actually signed. Search any team, any league worldwide.</div>

      <div>
        <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamThenPlayerPicker label="🎯 Player 1" search={searchTargetTeam} setSearch={setSearchTargetTeam} suggestions={suggestTargetTeam} team={targetTeam} searching={searchingTargetTeam} slot="target" color="#a855f7" squad={targetSquad} playerId={targetPlayerId} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayerFromSquad} onClearTeam={() => setTargetTeam(null)} />
        <TeamThenPlayerPicker label="🎯 Player 2 (optional)" search={searchIncumbentTeam} setSearch={setSearchIncumbentTeam} suggestions={suggestIncumbentTeam} team={incumbentTeam} searching={searchingIncumbentTeam} slot="incumbent" color="#4ade80" squad={incumbentSquad} playerId={incumbentPlayerId} onSearchTeam={searchTeam} onSelectTeam={selectTeam} onSelectPlayer={selectPlayerFromSquad} onClearTeam={() => setIncumbentTeam(null)} />
      </div>

      {(target || incumbent) && (
        <div>
          <div style={{ fontSize: 10, color: "#fbbf24", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Card subtitle (season is added automatically)</div>
          <input
            placeholder="e.g. January window"
            value={fitTag}
            onChange={e => setFitTag(e.target.value)}
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e2e8f0", marginTop: 8 }}>
            <input type="checkbox" checked={fitPer90} onChange={e => setFitPer90(e.target.checked)} />
            Show every stat per 90 minutes (fairer when one player has played more)
          </label>
        </div>
      )}

      {(loadingSquad || loadingStats) && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 15 }}>Loading...</div>}

      {target && incumbent && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <TransferFitBody target={target} incumbent={incumbent} tLogo={target.teamLogo || targetTeam?.logo} iLogo={incumbent.teamLogo || incumbentTeam?.logo} season={season} isWorldCup={isWorldCup} tag={fitTag} per90={fitPer90} />
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#a855f7,#818cf8)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 19, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
          <button onClick={fetchDebug} disabled={debugLoading} style={{ background: "none", border: "1px dashed #444", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 600, padding: "8px", width: "100%" }}>
            {debugLoading ? "Loading raw data..." : "🐛 Show Raw Data (Target)"}
          </button>
          {debugData && (
            <pre style={{ background: "#0a0a0f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 12, fontSize: 14, color: "#8f8", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {JSON.stringify(debugData, null, 2)}
            </pre>
          )}
        </>
      )}

      {/* Solo signing — no comparison, just the incoming player's own stats */}
      {target && !incumbent && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5, marginBottom: 4 }}>Player Profile</div>
                <span style={{ fontSize: 14, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>🔄 Transfer Fit · {isWorldCup ? "2026 World Cup" : `${season}/${season + 1}`}</span>
              </div>

              <div style={{ textAlign: "center", marginBottom: 18 }}>
                {target.photo && <img src={target.photo} alt="" crossOrigin="anonymous" style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", border: "2px solid #a855f7", margin: "0 auto 10px" }} />}
                <div style={{ fontSize: 20, fontWeight: 900, color: "#a855f7" }}>{target.name}</div>
                <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 3 }}>{target.team}{target.age ? ` · ${target.age}y` : ""}</div>
                {targetPrice && <div style={{ fontSize: 14, color: "#a855f7", fontWeight: 700, marginTop: 4 }}>{targetPrice}</div>}
              </div>


              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <BentoBox title="Output" icon="⚽" color="#a855f7">
                  <SoloStatRow label="Goals" val={target.goals} />
                  <SoloStatRow label="Assists" val={target.assists} />
                  <SoloStatRow label="Apps" val={target.appearances} />
                </BentoBox>
                <BentoBox title="Progression" icon="🎨" color="#60a5fa">
                  <SoloStatRow label="Key Passes" val={target.keyPasses} />
                  <SoloStatRow label="Take-ons" val={target.dribbles} />
                  <SoloStatRow label="Shots" val={target.shots} />
                </BentoBox>
              </div>

              <BentoBox title="Defensive Work" icon="🛡️" color="#f59e0b">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                  <SoloStatRow label="Tackles" val={target.tackles} />
                  <SoloStatRow label="Cards" val={target.yellowCards} />
                </div>
              </BentoBox>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#a855f7,#818cf8)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── TEAM SEARCH SLOT (standalone, avoids re-render focus bug) ──────────────
// ─── LEAGUE SEARCH SLOT (any of API-Football's 1000+ leagues) ───────────────
function LeagueSearchSlot({ search, setSearch, suggestions, league, searching, onSelect, onClear, onSearch }) {
  return (
    <div style={{ position: "relative" }}>
      <input
        placeholder="Search any league worldwide..."
        value={league ? league.name : search}
        onChange={e => {
          setSearch(e.target.value);
          onClear();
          onSearch(e.target.value);
        }}
        style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${league ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      />
      {searching && <div style={{ position: "absolute", right: 10, top: 10, fontSize: 10, color: "#e2e8f0" }}>...</div>}
      {suggestions.length > 0 && !league && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 20, marginTop: 4, maxHeight: 260, overflowY: "auto" }}>
          {suggestions.map((l, i) => (
            <div key={i} onClick={() => onSelect(l)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
              {l.logo && <img src={l.logo} alt="" style={{ width: 20, height: 20, objectFit: "contain" }} />}
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#f0f0f0" }}>{l.name}</div>
                <div style={{ fontSize: 10, color: "#e2e8f0" }}>{l.country} · {l.type}{l.currentSeason ? ` · ${l.currentSeason}` : ""}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TeamSearchSlot({ label, search, setSearch, suggestions, team, searching, slot, color, onSelect, onClear, onSearch }) {
  return (
    <div style={{ position: "relative" }}>
      <div style={{ fontSize: 10, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{label}</div>
      <input
        placeholder="Search team..."
        value={team ? team.name : search}
        onChange={e => {
          setSearch(e.target.value);
          onClear();
          onSearch(e.target.value, slot);
        }}
        style={{ width: "100%", background: "#1a1a24", border: `1.5px solid ${team ? color : "#2a2a3a"}`, borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
      />
      {searching && <div style={{ position: "absolute", right: 10, top: 38, fontSize: 10, color: "#e2e8f0" }}>...</div>}
      {suggestions.length > 0 && !team && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, zIndex: 20, marginTop: 4, maxHeight: 220, overflowY: "auto" }}>
          {suggestions.map(t => (
            <div key={t.id} onClick={() => onSelect(t, slot)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", cursor: "pointer", borderBottom: "1px solid #1a1a2a" }}>
              {t.logo && <img src={t.logo} alt="" style={{ width: 22, height: 22, objectFit: "contain" }} />}
              <span style={{ fontSize: 12, fontWeight: 700, color: "#f0f0f0" }}>{t.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── GOAL TIMING GRAPHIC ──────────────────────────────────────────────────────
function GoalTimingGraphic() {
  const cardRef = useRef(null);
  const [searchLeague, setSearchLeague] = useState("");
  const [suggestLeague, setSuggestLeague] = useState([]);
  const [league, setLeague] = useState(null);
  const [searchingLeague, setSearchingLeague] = useState(false);

  const [search1, setSearch1] = useState("");
  const [suggest1, setSuggest1] = useState([]);
  const [team1, setTeam1] = useState(null);
  const [searching1, setSearching1] = useState(false);
  const [stats1, setStats1] = useState(null);

  const [search2, setSearch2] = useState("");
  const [suggest2, setSuggest2] = useState([]);
  const [team2, setTeam2] = useState(null);
  const [searching2, setSearching2] = useState(false);
  const [stats2, setStats2] = useState(null);

  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const INTERVALS = ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90"];

  const searchLeagueFn = async (query) => {
    if (query.length < 3) { setSuggestLeague([]); return; }
    setSearchingLeague(true);
    try {
      const r = await fetch(`/api/team-stats?mode=leaguesearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestLeague(d.leagues || []);
    } catch {}
    setSearchingLeague(false);
  };

  const selectLeague = (l) => {
    setLeague(l); setSuggestLeague([]); setSearchLeague(l.name);
    setTeam1(null); setTeam2(null); setStats1(null); setStats2(null); setSearch1(""); setSearch2("");
  };

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === 1 ? setSuggest1([]) : setSuggest2([]);
      return;
    }
    slot === 1 ? setSearching1(true) : setSearching2(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === 1 ? setSuggest1(d.teams || []) : setSuggest2(d.teams || []);
    } catch {}
    slot === 1 ? setSearching1(false) : setSearching2(false);
  };

  const selectTeam = async (t, slot) => {
    if (!league) return;
    setLoading(true);
    if (slot === 1) { setTeam1(t); setSuggest1([]); setSearch1(t.name); }
    else { setTeam2(t); setSuggest2([]); setSearch2(t.name); }
    try {
      const r = await fetch(`/api/team-stats?apiLeagueId=${league.id}&season=${league.currentSeason}&teamId=${t.id}`);
      const d = await r.json();
      if (slot === 1) setStats1(d.available ? d : null);
      else setStats2(d.available ? d : null);
    } catch {}
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-goal-timing-${team1?.name}-vs-${team2?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const getVal = (obj, key) => {
    if (!obj) return 0;
    return parseInt(obj[key]?.total) || 0;
  };

  const IntervalBar = ({ label, val1, val2, max, color1, color2 }) => (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 900, color: color1 }}>{val1}</span>
        <span style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700 }}>{label}'</span>
        <span style={{ fontSize: 13, fontWeight: 900, color: color2 }}>{val2}</span>
      </div>
      <div style={{ display: "flex", gap: 4 }}>
        <div style={{ flex: 1, height: 7, background: "#1a1a24", borderRadius: 4, overflow: "hidden", display: "flex", justifyContent: "flex-end" }}>
          <div style={{ width: `${max ? (val1 / max) * 100 : 0}%`, background: color1, borderRadius: 4 }} />
        </div>
        <div style={{ flex: 1, height: 7, background: "#1a1a24", borderRadius: 4, overflow: "hidden" }}>
          <div style={{ width: `${max ? (val2 / max) * 100 : 0}%`, background: color2, borderRadius: 4 }} />
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Competition</div>
        <LeagueSearchSlot search={searchLeague} setSearch={setSearchLeague} suggestions={suggestLeague} league={league} searching={searchingLeague} onSelect={selectLeague} onClear={() => setLeague(null)} onSearch={searchLeagueFn} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamSearchSlot label="Team 1" search={search1} setSearch={setSearch1} suggestions={suggest1} team={team1} searching={searching1} slot={1} color="#4ade80" onSelect={selectTeam} onClear={() => setTeam1(null)} onSearch={searchTeam} />
        <TeamSearchSlot label="Team 2" search={search2} setSearch={setSearch2} suggestions={suggest2} team={team2} searching={searching2} slot={2} color="#f59e0b" onSelect={selectTeam} onClear={() => setTeam2(null)} onSearch={searchTeam} />
      </div>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      {stats1 && stats2 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", marginBottom: 16, marginTop: 8 }}>
                <div style={{ textAlign: "center" }}>
                  {stats1.logo && <img src={stats1.logo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain", margin: "0 auto 6px" }} />}
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#4ade80" }}>{stats1.team}</div>
                </div>
                <div style={{ textAlign: "center", padding: "0 8px" }}>
                  <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1 }}>⏱️ Goal Timing</div>
                </div>
                <div style={{ textAlign: "center" }}>
                  {stats2.logo && <img src={stats2.logo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain", margin: "0 auto 6px" }} />}
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#f59e0b" }}>{stats2.team}</div>
                </div>
              </div>

              <BentoBox title="Goals Scored" icon="⚽" color="#4ade80">
                {(() => {
                  const vals1 = INTERVALS.map(k => getVal(stats1.goalIntervalsFor, k));
                  const vals2 = INTERVALS.map(k => getVal(stats2.goalIntervalsFor, k));
                  const max = Math.max(...vals1, ...vals2, 1);
                  return INTERVALS.map((label, i) => (
                    <IntervalBar key={label} label={label} val1={vals1[i]} val2={vals2[i]} max={max} color1="#4ade80" color2="#f59e0b" />
                  ));
                })()}
              </BentoBox>

              <div style={{ height: 10 }} />

              <BentoBox title="Goals Conceded" icon="🥅" color="#f87171">
                {(() => {
                  const vals1 = INTERVALS.map(k => getVal(stats1.goalIntervalsAgainst, k));
                  const vals2 = INTERVALS.map(k => getVal(stats2.goalIntervalsAgainst, k));
                  const max = Math.max(...vals1, ...vals2, 1);
                  return INTERVALS.map((label, i) => (
                    <IntervalBar key={label} label={label} val1={vals1[i]} val2={vals2[i]} max={max} color1="#4ade80" color2="#f59e0b" />
                  ));
                })()}
              </BentoBox>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── HALFTIME RECAP GRAPHIC ──────────────────────────────────────────────────
function HalftimeRecapGraphic() {
  const cardRef = useRef(null);
  const [selectedFixture, setSelectedFixture] = useState(null);
  const [events, setEvents] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const handleSelect = async (f) => {
    setSelectedFixture(f);
    setEvents(null);
    setError("");
    if (f.status === "upcoming") { setError("This match hasn't kicked off yet"); return; }
    setLoading(true);
    try {
      const r = await fetch(`/api/fixture-data?type=events&fixtureId=${f.fixtureId}`);
      const d = await r.json();
      setEvents(d.events || []);
    } catch (e) { setError("Could not load match events"); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-ht-recap-${selectedFixture?.home}-vs-${selectedFixture?.away}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  function normalizeTeam(s) { return (s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }

  const firstHalfEvents = (events || []).filter(e => {
    if (e.type === "Goal" && e.detail === "Missed Penalty") return false;
    const min = parseInt(e.minute) || 0;
    return min <= 45 && (e.type === "Goal" || e.type === "Card");
  }).sort((a, b) => (parseInt(a.minute) || 0) - (parseInt(b.minute) || 0));

  const htHomeGoals = firstHalfEvents.filter(e => e.type === "Goal" && normalizeTeam(e.team) === normalizeTeam(selectedFixture?.home)).length;
  const htAwayGoals = firstHalfEvents.filter(e => e.type === "Goal" && normalizeTeam(e.team) === normalizeTeam(selectedFixture?.away)).length;

  const hasReachedHT = selectedFixture && (selectedFixture.status === "live" || selectedFixture.status === "finished");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!selectedFixture ? (
        <FixturePicker onSelect={handleSelect} />
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#13131f", borderRadius: 8, padding: "10px 14px" }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#f0f0f0" }}>{selectedFixture.home} vs {selectedFixture.away}</span>
          <button onClick={() => { setSelectedFixture(null); setEvents(null); setError(""); }} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 11, padding: "4px 10px" }}>Change</button>
        </div>
      )}

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 13, padding: "20px 0" }}>Loading match events...</div>}
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}

      {events && hasReachedHT && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: "#ccc", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1 }}>{formatRound(selectedFixture.round)}</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 16 }}>
                <span style={{ fontSize: 11, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>⏱ Halftime Recap</span>
              </div>

              {/* HERO: HT Score */}
              <div style={{
                background: "linear-gradient(135deg, #818cf814, #4ade800e)",
                border: "1px solid #818cf833",
                borderRadius: 12, padding: "18px 16px", marginBottom: 14,
              }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center" }}>
                  <div style={{ textAlign: "center" }}>
                    {selectedFixture.homeLogo && <img src={selectedFixture.homeLogo} alt="" crossOrigin="anonymous" style={{ width: 38, height: 38, objectFit: "contain", margin: "0 auto 8px" }} />}
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#4ade80" }}>{selectedFixture.home}</div>
                  </div>
                  <div style={{ textAlign: "center", padding: "0 14px" }}>
                    <div style={{ fontSize: 11, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>HT</div>
                    <div style={{ fontSize: 44, fontWeight: 900, color: "#f0f0f0", letterSpacing: -1.5, lineHeight: 1 }}>{htHomeGoals}-{htAwayGoals}</div>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    {selectedFixture.awayLogo && <img src={selectedFixture.awayLogo} alt="" crossOrigin="anonymous" style={{ width: 38, height: 38, objectFit: "contain", margin: "0 auto 8px" }} />}
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#f59e0b" }}>{selectedFixture.away}</div>
                  </div>
                </div>
              </div>

              <BentoBox title="First Half Events" icon="📋" color="#60a5fa">
                {firstHalfEvents.length === 0 && (
                  <div style={{ fontSize: 13, color: "#e2e8f0", textAlign: "center", padding: "10px 0" }}>No goals or cards in the first half</div>
                )}
                {firstHalfEvents.map((e, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderBottom: i < firstHalfEvents.length - 1 ? "1px solid #1a1a2a" : "none" }}>
                    <span style={{ fontSize: 14, color: "#ccc", minWidth: 34, fontWeight: 800 }}>{e.minute}'</span>
                    <span style={{ fontSize: 17 }}>{e.icon}</span>
                    <span style={{ fontSize: 15, color: "#f0f0f0", fontWeight: 700, flex: 1 }}>{(e.label || "").split("(")[0].trim()}</span>
                    <span style={{ fontSize: 13, color: normalizeTeam(e.team) === normalizeTeam(selectedFixture.home) ? "#4ade80" : "#f59e0b", fontWeight: 800 }}>
                      {(e.team || "").split(" ").slice(-1)[0]}
                    </span>
                  </div>
                ))}
              </BentoBox>

              {selectedFixture.status === "finished" && (
                <div style={{ background: "#13131f", borderRadius: 10, padding: "12px 14px", marginTop: 10, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 12, color: "#ccc", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>
                    {selectedFixture.statusRaw === "AET" ? "Full Time (AET)" : selectedFixture.statusRaw === "PEN" ? "Full Time (Pens)" : "Full Time"}
                  </span>
                  <span style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5 }}>{selectedFixture.score?.home}-{selectedFixture.score?.away}</span>
                </div>
              )}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}

      {events && !hasReachedHT && (
        <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 13, padding: "20px 0" }}>This match hasn't reached halftime yet</div>
      )}
    </div>
  );
}

// ─── TEAM STATS COMPARISON ───────────────────────────────────────────────────
function TeamStatsCompareGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("pl");

  const [search1, setSearch1] = useState("");
  const [suggest1, setSuggest1] = useState([]);
  const [team1, setTeam1] = useState(null);
  const [searching1, setSearching1] = useState(false);
  const [data1, setData1] = useState(null);

  const [search2, setSearch2] = useState("");
  const [suggest2, setSuggest2] = useState([]);
  const [team2, setTeam2] = useState(null);
  const [searching2, setSearching2] = useState(false);
  const [data2, setData2] = useState(null);

  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === 1 ? setSuggest1([]) : setSuggest2([]);
      return;
    }
    slot === 1 ? setSearching1(true) : setSearching2(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === 1 ? setSuggest1(d.teams || []) : setSuggest2(d.teams || []);
    } catch {}
    slot === 1 ? setSearching1(false) : setSearching2(false);
  };

  const selectTeam = async (t, slot) => {
    setLoading(true);
    if (slot === 1) { setTeam1(t); setSuggest1([]); setSearch1(t.name); }
    else { setTeam2(t); setSuggest2([]); setSearch2(t.name); }
    try {
      const r = await fetch(`/api/team-stats?leagueId=${leagueId}&teamId=${t.id}`);
      const d = await r.json();
      if (slot === 1) setData1(d.available ? d : null);
      else setData2(d.available ? d : null);
    } catch {}
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-team-compare-${data1?.team}-vs-${data2?.team}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const formDot = (r) => (
    <div style={{ width: 16, height: 16, borderRadius: "50%", background: r === "W" ? "#4ade80" : r === "D" ? "#a78bfa" : "#f87171", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, color: "#0a0a0f", flexShrink: 0 }}>{r}</div>
  );

  const TeamBlock = ({ data, isFirst }) => (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, marginTop: isFirst ? 22 : 0 }}>
        {data.logo && <img src={data.logo} alt="" crossOrigin="anonymous" style={{ width: 34, height: 34, objectFit: "contain" }} />}
        <div>
          <div style={{ fontSize: 24, fontWeight: 900, color: "#f0f0f0" }}>{data.team}</div>
          <div style={{ fontSize: 16, color: "#e2e8f0" }}>
            {LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label} {data.seasonUsed}/{parseInt(data.seasonUsed) + 1} · {data.isCurrentSeason ? "Current Stats" : "Final Stats"}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 }}>
        {data.position && (
          <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "5px 9px", fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>
            POS: <span style={{ color: "#4ade80" }}>{data.position}{data.position === 1 ? "st" : data.position === 2 ? "nd" : data.position === 3 ? "rd" : "th"}</span>
          </div>
        )}
        <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "5px 9px", fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>
          PTS: <span style={{ color: "#4ade80" }}>{(data.wins || 0) * 3 + (data.draws || 0)}</span>
        </div>
        <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "5px 9px", fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>
          GD: <span style={{ color: (data.goalsFor - data.goalsAgainst) >= 0 ? "#4ade80" : "#f87171" }}>{(data.goalsFor - data.goalsAgainst) >= 0 ? "+" : ""}{data.goalsFor - data.goalsAgainst}</span>
        </div>
      </div>

      {data.form && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#cbd5e1", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 5 }}>Last {Math.min(data.form.length, 10)} Match Form</div>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {data.form.slice(-10).split("").map((r, i) => <div key={i}>{formDot(r)}</div>)}
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
        {[
          { label: "Played",  value: data.played,       color: "#f0f0f0" },
          { label: "Wins",    value: data.wins,         color: "#4ade80" },
          { label: "Draws",   value: data.draws,        color: "#a78bfa" },
          { label: "Losses",  value: data.losses,       color: "#f87171" },
          { label: "GF",      value: data.goalsFor,     color: "#4ade80" },
          { label: "GA",      value: data.goalsAgainst,  color: "#f87171" },
          { label: "Clean Sheets", value: data.cleanSheets,     color: "#60a5fa" },
          { label: "Avg Scored",   value: data.avgGoalsFor,     color: "#4ade80" },
          { label: "Avg Conceded", value: data.avgGoalsAgainst, color: "#f87171" },
        ].map(s => (
          <div key={s.label} style={{ background: "#13131f", borderRadius: 6, padding: "7px 4px", textAlign: "center" }}>
            <div style={{ fontSize: 23, fontWeight: 900, color: s.color }}>{s.value ?? "—"}</div>
            <div style={{ fontSize: 14, color: "#e2e8f0", marginTop: 1, textTransform: "uppercase", letterSpacing: 0.3 }}>{s.label}</div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.slice(1).map(l => (
          <button key={l.id} onClick={() => { setLeagueId(l.id); setTeam1(null); setTeam2(null); setData1(null); setData2(null); setSearch1(""); setSearch2(""); }} style={{ background: leagueId === l.id ? "#4ade8022" : "none", border: `1px solid ${leagueId === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamSearchSlot label="Team 1" search={search1} setSearch={setSearch1} suggestions={suggest1} team={team1} searching={searching1} slot={1} color="#4ade80" onSelect={selectTeam} onClear={() => setTeam1(null)} onSearch={searchTeam} />
        <TeamSearchSlot label="Team 2" search={search2} setSearch={setSearch2} suggestions={suggest2} team={team2} searching={searching2} slot={2} color="#f59e0b" onSelect={selectTeam} onClear={() => setTeam2(null)} onSearch={searchTeam} />
      </div>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 17 }}>Loading...</div>}

      {(data1 || data2) && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 16px 14px" }}>
              {data1 && <TeamBlock data={data1} isFirst={true} />}
              {data1 && data2 && <div style={{ height: 1, background: "#1a1a2a", margin: "12px 0" }} />}
              {data2 && <TeamBlock data={data2} isFirst={!data1} />}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading || !data1 || !data2} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 21, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : !data1 || !data2 ? "Select both teams to download" : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading || !data1 || !data2} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── CURRENT SEASON TEAM COMPARE (live, in-progress standings) ──────────────
function CurrentSeasonTeamCompareGraphic() {
  const cardRef = useRef(null);
  const [leagueId, setLeagueId] = useState("pl");

  const [search1, setSearch1] = useState("");
  const [suggest1, setSuggest1] = useState([]);
  const [team1, setTeam1] = useState(null);
  const [searching1, setSearching1] = useState(false);
  const [data1, setData1] = useState(null);

  const [search2, setSearch2] = useState("");
  const [suggest2, setSuggest2] = useState([]);
  const [team2, setTeam2] = useState(null);
  const [searching2, setSearching2] = useState(false);
  const [data2, setData2] = useState(null);

  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const searchTeam = async (query, slot) => {
    if (query.length < 3) {
      slot === 1 ? setSuggest1([]) : setSuggest2([]);
      return;
    }
    slot === 1 ? setSearching1(true) : setSearching2(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      slot === 1 ? setSuggest1(d.teams || []) : setSuggest2(d.teams || []);
    } catch {}
    slot === 1 ? setSearching1(false) : setSearching2(false);
  };

  const selectTeam = async (t, slot) => {
    setLoading(true);
    if (slot === 1) { setTeam1(t); setSuggest1([]); setSearch1(t.name); }
    else { setTeam2(t); setSuggest2([]); setSearch2(t.name); }
    try {
      // noFallback=true: always show the current season's live numbers,
      // including zeros before kickoff, rather than silently substituting
      // last season's completed stats (that's the free tool's job).
      const r = await fetch(`/api/team-stats?leagueId=${leagueId}&teamId=${t.id}&noFallback=true`);
      const d = await r.json();
      if (slot === 1) setData1(d.available ? d : null);
      else setData2(d.available ? d : null);
    } catch {}
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-current-season-compare-${data1?.team}-vs-${data2?.team}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const formDot = (r) => (
    <div style={{ width: 16, height: 16, borderRadius: "50%", background: r === "W" ? "#4ade80" : r === "D" ? "#a78bfa" : "#f87171", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, color: "#0a0a0f", flexShrink: 0 }}>{r}</div>
  );

  const TeamBlock = ({ data, isFirst }) => (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, marginTop: isFirst ? 22 : 0 }}>
        {data.logo && <img src={data.logo} alt="" crossOrigin="anonymous" style={{ width: 30, height: 30, objectFit: "contain" }} />}
        <div>
          <div style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0" }}>{data.team}</div>
          <div style={{ fontSize: 15, color: "#e2e8f0" }}>
            {LEAGUE_OPTIONS.find(l => l.id === leagueId)?.label} {data.seasonUsed}/{parseInt(data.seasonUsed) + 1} · Live Stats
          </div>
        </div>
      </div>

      {data.played === 0 && (
        <div style={{ fontSize: 13, color: "#f59e0b", background: "#f59e0b15", border: "1px solid #f59e0b40", borderRadius: 6, padding: "6px 10px", marginBottom: 8 }}>
          ⚠️ Season hasn't started yet for this team — 0 matches played so far.
        </div>
      )}

      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 }}>
        {data.position && (
          <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "4px 8px", fontSize: 14, fontWeight: 700, color: "#f0f0f0" }}>
            POS: <span style={{ color: "#4ade80" }}>{data.position}{data.position === 1 ? "st" : data.position === 2 ? "nd" : data.position === 3 ? "rd" : "th"}</span>
          </div>
        )}
        <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "4px 8px", fontSize: 14, fontWeight: 700, color: "#f0f0f0" }}>
          PTS: <span style={{ color: "#4ade80" }}>{(data.wins || 0) * 3 + (data.draws || 0)}</span>
        </div>
        <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 6, padding: "4px 8px", fontSize: 14, fontWeight: 700, color: "#f0f0f0" }}>
          GD: <span style={{ color: (data.goalsFor - data.goalsAgainst) >= 0 ? "#4ade80" : "#f87171" }}>{(data.goalsFor - data.goalsAgainst) >= 0 ? "+" : ""}{data.goalsFor - data.goalsAgainst}</span>
        </div>
      </div>

      {data.form && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#cbd5e1", textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 5 }}>Current Form</div>
          <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
            {data.form.slice(-10).split("").map((r, i) => <div key={i}>{formDot(r)}</div>)}
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
        {[
          { label: "Played",  value: data.played,       color: "#f0f0f0" },
          { label: "Wins",    value: data.wins,         color: "#4ade80" },
          { label: "Draws",   value: data.draws,        color: "#a78bfa" },
          { label: "Losses",  value: data.losses,       color: "#f87171" },
          { label: "GF",      value: data.goalsFor,     color: "#4ade80" },
          { label: "GA",      value: data.goalsAgainst,  color: "#f87171" },
          { label: "Clean Sheets", value: data.cleanSheets,     color: "#60a5fa" },
          { label: "Avg Scored",   value: data.avgGoalsFor,     color: "#4ade80" },
          { label: "Avg Conceded", value: data.avgGoalsAgainst, color: "#f87171" },
        ].map(s => (
          <div key={s.label} style={{ background: "#13131f", borderRadius: 6, padding: "6px 4px", textAlign: "center" }}>
            <div style={{ fontSize: 20, fontWeight: 900, color: s.color }}>{s.value ?? "—"}</div>
            <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 1, textTransform: "uppercase", letterSpacing: 0.3 }}>{s.label}</div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 12, color: "#60a5fa", background: "#60a5fa15", border: "1px solid #60a5fa40", borderRadius: 8, padding: "8px 12px" }}>
        📊 Live current-season standings — shows real in-progress numbers, including zeros before a team's season has started.
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {LEAGUE_OPTIONS.slice(1).map(l => (
          <button key={l.id} onClick={() => { setLeagueId(l.id); setTeam1(null); setTeam2(null); setData1(null); setData2(null); setSearch1(""); setSearch2(""); }} style={{ background: leagueId === l.id ? "#60a5fa22" : "none", border: `1px solid ${leagueId === l.id ? "#60a5fa" : "#2a2a3a"}`, borderRadius: 16, color: leagueId === l.id ? "#60a5fa" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 700, padding: "5px 12px", display: "flex", alignItems: "center", gap: 5 }}>
            {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt="" style={{ width: 14, height: 14, objectFit: "contain" }} />}
            {l.label}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <TeamSearchSlot label="Team 1" search={search1} setSearch={setSearch1} suggestions={suggest1} team={team1} searching={searching1} slot={1} color="#60a5fa" onSelect={selectTeam} onClear={() => setTeam1(null)} onSearch={searchTeam} />
        <TeamSearchSlot label="Team 2" search={search2} setSearch={setSearch2} suggestions={suggest2} team={team2} searching={searching2} slot={2} color="#f59e0b" onSelect={selectTeam} onClear={() => setTeam2(null)} onSearch={searchTeam} />
      </div>

      {loading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 17 }}>Loading...</div>}

      {(data1 || data2) && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 16px 14px" }}>
              {data1 && <TeamBlock data={data1} isFirst={true} />}
              {data1 && data2 && <div style={{ height: 1, background: "#1a1a2a", margin: "12px 0" }} />}
              {data2 && <TeamBlock data={data2} isFirst={!data1} />}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading || !data1 || !data2} style={{ background: "linear-gradient(135deg,#60a5fa,#3b82f6)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 21, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : !data1 || !data2 ? "Select both teams to download" : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading || !data1 || !data2} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── BEST OF EUROPE (this season: top 10 teams across the 5 major leagues; last season: top 2 from each) ───
const BOE_LEAGUES = [["pl", "Premier League"], ["laliga", "La Liga"], ["seriea", "Serie A"], ["bundesliga", "Bundesliga"], ["ligue1", "Ligue 1"]];
function BestOfEuropeGraphic() {
  const cardRef = useRef(null);
  const [teams, setTeams] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [statKey, setStatKey] = useState("cleanSheets");
  const [period, setPeriod] = useState("this"); // "this" = current season, all teams in the big 5; "last" = top 2 finishers per league
  const [progress, setProgress] = useState("");
  const [seasonLabel, setSeasonLabel] = useState("");

  const ALL_STATS = [
    { key: "cleanSheets", label: "Clean Sheets", color: "#60a5fa" },
    { key: "goalsFor", label: "Goals Scored", color: "#4ade80" },
    { key: "goalsAgainst", label: "Goals Conceded", color: "#f87171" },
    { key: "wins", label: "Wins", color: "#fbbf24" },
    { key: "yellow", label: "Yellow Cards", color: "#facc15" },
    { key: "red", label: "Red Cards", color: "#ef4444" },
  ];
  // Wins are not in the current-season feed (it carries points, not wins), and cards are not in the last-season feed,
  // so each of those options only shows for the season that has it.
  const STAT_OPTIONS = ALL_STATS.filter(s => period === "this" ? s.key !== "wins" : !["yellow", "red"].includes(s.key));
  const fewestFirst = period === "this" && statKey === "goalsAgainst";

  const switchPeriod = (p) => { setPeriod(p); setTeams(null); setError(""); setProgress(""); if ((p === "this" && statKey === "wins") || (p === "last" && ["yellow", "red"].includes(statKey))) setStatKey("cleanSheets"); };

  const loadThis = async (force) => {
    // Reuses the Stats Lab league cache (6 hours), so leagues already opened there cost nothing.
    const all = []; const failed = []; const gaps = []; let season = null;
    for (let i = 0; i < BOE_LEAGUES.length; i++) {
      const [key, label] = BOE_LEAGUES[i];
      setProgress(`Loading ${label}… (${i + 1} of ${BOE_LEAGUES.length})`);
      let data = null;
      const lsKey = `d433_statboard_v2_${key}`;
      try {
        const c = !force && JSON.parse(localStorage.getItem(lsKey) || "null");
        // A saved league that was missing teams is not reused, so a retry actually fetches them again.
        if (c && Date.now() - c.t < 6 * 3600 * 1000 && !c.data?.missing?.length && !(c.data?.expected && c.data.teams.length < c.data.expected)) data = c.data;
      } catch {}
      if (!data) {
        try {
          const r = await fetch(`/api/stat-board?leagueId=${key}${force ? `&t=${Date.now()}` : ""}`);
          const j = await r.json();
          if (r.ok && j.available !== false && j.teams?.length) {
            data = j;
            if (!j.missing?.length) { try { localStorage.setItem(lsKey, JSON.stringify({ t: Date.now(), data: j })); } catch {} }
          }
        } catch {}
      }
      if (!data) { failed.push(label); continue; }
      const gap = data.missing?.length ? data.missing : (data.expected && data.teams.length < data.expected ? [`${data.expected - data.teams.length} team(s)`] : []);
      if (gap.length) gaps.push(`${label}: ${gap.join(", ")}`);
      if (season === null) season = seasonText(data.season, data.calendar);
      data.teams.forEach(t => all.push({ ...t, leagueLabel: label }));
    }
    if (!all.length) throw new Error("Could not load this season's stats");
    setSeasonLabel(season || "");
    setError([
      failed.length ? `Not loaded: ${failed.join(", ")}. Those teams are missing from the ranking.` : "",
      gaps.length ? `Teams that could not be loaded (missing from the ranking): ${gaps.join(" | ")}.` : "",
      failed.length || gaps.length ? "Press Refresh before posting." : "",
    ].filter(Boolean).join(" "));
    return all;
  };

  const load = async (force) => {
    setLoading(true); setError(""); setTeams(null); setProgress("");
    try {
      if (period === "this") {
        setTeams(await loadThis(force === true));
      } else {
        const r = await fetch(`/api/team-stats?mode=eurotop10`);
        const d = await r.json();
        if (!d.teams?.length) throw new Error("Could not load data");
        setTeams(d.teams);
      }
    } catch (e) { setError(e.message); }
    setProgress("");
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-best-of-europe-${statKey}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const activeStat = STAT_OPTIONS.find(s => s.key === statKey);
  const val = t => t[statKey] || 0;
  const ranked = teams
    ? [...teams].sort((a, b) => (fewestFirst ? val(a) - val(b) : val(b) - val(a)) || ((a.played || 0) - (b.played || 0)))
    : [];
  const sorted = period === "this" ? ranked.slice(0, 10) : ranked;
  const maxVal = sorted.length ? Math.max(...sorted.map(val), 1) : 1;
  const minVal = sorted.length ? Math.min(...sorted.map(val)) : 0;
  // For "fewest conceded" a longer bar should mean a better defence, so the bar is scaled the other way round.
  const barPct = t => fewestFirst ? Math.max(((maxVal + 1 - val(t)) / (maxVal + 1 - minVal)) * 100, 8) : Math.max((val(t) / maxVal) * 100, 4);
  const statTitle = fewestFirst ? "Fewest Goals Conceded" : activeStat.label;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6 }}>
        {[["this", "This season"], ["last", "Last season"]].map(([id, label]) => (
          <button key={id} onClick={() => switchPeriod(id)} style={{ background: period === id ? "#4ade8022" : "none", border: `1px solid ${period === id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: period === id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 14px" }}>{label}</button>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>{period === "this" ? "The top 10 teams across the 5 major leagues for the current season, live from the league tables." : "Top 2 finishers from each of the 5 major leagues, last completed season."}</div>

      {!teams && (
        <button onClick={() => load(false)} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
          {loading ? (progress || (period === "this" ? "Loading the 5 leagues..." : "Loading all 10 teams...")) : "Load Best of Europe"}
        </button>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}

      {teams && (
        <>
          {period === "this" && (
            <button onClick={() => load(true)} disabled={loading} style={{ alignSelf: "flex-start", background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "5px 10px" }}>{loading ? (progress || "Refreshing...") : "↻ Refresh from the API (about 100 requests)"}</button>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {STAT_OPTIONS.map(s => (
              <button key={s.key} onClick={() => setStatKey(s.key)} style={{ background: statKey === s.key ? `${s.color}22` : "none", border: `1px solid ${statKey === s.key ? s.color : "#2a2a3a"}`, borderRadius: 16, color: statKey === s.key ? s.color : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
                {s.label}
              </button>
            ))}
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#fbbf24", textTransform: "uppercase", letterSpacing: 2 }}>Best of Europe</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 18 }}>
                <span style={{ fontSize: 11, color: activeStat.color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>Ranked by {statTitle}{period === "this" && seasonLabel ? ` · ${seasonLabel}` : ""}</span>
              </div>

              {sorted.map((t, i) => (
                <div key={i} style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    {t.logo && <img src={t.logo} alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, objectFit: "contain", flexShrink: 0 }} />}
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.team}</span>
                    <span style={{ fontSize: 10, color: "#e2e8f0" }}>{t.leagueLabel}</span>
                    <span style={{ fontSize: 17, fontWeight: 900, color: activeStat.color, minWidth: 26, textAlign: "right" }}>{t[statKey] ?? "—"}</span>
                  </div>
                  <div style={{ height: 7, background: "#1a1a24", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${barPct(t)}%`, height: "100%", background: activeStat.color, borderRadius: 4 }} />
                  </div>
                </div>
              ))}
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── ZONE OF INFLUENCE (manual pitch analysis, your own read of the match) ──
const ZONE_PRESETS = [
  { key: "rightAttack",   label: "Right Attacking Half-Space", x: 300, y: 130 },
  { key: "centralBox",    label: "Central Edge of the Box",     x: 210, y: 160 },
  { key: "leftAttack",    label: "Left Attacking Half-Space",   x: 120, y: 140 },
  { key: "rightMid",      label: "Right Central Midfield",      x: 300, y: 330 },
  { key: "centerCircle",  label: "Center Circle / Central Mid", x: 210, y: 340 },
  { key: "leftMid",       label: "Left Flank (Midfield)",       x: 120, y: 300 },
  { key: "defensive",     label: "Defensive Half",               x: 210, y: 540 },
];

function intensityFor(pct) {
  const p = parseFloat(pct) || 0;
  if (p >= 35) return { color: "#ef4444", label: "High" };
  if (p >= 18) return { color: "#f59e0b", label: "Medium-High" };
  if (p >= 10) return { color: "#eab308", label: "Medium" };
  if (p > 0) return { color: "#4ade80", label: "Low" };
  return { color: "#4ade80", label: "" };
}

function ZoneOfInfluenceGraphic() {
  const cardRef = useRef(null);
  const [playerName, setPlayerName] = useState("");
  const [matchContext, setMatchContext] = useState("");
  const [zones, setZones] = useState([{ zoneKey: "", pct: "", note: "" }]);
  const [downloading, setDownloading] = useState(false);

  const updateZone = (i, field, value) => {
    setZones(prev => prev.map((z, idx) => idx === i ? { ...z, [field]: value } : z));
  };

  const addZone = () => {
    if (zones.length >= 6) return;
    setZones(prev => [...prev, { zoneKey: "", pct: "", note: "" }]);
  };

  const removeZone = (i) => {
    setZones(prev => prev.filter((_, idx) => idx !== i));
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-zone-of-influence-${playerName || "player"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const activeZones = zones.filter(z => z.zoneKey && z.pct);
  const hasContent = playerName && activeZones.length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Your own read of a player's zone of influence — pick zones, set intensity %, add notes. Not real tracking data, clearly your own analysis.</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <div style={{ fontSize: 10, color: "#a855f7", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Player Name</div>
          <input value={playerName} onChange={e => setPlayerName(e.target.value)} placeholder="e.g. Lionel Messi" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
        </div>
        <div>
          <div style={{ fontSize: 10, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Match Context</div>
          <input value={matchContext} onChange={e => setMatchContext(e.target.value)} placeholder="e.g. vs England" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
        </div>
      </div>

      <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Zones (up to 6)</div>
      {zones.map((z, i) => (
        <div key={i} style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 10 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <select value={z.zoneKey} onChange={e => updateZone(i, "zoneKey", e.target.value)} style={{ flex: 1, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "7px 8px", outline: "none", fontFamily: "inherit" }}>
              <option value="">— Select zone —</option>
              {ZONE_PRESETS.map(zp => <option key={zp.key} value={zp.key}>{zp.label}</option>)}
            </select>
            <input value={z.pct} onChange={e => updateZone(i, "pct", e.target.value)} placeholder="%" style={{ width: 60, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "7px 8px", outline: "none", fontFamily: "inherit", textAlign: "center" }} />
            {zones.length > 1 && <button onClick={() => removeZone(i)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f87171", cursor: "pointer", fontFamily: "inherit", fontSize: 12, padding: "0 10px" }}>✕</button>}
          </div>
          <input value={z.note} onChange={e => updateZone(i, "note", e.target.value)} placeholder="Optional note (e.g. Primary hotspot, driving into the box)" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "7px 8px", outline: "none", fontFamily: "inherit" }} />
        </div>
      ))}
      {zones.length < 6 && (
        <button onClick={addZone} style={{ background: "none", border: "1px dashed #4ade80", borderRadius: 8, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "8px" }}>+ Add Zone</button>
      )}

      {hasContent && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "20px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: "#a855f7", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>⚔️ Zone of Influence</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <span style={{ fontSize: 18, fontWeight: 900, color: "#f0f0f0" }}>{playerName}</span>
                {matchContext && <span style={{ fontSize: 13, color: "#e2e8f0" }}> — {matchContext}</span>}
              </div>

              <div style={{ position: "relative", maxWidth: 320, margin: "0 auto" }}>
                <svg viewBox="0 0 420 680" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                  <defs>
                    {activeZones.map((z, i) => {
                      const intensity = intensityFor(z.pct);
                      return (
                        <radialGradient key={i} id={`heat${i}`} cx="50%" cy="50%" r="50%">
                          <stop offset="0%" stopColor={intensity.color} stopOpacity="0.6" />
                          <stop offset="60%" stopColor={intensity.color} stopOpacity="0.25" />
                          <stop offset="100%" stopColor={intensity.color} stopOpacity="0" />
                        </radialGradient>
                      );
                    })}
                  </defs>
                  <rect x="2" y="2" width="416" height="676" fill="#0d2818" stroke="#2a4a3a" strokeWidth="2" rx="4" />
                  <line x1="2" y1="340" x2="418" y2="340" stroke="#2a4a3a" strokeWidth="2" />
                  <circle cx="210" cy="340" r="60" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                  <rect x="110" y="20" width="200" height="90" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                  <rect x="110" y="570" width="200" height="90" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                  {activeZones.map((z, i) => {
                    const preset = ZONE_PRESETS.find(zp => zp.key === z.zoneKey);
                    if (!preset) return null;
                    const pct = parseFloat(z.pct) || 0;
                    const radius = 40 + pct * 2.2;
                    return <ellipse key={i} cx={preset.x} cy={preset.y} rx={radius} ry={radius * 0.75} fill={`url(#heat${i})`} />;
                  })}
                </svg>

                {activeZones.map((z, i) => {
                  const preset = ZONE_PRESETS.find(zp => zp.key === z.zoneKey);
                  if (!preset || !z.note) return null;
                  const intensity = intensityFor(z.pct);
                  const leftPct = (preset.x / 420) * 100;
                  const topPct = (preset.y / 680) * 100;
                  const alignLeft = leftPct < 50;
                  return (
                    <div key={i} style={{
                      position: "absolute", top: `${topPct}%`, [alignLeft ? "left" : "right"]: "4%",
                      transform: "translateY(-50%)", background: "#13131fee", border: "1px solid #2a2a3a", borderRadius: 8,
                      padding: "5px 9px", fontSize: 10, fontWeight: 700, color: "#f0f0f0", maxWidth: 120,
                      boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
                    }}>
                      <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: intensity.color, marginRight: 4 }} />
                      {z.note}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 14 }}>
                {activeZones.map((z, i) => {
                  const preset = ZONE_PRESETS.find(zp => zp.key === z.zoneKey);
                  const intensity = intensityFor(z.pct);
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 5, background: "#13131f", borderRadius: 6, padding: "4px 8px" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: intensity.color }} />
                      <span style={{ fontSize: 10, color: "#e2e8f0" }}>{preset?.label}</span>
                      <span style={{ fontSize: 11, fontWeight: 900, color: intensity.color }}>{z.pct}%</span>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontSize: 9, color: "#e2e8f0", textAlign: "center", marginTop: 12 }}>Deep433's own analysis — not tracking data</div>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── QUICK VS (Tackles + Dribbles only, fast narrative card) ────────────────
// ─── GAMEWEEK PLAYER RATING GRAPHIC ──────────────────────────────────────────
// ─── PLAYER VALUATION CARD ───────────────────────────────────────────────────
// ─── TEAM STAT BATTLE ────────────────────────────────────────────────────────
function TeamStatCell({ slot, color }) {
  if (!slot || !slot.team) return null;
  return (
    <div style={{ textAlign: "center", minWidth: 110 }}>
      {slot.team.logo && <img src={slot.team.logo} alt="" crossOrigin="anonymous" style={{ width: 52, height: 52, objectFit: "contain", margin: "0 auto 8px" }} />}
      <div style={{ fontSize: 13, fontWeight: 700, color: "#e2e8f0", marginBottom: 6 }}>{slot.team.name}</div>
      <div style={{ fontSize: 28, fontWeight: 900, color }}>{slot.statValue}</div>
      {slot.statSubtext && <div style={{ fontSize: 12, color: "#f0f0f0", fontWeight: 600, marginTop: 4 }}>{slot.statSubtext}</div>}
    </div>
  );
}

function TeamStatBattleGraphic() {
  const cardRef = useRef(null);
  const MAX_SLOTS = 10;
  const emptySlot = () => ({ search: "", suggestions: [], team: null, searching: false, statValue: "", statSubtext: "" });
  const [slots, setSlots] = useState(Array.from({ length: MAX_SLOTS }, emptySlot));
  const [activeSlots, setActiveSlots] = useState(2);
  const [statLabel, setStatLabel] = useState("");
  const [downloading, setDownloading] = useState(false);

  const colors = ["#f87171", "#4ade80", "#f59e0b", "#60a5fa", "#a855f7", "#ec4899", "#14b8a6", "#eab308", "#f97316", "#8b5cf6"];

  const updateSlot = (index, patch) => {
    setSlots(prev => prev.map((s, i) => i === index ? { ...s, ...patch } : s));
  };

  const searchTeam = async (query, index) => {
    updateSlot(index, { search: query });
    if (query.length < 3) { updateSlot(index, { suggestions: [] }); return; }
    updateSlot(index, { searching: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(index, { suggestions: d.teams || [] });
    } catch {}
    updateSlot(index, { searching: false });
  };

  const selectTeam = (t, index) => {
    updateSlot(index, { team: t, suggestions: [], search: t.name });
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      const names = slots.slice(0, activeSlots).filter(s => s.team).map(s => s.team.name).slice(0, 3).join("-vs-");
      await downloadCardImage(cardRef.current, `deep433-team-battle-${names || "teams"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const allLoaded = slots.slice(0, activeSlots).every(s => s.team && s.statValue);
  // 2-4 teams use the head-to-head VS layout; 5+ switches to a ranked list,
  // since cramming that many crests into one horizontal row stops being
  // readable, especially on mobile.
  const useRankedList = activeSlots >= 5;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Team Stat Battle — crests fetched automatically, stat values entered manually (e.g. from Opta data). 1-4 teams use a head-to-head layout, 5+ switches to a ranked list.</div>

      <input value={statLabel} onChange={e => setStatLabel(e.target.value)} placeholder="Stat label (e.g. Goals vs xG)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {slots.slice(0, activeSlots).map((slot, index) => (
          <div key={index} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <TeamThenPlayerPicker
              label={`Team ${index + 1}`}
              search={slot.search}
              setSearch={(v) => updateSlot(index, { search: v })}
              suggestions={slot.suggestions}
              team={slot.team}
              searching={slot.searching}
              slot={index}
              color={colors[index]}
              squad={[]}
              playerId=""
              onSearchTeam={(q) => searchTeam(q, index)}
              onSelectTeam={(t) => selectTeam(t, index)}
              onSelectPlayer={() => {}}
              onClearTeam={() => updateSlot(index, { team: null })}
            />
            {slot.team && (
              <>
                <input value={slot.statValue} onChange={e => updateSlot(index, { statValue: e.target.value })} placeholder="Value (e.g. -17.18)" style={{ background: "#1a1a24", border: `1.5px solid ${colors[index]}40`, borderRadius: 8, color: colors[index], fontSize: 14, fontWeight: 800, padding: "8px 10px", outline: "none", fontFamily: "inherit" }} />
                <input value={slot.statSubtext} onChange={e => updateSlot(index, { statSubtext: e.target.value })} placeholder="Subtext (e.g. 41 goals from 58.18 xG)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", fontSize: 11, padding: "6px 10px", outline: "none", fontFamily: "inherit" }} />
              </>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        {activeSlots > 1 && (
          <button onClick={() => setActiveSlots(activeSlots - 1)} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "8px", flex: 1 }}>
            − Remove Team ({activeSlots})
          </button>
        )}
        {activeSlots < MAX_SLOTS && (
          <button onClick={() => setActiveSlots(activeSlots + 1)} style={{ background: "none", border: "1px dashed #a855f7", borderRadius: 8, color: "#a855f7", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "8px", flex: 1 }}>
            + Add Another Team ({activeSlots}/{MAX_SLOTS})
          </button>
        )}
      </div>

      {allLoaded && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 26px" }}>
              <div style={{ textAlign: "center", marginBottom: 22 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5 }}>{statLabel || "STAT BATTLE"}</span>
              </div>

              {!useRankedList ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                  {Array.from({ length: Math.ceil(activeSlots / 2) }).map((_, rowIdx) => {
                    const first = slots[rowIdx * 2];
                    const second = slots[rowIdx * 2 + 1];
                    return (
                      <div key={rowIdx} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                        <TeamStatCell slot={first} color={colors[rowIdx * 2]} />
                        {second && (
                          <>
                            <div style={{ fontSize: 16, fontWeight: 900, color: "#e2e8f0" }}>VS</div>
                            <TeamStatCell slot={second} color={colors[rowIdx * 2 + 1]} />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {slots.slice(0, activeSlots).map((slot, index) => (
                    <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 10, padding: "10px 14px" }}>
                      <div style={{ fontSize: 16, fontWeight: 900, color: "#666", minWidth: 24 }}>{index + 1}</div>
                      {slot.team.logo && <img src={slot.team.logo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain", flexShrink: 0 }} />}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "#e2e8f0" }}>{slot.team.name}</div>
                        {slot.statSubtext && <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>{slot.statSubtext}</div>}
                      </div>
                      <div style={{ fontSize: 20, fontWeight: 900, color: colors[index], flexShrink: 0 }}>{slot.statValue}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#f87171,#ef4444)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


function PlayerValuationGraphic() {
  const cardRef = useRef(null);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [team, setTeam] = useState(null);
  const [searching, setSearching] = useState(false);
  const [squad, setSquad] = useState([]);
  const [playerId, setPlayerId] = useState("");
  const [player, setPlayer] = useState(null);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Manual entry — market value, Deep433's own valuation, and the
  // strengths/weaknesses/wildcard analysis are Joseph's own judgement,
  // not something fetchable from any API.
  const [nationality, setNationality] = useState("");
  const [rating, setRating] = useState("");
  const [marketValue, setMarketValue] = useState("");
  const [deepValue, setDeepValue] = useState("");
  const [strengths, setStrengths] = useState("");
  const [weaknesses, setWeaknesses] = useState("");
  const [wildcard, setWildcard] = useState("");

  const searchTeam = async (query) => {
    setSearch(query);
    if (query.length < 3) { setSuggestions([]); return; }
    setSearching(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(d.teams || []);
    } catch {}
    setSearching(false);
  };

  const selectTeam = async (t) => {
    setLoadingSquad(true);
    setTeam(t); setSuggestions([]); setSearch(t.name); setPlayerId(""); setPlayer(null); setSquad([]);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquad(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayerFromSquad = (pid) => {
    setPlayerId(pid);
    const basePlayer = squad.find(p => String(p.id) === String(pid));
    if (basePlayer) setPlayer({ ...basePlayer, teamLogo: team?.logo });
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-valuation-${player?.name || "player"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const ready = player && rating && marketValue && deepValue;

  const strengthLines = strengths.split("\n").filter(l => l.trim());
  const weaknessLines = weaknesses.split("\n").filter(l => l.trim());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Player Valuation Card — photo, name, team, position and age fetched automatically. Valuation and analysis entered manually.</div>

      <TeamThenPlayerPicker
        label="Player"
        search={search}
        setSearch={setSearch}
        suggestions={suggestions}
        team={team}
        searching={searching}
        slot={0}
        color="#4ade80"
        squad={squad}
        playerId={playerId}
        onSearchTeam={(q) => searchTeam(q)}
        onSelectTeam={(t) => selectTeam(t)}
        onSelectPlayer={(pid) => selectPlayerFromSquad(pid)}
        onClearTeam={() => setTeam(null)}
      />
      {loadingSquad && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading squad...</div>}

      {player && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, border: "1px solid #2a2a3a", borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Player Details</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input value={nationality} onChange={e => setNationality(e.target.value)} placeholder="Nationality" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <input value={rating} onChange={e => setRating(e.target.value)} placeholder="Rating (e.g. 8.6)" type="number" step="0.1" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          </div>

          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>Valuation Metrics</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input value={marketValue} onChange={e => setMarketValue(e.target.value)} placeholder="Market Value (e.g. €45.0M)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <input value={deepValue} onChange={e => setDeepValue(e.target.value)} placeholder="Deep433 Value (e.g. €58.2M)" style={{ background: "#1a1a24", border: "1.5px solid #4ade8040", borderRadius: 8, color: "#4ade80", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          </div>

          <div style={{ fontSize: 10, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>🟢 Strengths (one per line)</div>
          <textarea value={strengths} onChange={e => setStrengths(e.target.value)} placeholder="High-volume progressive carrying&#10;Elite 1v1 ground duel win %" rows={2} style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit", resize: "vertical" }} />

          <div style={{ fontSize: 10, color: "#f87171", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>🔴 Weaknesses (one per line)</div>
          <textarea value={weaknesses} onChange={e => setWeaknesses(e.target.value)} placeholder="Defensive aerial duel success (<40%)" rows={2} style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit", resize: "vertical" }} />

          <div style={{ fontSize: 10, color: "#fbbf24", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>🃏 Wildcard Factor</div>
          <textarea value={wildcard} onChange={e => setWildcard(e.target.value)} placeholder="X-Factor: Generates 0.35 xA/90 when inverted into central midfield zones." rows={2} style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit", resize: "vertical" }} />
        </div>
      )}

      {ready && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "20px 18px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4, paddingBottom: 10, borderBottom: "1px solid #1e1e30" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {player.teamLogo && <img src={player.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 26, height: 26, objectFit: "contain" }} />}
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 900, color: "#f0f0f0" }}>{player.name}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{player.position}{player.age ? ` · Age ${player.age}` : ""}{nationality ? ` · ${nationality}` : ""}</div>
                  </div>
                </div>
                <div style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", borderRadius: 8, padding: "6px 12px", textAlign: "center" }}>
                  <div style={{ fontSize: 16, fontWeight: 900, color: "#0a0f0a" }}>{rating}<span style={{ fontSize: 10 }}>/10</span></div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 14, marginTop: 14 }}>
                <div style={{ textAlign: "center", flexShrink: 0 }}>
                  {player.photo && <img src={player.photo} alt="" crossOrigin="anonymous" style={{ width: 90, height: 90, borderRadius: "50%", objectFit: "cover", border: "3px solid #4ade80" }} />}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Valuation Metrics</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 10 }}>
                    <div style={{ background: "#13131f", borderRadius: 6, padding: "6px 8px", textAlign: "center" }}>
                      <div style={{ fontSize: 9, color: "#94a3b8", textTransform: "uppercase" }}>Market Value</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0" }}>{marketValue}</div>
                    </div>
                    <div style={{ background: "#13131f", borderRadius: 6, padding: "6px 8px", textAlign: "center", border: "1px solid #4ade8040" }}>
                      <div style={{ fontSize: 9, color: "#4ade80", textTransform: "uppercase" }}>Deep433 Value</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: "#4ade80" }}>{deepValue}</div>
                    </div>
                  </div>
                </div>
              </div>

              {strengthLines.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 11, color: "#4ade80", fontWeight: 800, marginBottom: 6 }}>🟢 Strengths</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {strengthLines.map((l, i) => (
                      <div key={i} style={{ fontSize: 11, color: "#4ade80", background: "#4ade8015", border: "1px solid #4ade8040", borderRadius: 20, padding: "4px 10px" }}>{l}</div>
                    ))}
                  </div>
                </div>
              )}

              {weaknessLines.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 11, color: "#f87171", fontWeight: 800, marginBottom: 6 }}>🔴 Weaknesses</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {weaknessLines.map((l, i) => (
                      <div key={i} style={{ fontSize: 11, color: "#f87171", background: "#f8717115", border: "1px solid #f8717140", borderRadius: 20, padding: "4px 10px" }}>{l}</div>
                    ))}
                  </div>
                </div>
              )}

              {wildcard && (
                <div style={{ marginTop: 10, background: "#13100a", border: "1px solid #f59e0b40", borderRadius: 8, padding: "8px 10px" }}>
                  <div style={{ fontSize: 11, color: "#fbbf24", fontWeight: 800, marginBottom: 3 }}>🃏 Wildcard Factor</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0" }}>{wildcard}</div>
                </div>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


function GameweekRatingGraphic() {
  const cardRef = useRef(null);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [team, setTeam] = useState(null);
  const [searching, setSearching] = useState(false);
  const [squad, setSquad] = useState([]);
  const [playerId, setPlayerId] = useState("");
  const [player, setPlayer] = useState(null);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Manually entered fields — single-match data isn't available until the
  // season actually starts, so these are typed in by the Deep433 panel
  // rather than fetched.
  const [week, setWeek] = useState("");
  const [position, setPosition] = useState("");
  const [matchResult, setMatchResult] = useState("");
  const [rating, setRating] = useState("");

  // Position mode determines which stat fields actually make sense for this
  // player's performance — goals/assists mean little for a centre-back or
  // keeper, same way tackles/aerials mean little for a winger's key moment.
  const [posMode, setPosMode] = useState("attacker");
  const [stats, setStats] = useState({
    goals: "", assists: "", keyPasses: "", duelsWon: "", duelsTotal: "",
    tackles: "", interceptions: "", clearances: "", aerialsWon: "", aerialsTotal: "",
    saves: "", goalsConceded: "", cleanSheet: "",
  });
  const updateStat = (key, val) => setStats(prev => ({ ...prev, [key]: val }));

  const STAT_FIELDS = {
    attacker: [
      { key: "goals", label: "Goals" }, { key: "assists", label: "Assists" },
      { key: "keyPasses", label: "Key Passes" }, { key: "duelsWon", label: "Duels Won" }, { key: "duelsTotal", label: "of Total" },
    ],
    midfielder: [
      { key: "keyPasses", label: "Key Passes" }, { key: "tackles", label: "Tackles" },
      { key: "duelsWon", label: "Duels Won" }, { key: "duelsTotal", label: "of Total" },
    ],
    defender: [
      { key: "tackles", label: "Tackles" }, { key: "interceptions", label: "Interceptions" },
      { key: "clearances", label: "Clearances" }, { key: "aerialsWon", label: "Aerials Won" }, { key: "aerialsTotal", label: "of Total" },
    ],
    goalkeeper: [
      { key: "saves", label: "Saves" }, { key: "goalsConceded", label: "Goals Conceded" }, { key: "cleanSheet", label: "Clean Sheet (Y/N)" },
    ],
  };

  const searchTeam = async (query) => {
    setSearch(query);
    if (query.length < 3) { setSuggestions([]); return; }
    setSearching(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestions(d.teams || []);
    } catch {}
    setSearching(false);
  };

  const selectTeam = async (t) => {
    setLoadingSquad(true);
    setTeam(t); setSuggestions([]); setSearch(t.name); setPlayerId(""); setPlayer(null); setSquad([]);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquad(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayerFromSquad = (pid) => {
    setPlayerId(pid);
    const basePlayer = squad.find(p => String(p.id) === String(pid));
    if (basePlayer) {
      setPlayer(basePlayer);
      // Pre-fill position from squad data, but it stays editable since this
      // card wants a compound label (e.g. "LW / AM"), not just one role.
      setPosition(basePlayer.position || "");
    }
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-gameweek-rating-${player?.name || "player"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const ready = player && week && matchResult && rating;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Gameweek Player Rating — photo fetched automatically, everything else entered manually. Best used once the season is live and single-match stats are available.</div>

      <TeamThenPlayerPicker
        label="Player"
        search={search}
        setSearch={setSearch}
        suggestions={suggestions}
        team={team}
        searching={searching}
        slot={0}
        color="#4ade80"
        squad={squad}
        playerId={playerId}
        onSearchTeam={(q) => searchTeam(q)}
        onSelectTeam={(t) => selectTeam(t)}
        onSelectPlayer={(pid) => selectPlayerFromSquad(pid)}
        onClearTeam={() => setTeam(null)}
      />
      {loadingSquad && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading squad...</div>}

      {player && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, border: "1px solid #2a2a3a", borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Match Details (manual entry)</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <input value={week} onChange={e => setWeek(e.target.value)} placeholder="Week (e.g. Week 24)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <input value={position} onChange={e => setPosition(e.target.value)} placeholder="Position (e.g. LW / AM)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          </div>
          <input value={matchResult} onChange={e => setMatchResult(e.target.value)} placeholder="Match (e.g. Juventus 3-1 Inter)" style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />

          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>Role — determines which stats show</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[{ v: "attacker", label: "⚽ Attacker" }, { v: "midfielder", label: "🎨 Midfielder" }, { v: "defender", label: "🛡️ Defender" }, { v: "goalkeeper", label: "🧤 Goalkeeper" }].map(m => (
              <button key={m.v} onClick={() => setPosMode(m.v)} style={{ background: posMode === m.v ? "#4ade8022" : "none", border: `1px solid ${posMode === m.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: posMode === m.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "6px 10px" }}>
                {m.label}
              </button>
            ))}
          </div>

          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>Key Stats</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {STAT_FIELDS[posMode].map(f => (
              <input key={f.key} value={stats[f.key]} onChange={e => updateStat(f.key, e.target.value)} placeholder={f.label} type={f.key === "cleanSheet" ? "text" : "number"} style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            ))}
          </div>

          <div style={{ fontSize: 10, color: "#fbbf24", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>Rating</div>
          <input value={rating} onChange={e => setRating(e.target.value)} placeholder="e.g. 8.8" type="number" step="0.1" style={{ background: "#1a1a24", border: "1.5px solid #fbbf2440", borderRadius: 8, color: "#fbbf24", fontSize: 15, fontWeight: 800, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
        </div>
      )}

      {ready && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "20px 18px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                {player.teamLogo && <img src={player.teamLogo} alt="" crossOrigin="anonymous" style={{ width: 28, height: 28, objectFit: "contain" }} />}
                <div style={{ fontSize: 12, fontWeight: 800, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1 }}>European Player Ratings</div>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#4ade80" }}>{week}</div>
              </div>

              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <div style={{ textAlign: "center", flexShrink: 0 }}>
                  {player.photo && <img src={player.photo} alt="" crossOrigin="anonymous" style={{ width: 90, height: 90, borderRadius: "50%", objectFit: "cover", border: "3px solid #4ade80" }} />}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 18, fontWeight: 900, color: "#f0f0f0" }}>{player.name}</div>
                  <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 8 }}>{team?.name}{position ? ` · ${position}` : ""}</div>
                  <div style={{ fontSize: 12, color: "#e2e8f0", marginBottom: 10 }}>Match: {matchResult}</div>

                  <div style={{ background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, padding: "8px 10px" }}>
                    <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Key Stats</div>
                    <div style={{ fontSize: 12, color: "#f0f0f0", lineHeight: 1.6 }}>
                      {posMode === "attacker" && (
                        <>
                          • {stats.goals} Goal{stats.goals !== "1" ? "s" : ""} | {stats.assists} Assist{stats.assists !== "1" ? "s" : ""}<br />
                          • {stats.keyPasses} Key Passes<br />
                          • {stats.duelsWon}/{stats.duelsTotal} Duels Won
                        </>
                      )}
                      {posMode === "midfielder" && (
                        <>
                          • {stats.keyPasses} Key Passes<br />
                          • {stats.tackles} Tackles<br />
                          • {stats.duelsWon}/{stats.duelsTotal} Duels Won
                        </>
                      )}
                      {posMode === "defender" && (
                        <>
                          • {stats.tackles} Tackles | {stats.interceptions} Interceptions<br />
                          • {stats.clearances} Clearances<br />
                          • {stats.aerialsWon}/{stats.aerialsTotal} Aerials Won
                        </>
                      )}
                      {posMode === "goalkeeper" && (
                        <>
                          • {stats.saves} Saves<br />
                          • {stats.goalsConceded} Goals Conceded<br />
                          • Clean Sheet: {stats.cleanSheet}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#4ade80" }}>@Deep_433</div>
                <div style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", borderRadius: 8, padding: "8px 16px", textAlign: "center" }}>
                  <div style={{ fontSize: 9, color: "#0a0f0a", fontWeight: 700, textTransform: "uppercase" }}>Rating</div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: "#0a0f0a" }}>{rating}</div>
                </div>
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#fbbf24,#f59e0b)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


function QuickVSGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);
  const emptySlot = () => ({
    search: "", suggestions: [], team: null, searching: false,
    squad: [], playerId: "", player: null,
  });
  const [slots, setSlots] = useState([emptySlot(), emptySlot(), emptySlot(), emptySlot()]);
  const [activeSlots, setActiveSlots] = useState(2); // flexible 2-4, starts at 2

  const [loadingSquad, setLoadingSquad] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const colors = ["#a855f7", "#4ade80", "#f59e0b", "#60a5fa"];

  const updateSlot = (index, patch) => {
    setSlots(prev => prev.map((s, i) => i === index ? { ...s, ...patch } : s));
  };

  const searchTeam = async (query, index) => {
    updateSlot(index, { search: query });
    if (query.length < 3) { updateSlot(index, { suggestions: [] }); return; }
    updateSlot(index, { searching: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(index, { suggestions: d.teams || [] });
    } catch {}
    updateSlot(index, { searching: false });
  };

  const selectTeam = async (t, index) => {
    setLoadingSquad(true);
    updateSlot(index, { team: t, suggestions: [], search: t.name, playerId: "", player: null, squad: [] });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      updateSlot(index, { squad: d.players || [] });
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayerFromSquad = async (playerId, index) => {
    updateSlot(index, { playerId });
    const slot = slots[index];
    const basePlayer = slot.squad.find(p => String(p.id) === String(playerId));
    if (!basePlayer) return;
    const teamInfo = slot.team;

    setLoadingStats(true);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}${isWorldCup ? '&onlyLeagueId=1' : ''}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, age: basePlayer.age, team: teamInfo?.name, teamLogo: teamInfo?.logo }
        : { ...basePlayer, team: teamInfo?.name, teamLogo: teamInfo?.logo };
      updateSlot(index, { player: enriched });
    } catch {
      updateSlot(index, { player: basePlayer });
    }
    setLoadingStats(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      const names = slots.slice(0, activeSlots).filter(s => s.player).map(s => s.player.name).join("-vs-");
      await downloadCardImage(cardRef.current, `deep433-thebattle-${names || "players"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const allLoaded = slots.slice(0, activeSlots).every(s => s.player);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Fast head-to-head visual — up to 4 players, photos only, no stats. Search any team worldwide.</div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {slots.slice(0, activeSlots).map((slot, index) => (
          <TeamThenPlayerPicker
            key={index}
            label={`⚡ Player ${index + 1}`}
            search={slot.search}
            setSearch={(v) => updateSlot(index, { search: v })}
            suggestions={slot.suggestions}
            team={slot.team}
            searching={slot.searching}
            slot={index}
            color={colors[index]}
            squad={slot.squad}
            playerId={slot.playerId}
            onSearchTeam={searchTeam}
            onSelectTeam={selectTeam}
            onSelectPlayer={selectPlayerFromSquad}
            onClearTeam={() => updateSlot(index, { team: null })}
          />
        ))}
      </div>

      {activeSlots < 4 && (
        <button onClick={() => setActiveSlots(activeSlots + 1)} style={{ background: "none", border: "1px dashed #a855f7", borderRadius: 8, color: "#a855f7", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "8px" }}>
          + Add Another Player ({activeSlots}/4)
        </button>
      )}

      {(loadingSquad || loadingStats) && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      {allLoaded && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 26px" }}>
              <div style={{ textAlign: "center", marginBottom: 22 }}>
                <span style={{ fontSize: 24, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5 }}>THE BATTLE</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, flexWrap: "wrap" }}>
                {slots.slice(0, activeSlots).map((slot, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <div style={{ textAlign: "center", minWidth: 90 }}>
                      {slot.player.photo && <img src={slot.player.photo} alt="" crossOrigin="anonymous" style={{ width: activeSlots > 2 ? 70 : 92, height: activeSlots > 2 ? 70 : 92, borderRadius: "50%", objectFit: "cover", border: `3px solid ${colors[index]}`, margin: "0 auto 10px" }} />}
                      <div style={{ fontSize: activeSlots > 2 ? 15 : 19, fontWeight: 900, color: colors[index] }}>{slot.player.name}</div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 4 }}>
                        {TEAM_FLAG_CODES[slot.player.team] && <img src={`https://flagcdn.com/w40/${TEAM_FLAG_CODES[slot.player.team]}.png`} alt="" style={{ width: 18, height: 13, objectFit: "cover", borderRadius: 2 }} />}
                        <span style={{ fontSize: 12, color: "#e2e8f0" }}>{slot.player.team}</span>
                      </div>
                    </div>
                    {index < activeSlots - 1 && (
                      <div style={{ textAlign: "center", padding: "0 4px" }}>
                        <div style={{ fontSize: activeSlots > 2 ? 15 : 20, fontWeight: 900, color: "#e2e8f0" }}>VS</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </GraphicCard>
          <button onClick={download} disabled={downloading} style={{ background: "linear-gradient(135deg,#a855f7,#4ade80)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── BEYOND THE SCORESHEET (single player praise, non-scoresheet stats) ─────
function BeyondScoresheetGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);

  const [searchTeam, setSearchTeamText] = useState("");
  const [suggestTeam, setSuggestTeam] = useState([]);
  const [team, setTeam] = useState(null);
  const [searchingTeam, setSearchingTeam] = useState(false);
  const [squad, setSquad] = useState([]);
  const [playerId, setPlayerId] = useState("");
  const [player, setPlayer] = useState(null);
  const [note, setNote] = useState("");

  const [loadingSquad, setLoadingSquad] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [debugData, setDebugData] = useState(null);
  const [debugLoading, setDebugLoading] = useState(false);

  const doSearchTeam = async (query) => {
    if (query.length < 3) { setSuggestTeam([]); return; }
    setSearchingTeam(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setSuggestTeam(d.teams || []);
    } catch {}
    setSearchingTeam(false);
  };

  const selectTeamFn = async (t) => {
    setLoadingSquad(true);
    setTeam(t); setSuggestTeam([]); setSearchTeamText(t.name);
    setPlayerId(""); setPlayer(null); setSquad([]);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquad(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const selectPlayerFn = async (pid) => {
    setPlayerId(pid);
    const basePlayer = squad.find(p => String(p.id) === String(pid));
    if (!basePlayer) return;
    setLoadingStats(true);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${pid}&season=${season}&teamId=${team?.id}${isWorldCup ? '&onlyLeagueId=1' : ''}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, age: basePlayer.age, team: team?.name, teamLogo: team?.logo }
        : { ...basePlayer, team: team?.name, teamLogo: team?.logo };
      setPlayer(enriched);
    } catch {
      setPlayer(basePlayer);
    }
    setLoadingStats(false);
  };

  const fetchDebug = async () => {
    if (!player || !team) return;
    setDebugLoading(true);
    setDebugData(null);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${player.id}&season=${season}&teamId=${team.id}${isWorldCup ? '&onlyLeagueId=1' : ''}&debug=true`);
      const d = await r.json();
      setDebugData(d);
    } catch (e) {
      setDebugData({ error: e.message });
    }
    setDebugLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-beyond-scoresheet-${player?.name}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Praise for the players whose value doesn't show up in goals and assists. Search any team worldwide.</div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <TeamThenPlayerPicker label="🎯 Player" search={searchTeam} setSearch={setSearchTeamText} suggestions={suggestTeam} team={team} searching={searchingTeam} slot="target" color="#4ade80" squad={squad} playerId={playerId} onSearchTeam={doSearchTeam} onSelectTeam={selectTeamFn} onSelectPlayer={selectPlayerFn} onClearTeam={() => setTeam(null)} />

      {(loadingSquad || loadingStats) && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      {player && (
        <>
          <div>
            <div style={{ fontSize: 10, color: "#a855f7", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Why he stands out (optional note)</div>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Anchors the midfield without ever making a headline" style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "24px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>👁️ Beyond The Scoresheet</span>
              </div>

              <div style={{ textAlign: "center", marginBottom: 18 }}>
                {player.photo && <img src={player.photo} alt="" crossOrigin="anonymous" style={{ width: 88, height: 88, borderRadius: "50%", objectFit: "cover", border: "3px solid #4ade80", margin: "0 auto 10px" }} />}
                <div style={{ fontSize: 22, fontWeight: 900, color: "#f0f0f0" }}>{player.name}</div>
                <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 2 }}>{player.team}</div>
              </div>

              {note && (
                <div style={{ background: "#13131f", border: "1px solid #4ade8033", borderRadius: 10, padding: "12px 16px", marginBottom: 16, textAlign: "center" }}>
                  <span style={{ fontSize: 13, color: "#f0f0f0", fontStyle: "italic" }}>"{note}"</span>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {[
                  { label: "Goals", value: player.goals, color: "#e2e8f0" },
                  { label: "Assists", value: player.assists, color: "#e2e8f0" },
                  { label: "Tackles", value: player.tackles, color: "#4ade80" },
                  { label: "Interceptions", value: player.interceptions, color: "#60a5fa" },
                  { label: "Duels Won", value: player.duelsWon, color: "#f59e0b" },
                  { label: "Key Passes", value: player.keyPasses, color: "#a855f7" },
                  { label: "Acc. Passes", value: player.passAccuracy ?? null, color: "#4ade80" },
                  { label: "Apps", value: player.appearances, color: "#e2e8f0" },
                ].map(s => (
                  <div key={s.label} style={{ background: "#13131f", borderRadius: 10, padding: "14px 10px", textAlign: "center" }}>
                    <div style={{ fontSize: 26, fontWeight: 900, color: s.color }}>{s.value ?? "—"}</div>
                    <div style={{ fontSize: 11, color: "#e2e8f0", marginTop: 3, textTransform: "uppercase", letterSpacing: 0.5 }}>{s.label}</div>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 10, color: "#e2e8f0", textAlign: "center", marginTop: 14 }}>Not on the scoresheet. Still doing the work.</div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
          <button onClick={fetchDebug} disabled={debugLoading} style={{ background: "none", border: "1px dashed #444", borderRadius: 8, color: "#888", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, padding: "8px", width: "100%", marginTop: 6 }}>
            {debugLoading ? "Loading raw data..." : "🐛 Show Raw Data"}
          </button>
          {debugData && (
            <pre style={{ background: "#0a0a0f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 12, fontSize: 11, color: "#8f8", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {JSON.stringify(debugData, null, 2)}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

// ─── BACK FOUR BATTLE (4 individual defenders, any teams) ───────────────────
function BackFourBattleGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);
  const SLOTS = ["d1", "d2", "d3", "d4"];
  const SLOT_COLORS = { d1: "#4ade80", d2: "#a855f7", d3: "#60a5fa", d4: "#f59e0b" };

  const [state, setState] = useState(() => {
    const init = {};
    SLOTS.forEach(s => { init[s] = { search: "", suggestions: [], team: null, searching: false, squad: [], playerId: "", player: null }; });
    return init;
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const [debugData, setDebugData] = useState({});
  const [debugLoading, setDebugLoading] = useState({});
  const [downloading, setDownloading] = useState(false);

  const updateSlot = (slot, patch) => setState(prev => ({ ...prev, [slot]: { ...prev[slot], ...patch } }));

  const fetchDebug = async (slot) => {
    const { playerId, team } = state[slot];
    if (!playerId || !team) return;
    setDebugLoading(prev => ({ ...prev, [slot]: true }));
    setDebugData(prev => ({ ...prev, [slot]: null }));
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${team.id}&debug=true`);
      const d = await r.json();
      setDebugData(prev => ({ ...prev, [slot]: d }));
    } catch (e) {
      setDebugData(prev => ({ ...prev, [slot]: { error: e.message } }));
    }
    setDebugLoading(prev => ({ ...prev, [slot]: false }));
  };

  const searchTeam = async (query, slot) => {
    if (query.length < 3) { updateSlot(slot, { suggestions: [] }); return; }
    updateSlot(slot, { searching: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(slot, { suggestions: d.teams || [] });
    } catch {}
    updateSlot(slot, { searching: false });
  };

  const selectTeam = async (t, slot) => {
    updateSlot(slot, { team: t, suggestions: [], search: t.name, playerId: "", player: null, squad: [] });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      updateSlot(slot, { squad: d.players || [] });
    } catch {}
  };

  const selectPlayer = async (playerId, slot) => {
    updateSlot(slot, { playerId });
    const squad = state[slot].squad;
    const basePlayer = squad.find(p => String(p.id) === String(playerId));
    if (!basePlayer) return;
    const teamInfo = state[slot].team;
    setLoadingStats(true);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, team: teamInfo?.name, teamLogo: teamInfo?.logo }
        : { ...basePlayer, team: teamInfo?.name, teamLogo: teamInfo?.logo };
      updateSlot(slot, { player: enriched });
    } catch {
      updateSlot(slot, { player: basePlayer });
    }
    setLoadingStats(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-back-four-battle.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const allSelected = SLOTS.every(s => state[s].player);
  const STATS = [
    { key: "tackles", label: "Tackles" },
    { key: "interceptions", label: "Interceptions" },
    { key: "duelsWon", label: "Duels Won" },
    { key: "passAccuracy", label: "Acc. Passes" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Compare any 4 defenders, any teams — build your own Side by Side.</div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {SLOTS.map((slot, i) => (
          <TeamThenPlayerPicker
            key={slot}
            label={`🛡️ Defender ${i + 1}`}
            search={state[slot].search}
            setSearch={(v) => updateSlot(slot, { search: v })}
            suggestions={state[slot].suggestions}
            team={state[slot].team}
            searching={state[slot].searching}
            slot={slot}
            color={SLOT_COLORS[slot]}
            squad={state[slot].squad}
            playerId={state[slot].playerId}
            onSearchTeam={searchTeam}
            onSelectTeam={selectTeam}
            onSelectPlayer={selectPlayer}
            onClearTeam={() => updateSlot(slot, { team: null })}
          />
        ))}
      </div>

      {loadingStats && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {SLOTS.map((slot, i) => state[slot].player && (
          <button key={slot} onClick={() => fetchDebug(slot)} disabled={debugLoading[slot]} style={{ background: "none", border: "1px dashed #444", borderRadius: 8, color: "#888", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 600, padding: "6px 10px" }}>
            {debugLoading[slot] ? "Loading..." : `🐛 P${i + 1} Raw Data`}
          </button>
        ))}
      </div>
      {SLOTS.map(slot => debugData[slot] && (
        <pre key={slot} style={{ background: "#0a0a0f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 12, fontSize: 11, color: "#8f8", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {JSON.stringify(debugData[slot], null, 2)}
        </pre>
      ))}

      {allSelected && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "24px 18px" }}>
              <div style={{ textAlign: "center", marginTop: 30, marginBottom: 18 }}>
                <span style={{ fontSize: 22, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5 }}>Side by Side</span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 12 }}>
                {SLOTS.map(slot => {
                  const p = state[slot].player;
                  return (
                    <div key={slot} style={{ textAlign: "center" }}>
                      {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover", border: `2px solid ${SLOT_COLORS[slot]}`, margin: "0 auto 6px" }} />}
                      <div style={{ fontSize: 12, fontWeight: 900, color: SLOT_COLORS[slot], lineHeight: 1.2 }}>{p.name}</div>
                      <div style={{ fontSize: 10, color: "#e2e8f0" }}>{p.team}</div>
                    </div>
                  );
                })}
              </div>

              {STATS.map(stat => {
                const values = SLOTS.map(slot => parseFloat(state[slot].player[stat.key]) || 0);
                const maxVal = Math.max(...values);
                return (
                  <div key={stat.key} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6, textAlign: "center" }}>{stat.label}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                      {SLOTS.map((slot, i) => {
                        const isBest = values[i] === maxVal && maxVal > 0;
                        return (
                          <div key={slot} style={{ textAlign: "center", background: "#13131f", borderRadius: 8, padding: "8px 4px" }}>
                            <span style={{ fontSize: 22, fontWeight: 900, color: SLOT_COLORS[slot] }}>
                              {state[slot].player[stat.key] ?? "—"}{stat.suffix || ""}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── TRIO BATTLE (3 players, Midfield or Attack, any teams) ─────────────────
function TrioBattleGraphic() {
  const cardRef = useRef(null);
  const [season, setSeason] = useState(2025);
  const [isWorldCup, setIsWorldCup] = useState(false);
  const [posType, setPosType] = useState("attack");
  const SLOTS = ["p1", "p2", "p3"];
  const SLOT_COLORS = { p1: "#4ade80", p2: "#a855f7", p3: "#f59e0b" };

  const [state, setState] = useState(() => {
    const init = {};
    SLOTS.forEach(s => { init[s] = { search: "", suggestions: [], team: null, searching: false, squad: [], playerId: "", player: null }; });
    return init;
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const [debugData, setDebugData] = useState({});
  const [debugLoading, setDebugLoading] = useState({});
  const [downloading, setDownloading] = useState(false);

  const updateSlot = (slot, patch) => setState(prev => ({ ...prev, [slot]: { ...prev[slot], ...patch } }));

  const fetchDebug = async (slot) => {
    const { playerId, team } = state[slot];
    if (!playerId || !team) return;
    setDebugLoading(prev => ({ ...prev, [slot]: true }));
    setDebugData(prev => ({ ...prev, [slot]: null }));
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${team.id}&debug=true`);
      const d = await r.json();
      setDebugData(prev => ({ ...prev, [slot]: d }));
    } catch (e) {
      setDebugData(prev => ({ ...prev, [slot]: { error: e.message } }));
    }
    setDebugLoading(prev => ({ ...prev, [slot]: false }));
  };

  const searchTeam = async (query, slot) => {
    if (query.length < 3) { updateSlot(slot, { suggestions: [] }); return; }
    updateSlot(slot, { searching: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(slot, { suggestions: d.teams || [] });
    } catch {}
    updateSlot(slot, { searching: false });
  };

  const selectTeam = async (t, slot) => {
    updateSlot(slot, { team: t, suggestions: [], search: t.name, playerId: "", player: null, squad: [] });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      updateSlot(slot, { squad: d.players || [] });
    } catch {}
  };

  const selectPlayer = async (playerId, slot) => {
    updateSlot(slot, { playerId });
    const squad = state[slot].squad;
    const basePlayer = squad.find(p => String(p.id) === String(playerId));
    if (!basePlayer) return;
    const teamInfo = state[slot].team;
    setLoadingStats(true);
    try {
      const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${playerId}&season=${season}&teamId=${teamInfo?.id}`);
      const d = await r.json();
      const enriched = d.available
        ? { ...d, photo: basePlayer.photo, team: teamInfo?.name, teamLogo: teamInfo?.logo }
        : { ...basePlayer, team: teamInfo?.name, teamLogo: teamInfo?.logo };
      updateSlot(slot, { player: enriched });
    } catch {
      updateSlot(slot, { player: basePlayer });
    }
    setLoadingStats(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-trio-battle-${posType}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const allSelected = SLOTS.every(s => state[s].player);
  const STAT_SETS = {
    midfield: [
      { key: "keyPasses", label: "Key Passes" },
      { key: "tackles", label: "Tackles" },
      { key: "passAccuracy", label: "Acc. Passes" },
      { key: "duelsWon", label: "Duels Won" },
    ],
    attack: [
      { key: "goals", label: "Goals" },
      { key: "assists", label: "Assists" },
      { key: "dribbles", label: "Dribbles" },
      { key: "shotsOnTarget", label: "Shots On Target" },
    ],
  };
  const STATS = STAT_SETS[posType];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Compare any 3 players, any teams — Midfield or Attack trio.</div>

      <div style={{ display: "flex", gap: 6 }}>
        {[{ v: "midfield", label: "🎨 Midfield" }, { v: "attack", label: "⚔️ Attack" }].map(p => (
          <button key={p.v} onClick={() => setPosType(p.v)} style={{ background: posType === p.v ? "#4ade8022" : "none", border: `1px solid ${posType === p.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: posType === p.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}>
            {p.label}
          </button>
        ))}
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Season</div>
        <div style={{ display: "flex", gap: 6 }}>
          {[{ v: 2025, wc: false, label: "2025-26 Season" }, { v: 2026, wc: false, label: "2026-27 Season" }, { v: 2026, wc: true, label: "2026 (World Cup)" }].map((s, si) => (
            <button key={si} onClick={() => { setSeason(s.v); setIsWorldCup(s.wc); }} style={{ background: (season === s.v && isWorldCup === s.wc) ? "#4ade8022" : "none", border: `1px solid ${(season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: (season === s.v && isWorldCup === s.wc) ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {SLOTS.map((slot, i) => (
          <TeamThenPlayerPicker
            key={slot}
            label={`${posType === "midfield" ? "🎨" : "⚔️"} Player ${i + 1}`}
            search={state[slot].search}
            setSearch={(v) => updateSlot(slot, { search: v })}
            suggestions={state[slot].suggestions}
            team={state[slot].team}
            searching={state[slot].searching}
            slot={slot}
            color={SLOT_COLORS[slot]}
            squad={state[slot].squad}
            playerId={state[slot].playerId}
            onSearchTeam={searchTeam}
            onSelectTeam={selectTeam}
            onSelectPlayer={selectPlayer}
            onClearTeam={() => updateSlot(slot, { team: null })}
          />
        ))}
      </div>

      {loadingStats && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading...</div>}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {SLOTS.map((slot, i) => state[slot].player && (
          <button key={slot} onClick={() => fetchDebug(slot)} disabled={debugLoading[slot]} style={{ background: "none", border: "1px dashed #444", borderRadius: 8, color: "#888", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 600, padding: "6px 10px" }}>
            {debugLoading[slot] ? "Loading..." : `🐛 P${i + 1} Raw Data`}
          </button>
        ))}
      </div>
      {SLOTS.map(slot => debugData[slot] && (
        <pre key={slot} style={{ background: "#0a0a0f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 12, fontSize: 11, color: "#8f8", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {JSON.stringify(debugData[slot], null, 2)}
        </pre>
      ))}

      {allSelected && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "24px 18px" }}>
              <div style={{ textAlign: "center", marginTop: 30, marginBottom: 18 }}>
                <span style={{ fontSize: 22, fontWeight: 900, color: "#f0f0f0", letterSpacing: -0.5 }}>Side by Side</span>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 12 }}>
                {SLOTS.map(slot => {
                  const p = state[slot].player;
                  return (
                    <div key={slot} style={{ textAlign: "center" }}>
                      {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover", border: `2px solid ${SLOT_COLORS[slot]}`, margin: "0 auto 6px" }} />}
                      <div style={{ fontSize: 13, fontWeight: 900, color: SLOT_COLORS[slot], lineHeight: 1.2 }}>{p.name}</div>
                      <div style={{ fontSize: 10, color: "#e2e8f0" }}>{p.team}</div>
                    </div>
                  );
                })}
              </div>

              {STATS.map(stat => {
                const values = SLOTS.map(slot => parseFloat(state[slot].player[stat.key]) || 0);
                const maxVal = Math.max(...values);
                return (
                  <div key={stat.key} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6, textAlign: "center" }}>{stat.label}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                      {SLOTS.map((slot, i) => {
                        const isBest = values[i] === maxVal && maxVal > 0;
                        return (
                          <div key={slot} style={{ textAlign: "center", background: "#13131f", borderRadius: 8, padding: "10px 4px" }}>
                            <span style={{ fontSize: 24, fontWeight: 900, color: SLOT_COLORS[slot] }}>
                              {state[slot].player[stat.key] ?? "—"}{stat.suffix || ""}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── LEAGUE TOTALS (Total Goals + Top 20 Combined Assists, per league) ──────
function LeagueTotalsGraphic() {
  const cardRef = useRef(null);
  const [leagues, setLeagues] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [statView, setStatView] = useState("goals");

  const load = async () => {
    setLoading(true); setError(""); setLeagues(null);
    try {
      const r = await fetch(`/api/team-stats?mode=leaguetotals`);
      const d = await r.json();
      if (!d.leagues?.length) throw new Error("Could not load data");
      setLeagues(d.leagues);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-league-totals-${statView}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const key = statView === "goals" ? "totalGoals" : "top20Assists";
  const color = statView === "goals" ? "#4ade80" : "#a855f7";
  const sorted = leagues ? [...leagues].sort((a, b) => (b[key] || 0) - (a[key] || 0)) : [];
  const maxVal = sorted.length ? Math.max(...sorted.map(l => l[key] || 0), 1) : 1;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Total goals scored per league (true total). Assists shown are the combined total of each league's top 20 assist providers, not every player.</div>

      {!leagues && (
        <button onClick={load} disabled={loading} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
          {loading ? "Loading all 5 leagues..." : "Load League Totals"}
        </button>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}

      {leagues && (
        <>
          <div style={{ display: "flex", gap: 6 }}>
            {[{ v: "goals", label: "⚽ Total Goals" }, { v: "assists", label: "🎯 Top 20 Assists" }].map(s => (
              <button key={s.v} onClick={() => setStatView(s.v)} style={{ background: statView === s.v ? `${color}22` : "none", border: `1px solid ${statView === s.v ? color : "#2a2a3a"}`, borderRadius: 8, color: statView === s.v ? color : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}>
                {s.label}
              </button>
            ))}
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0" }}>League Totals</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 18 }}>
                <span style={{ fontSize: 11, color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>
                  {statView === "goals" ? "Total Goals Scored" : "Top 20 Combined Assists"}
                </span>
              </div>

              {sorted.map((l, i) => (
                <div key={i} style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0" }}>{l.leagueLabel}</span>
                    <span style={{ fontSize: 17, fontWeight: 900, color }}>{l[key] ?? "—"}</span>
                  </div>
                  <div style={{ height: 7, background: "#1a1a24", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${Math.max(((l[key] || 0) / maxVal) * 100, 4)}%`, height: "100%", background: color, borderRadius: 4 }} />
                  </div>
                </div>
              ))}

              {statView === "assists" && (
                <div style={{ fontSize: 9, color: "#666", textAlign: "center", marginTop: 8 }}>Combined total of each league's top 20 assist providers — not every player in the league.</div>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── EUROPE TOP PLAYERS (scorers, assists, most booked: top 10 combined across the 5 major leagues) ───
const EURO_PLAYER_STATS = [
  { key: "scorers", label: "Top Scorers", title: "Europe's Top Scorers", color: "#4ade80", val: p => p.goals || 0, unit: "goals", extra: p => (p.appearances ? `${p.appearances} apps` : "") },
  { key: "assists", label: "Top Assists", title: "Europe's Top Assists", color: "#a855f7", val: p => p.assists || 0, unit: "assists", extra: p => (p.appearances ? `${p.appearances} apps` : "") },
  { key: "yellow", label: "Most Yellow Cards", title: "Europe's Most Booked Players", color: "#fbbf24", val: p => p.yellow || 0, unit: "yellow cards", extra: p => (p.red ? `${p.red} red` : "") },
  { key: "red", label: "Most Red Cards", title: "Europe's Most Sent Off", color: "#f87171", val: p => p.red || 0, unit: "red cards", extra: p => (p.yellow ? `${p.yellow} yellow` : "") },
];
function EuroAssistsGraphic() {
  const cardRef = useRef(null);
  const [players, setPlayers] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [statKey, setStatKey] = useState("scorers");
  const [period, setPeriod] = useState("this");
  const [seasonUsed, setSeasonUsed] = useState(null);
  const def = EURO_PLAYER_STATS.find(s => s.key === statKey);

  // Changing the stat or the season clears the old card, so a stale list is never shown under a new heading.
  const pick = (setter, v) => { setter(v); setPlayers(null); setError(""); };

  const load = async () => {
    setLoading(true); setError(""); setPlayers(null);
    try {
      const r = await fetch(`/api/team-stats?mode=euroassists&stat=${statKey}&season=${period}`);
      const d = await r.json();
      if (!d.players?.length) throw new Error(d.error || "Could not load data");
      setPlayers(d.players);
      setSeasonUsed(d.season);
      if (d.failed?.length) setError(`Not loaded: ${d.failed.join(", ")}. Players from those leagues are missing, press Load again to retry.`);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-euro-${statKey}-${period}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const maxVal = players?.length ? Math.max(...players.map(def.val), 1) : 1;
  const chip = (active, color) => ({ background: active ? `${color}22` : "none", border: `1px solid ${active ? color : "#2a2a3a"}`, borderRadius: 16, color: active ? color : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 14px" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 6 }}>
        {[["this", "This season"], ["last", "Last season"]].map(([id, label]) => (
          <button key={id} onClick={() => pick(setPeriod, id)} style={chip(period === id, "#4ade80")}>{label}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {EURO_PLAYER_STATS.map(st => (
          <button key={st.key} onClick={() => pick(setStatKey, st.key)} style={chip(statKey === st.key, st.color)}>{st.label}</button>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Top 10 players across the 5 major European leagues, {period === "this" ? "current season" : "last completed season"}. Each load uses 5 API requests.</div>

      {!players && (
        <button onClick={load} disabled={loading} style={{ background: def.color, border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
          {loading ? "Loading all 5 leagues..." : `Load ${def.label}`}
        </button>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 13 }}>{error}</div>}

      {players && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "44px 18px 18px" }}>
              <div style={{ textAlign: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#fbbf24", textTransform: "uppercase", letterSpacing: 2 }}>{def.title}</span>
              </div>
              <div style={{ textAlign: "center", marginBottom: 18 }}>
                <span style={{ fontSize: 11, color: def.color, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>Big 5 Leagues · {seasonUsed ? seasonText(seasonUsed, false) : ""}</span>
              </div>

              {players.map((p, i) => (
                <div key={i} style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />}
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                    <span style={{ fontSize: 10, color: "#e2e8f0", whiteSpace: "nowrap" }}>{[p.team, def.extra(p)].filter(Boolean).join(" · ")}</span>
                    <span style={{ fontSize: 17, fontWeight: 900, color: def.color, minWidth: 26, textAlign: "right" }}>{def.val(p)}</span>
                  </div>
                  <div style={{ height: 7, background: "#1a1a24", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${Math.max((def.val(p) / maxVal) * 100, 4)}%`, height: "100%", background: def.color, borderRadius: 4 }} />
                  </div>
                </div>
              ))}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px" }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── PREDICTED LINEUP (visual pitch, fixed positions, team-then-squad search) ─
// Two coordinate sets — "Your Team" compressed into the bottom half of the
// pitch, "Opponent" mirrored into the top half, so both full XIs fit on one
// pitch without overlapping (previously "Your Team" alone spanned the full
// height, leaving no room for a second team).
// Multiple selectable formations, each with home (bottom-half) and away
// (mirrored top-half) coordinate sets. Attacking lines are kept well clear
// of the halfway line (y=340) on both sides — minimum ~70px gap between the
// two front lines — since a tighter gap was causing visual overlap at the
// centre circle.
const FORMATIONS = {
  "4-3-3": {
    home: [
      { key: "gk",  label: "GK",  x: 210, y: 655 },
      { key: "lb",  label: "LB",  x: 60,  y: 565 },
      { key: "cb1", label: "CB",  x: 150, y: 585 },
      { key: "cb2", label: "CB",  x: 270, y: 585 },
      { key: "rb",  label: "RB",  x: 360, y: 565 },
      { key: "dm",  label: "DM",  x: 210, y: 505 },
      { key: "cm1", label: "CM",  x: 130, y: 460 },
      { key: "cm2", label: "CM",  x: 290, y: 460 },
      { key: "lw",  label: "LW",  x: 60,  y: 390 },
      { key: "st",  label: "ST",  x: 210, y: 375 },
      { key: "rw",  label: "RW",  x: 360, y: 390 },
    ],
    away: [
      { key: "gk",  label: "GK",  x: 210, y: 25 },
      { key: "lb",  label: "LB",  x: 360, y: 115 },
      { key: "cb1", label: "CB",  x: 270, y: 95 },
      { key: "cb2", label: "CB",  x: 150, y: 95 },
      { key: "rb",  label: "RB",  x: 60,  y: 115 },
      { key: "dm",  label: "DM",  x: 210, y: 175 },
      { key: "cm1", label: "CM",  x: 290, y: 220 },
      { key: "cm2", label: "CM",  x: 130, y: 220 },
      { key: "lw",  label: "LW",  x: 360, y: 290 },
      { key: "st",  label: "ST",  x: 210, y: 305 },
      { key: "rw",  label: "RW",  x: 60,  y: 290 },
    ],
  },
  "4-4-2": {
    home: [
      { key: "gk",  label: "GK",  x: 210, y: 655 },
      { key: "lb",  label: "LB",  x: 50,  y: 565 },
      { key: "cb1", label: "CB",  x: 150, y: 585 },
      { key: "cb2", label: "CB",  x: 270, y: 585 },
      { key: "rb",  label: "RB",  x: 370, y: 565 },
      { key: "lm",  label: "LM",  x: 50,  y: 460 },
      { key: "cm1", label: "CM",  x: 150, y: 475 },
      { key: "cm2", label: "CM",  x: 270, y: 475 },
      { key: "rm",  label: "RM",  x: 370, y: 460 },
      { key: "st1", label: "ST",  x: 160, y: 375 },
      { key: "st2", label: "ST",  x: 260, y: 375 },
    ],
    away: [
      { key: "gk",  label: "GK",  x: 210, y: 25 },
      { key: "lb",  label: "LB",  x: 370, y: 115 },
      { key: "cb1", label: "CB",  x: 270, y: 95 },
      { key: "cb2", label: "CB",  x: 150, y: 95 },
      { key: "rb",  label: "RB",  x: 50,  y: 115 },
      { key: "lm",  label: "LM",  x: 370, y: 220 },
      { key: "cm1", label: "CM",  x: 270, y: 205 },
      { key: "cm2", label: "CM",  x: 150, y: 205 },
      { key: "rm",  label: "RM",  x: 50,  y: 220 },
      { key: "st1", label: "ST",  x: 260, y: 305 },
      { key: "st2", label: "ST",  x: 160, y: 305 },
    ],
  },
  "4-2-3-1": {
    home: [
      { key: "gk",  label: "GK",  x: 210, y: 655 },
      { key: "lb",  label: "LB",  x: 60,  y: 565 },
      { key: "cb1", label: "CB",  x: 150, y: 585 },
      { key: "cb2", label: "CB",  x: 270, y: 585 },
      { key: "rb",  label: "RB",  x: 360, y: 565 },
      { key: "dm1", label: "DM",  x: 160, y: 505 },
      { key: "dm2", label: "DM",  x: 260, y: 505 },
      { key: "lam", label: "LAM", x: 70,  y: 445 },
      { key: "cam", label: "CAM", x: 210, y: 450 },
      { key: "ram", label: "RAM", x: 350, y: 445 },
      { key: "st",  label: "ST",  x: 210, y: 375 },
    ],
    away: [
      { key: "gk",  label: "GK",  x: 210, y: 25 },
      { key: "lb",  label: "LB",  x: 360, y: 115 },
      { key: "cb1", label: "CB",  x: 270, y: 95 },
      { key: "cb2", label: "CB",  x: 150, y: 95 },
      { key: "rb",  label: "RB",  x: 60,  y: 115 },
      { key: "dm1", label: "DM",  x: 260, y: 175 },
      { key: "dm2", label: "DM",  x: 160, y: 175 },
      { key: "lam", label: "LAM", x: 350, y: 235 },
      { key: "cam", label: "CAM", x: 210, y: 230 },
      { key: "ram", label: "RAM", x: 70,  y: 235 },
      { key: "st",  label: "ST",  x: 210, y: 305 },
    ],
  },
  "3-5-2": {
    home: [
      { key: "gk",  label: "GK",  x: 210, y: 655 },
      { key: "cb1", label: "CB",  x: 130, y: 585 },
      { key: "cb2", label: "CB",  x: 210, y: 595 },
      { key: "cb3", label: "CB",  x: 290, y: 585 },
      { key: "lwb", label: "LWB", x: 50,  y: 505 },
      { key: "rwb", label: "RWB", x: 370, y: 505 },
      { key: "cm1", label: "CM",  x: 140, y: 470 },
      { key: "cm2", label: "CM",  x: 210, y: 480 },
      { key: "cm3", label: "CM",  x: 280, y: 470 },
      { key: "st1", label: "ST",  x: 160, y: 380 },
      { key: "st2", label: "ST",  x: 260, y: 380 },
    ],
    away: [
      { key: "gk",  label: "GK",  x: 210, y: 25 },
      { key: "cb1", label: "CB",  x: 290, y: 95 },
      { key: "cb2", label: "CB",  x: 210, y: 85 },
      { key: "cb3", label: "CB",  x: 130, y: 95 },
      { key: "lwb", label: "LWB", x: 370, y: 175 },
      { key: "rwb", label: "RWB", x: 50,  y: 175 },
      { key: "cm1", label: "CM",  x: 280, y: 210 },
      { key: "cm2", label: "CM",  x: 210, y: 200 },
      { key: "cm3", label: "CM",  x: 140, y: 210 },
      { key: "st1", label: "ST",  x: 260, y: 300 },
      { key: "st2", label: "ST",  x: 160, y: 300 },
    ],
  },
  "3-4-2-1": {
    home: [
      { key: "gk",  label: "GK",  x: 210, y: 655 },
      { key: "cb1", label: "CB",  x: 130, y: 585 },
      { key: "cb2", label: "CB",  x: 210, y: 595 },
      { key: "cb3", label: "CB",  x: 290, y: 585 },
      { key: "lwb", label: "LWB", x: 50,  y: 500 },
      { key: "rwb", label: "RWB", x: 370, y: 500 },
      { key: "dm1", label: "DM",  x: 150, y: 490 },
      { key: "dm2", label: "DM",  x: 270, y: 490 },
      { key: "lam", label: "LAM", x: 130, y: 415 },
      { key: "ram", label: "RAM", x: 290, y: 415 },
      { key: "st",  label: "ST",  x: 210, y: 375 },
    ],
    away: [
      { key: "gk",  label: "GK",  x: 210, y: 25 },
      { key: "cb1", label: "CB",  x: 290, y: 95 },
      { key: "cb2", label: "CB",  x: 210, y: 85 },
      { key: "cb3", label: "CB",  x: 130, y: 95 },
      { key: "lwb", label: "LWB", x: 370, y: 180 },
      { key: "rwb", label: "RWB", x: 50,  y: 180 },
      { key: "dm1", label: "DM",  x: 270, y: 190 },
      { key: "dm2", label: "DM",  x: 150, y: 190 },
      { key: "lam", label: "LAM", x: 290, y: 265 },
      { key: "ram", label: "RAM", x: 130, y: 265 },
      { key: "st",  label: "ST",  x: 210, y: 305 },
    ],
  },
};
const FORMATION_NAMES = Object.keys(FORMATIONS);

function PredictedLineupGraphic() {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [cardTitle, setCardTitle] = useState("Lineup"); // toggle between "Lineup" and "Predicted Lineup"

  // Home ("Your Team") state
  const [teamSearch, setTeamSearch] = useState("");
  const [teamSuggestions, setTeamSuggestions] = useState([]);
  const [team, setTeam] = useState(null);
  const [searchingTeam, setSearchingTeam] = useState(false);
  const [squad, setSquad] = useState([]);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [homeFormation, setHomeFormation] = useState("4-3-3");
  const [selected, setSelected] = useState({});

  // Away ("Opponent") state
  const [oppSearch, setOppSearch] = useState("");
  const [oppSuggestions, setOppSuggestions] = useState([]);
  const [oppTeam, setOppTeam] = useState(null);
  const [searchingOpp, setSearchingOpp] = useState(false);
  const [oppSquad, setOppSquad] = useState([]);
  const [loadingOppSquad, setLoadingOppSquad] = useState(false);
  const [awayFormation, setAwayFormation] = useState("4-3-3");
  const [oppSelected, setOppSelected] = useState({});

  // Note: "home" and "away" here refer to top-half/bottom-half pitch
  // coordinates, not which team is actually home/away in the match — "Your
  // Team" renders using the top-half set, "Opponent" the bottom-half set.
  const homePositions = FORMATIONS[homeFormation].away;
  const awayPositions = FORMATIONS[awayFormation].home;

  const resetSelectionFor = (positions) => {
    const init = {};
    positions.forEach(p => { init[p.key] = ""; });
    return init;
  };

  const searchTeam = async (query) => {
    setTeamSearch(query);
    if (query.length < 3) { setTeamSuggestions([]); return; }
    setSearchingTeam(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setTeamSuggestions(d.teams || []);
    } catch {}
    setSearchingTeam(false);
  };

  const selectTeam = async (t) => {
    setLoadingSquad(true);
    setTeam(t); setTeamSuggestions([]); setTeamSearch(t.name);
    setSelected(resetSelectionFor(FORMATIONS[homeFormation].home));
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setSquad(d.players || []);
    } catch {}
    setLoadingSquad(false);
  };

  const searchOpp = async (query) => {
    setOppSearch(query);
    if (query.length < 3) { setOppSuggestions([]); return; }
    setSearchingOpp(true);
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      setOppSuggestions(d.teams || []);
    } catch {}
    setSearchingOpp(false);
  };

  const selectOppTeam = async (t) => {
    setLoadingOppSquad(true);
    setOppTeam(t); setOppSuggestions([]); setOppSearch(t.name);
    setOppSelected(resetSelectionFor(FORMATIONS[awayFormation].away));
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      setOppSquad(d.players || []);
    } catch {}
    setLoadingOppSquad(false);
  };

  // Changing formation resets that team's position selections, since the
  // position keys themselves change between formations (e.g. "dm" doesn't
  // exist in 4-4-2), so old selections wouldn't cleanly carry over anyway.
  const changeHomeFormation = (f) => {
    setHomeFormation(f);
    setSelected(resetSelectionFor(FORMATIONS[f].home));
  };
  const changeAwayFormation = (f) => {
    setAwayFormation(f);
    setOppSelected(resetSelectionFor(FORMATIONS[f].away));
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-lineup-${team?.name}-vs-${oppTeam?.name || "opponent"}.png`, "#0a3d1f", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const filledCount = homePositions.filter(p => selected[p.key]).length;
  const oppFilledCount = awayPositions.filter(p => oppSelected[p.key]).length;
  const getPlayer = (key) => squad.find(p => String(p.id) === String(selected[key]));
  const getOppPlayer = (key) => oppSquad.find(p => String(p.id) === String(oppSelected[key]));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Search both teams, pick each side's formation, then assign players to positions on one pitch.</div>
      <div style={{ fontSize: 10, color: "#666" }}>Note: if a player just transferred, they may not appear until the squad list officially syncs (usually within a few days).</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div style={{ position: "relative" }}>
          <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Your Team</div>
          <input
            value={teamSearch}
            onChange={e => searchTeam(e.target.value)}
            placeholder="Search team..."
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          />
          {teamSuggestions.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
              {teamSuggestions.map(t => (
                <div key={t.id} onClick={() => selectTeam(t)} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                  {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                  {t.name}
                </div>
              ))}
            </div>
          )}
          <select
            value={homeFormation}
            onChange={e => changeHomeFormation(e.target.value)}
            style={{ width: "100%", marginTop: 6, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#4ade80", fontSize: 12, padding: "7px 10px", outline: "none", fontFamily: "inherit", fontWeight: 700 }}
          >
            {FORMATION_NAMES.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <div style={{ position: "relative" }}>
          <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Opponent</div>
          <input
            value={oppSearch}
            onChange={e => searchOpp(e.target.value)}
            placeholder="Search team..."
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
          />
          {oppSuggestions.length > 0 && (
            <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
              {oppSuggestions.map(t => (
                <div key={t.id} onClick={() => selectOppTeam(t)} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                  {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                  {t.name}
                </div>
              ))}
            </div>
          )}
          <select
            value={awayFormation}
            onChange={e => changeAwayFormation(e.target.value)}
            style={{ width: "100%", marginTop: 6, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f59e0b", fontSize: 12, padding: "7px 10px", outline: "none", fontFamily: "inherit", fontWeight: 700 }}
          >
            {FORMATION_NAMES.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
      </div>

      {(loadingSquad || loadingOppSquad) && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12 }}>Loading squad...</div>}

      {(squad.length > 0 || oppSquad.length > 0) && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {squad.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase" }}>Your Team Positions</div>
              {homePositions.map(pos => (
                <div key={pos.key}>
                  <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 3 }}>{pos.label}</div>
                  <select
                    value={selected[pos.key] || ""}
                    onChange={e => setSelected(prev => ({ ...prev, [pos.key]: e.target.value }))}
                    style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }}
                  >
                    <option value="">— Select —</option>
                    {squad.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}
          {oppSquad.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase" }}>Opponent Positions</div>
              {awayPositions.map(pos => (
                <div key={pos.key}>
                  <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 3 }}>{pos.label}</div>
                  <select
                    value={oppSelected[pos.key] || ""}
                    onChange={e => setOppSelected(prev => ({ ...prev, [pos.key]: e.target.value }))}
                    style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit" }}
                  >
                    <option value="">— Select —</option>
                    {oppSquad.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(filledCount > 0 || oppFilledCount > 0) && (team || oppTeam) && (
        <>
          <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
            {["Lineup", "Predicted Lineup"].map(t => (
              <button key={t} onClick={() => setCardTitle(t)} style={{ background: cardTitle === t ? "#4ade8022" : "none", border: `1px solid ${cardTitle === t ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: cardTitle === t ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "6px 12px" }}>
                {t}
              </button>
            ))}
          </div>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "20px 18px" }}>
              <div style={{ textAlign: "center", marginTop: 30, marginBottom: 4 }}>
                <span style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0" }}>{cardTitle}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 16 }}>
                {team?.logo && <img src={team.logo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain" }} />}
                <span style={{ fontSize: 13, color: "#a78bfa", fontWeight: 700 }}>
                  {team && oppTeam ? `${team.name} (${homeFormation}) vs ${oppTeam.name} (${awayFormation})` : (team ? `${team.name} (${homeFormation})` : `${oppTeam.name} (${awayFormation})`)}
                </span>
                {oppTeam?.logo && <img src={oppTeam.logo} alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, objectFit: "contain" }} />}
              </div>

              <div style={{ position: "relative", maxWidth: 380, margin: "0 auto" }}>
                <svg viewBox="0 0 420 680" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                  <rect x="2" y="2" width="416" height="676" fill="#0d2818" stroke="#2a4a3a" strokeWidth="2" rx="4" />
                  <line x1="2" y1="340" x2="418" y2="340" stroke="#2a4a3a" strokeWidth="2" />
                  <circle cx="210" cy="340" r="60" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                  <rect x="110" y="20" width="200" height="90" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                  <rect x="110" y="570" width="200" height="90" fill="none" stroke="#2a4a3a" strokeWidth="2" />
                </svg>

                {team && homePositions.map(pos => {
                  const p = getPlayer(pos.key);
                  const leftPct = (pos.x / 420) * 100;
                  const topPct = (pos.y / 680) * 100;
                  return (
                    <div key={pos.key} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)", textAlign: "center", width: 60 }}>
                      {p ? (
                        <>
                          {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: "2px solid #4ade80", margin: "0 auto 2px", display: "block" }} />}
                          <div style={{ fontSize: 8, fontWeight: 800, color: "#fff", textShadow: "0 1px 3px rgba(0,0,0,0.8)", lineHeight: 1.1 }}>{p.name?.split(" ").slice(-1)[0]}</div>
                        </>
                      ) : (
                        <div style={{ fontSize: 8, fontWeight: 700, color: "#4ade8088" }}>{pos.label}</div>
                      )}
                    </div>
                  );
                })}

                {oppTeam && awayPositions.map(pos => {
                  const p = getOppPlayer(pos.key);
                  const leftPct = (pos.x / 420) * 100;
                  const topPct = (pos.y / 680) * 100;
                  return (
                    <div key={pos.key} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)", textAlign: "center", width: 60 }}>
                      {p ? (
                        <>
                          {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover", border: "2px solid #f59e0b", margin: "0 auto 2px", display: "block" }} />}
                          <div style={{ fontSize: 8, fontWeight: 800, color: "#fff", textShadow: "0 1px 3px rgba(0,0,0,0.8)", lineHeight: 1.1 }}>{p.name?.split(" ").slice(-1)[0]}</div>
                        </>
                      ) : (
                        <div style={{ fontSize: 8, fontWeight: 700, color: "#f59e0b88" }}>{pos.label}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── TEAM OF THE WEEK (flexible formation, universal, any league) ───────────
function TeamOfWeekGraphic() {
  const cardRef = useRef(null);
  const [gameweek, setGameweek] = useState("");
  const [defCount, setDefCount] = useState(4);
  const [midCount, setMidCount] = useState(3);
  const [attCount, setAttCount] = useState(3);
  const [downloading, setDownloading] = useState(false);
  const [ratings, setRatings] = useState({});

  const buildSlotKeys = (defN, midN, attN) => {
    const keys = ["gk"];
    for (let i = 1; i <= defN; i++) keys.push(`d${i}`);
    for (let i = 1; i <= midN; i++) keys.push(`m${i}`);
    for (let i = 1; i <= attN; i++) keys.push(`a${i}`);
    return keys;
  };

  const [slots, setSlots] = useState(() => {
    const init = {};
    buildSlotKeys(4, 3, 3).forEach(k => { init[k] = { search: "", suggestions: [], team: null, searching: false, squad: [], playerId: "", player: null }; });
    return init;
  });

  const updateSlot = (key, patch) => setSlots(prev => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const handleCountChange = (line, value) => {
    const n = Math.max(1, Math.min(6, parseInt(value) || 1));
    if (line === "def") setDefCount(n);
    if (line === "mid") setMidCount(n);
    if (line === "att") setAttCount(n);

    const newDefN = line === "def" ? n : defCount;
    const newMidN = line === "mid" ? n : midCount;
    const newAttN = line === "att" ? n : attCount;
    const newKeys = buildSlotKeys(newDefN, newMidN, newAttN);

    setSlots(prev => {
      const next = {};
      newKeys.forEach(k => {
        next[k] = prev[k] || { search: "", suggestions: [], team: null, searching: false, squad: [], playerId: "", player: null };
      });
      return next;
    });
  };

  const searchTeam = async (query, key) => {
    if (query.length < 3) { updateSlot(key, { suggestions: [] }); return; }
    updateSlot(key, { searching: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(key, { suggestions: d.teams || [] });
    } catch {}
    updateSlot(key, { searching: false });
  };

  const selectTeam = async (t, key) => {
    updateSlot(key, { team: t, suggestions: [], search: t.name, playerId: "", player: null, squad: [] });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      updateSlot(key, { squad: d.players || [] });
    } catch {}
  };

  const selectPlayer = (playerId, key) => {
    updateSlot(key, { playerId });
    const basePlayer = slots[key].squad.find(p => String(p.id) === String(playerId));
    if (basePlayer) updateSlot(key, { player: { ...basePlayer, team: slots[key].team?.name } });
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-team-of-the-week-${gameweek}.png`, "#0a3d1f", transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const slotKeys = buildSlotKeys(defCount, midCount, attCount);
  const filledCount = slotKeys.filter(k => slots[k]?.player).length;

  // Compute pitch coordinates dynamically based on how many are in each line
  const getLineY = (line) => ({ gk: 620, def: 480, mid: 340, att: 150 }[line]);
  const getLineX = (index, total) => {
    if (total === 1) return 210;
    const spacing = 320 / (total - 1);
    return 50 + index * spacing;
  };

  const positions = {};
  positions.gk = { x: 210, y: getLineY("gk") };
  for (let i = 1; i <= defCount; i++) positions[`d${i}`] = { x: getLineX(i - 1, defCount), y: getLineY("def") };
  for (let i = 1; i <= midCount; i++) positions[`m${i}`] = { x: getLineX(i - 1, midCount), y: getLineY("mid") };
  for (let i = 1; i <= attCount; i++) positions[`a${i}`] = { x: getLineX(i - 1, attCount), y: getLineY("att") };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Build a Team of the Week — any league, any players, flexible formation.</div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Gameweek / Round</div>
        <input
          value={gameweek}
          onChange={e => setGameweek(e.target.value)}
          placeholder="e.g. Gameweek 3"
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <div>
          <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Defenders</div>
          <input type="number" min="1" max="6" value={defCount} onChange={e => handleCountChange("def", e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 10px", outline: "none", fontFamily: "inherit" }} />
        </div>
        <div>
          <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Midfielders</div>
          <input type="number" min="1" max="6" value={midCount} onChange={e => handleCountChange("mid", e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 10px", outline: "none", fontFamily: "inherit" }} />
        </div>
        <div>
          <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Attackers</div>
          <input type="number" min="1" max="6" value={attCount} onChange={e => handleCountChange("att", e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 10px", outline: "none", fontFamily: "inherit" }} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {slotKeys.map(key => {
          const label = key === "gk" ? "GK" : key.startsWith("d") ? `DEF ${key.slice(1)}` : key.startsWith("m") ? `MID ${key.slice(1)}` : `ATT ${key.slice(1)}`;
          const slot = slots[key] || { search: "", suggestions: [], team: null, searching: false, squad: [], playerId: "", player: null };
          return (
            <div key={key} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <TeamThenPlayerPicker
                label={label}
                search={slot.search}
                setSearch={(v) => updateSlot(key, { search: v })}
                suggestions={slot.suggestions}
                team={slot.team}
                searching={slot.searching}
                slot={key}
                color="#4ade80"
                squad={slot.squad}
                playerId={slot.playerId}
                onSearchTeam={searchTeam}
                onSelectTeam={selectTeam}
                onSelectPlayer={selectPlayer}
                onClearTeam={() => updateSlot(key, { team: null })}
              />
              {slot.player && (
                <input
                  type="number" step="0.1" min="0" max="10"
                  value={ratings[key] ?? ""}
                  onChange={e => setRatings(prev => ({ ...prev, [key]: e.target.value }))}
                  placeholder="Rating (e.g. 8.2)"
                  style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#fbbf24", fontSize: 12, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
                />
              )}
            </div>
          );
        })}
      </div>

      {filledCount > 0 && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "20px 18px" }}>
              <div style={{ textAlign: "center", marginTop: 30, marginBottom: 4 }}>
                <span style={{
                  fontSize: 23, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.5,
                  background: "linear-gradient(90deg,#4ade80,#818cf8,#fbbf24)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
                }}>⭐ Team of the Week</span>
              </div>
              {gameweek && (
                <div style={{ textAlign: "center", marginBottom: 16 }}>
                  <span style={{ fontSize: 13, color: "#a78bfa", fontWeight: 700 }}>{gameweek}</span>
                </div>
              )}

              <div style={{ position: "relative", maxWidth: 320, margin: "0 auto" }}>
                <svg viewBox="0 0 420 680" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                  <defs>
                    <linearGradient id="pitchGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#164d2e" />
                      <stop offset="50%" stopColor="#0d3a20" />
                      <stop offset="100%" stopColor="#164d2e" />
                    </linearGradient>
                  </defs>
                  {/* Mown-stripe effect — alternating shade bands */}
                  {Array.from({ length: 8 }).map((_, i) => (
                    <rect key={i} x="2" y={2 + i * 84.5} width="416" height="84.5" fill={i % 2 === 0 ? "#ffffff06" : "transparent"} />
                  ))}
                  <rect x="2" y="2" width="416" height="676" fill="url(#pitchGrad)" stroke="#4ade8055" strokeWidth="2.5" rx="6" />
                  <line x1="2" y1="340" x2="418" y2="340" stroke="#4ade8055" strokeWidth="2" />
                  <circle cx="210" cy="340" r="60" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <circle cx="210" cy="340" r="3" fill="#4ade8055" />
                  <rect x="110" y="20" width="200" height="90" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <rect x="150" y="20" width="120" height="40" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <rect x="110" y="570" width="200" height="90" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <rect x="150" y="620" width="120" height="40" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <path d="M 2 2 A 14 14 0 0 1 16 2" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <path d="M 418 2 A 14 14 0 0 0 404 2" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <path d="M 2 678 A 14 14 0 0 0 16 678" fill="none" stroke="#4ade8055" strokeWidth="2" />
                  <path d="M 418 678 A 14 14 0 0 1 404 678" fill="none" stroke="#4ade8055" strokeWidth="2" />
                </svg>

                {slotKeys.map(key => {
                  const p = slots[key]?.player;
                  const pos = positions[key];
                  const rating = ratings[key];
                  if (!pos) return null;
                  const leftPct = (pos.x / 420) * 100;
                  const topPct = (pos.y / 680) * 100;
                  return (
                    <div key={key} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)", textAlign: "center", width: 78 }}>
                      {p ? (
                        <>
                          <div style={{ position: "relative", width: 44, height: 44, margin: "0 auto 3px" }}>
                            <div style={{ position: "absolute", inset: -3, borderRadius: "50%", background: "linear-gradient(135deg,#4ade80,#22c55e)", filter: "blur(4px)", opacity: 0.55 }} />
                            {p.photo && <img src={p.photo} alt="" crossOrigin="anonymous" style={{ position: "relative", width: 44, height: 44, borderRadius: "50%", objectFit: "cover", border: "2.5px solid #4ade80", display: "block" }} />}
                          </div>
                          <div style={{
                            display: "inline-block", background: "rgba(10,15,10,0.75)", borderRadius: 5,
                            padding: "1px 6px", marginBottom: 2,
                          }}>
                            <div style={{ fontSize: 10, fontWeight: 800, color: "#fff", lineHeight: 1.2 }}>{p.name?.split(" ").slice(-1)[0]}</div>
                          </div>
                          <div style={{ fontSize: 8, color: "#86efac", textShadow: "0 1px 3px rgba(0,0,0,0.9)", marginBottom: rating ? 2 : 0 }}>{p.team}</div>
                          {rating && (
                            <div style={{
                              display: "inline-block", background: "linear-gradient(135deg,#fbbf24,#f59e0b)",
                              borderRadius: 5, padding: "1px 7px", boxShadow: "0 2px 6px rgba(251,191,36,0.4)",
                            }}>
                              <span style={{ fontSize: 10, fontWeight: 900, color: "#0a0f0a" }}>{parseFloat(rating).toFixed(1)}</span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div style={{ fontSize: 9, fontWeight: 700, color: "#4ade8088" }}>{key === "gk" ? "GK" : ""}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── PLAYER TRAJECTORY (one player, multiple past seasons) ──────────────────
function PlayerTrajectoryGraphic() {
  const cardRef = useRef(null);
  const YEARS_BACK = 4; // current season + 4 prior = 5 seasons shown
  const emptySlot = () => ({
    teamSearch: "", teamSuggestions: [], team: null, searchingTeam: false,
    squad: [], loadingSquad: false, playerId: "", basePlayer: null,
    seasons: null, loadingSeasons: false,
  });
  const [slots, setSlots] = useState([emptySlot(), emptySlot(), emptySlot()]);
  const [activeSlots, setActiveSlots] = useState(1); // how many slots are visible (1-3)
  const [downloading, setDownloading] = useState(false);
  const [metricMode, setMetricMode] = useState("attacking"); // "attacking" | "defensive"
  const [showRawData, setShowRawData] = useState(false);

  const updateSlot = (index, patch) => {
    setSlots(prev => prev.map((s, i) => i === index ? { ...s, ...patch } : s));
  };

  const searchTeam = async (index, query) => {
    updateSlot(index, { teamSearch: query });
    if (query.length < 3) { updateSlot(index, { teamSuggestions: [] }); return; }
    updateSlot(index, { searchingTeam: true });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsearch&query=${encodeURIComponent(query)}`);
      const d = await r.json();
      updateSlot(index, { teamSuggestions: d.teams || [] });
    } catch {}
    updateSlot(index, { searchingTeam: false });
  };

  const selectTeam = async (index, t) => {
    updateSlot(index, { loadingSquad: true, team: t, teamSuggestions: [], teamSearch: t.name, playerId: "", basePlayer: null, seasons: null });
    try {
      const r = await fetch(`/api/team-stats?mode=teamsquad&teamId=${t.id}`);
      const d = await r.json();
      updateSlot(index, { squad: d.players || [] });
    } catch {}
    updateSlot(index, { loadingSquad: false });
  };

  const loadTrajectory = async (index, pid) => {
    const slot = slots[index];
    updateSlot(index, { playerId: pid });
    const p = slot.squad.find(sp => String(sp.id) === String(pid));
    updateSlot(index, { basePlayer: p });
    if (!p) return;

    updateSlot(index, { loadingSeasons: true, seasons: null });
    const currentSeason = 2025;
    const results = [];
    for (let i = 0; i <= YEARS_BACK; i++) {
      const season = currentSeason - i;
      try {
        const r = await fetch(`/api/team-stats?mode=playerseason&playerId=${pid}&season=${season}`);
        const d = await r.json();
        if (d.available) {
          results.push({ season: `${season}-${String(season + 1).slice(-2)}`, team: d.team, goals: d.goals, assists: d.assists, appearances: d.appearances, rating: d.rating, tackles: d.tackles, interceptions: d.interceptions, keyPasses: d.keyPasses, passAccuracy: d.passAccuracy });
        } else {
          results.push({ season: `${season}-${String(season + 1).slice(-2)}`, team: null, goals: null, assists: null, appearances: null, rating: null, tackles: null, interceptions: null, keyPasses: null, passAccuracy: null });
        }
      } catch {
        results.push({ season: `${season}-${String(season + 1).slice(-2)}`, team: null, goals: null, assists: null, appearances: null, rating: null, tackles: null, interceptions: null, keyPasses: null, passAccuracy: null });
      }
    }
    updateSlot(index, { seasons: results.reverse(), loadingSeasons: false });
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      const names = slots.slice(0, activeSlots).filter(s => s.basePlayer).map(s => s.basePlayer.name).join("-");
      await downloadCardImage(cardRef.current, `deep433-trajectory-${names || "players"}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const renderGroupedBarChart = () => {
    const activePlayers = slots.slice(0, activeSlots).filter(s => s.seasons && s.basePlayer);
    if (activePlayers.length === 0) return null;

    const primaryKey = metricMode === "defensive" ? "tackles" : metricMode === "creative" ? "keyPasses" : metricMode === "overall" ? "appearances" : "goals";
    const secondaryKey = metricMode === "defensive" ? "interceptions" : metricMode === "creative" ? "passAccuracy" : metricMode === "overall" ? "rating" : "assists";
    // Combining into one "total" bar only makes sense when both metrics are
    // counts (Goals+Assists, Tackles+Interceptions). Creative mode mixes a
    // count (Key Passes) with a percentage (Pass Accuracy), and Overall mode
    // mixes a count (Appearances) with a small decimal rating (6.5-8.5) — so
    // those can't be meaningfully added; bar stays primary-metric-only.
    const isCombinable = metricMode === "attacking" || metricMode === "defensive";
    const getBarValue = (s) => isCombinable ? (s[primaryKey] || 0) + (s[secondaryKey] || 0) : s[primaryKey];

    // All players share the same season labels (same YEARS_BACK loop), so
    // use the first active player's season list as the shared x-axis.
    const seasonLabels = activePlayers[0].seasons.map(s => s.season);
    const colors = ["#4ade80", "#a855f7", "#f59e0b"];

    const maxBarValue = Math.max(
      ...activePlayers.flatMap(p => p.seasons.map(s => s[primaryKey] !== null ? getBarValue(s) : 0)),
      1
    );
    // Round the axis max up to a clean multiple of 10 for readable gridline values
    const axisMax = Math.max(Math.ceil(maxBarValue / 10) * 10, 10);

    // Extra bottom padding to fit: season label, plus one stacked split
    // line per player (each on its own row, properly spaced, not crammed
    // into one line — that's what made this cramped before).
    const chartW = 360, chartH = 190 + (activePlayers.length - 1) * 10, padL = 26, padR = 10, padT = 18, padB = 32 + (activePlayers.length - 1) * 10;
    const plotW = chartW - padL - padR, plotH = chartH - padT - padB;
    // Wider gap between season groups (groupGapFrac reserves space between
    // groups, separate from the bars themselves) for clearer separation.
    const groupGapFrac = 0.22;
    const groupW = plotW / seasonLabels.length;
    const usableGroupW = groupW * (1 - groupGapFrac);
    const barW = Math.min(15, (usableGroupW - 6) / activePlayers.length);
    const barGap = 3;

    // Fixed gridline values at clean intervals (e.g. 10, 20, 30...) rather
    // than arbitrary fractions, per feedback for easier reading.
    const gridStep = axisMax <= 30 ? 10 : axisMax <= 60 ? 20 : 30;
    const gridValues = [];
    for (let v = 0; v <= axisMax; v += gridStep) gridValues.push(v);

    return (
      <svg viewBox={`0 0 ${chartW} ${chartH}`} xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
        {gridValues.map((v, gi) => {
          const y = padT + plotH - (v / axisMax) * plotH;
          return (
            <g key={gi}>
              <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#1e1e30" strokeWidth="1" />
              <text x={padL - 4} y={y + 3} fill="#5a5a6a" fontSize="7" fontWeight="600" textAnchor="end">{v}</text>
            </g>
          );
        })}
        {seasonLabels.map((label, si) => {
          const groupX = padL + si * groupW;
          const groupCenter = groupX + groupW / 2;
          const totalBarsWidth = activePlayers.length * barW + (activePlayers.length - 1) * barGap;
          const startX = groupCenter - totalBarsWidth / 2;

          return (
            <g key={si}>
              {activePlayers.map((p, pi) => {
                const s = p.seasons[si];
                const barX = startX + pi * (barW + barGap);
                if (s[primaryKey] === null) return null;
                const barValue = getBarValue(s);
                const barH = Math.max((barValue / axisMax) * plotH, 2);
                const barY = padT + plotH - barH;
                return (
                  <g key={pi}>
                    <rect x={barX} y={barY} width={barW} height={barH} fill={colors[pi]} rx={metricMode === "defensive" ? "0" : metricMode === "creative" ? "5" : metricMode === "overall" ? "1" : "2"} />
                    <text x={barX + barW / 2} y={barY - 4} fill={colors[pi]} fontSize="9" fontWeight="900" textAnchor="middle">{barValue}</text>
                  </g>
                );
              })}
              {/* Season label */}
              <text x={groupCenter} y={padT + plotH + 12} fill="#e2e8f0" fontSize="8" fontWeight="700" textAnchor="middle">{label}</text>
              {/* Split breakdown, stacked one line per player with real spacing.
                  Deliberately smaller and more muted than the main bar labels
                  so the eye stays on the combined totals first. */}
              {activePlayers.map((p, pi) => {
                const s = p.seasons[si];
                if (s[primaryKey] === null) return null;
                const splitText = isCombinable ? `${s[primaryKey]}+${s[secondaryKey]}` : metricMode === "overall" ? `${Number(s[secondaryKey]).toFixed(1)} rtg` : `${s[secondaryKey]}%`;
                return (
                  <text key={pi} x={groupCenter} y={padT + plotH + 23 + pi * 9} fill={colors[pi]} fillOpacity="0.7" fontSize="6.5" fontWeight="700" textAnchor="middle">{splitText}</text>
                );
              })}

            </g>
          );
        })}
      </svg>
    );
  };

  const anyPlayerLoaded = slots.slice(0, activeSlots).some(s => s.seasons && s.basePlayer);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Compare up to 3 players' trajectory across the last {YEARS_BACK + 1} seasons.</div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[{ v: "attacking", label: "⚽ Goals & Assists" }, { v: "defensive", label: "🛡️ Tackles & Interceptions" }, { v: "creative", label: "🎨 Key Passes & Pass Accuracy" }, { v: "overall", label: "📊 Appearances & Rating" }].map(t => (
          <button
            key={t.v}
            onClick={() => setMetricMode(t.v)}
            style={{ background: metricMode === t.v ? "#4ade8022" : "none", border: `1px solid ${metricMode === t.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: metricMode === t.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "7px 12px" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {slots.slice(0, activeSlots).map((slot, index) => (
        <div key={index} style={{ border: "1px solid #2a2a3a", borderRadius: 8, padding: 10 }}>
          <div style={{ fontSize: 10, color: index === 0 ? "#4ade80" : index === 1 ? "#a855f7" : "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Player {index + 1}{index > 0 ? " (optional)" : ""}</div>
          <div style={{ position: "relative" }}>
            <input
              value={slot.teamSearch}
              onChange={e => searchTeam(index, e.target.value)}
              placeholder="Search team..."
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            />
            {slot.teamSuggestions.length > 0 && (
              <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, background: "#13131f", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 4, maxHeight: 160, overflowY: "auto" }}>
                {slot.teamSuggestions.map(t => (
                  <div key={t.id} onClick={() => selectTeam(index, t)} style={{ padding: "8px 12px", cursor: "pointer", fontSize: 13, color: "#f0f0f0", display: "flex", alignItems: "center", gap: 8 }}>
                    {t.logo && <img src={t.logo} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} />}
                    {t.name}
                  </div>
                ))}
              </div>
            )}
          </div>
          {slot.loadingSquad && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12, marginTop: 6 }}>Loading squad...</div>}
          {slot.squad.length > 0 && (
            <select
              value={slot.playerId}
              onChange={e => loadTrajectory(index, e.target.value)}
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit", marginTop: 6 }}
            >
              <option value="">— Select player —</option>
              {slot.squad.map(p => <option key={p.id} value={p.id}>{p.name} ({p.position})</option>)}
            </select>
          )}
          {slot.loadingSeasons && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 12, marginTop: 6 }}>Loading {YEARS_BACK + 1} seasons of history...</div>}
        </div>
      ))}

      {activeSlots < 3 && (
        <button onClick={() => setActiveSlots(activeSlots + 1)} style={{ background: "none", border: "1px dashed #4ade80", borderRadius: 8, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "8px" }}>
          + Add Another Player ({activeSlots}/3)
        </button>
      )}

      {anyPlayerLoaded && (
        <>
          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "22px 18px" }}>
              <div style={{ textAlign: "center", marginTop: 8, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
                  {slots.slice(0, activeSlots).filter(s => s.basePlayer).map((s, i) => (
                    <span key={i} style={{ fontSize: 12, fontWeight: 900, color: ["#4ade80", "#a855f7", "#f59e0b"][i] }}>● {s.basePlayer.name}</span>
                  ))}
                </div>
                <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap", marginTop: 4 }}>
                  {slots.slice(0, activeSlots).filter(s => s.basePlayer).map((s, i) => {
                    const totalApps = (s.seasons || []).reduce((sum, season) => sum + (season.appearances || 0), 0);
                    return (
                      <span key={i} style={{ fontSize: 10, fontWeight: 700, color: ["#4ade80", "#a855f7", "#f59e0b"][i] }}>{totalApps} apps</span>
                    );
                  })}
                </div>
                <div style={{ marginTop: 8, display: "inline-block", background: metricMode === "defensive" ? "#4ade8015" : metricMode === "creative" ? "#a855f715" : metricMode === "overall" ? "#60a5fa15" : "#f59e0b15", border: `1px solid ${metricMode === "defensive" ? "#4ade8050" : metricMode === "creative" ? "#a855f750" : metricMode === "overall" ? "#60a5fa50" : "#f59e0b50"}`, borderRadius: 6, padding: "4px 12px" }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: "#f0f0f0" }}>
                    {metricMode === "defensive" ? "🛡️ Tackles + Interceptions" : metricMode === "creative" ? "🎨 Key Passes & Pass Accuracy" : metricMode === "overall" ? "📊 Appearances & Rating" : "⚽ Goals + Assists"}
                  </span>
                </div>
              </div>
              {renderGroupedBarChart()}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>

          <button onClick={() => setShowRawData(!showRawData)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "8px", width: "100%", marginTop: 6 }}>
            {showRawData ? "▲ Hide Raw Data" : "▼ Show Raw Data"}
          </button>

          {showRawData && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {slots.slice(0, activeSlots).filter(s => s.seasons && s.basePlayer).map((slot, pi) => {
                const statRows = [
                  { key: "goals", label: "Goals" },
                  { key: "assists", label: "Assists" },
                  { key: "tackles", label: "Tackles" },
                  { key: "interceptions", label: "Interceptions" },
                  { key: "keyPasses", label: "Key Passes" },
                  { key: "passAccuracy", label: "Acc. Passes" },
                  { key: "appearances", label: "Appearances" },
                  { key: "rating", label: "Rating" },
                ];
                return (
                  <div key={pi} style={{ border: "1px solid #2a2a3a", borderRadius: 8, padding: 10, overflowX: "auto" }}>
                    <div style={{ fontSize: 12, fontWeight: 900, color: ["#4ade80", "#a855f7", "#f59e0b"][pi], marginBottom: 8 }}>{slot.basePlayer.name}</div>
                    <table style={{ borderCollapse: "collapse", fontSize: 10, width: "100%" }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "left", padding: "4px 8px", color: "#7E9485", fontWeight: 700 }}></th>
                          {slot.seasons.map((s, si) => (
                            <th key={si} style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0", fontWeight: 700 }}>{s.season}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {statRows.map((row, ri) => (
                          <tr key={ri} style={{ borderTop: "1px solid #1e1830" }}>
                            <td style={{ padding: "4px 8px", color: "#7E9485", fontWeight: 700, whiteSpace: "nowrap" }}>{row.label}</td>
                            {slot.seasons.map((s, si) => (
                              <td key={si} style={{ textAlign: "right", padding: "4px 8px", color: "#e2e8f0" }}>{s[row.key] !== null && s[row.key] !== undefined ? (typeof s[row.key] === "number" && !Number.isInteger(s[row.key]) ? s[row.key].toFixed(1) : s[row.key]) : "—"}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}


// ─── PASTE STATS (parse raw tabular data into a visual card) ────────────────
function PasteStatsGraphic() {
  const cardRef = useRef(null);
  const [dataType, setDataType] = useState("goalsxg"); // "goalsxg" | "carrying"
  const [rawText, setRawText] = useState("");
  const [parsedRows, setParsedRows] = useState([]);
  const [parseError, setParseError] = useState("");
  const [title, setTitle] = useState("");
  const [sortMetric, setSortMetric] = useState("goalsVsXg");
  const [sortDir, setSortDir] = useState("desc");
  const [topN, setTopN] = useState(10);
  const [downloading, setDownloading] = useState(false);
  const [league, setLeague] = useState("pl");
  const [photos, setPhotos] = useState({});
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [highlightName, setHighlightName] = useState("");
  const [photoDebug, setPhotoDebug] = useState([]);

  const LEAGUES = [
    { id: "pl", label: "Premier League" },
    { id: "laliga", label: "La Liga" },
    { id: "seriea", label: "Serie A" },
    { id: "bundesliga", label: "Bundesliga" },
    { id: "ligue1", label: "Ligue 1" },
    { id: "ucl", label: "Champions League" },
    { id: "championship", label: "Championship" },
    { id: "segunda", label: "Segunda División" },
    { id: "ligue2", label: "Ligue 2" },
    { id: "bundesliga2", label: "2. Bundesliga" },
    { id: "serieb", label: "Serie B" },
    { id: "npfl", label: "NPFL" },
    { id: "scotprem", label: "Scotland Premiership" },
  ];

  const METRICS_GOALSXG = [
    { key: "goalsVsXg", label: "Goals vs xG (overperform/underperform)" },
    { key: "goals", label: "Goals" },
    { key: "xg", label: "xG" },
    { key: "shots", label: "Shots" },
    { key: "sot", label: "Shots On Target" },
    { key: "convPct", label: "Conversion %" },
    { key: "xgPerShot", label: "xG per Shot" },
  ];
  const METRICS_CARRYING = [
    { key: "totalCarries", label: "Total Carries" },
    { key: "progCarries", label: "Progressive Carries" },
    { key: "endedShot", label: "Ended With Shot" },
    { key: "endedGoal", label: "Ended With Goal" },
    { key: "endedChance", label: "Ended With Chance" },
    { key: "endedAssist", label: "Ended With Assist" },
    { key: "avgDistance", label: "Avg Carry Distance (m)" },
  ];

  const fetchPhotos = async (names) => {
    setLoadingPhotos(true);
    const newPhotos = {};
    const debugLog = [];
    for (const name of names) {
      if (photos[name]) { newPhotos[name] = photos[name]; continue; }
      try {
        const r = await fetch(`/api/team-stats?mode=playersearch&query=${encodeURIComponent(name)}&leagueId=${league}`);
        const d = await r.json();
        const resultCount = d.players?.length || 0;
        const match = d.players?.find(p => p.name?.toLowerCase() === name.toLowerCase()) || d.players?.[0];
        if (match?.photo) {
          newPhotos[name] = match.photo;
          debugLog.push(`✓ ${name} → matched "${match.name}", photo found`);
        } else if (match) {
          debugLog.push(`⚠ ${name} → matched "${match.name}", but no photo field`);
        } else {
          debugLog.push(`✗ ${name} → 0 results from API (searched: ${resultCount} found)`);
        }
      } catch (e) {
        debugLog.push(`✗ ${name} → fetch error: ${e.message}`);
      }
    }
    setPhotos(prev => ({ ...prev, ...newPhotos }));
    setPhotoDebug(debugLog);
    setLoadingPhotos(false);
  };

  const parseData = () => {
    setParseError("");
    try {
      const lines = rawText.split("\n").map(l => l.trim()).filter(l => l.length > 0);
      const rows = [];
      let pendingName = null;
      const minCols = dataType === "carrying" ? 12 : 9;

      for (const line of lines) {
        if (/^name$/i.test(line) || /^apps$/i.test(line) || /includes blocked/i.test(line) || /^\d+ of \d+$/i.test(line) || /^<|^>/.test(line)) continue;

        const tabParts = line.split(/\t+/).map(p => p.trim());
        const looksLikeStatsRow = tabParts.length >= minCols && !isNaN(parseFloat(tabParts[0]));

        if (looksLikeStatsRow && pendingName) {
          if (dataType === "carrying") {
            const [apps, mins, totalCarries, totalDist, totalAvg, progCarries, progDist, progAvg, endedShot, endedGoal, endedChance, endedAssist] = tabParts;
            rows.push({
              name: pendingName,
              apps: parseInt(apps) || 0,
              mins: parseInt(mins) || 0,
              totalCarries: parseInt(totalCarries) || 0,
              totalDistance: parseFloat(totalDist) || 0,
              avgDistance: parseFloat(totalAvg) || 0,
              progCarries: parseInt(progCarries) || 0,
              progDistance: parseFloat(progDist) || 0,
              progAvgDistance: parseFloat(progAvg) || 0,
              endedShot: parseInt(endedShot) || 0,
              endedGoal: parseInt(endedGoal) || 0,
              endedChance: parseInt(endedChance) || 0,
              endedAssist: parseInt(endedAssist) || 0,
            });
          } else {
            const [apps, mins, goals, xg, goalsVsXg, shots, sot, convPct, xgPerShot] = tabParts;
            rows.push({
              name: pendingName,
              apps: parseInt(apps) || 0,
              mins: parseInt(mins) || 0,
              goals: parseFloat(goals) || 0,
              xg: parseFloat(xg) || 0,
              goalsVsXg: parseFloat(goalsVsXg) || 0,
              shots: parseInt(shots) || 0,
              sot: parseInt(sot) || 0,
              convPct: parseFloat((convPct || "0").replace("%", "")) || 0,
              xgPerShot: parseFloat(xgPerShot) || 0,
            });
          }
          pendingName = null;
        } else if (!looksLikeStatsRow) {
          pendingName = line.replace(/^team ?logo/i, "").trim();
        }
      }

      if (rows.length === 0) {
        setParseError("Couldn't parse any valid rows. Check the format matches the selected data type.");
        setParsedRows([]);
        return;
      }

      setParsedRows(rows);
    } catch (e) {
      setParseError("Parse error: " + e.message);
      setParsedRows([]);
    }
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-paste-stats-${sortMetric}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const sorted = [...parsedRows].sort((a, b) => sortDir === "desc" ? b[sortMetric] - a[sortMetric] : a[sortMetric] - b[sortMetric]);
  const displayed = sorted.slice(0, topN);
  const METRICS = dataType === "carrying" ? METRICS_CARRYING : METRICS_GOALSXG;
  const metricLabel = METRICS.find(m => m.key === sortMetric)?.label || sortMetric;

  const formatVal = (row) => {
    const v = row[sortMetric];
    if (sortMetric === "convPct") return `${v.toFixed(2)}%`;
    if (sortMetric === "goalsVsXg") return (v > 0 ? "+" : "") + v.toFixed(2);
    if (sortMetric === "xg" || sortMetric === "xgPerShot") return v.toFixed(2);
    if (sortMetric === "avgDistance") return v.toFixed(1) + "m";
    return v;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Paste raw tabular stat data (like an Opta/xG export) and generate a clean ranked card from it.</div>

      <div style={{ display: "flex", gap: 6 }}>
        {[{ v: "goalsxg", label: "⚽ Goals / xG" }, { v: "carrying", label: "🏃 Carrying" }].map(t => (
          <button
            key={t.v}
            onClick={() => { setDataType(t.v); setSortMetric(t.v === "carrying" ? "totalCarries" : "goalsVsXg"); setParsedRows([]); setParseError(""); }}
            style={{ background: dataType === t.v ? "#4ade8022" : "none", border: `1px solid ${dataType === t.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: dataType === t.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Card Title</div>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="e.g. Premier League xG Overperformers"
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Paste Raw Data</div>
        <textarea
          value={rawText}
          onChange={e => setRawText(e.target.value)}
          placeholder="Paste tab-separated stat rows here..."
          rows={6}
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 12, padding: "9px 12px", outline: "none", fontFamily: "monospace", resize: "vertical" }}
        />
      </div>

      <button onClick={parseData} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        Parse Data
      </button>

      {parseError && <div style={{ color: "#f87171", fontSize: 12 }}>{parseError}</div>}
      {parsedRows.length > 0 && !parseError && (
        <div style={{ fontSize: 12, color: "#4ade80" }}>✓ Parsed {parsedRows.length} players successfully</div>
      )}

      {parsedRows.length > 0 && (
        <>
          <div>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 6 }}>Sort By</div>
            <select
              value={sortMetric}
              onChange={e => setSortMetric(e.target.value)}
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            >
              {METRICS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Order</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => setSortDir("desc")} style={{ flex: 1, background: sortDir === "desc" ? "#4ade8022" : "none", border: `1px solid ${sortDir === "desc" ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: sortDir === "desc" ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "7px" }}>Highest First</button>
                <button onClick={() => setSortDir("asc")} style={{ flex: 1, background: sortDir === "asc" ? "#4ade8022" : "none", border: `1px solid ${sortDir === "asc" ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: sortDir === "asc" ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "7px" }}>Lowest First</button>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Show Top</div>
              <input type="number" min="3" max="20" value={topN} onChange={e => setTopN(Math.max(3, Math.min(20, parseInt(e.target.value) || 10)))} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 10px", outline: "none", fontFamily: "inherit" }} />
            </div>
          </div>

          <div>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Highlight Player (gives them a distinct bar color)</div>
            <select
              value={highlightName}
              onChange={e => setHighlightName(e.target.value)}
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit", marginBottom: 12 }}
            >
              <option value="">— None —</option>
              {parsedRows.map((r, i) => <option key={i} value={r.name}>{r.name}</option>)}
            </select>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>League (for photo matching)</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {LEAGUES.map(l => (
                <button key={l.id} onClick={() => setLeague(l.id)} style={{ background: league === l.id ? "#4ade8022" : "none", border: `1px solid ${league === l.id ? "#4ade80" : "#2a2a3a"}`, borderRadius: 16, color: league === l.id ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "5px 10px" }}>
                  {l.label}
                </button>
              ))}
            </div>
            <button onClick={() => fetchPhotos(displayed.map(r => r.name))} disabled={loadingPhotos} style={{ width: "100%", background: "none", border: "1px dashed #4ade80", borderRadius: 8, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "8px" }}>
              {loadingPhotos ? "Fetching photos..." : "🖼️ Fetch Photos for Displayed Players"}
            </button>
            {photoDebug.length > 0 && (
              <div style={{ marginTop: 8, background: "#0a0a0f", border: "1px solid #2a2a3a", borderRadius: 8, padding: 10, fontSize: 11, fontFamily: "monospace" }}>
                {photoDebug.map((line, i) => (
                  <div key={i} style={{ color: line.startsWith("✓") ? "#4ade80" : line.startsWith("⚠") ? "#f59e0b" : "#f87171", marginBottom: 3 }}>{line}</div>
                ))}
              </div>
            )}
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "18px 16px" }}>
              <div style={{ marginTop: 8 }} />

              {displayed.length === 1 ? (
                <>
                  <div style={{ textAlign: "center", marginBottom: 18 }}>
                    {photos[displayed[0].name] && <img src={photos[displayed[0].name]} alt="" crossOrigin="anonymous" style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover", border: "2px solid #4ade80", margin: "0 auto" }} />}
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                    {(dataType === "carrying" ? [
                      { label: "Total Carries", value: displayed[0].totalCarries, color: "#4ade80" },
                      { label: "Prog. Carries", value: displayed[0].progCarries, color: "#60a5fa" },
                      { label: "Avg Distance", value: displayed[0].avgDistance.toFixed(1) + "m", color: "#f0f0f0" },
                      { label: "Ended in Shot", value: displayed[0].endedShot, color: "#fbbf24" },
                      { label: "Ended in Goal", value: displayed[0].endedGoal, color: "#4ade80" },
                      { label: "Ended in Chance", value: displayed[0].endedChance, color: "#a855f7" },
                    ] : [
                      { label: "Goals", value: displayed[0].goals, color: "#4ade80" },
                      { label: "xG", value: displayed[0].xg.toFixed(2), color: "#60a5fa" },
                      { label: "Goals vs xG", value: (displayed[0].goalsVsXg > 0 ? "+" : "") + displayed[0].goalsVsXg.toFixed(2), color: displayed[0].goalsVsXg >= 0 ? "#4ade80" : "#f87171" },
                      { label: "Shots", value: displayed[0].shots, color: "#f0f0f0" },
                      { label: "On Target", value: displayed[0].sot, color: "#f0f0f0" },
                      { label: "Conv %", value: displayed[0].convPct.toFixed(2) + "%", color: "#fbbf24" },
                    ]).map((stat, i) => (
                      <div key={i} style={{ background: "#13131f", borderRadius: 10, padding: "14px 8px", textAlign: "center" }}>
                        <div style={{ fontSize: 34, fontWeight: 900, color: stat.color, letterSpacing: -0.5, textShadow: `0 0 20px ${stat.color}55` }}>{stat.value}</div>
                        <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 6 }}>{stat.label}</div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <span style={{ fontSize: 14, color: "#a78bfa", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>{metricLabel}</span>
              </div>

              {displayed.map((row, i) => {
                const maxVal = Math.max(...displayed.map(r => Math.abs(r[sortMetric])), 0.01);
                const barPct = Math.max((Math.abs(row[sortMetric]) / maxVal) * 100, 4);
                const isHighlighted = highlightName.length > 0 && row.name === highlightName;
                const barColor = isHighlighted ? "#fbbf24" : (sortMetric === "goalsVsXg" ? (row[sortMetric] >= 0 ? "#4ade80" : "#f87171") : "#4ade80");

                const showDualBar = sortMetric === "goalsVsXg";
                const dualMax = Math.max(...displayed.map(r => Math.max(r.goals, r.xg)), 0.01);
                const goalsPct = Math.max((row.goals / dualMax) * 100, 3);
                const xgPct = Math.max((row.xg / dualMax) * 100, 3);

                return (
                  <div key={i} style={{ marginBottom: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                      <span style={{ fontSize: 16, fontWeight: 800, color: isHighlighted ? "#fbbf24" : "#f0f0f0", display: "flex", alignItems: "center", gap: 6 }}>
                        {photos[row.name] && <img src={photos[row.name]} alt="" crossOrigin="anonymous" style={{ width: 26, height: 26, borderRadius: "50%", objectFit: "cover" }} />}
                        {i + 1}. {row.name}
                      </span>
                      <span style={{ fontSize: 24, fontWeight: 900, color: barColor, letterSpacing: -0.5, textShadow: `0 0 16px ${barColor}55` }}>{formatVal(row)}</span>
                    </div>

                    {showDualBar ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 10, color: "#4ade80", width: 50, fontWeight: 800 }}>Goals</span>
                          <div style={{ flex: 1, height: 12, background: "#1a1a24", borderRadius: 3, overflow: "hidden" }}>
                            <div style={{ width: `${goalsPct}%`, height: "100%", background: "#4ade80", borderRadius: 3 }} />
                          </div>
                          <span style={{ fontSize: 18, color: "#4ade80", width: 40, textAlign: "right", fontWeight: 800 }}>{row.goals}</span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontSize: 10, color: "#60a5fa", width: 50, fontWeight: 800 }}>xG</span>
                          <div style={{ flex: 1, height: 12, background: "#1a1a24", borderRadius: 3, overflow: "hidden" }}>
                            <div style={{ width: `${xgPct}%`, height: "100%", background: "#60a5fa", borderRadius: 3 }} />
                          </div>
                          <span style={{ fontSize: 18, color: "#60a5fa", width: 40, textAlign: "right", fontWeight: 800 }}>{row.xg.toFixed(2)}</span>
                        </div>
                      </div>
                    ) : (
                      <div style={{ height: 8, background: "#1a1a24", borderRadius: 3, overflow: "hidden" }}>
                        <div style={{ width: `${barPct}%`, height: "100%", background: barColor, borderRadius: 3 }} />
                      </div>
                    )}
                  </div>
                );
              })}
                </>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}


// ─── ADVANCED STATS PARSER (Passing / Goalkeeping / Defending) ──────────────
// Kept separate from PasteStatsGraphic so a bug here can't take down the
// already-stable Goals/xG and Carrying parser.
function AdvancedStatsParserGraphic() {
  const cardRef = useRef(null);
  const [advType, setAdvType] = useState("passing"); // "passing" | "goalkeeping" | "defending"
  const [rawText, setRawText] = useState("");
  const [parsedRows, setParsedRows] = useState([]);
  const [parseError, setParseError] = useState("");
  const [title, setTitle] = useState("");
  const [sortMetric, setSortMetric] = useState("openPlayPct");
  const [sortDir, setSortDir] = useState("desc");
  const [topN, setTopN] = useState(10);
  const [downloading, setDownloading] = useState(false);

  const METRICS_PASSING = [
    { key: "openPlayPct", label: "Open Play Pass %" },
    { key: "finalThirdPct", label: "Final Third Pass %" },
    { key: "crossesPct", label: "Cross Accuracy %" },
    { key: "openPlayTotal", label: "Open Play Passes (Total)" },
    { key: "finalThirdTotal", label: "Final Third Passes (Total)" },
    { key: "crossesTotal", label: "Crosses (Total)" },
    { key: "throughBalls", label: "Through Balls" },
  ];
  const METRICS_GOALKEEPING = [
    { key: "goalsPrevented", label: "Goals Prevented" },
    { key: "gpRate", label: "GP Rate" },
    { key: "savePct", label: "Save %" },
    { key: "saves", label: "Saves Made" },
    { key: "goalsConceded", label: "Goals Conceded" },
    { key: "xgotConceded", label: "xGOT Conceded" },
  ];
  // PLACEHOLDER — not yet confirmed against a real pasted example
  const METRICS_DEFENDING = [
    { key: "tackles", label: "Tackles" },
    { key: "tackleWinPct", label: "Tackles Won %" },
    { key: "interceptions", label: "Interceptions" },
    { key: "clearances", label: "Clearances" },
    { key: "aerialWinPct", label: "Aerial Duels Won %" },
  ];

  const getMetrics = () => (advType === "passing" ? METRICS_PASSING : advType === "goalkeeping" ? METRICS_GOALKEEPING : METRICS_DEFENDING);

  const parseData = () => {
    setParseError("");
    try {
      const lines = rawText.split("\n").map(l => l.trim()).filter(l => l.length > 0);
      const rows = [];
      let pendingName = null;
      const minCols = advType === "passing" ? 12 : advType === "goalkeeping" ? 8 : 5;

      for (const line of lines) {
        if (/^name$/i.test(line) || /^apps$/i.test(line) || /^\d+ of \d+$/i.test(line) || /^<|^>/.test(line) || /^all carries/i.test(line)) continue;

        const tabParts = line.split(/\t+/).map(p => p.trim());
        const looksLikeStatsRow = tabParts.length >= minCols && !isNaN(parseFloat(tabParts[0]));

        if (looksLikeStatsRow && pendingName) {
          if (advType === "passing") {
            const openPlayTotal = tabParts[2];
            const openPlaySuccessful = tabParts[3];
            const openPlayPct = tabParts[4];
            const finalThirdTotal = tabParts[5];
            const finalThirdSuccessful = tabParts[6];
            const finalThirdPct = tabParts[7];
            const crossesTotal = tabParts[8];
            const crossesSuccessful = tabParts[9];
            const crossesPct = tabParts[10];
            const throughBalls = tabParts[11];
            rows.push({
              name: pendingName,
              openPlayTotal: parseInt(openPlayTotal) || 0,
              openPlaySuccessful: parseInt(openPlaySuccessful) || 0,
              openPlayPct: parseFloat(openPlayPct) || 0,
              finalThirdTotal: parseInt(finalThirdTotal) || 0,
              finalThirdSuccessful: parseInt(finalThirdSuccessful) || 0,
              finalThirdPct: parseFloat(finalThirdPct) || 0,
              crossesTotal: parseInt(crossesTotal) || 0,
              crossesSuccessful: parseInt(crossesSuccessful) || 0,
              crossesPct: parseFloat(crossesPct) || 0,
              throughBalls: parseInt(throughBalls) || 0,
            });
          } else if (advType === "goalkeeping") {
            const goalsConceded = tabParts[2];
            const saves = tabParts[3];
            const savePct = tabParts[4];
            const xgotConceded = tabParts[5];
            const goalsPrevented = tabParts[6];
            const gpRate = tabParts[7];
            rows.push({
              name: pendingName,
              goalsConceded: parseInt(goalsConceded) || 0,
              saves: parseInt(saves) || 0,
              savePct: parseFloat(savePct) || 0,
              xgotConceded: parseFloat(xgotConceded) || 0,
              goalsPrevented: parseFloat(goalsPrevented) || 0,
              gpRate: parseFloat(gpRate) || 0,
            });
          } else {
            const tackles = tabParts[2];
            const tackleWinPct = tabParts[3];
            const interceptions = tabParts[4];
            const clearances = tabParts[5];
            const aerialWinPct = tabParts[6];
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              tackles: parseInt(tackles) || 0,
              tackleWinPct: parseFloat(tackleWinPct) || 0,
              interceptions: parseInt(interceptions) || 0,
              clearances: parseInt(clearances) || 0,
              aerialWinPct: parseFloat(aerialWinPct) || 0,
            });
          }
          pendingName = null;
        } else if (!looksLikeStatsRow) {
          pendingName = line.replace(/^team ?logo/i, "").trim();
        }
      }

      if (rows.length === 0) {
        setParseError("Couldn't parse any valid rows. Check the format matches the selected data type.");
        setParsedRows([]);
        return;
      }

      setParsedRows(rows);
    } catch (e) {
      setParseError("Parse error: " + e.message);
      setParsedRows([]);
    }
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-advanced-stats-${advType}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const sorted = [...parsedRows].sort((a, b) => sortDir === "desc" ? b[sortMetric] - a[sortMetric] : a[sortMetric] - b[sortMetric]);
  const displayed = sorted.slice(0, topN);
  const currentMetrics = getMetrics();
  const metricLabel = currentMetrics.find(m => m.key === sortMetric)?.label || sortMetric;

  const formatVal = (row) => {
    const v = row[sortMetric];
    if (typeof v !== "number") return v;
    if (sortMetric.toLowerCase().includes("pct")) return `${v.toFixed(1)}%`;
    return v;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Paste Passing, Goalkeeping, or Defending stat data and generate a clean ranked card.</div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[
          { v: "passing", label: "🎯 Passing" },
          { v: "goalkeeping", label: "🧤 Goalkeeping" },
          { v: "defending", label: "🛡️ Defending" },
        ].map(t => (
          <button
            key={t.v}
            onClick={() => {
              setAdvType(t.v);
              const defaultMetric = t.v === "passing" ? "openPlayPct" : t.v === "goalkeeping" ? "goalsPrevented" : "tackles";
              setSortMetric(defaultMetric);
              setParsedRows([]);
              setParseError("");
            }}
            style={{ background: advType === t.v ? "#4ade8022" : "none", border: `1px solid ${advType === t.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: advType === t.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {advType === "defending" && (
        <div style={{ fontSize: 10, color: "#f59e0b", background: "#f59e0b15", border: "1px solid #f59e0b40", borderRadius: 8, padding: "8px 12px" }}>
          ⚠️ This format is a placeholder — paste a real example first so the exact columns can be confirmed.
        </div>
      )}

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Card Title</div>
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="e.g. Best Passers in the League"
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Paste Raw Data</div>
        <textarea
          value={rawText}
          onChange={e => setRawText(e.target.value)}
          placeholder="Paste tab-separated stat rows here..."
          rows={6}
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 12, padding: "9px 12px", outline: "none", fontFamily: "monospace", resize: "vertical" }}
        />
      </div>

      <button onClick={parseData} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        Parse Data
      </button>

      {parseError && <div style={{ color: "#f87171", fontSize: 12 }}>{parseError}</div>}
      {parsedRows.length > 0 && !parseError && (
        <div style={{ fontSize: 12, color: "#4ade80" }}>✓ Parsed {parsedRows.length} players successfully</div>
      )}

      {parsedRows.length > 0 && (
        <>
          <div>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 6 }}>Sort By</div>
            <select
              value={sortMetric}
              onChange={e => setSortMetric(e.target.value)}
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            >
              {currentMetrics.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <div>
              <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Order</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => setSortDir("desc")} style={{ flex: 1, background: sortDir === "desc" ? "#4ade8022" : "none", border: `1px solid ${sortDir === "desc" ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: sortDir === "desc" ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "7px" }}>Highest First</button>
                <button onClick={() => setSortDir("asc")} style={{ flex: 1, background: sortDir === "asc" ? "#4ade8022" : "none", border: `1px solid ${sortDir === "asc" ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: sortDir === "asc" ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "7px" }}>Lowest First</button>
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>Show Top</div>
              <input type="number" min="3" max="20" value={topN} onChange={e => setTopN(Math.max(3, Math.min(20, parseInt(e.target.value) || 10)))} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "7px 10px", outline: "none", fontFamily: "inherit" }} />
            </div>
          </div>

          <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
            <div style={{ padding: "18px 16px" }}>
              <div style={{ marginTop: 8 }} />

              {displayed.length === 1 ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  {currentMetrics.filter(m => m.key !== "throughBalls").slice(0, 6).map((m, i) => {
                    const v = displayed[0][m.key];
                    const isPct = m.key.toLowerCase().includes("pct");
                    return (
                      <div key={i} style={{ background: "#13131f", borderRadius: 10, padding: "14px 8px", textAlign: "center" }}>
                        <div style={{ fontSize: 22, fontWeight: 900, color: "#4ade80" }}>{typeof v === "number" && isPct ? v.toFixed(1) + "%" : v}</div>
                        <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 6 }}>{m.label}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
              <div style={{ textAlign: "center", marginBottom: 14 }}>
                <span style={{ fontSize: 14, color: "#a78bfa", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>{metricLabel}</span>
              </div>

              {displayed.map((row, i) => {
                const maxVal = Math.max(...displayed.map(r => Math.abs(r[sortMetric]) || 0), 0.01);
                const barPct = Math.max((Math.abs(row[sortMetric] || 0) / maxVal) * 100, 4);
                return (
                  <div key={i} style={{ marginBottom: 8 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                      <span style={{ fontSize: 16, fontWeight: 800, color: "#f0f0f0" }}>{i + 1}. {row.name}</span>
                      <span style={{ fontSize: 17, fontWeight: 900, color: "#4ade80" }}>{formatVal(row)}</span>
                    </div>
                    <div style={{ height: 8, background: "#1a1a24", borderRadius: 3, overflow: "hidden" }}>
                      <div style={{ width: `${barPct}%`, height: "100%", background: "#4ade80", borderRadius: 3 }} />
                    </div>
                  </div>
                );
              })}
                </>
              )}
            </div>
          </GraphicCard>
          <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
            {downloading ? "Generating..." : "⬇ Download PNG"}
          </button>
          <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
            {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
          </button>
        </>
      )}
    </div>
  );
}

// ─── PERCENTILE RADAR (single dataset, calculates percentiles, spider chart) ─
function PercentileRadarGraphic() {
  const cardRef = useRef(null);
  const [radarType, setRadarType] = useState("goalsxg"); // "goalsxg" | "carrying" | "passing" | "goalkeeping" | "defending"
  const [contextLine, setContextLine] = useState(""); // e.g. "Premier League, 2025-26 season"
  const [rawText, setRawText] = useState("");
  const [parsedRows, setParsedRows] = useState([]);
  const [parseError, setParseError] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState("");
  const [comparePlayer, setComparePlayer] = useState(""); // "" means no comparison, single-player mode
  const [comparePlayer3, setComparePlayer3] = useState(""); // optional 3rd player, max 3 total
  const [downloading, setDownloading] = useState(false);

  // Axes definitions per dataset type — each maps a stat key to whether
  // higher values are better (for percentile direction).
  const AXES = {
    goalsxg: [
      { key: "goalsVsXg", label: "Finishing", higherBetter: true },
      { key: "convPct", label: "Conversion", higherBetter: true },
      { key: "xgPerShot", label: "Chance Quality", higherBetter: true },
      { key: "shots", label: "Shot Volume", higherBetter: true },
      { key: "sot", label: "Shot Accuracy", higherBetter: true },
      { key: "goals", label: "Goals", higherBetter: true },
      { key: "xg", label: "xG", higherBetter: true },
    ],
    carrying: [
      { key: "totalCarries", label: "Carry Volume", higherBetter: true },
      { key: "progCarries", label: "Progression", higherBetter: true },
      { key: "avgDistance", label: "Carry Distance", higherBetter: true },
      { key: "endedShot", label: "Shot Creation", higherBetter: true },
      { key: "endedChance", label: "Chance Creation", higherBetter: true },
      { key: "endedGoal", label: "Goal Creation", higherBetter: true },
      { key: "endedAssist", label: "Assist Creation", higherBetter: true },
    ],
    passing: [
      { key: "openPlayPct", label: "Passing Accuracy", higherBetter: true },
      { key: "finalThirdPct", label: "Final Third Passing", higherBetter: true },
      { key: "crossesPct", label: "Cross Accuracy", higherBetter: true },
      { key: "throughBalls", label: "Through Balls", higherBetter: true },
      { key: "crossesTotal", label: "Delivery Volume", higherBetter: true },
      { key: "openPlayTotal", label: "Open Play Volume", higherBetter: true },
      { key: "finalThirdTotal", label: "Final Third Volume", higherBetter: true },
    ],
    // Confirmed real format from earlier session data. Capped at 6 axes —
    // the real 8-column format only has 6 usable stat fields total, so a
    // 7th genuine metric isn't available without a richer data source.
    goalkeeping: [
      { key: "goalsPrevented", label: "Goals Prevented", higherBetter: true },
      { key: "gpRate", label: "GK Rating", higherBetter: true },
      { key: "savePct", label: "Save %", higherBetter: true },
      { key: "saves", label: "Saves Made", higherBetter: true },
      { key: "xgotConceded", label: "xGOT Faced", higherBetter: true },
      { key: "goalsConceded", label: "Goals Conceded", higherBetter: false },
    ],
    // Confirmed real format (7 axes: Tackles, Interceptions, Possession
    // Won, Blocks, Clearances, Ground Duel %, Aerial Duel %)
    defending: [
      { key: "tackles", label: "Tackles", higherBetter: true },
      { key: "interceptions", label: "Interceptions", higherBetter: true },
      { key: "posWon", label: "Possession Won", higherBetter: true },
      { key: "blocks", label: "Blocks", higherBetter: true },
      { key: "clearances", label: "Clearances", higherBetter: true },
      { key: "groundDuelPct", label: "Ground Duel %", higherBetter: true },
      { key: "aerialDuelPct", label: "Aerial Duel %", higherBetter: true },
    ],
  };

  const parseData = () => {
    setParseError("");
    try {
      const lines = rawText.split("\n").map(l => l.trim()).filter(l => l.length > 0);
      const rows = [];
      let pendingName = null;
      const minCols = radarType === "goalsxg" ? 9 : radarType === "goalkeeping" ? 8 : radarType === "defending" ? 13 : 12;

      for (const line of lines) {
        if (/^name$/i.test(line) || /^apps$/i.test(line) || /includes blocked/i.test(line) || /^\d+ of \d+$/i.test(line) || /^<|^>/.test(line) || /^all carries/i.test(line)) continue;

        const tabParts = line.split(/\t+/).map(p => p.trim());
        const looksLikeStatsRow = tabParts.length >= minCols && !isNaN(parseFloat(tabParts[0]));

        if (looksLikeStatsRow && pendingName) {
          if (radarType === "goalsxg") {
            const [apps, mins, goals, xg, goalsVsXg, shots, sot, convPct, xgPerShot] = tabParts;
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              goals: parseFloat(goals) || 0,
              xg: parseFloat(xg) || 0,
              goalsVsXg: parseFloat(goalsVsXg) || 0,
              convPct: parseFloat((convPct || "0").replace("%", "")) || 0,
              xgPerShot: parseFloat(xgPerShot) || 0,
              shots: parseInt(shots) || 0,
              sot: parseInt(sot) || 0,
            });
          } else if (radarType === "carrying") {
            const [apps, mins, totalCarries, totalDist, avgDist, progCarries, progDist, progAvg, endedShot, endedGoal, endedChance, endedAssist] = tabParts;
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              totalCarries: parseInt(totalCarries) || 0,
              progCarries: parseInt(progCarries) || 0,
              avgDistance: parseFloat(avgDist) || 0,
              endedShot: parseInt(endedShot) || 0,
              endedChance: parseInt(endedChance) || 0,
              endedGoal: parseInt(endedGoal) || 0,
              endedAssist: parseInt(endedAssist) || 0,
            });
          } else if (radarType === "passing") {
            const [apps, mins, openPlayTotal, openPlaySuccessful, openPlayPct, finalThirdTotal, finalThirdSuccessful, finalThirdPct, crossesTotal, crossesSuccessful, crossesPct, throughBalls] = tabParts;
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              openPlayPct: parseFloat(openPlayPct) || 0,
              finalThirdPct: parseFloat(finalThirdPct) || 0,
              crossesPct: parseFloat(crossesPct) || 0,
              throughBalls: parseInt(throughBalls) || 0,
              crossesTotal: parseInt(crossesTotal) || 0,
              openPlayTotal: parseInt(openPlayTotal) || 0,
              finalThirdTotal: parseInt(finalThirdTotal) || 0,
            });
          } else if (radarType === "goalkeeping") {
            // Confirmed real format: apps, mins, goals conceded, saves made,
            // save %, xGOT conceded, goals prevented, GP rate
            const [apps, mins, goalsConceded, saves, savePct, xgotConceded, goalsPrevented, gpRate] = tabParts;
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              goalsPrevented: parseFloat(goalsPrevented) || 0,
              gpRate: parseFloat(gpRate) || 0,
              savePct: parseFloat(savePct) || 0,
              saves: parseInt(saves) || 0,
              xgotConceded: parseFloat(xgotConceded) || 0,
              goalsConceded: parseInt(goalsConceded) || 0,
            });
          } else {
            // Confirmed real format: apps, mins, tackles, ints, pos won,
            // blocks, clearances, [ground duels: total, won, %],
            // [aerial duels: total, won, %]
            const [apps, mins, tackles, ints, posWon, blocks, clearances, groundTotal, groundWon, groundPct, aerialTotal, aerialWon, aerialPct] = tabParts;
            rows.push({
              name: pendingName,
              mins: parseInt(mins) || 0,
              tackles: parseInt(tackles) || 0,
              interceptions: parseInt(ints) || 0,
              posWon: parseInt(posWon) || 0,
              blocks: parseInt(blocks) || 0,
              clearances: parseInt(clearances) || 0,
              groundDuelPct: parseFloat(groundPct) || 0,
              aerialDuelPct: parseFloat(aerialPct) || 0,
            });
          }
          pendingName = null;
        } else if (!looksLikeStatsRow) {
          pendingName = line.replace(/^team ?logo/i, "").trim();
        }
      }

      if (rows.length < 10) {
        setParseError(`Only found ${rows.length} players. Paste the full league dataset (ideally 50-150+ players) for meaningful percentiles — you'll still only select 2-3 of them to display on the radar afterward.`);
        setParsedRows([]);
        return;
      }

      setParsedRows(rows);
      setSelectedPlayer(rows[0].name);
    } catch (e) {
      setParseError("Parse error: " + e.message);
      setParsedRows([]);
    }
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-percentile-radar-${selectedPlayer}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  // Scales a value relative to the other compared subjects: the highest
  // value among them maps to 100 (outer ring), the lowest maps to 0
  // (center). This shows both who's ahead AND by how much, which neither
  // percentile rank nor simple 1st/2nd/3rd ranking can convey. Handles
  // negative values (like Goals vs xG) correctly since it's based on the
  // actual min/max range, not a fixed 0-100 assumption.
  // Percentile against the FULL pasted dataset (not just the 2-3 selected
  // players). This needs a genuinely large sample (100+ players ideally)
  // so intermediate values are possible — comparing against only 2 players
  // mathematically forces every axis to hit exactly 0 or 100, since with
  // only 2 data points, one is always the min and the other always the max.
  const calculatePercentile = (value, allValues) => {
    const sorted = [...allValues].sort((a, b) => a - b);
    const rank = sorted.filter(v => v <= value).length;
    const raw = Math.round((rank / sorted.length) * 100);
    return Math.max(0, Math.min(100, raw));
  };

  // "Top X%" reads more clearly than raw ordinal percentile for a general
  // audience — smaller number always means better, matching how people
  // already read things like "top 1% of earners."
  // Standard ordinal percentile wording (e.g. "40th percentile"), rather
  // than "Top X%" framing.
  // "Top X%" wording — deliberately distinct from a standard percentile
  // chart's typical "Nth percentile" framing.
  const formatAsTopPct = (percentile) => {
    const topPct = 100 - percentile;
    return `Top ${Math.max(1, topPct)}%`;
  };

  const player = parsedRows.find(r => r.name === selectedPlayer);
  const player2 = comparePlayer ? parsedRows.find(r => r.name === comparePlayer) : null;
  const player3 = comparePlayer3 ? parsedRows.find(r => r.name === comparePlayer3) : null;
  const axes = AXES[radarType];

  const percentiles = player ? axes.map(axis => ({
    label: axis.label,
    scaled: calculatePercentile(player[axis.key], parsedRows.map(r => r[axis.key])),
  })) : [];

  const percentiles2 = player2 ? axes.map(axis => ({
    label: axis.label,
    scaled: calculatePercentile(player2[axis.key], parsedRows.map(r => r[axis.key])),
  })) : [];

  const percentiles3 = player3 ? axes.map(axis => ({
    label: axis.label,
    scaled: calculatePercentile(player3[axis.key], parsedRows.map(r => r[axis.key])),
  })) : [];

  // Build radar polygon points (SVG), 5 axes evenly spaced around a circle.
  // Every value is clamped to 0-100 before scaling, so no point can ever
  // render outside the defined radius, regardless of the input value.
  // nudge: a tiny fixed radius offset (in px) applied to every point for
  // this specific player. Prevents overlapping players' lines from sitting
  // exactly on top of each other when their values happen to tie, without
  // meaningfully distorting genuine differences (the nudge is small).
  const buildRadarPoints = (values, radius, centerX, centerY, nudge = 0) => {
    const angleStep = (2 * Math.PI) / values.length;
    return values.map((v, i) => {
      const clampedV = Math.max(0, Math.min(100, v));
      const angle = i * angleStep - Math.PI / 2;
      const r = (clampedV / 100) * radius + nudge;
      const x = centerX + r * Math.cos(angle);
      const y = centerY + r * Math.sin(angle);
      return `${x},${y}`;
    }).join(" ");
  };

  const buildAxisLabelPos = (index, total, radius, centerX, centerY) => {
    const angleStep = (2 * Math.PI) / total;
    const angle = index * angleStep - Math.PI / 2;
    const r = radius + 85;
    return { x: centerX + r * Math.cos(angle), y: centerY + r * Math.sin(angle) };
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Paste the full league dataset (50-150+ players) to calculate real percentiles, then select up to 3 players below to display and compare on the radar.</div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {[
          { v: "goalsxg", label: "⚽ Goals / xG" },
          { v: "carrying", label: "🏃 Carrying" },
          { v: "passing", label: "🎯 Passing" },
          { v: "goalkeeping", label: "🧤 Goalkeeping" },
          { v: "defending", label: "🛡️ Defending" },
        ].map(t => (
          <button
            key={t.v}
            onClick={() => { setRadarType(t.v); setParsedRows([]); setParseError(""); setSelectedPlayer(""); setComparePlayer(""); setComparePlayer3(""); }}
            style={{ background: radarType === t.v ? "#4ade8022" : "none", border: `1px solid ${radarType === t.v ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: radarType === t.v ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Paste Full League Dataset</div>
        <textarea
          value={rawText}
          onChange={e => setRawText(e.target.value)}
          placeholder="Paste the full 100+ player dataset here..."
          rows={6}
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 12, padding: "9px 12px", outline: "none", fontFamily: "monospace", resize: "vertical" }}
        />
      </div>

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>Context Line (optional, shows on card)</div>
        <input
          value={contextLine}
          onChange={e => setContextLine(e.target.value)}
          placeholder="e.g. Premier League, 2025-26 season"
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
        />
      </div>

      <button onClick={parseData} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        Parse Data
      </button>

      {parseError && <div style={{ color: "#f87171", fontSize: 12 }}>{parseError}</div>}
      {parsedRows.length > 0 && !parseError && (
        <div style={{ fontSize: 12, color: "#4ade80" }}>✓ Parsed {parsedRows.length} players, ready to calculate percentiles</div>
      )}

      {parsedRows.length > 0 && (
        <>
          <div>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 6 }}>Select Player</div>
            <input
              list="pctRadarPlayerList1"
              value={selectedPlayer}
              onChange={e => setSelectedPlayer(e.target.value)}
              placeholder="Type to search..."
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            />
            <datalist id="pctRadarPlayerList1">
              {parsedRows.map((r, i) => <option key={i} value={r.name} />)}
            </datalist>
          </div>

          <div>
            <div style={{ fontSize: 10, color: "#a855f7", fontWeight: 700, marginBottom: 6 }}>Compare Against (optional)</div>
            <input
              list="pctRadarPlayerList2"
              value={comparePlayer}
              onChange={e => setComparePlayer(e.target.value)}
              placeholder="Type to search, or leave blank..."
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            />
            <datalist id="pctRadarPlayerList2">
              {parsedRows.map((r, i) => <option key={i} value={r.name} />)}
            </datalist>
          </div>

          <div>
            <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, marginBottom: 6 }}>3rd Player (optional, max 3 total)</div>
            <input
              list="pctRadarPlayerList3"
              value={comparePlayer3}
              onChange={e => setComparePlayer3(e.target.value)}
              disabled={!comparePlayer}
              placeholder="Type to search, or leave blank..."
              style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: comparePlayer ? "#f0f0f0" : "#555", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }}
            />
            <datalist id="pctRadarPlayerList3">
              {parsedRows.map((r, i) => <option key={i} value={r.name} />)}
            </datalist>
          </div>

          {player && (
            <>
              <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
                <div style={{ padding: "16px 48px 52px" }}>
                  <div style={{ textAlign: "center", marginTop: 8, marginBottom: contextLine ? 4 : 60 }}>
                    {player2 ? (
                      <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#4ade80" }}>● {player.name}</div>
                          <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{player.mins} mins</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#a855f7" }}>● {player2.name}</div>
                          <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{player2.mins} mins</div>
                        </div>
                        {player3 && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 900, color: "#f59e0b" }}>● {player3.name}</div>
                            <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{player3.mins} mins</div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <span style={{ fontSize: 22, fontWeight: 900, color: "#ffffff" }}>{player.name}</span>
                        <div style={{ fontSize: 11, color: "#7E9485", fontWeight: 600, marginTop: 2 }}>{player.mins} mins</div>
                      </>
                    )}
                  </div>
                  {contextLine && (
                    <div style={{ textAlign: "center", marginBottom: 16 }}>
                      <span style={{ fontSize: 11, color: "#7E9485", fontWeight: 600 }}>{contextLine}</span>
                    </div>
                  )}

                  <div style={{ position: "relative", width: "100%", maxWidth: 320, margin: "0 auto" }}>
                    <svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                      <defs>
                        <marker id="dartHead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                          <path d="M0,0 L8,4 L0,8 L2,4 Z" fill="#5a5a6a" />
                        </marker>
                      </defs>
                      {/* Background rings */}
                      {[20, 40, 60, 80, 100].map((pct, i) => (
                        <polygon
                          key={i}
                          points={buildRadarPoints(axes.map(() => pct), 75, 150, 150)}
                          fill="none"
                          stroke={pct === 100 ? "#ffffff" : "#2a2a3a"}
                          strokeWidth={pct === 100 ? "2" : "1"}
                        />
                      ))}
                      {/* Axis lines */}
                      {axes.map((axis, i) => {
                        const pos = buildAxisLabelPos(i, axes.length, 75, 150, 150);
                        return <line key={i} x1="150" y1="150" x2={pos.x} y2={pos.y} stroke="#5a5a6a" strokeWidth="1.5" markerEnd="url(#dartHead)" />;
                      })}
                      {/* Data polygon — player 1 */}
                      <polygon
                        points={buildRadarPoints(percentiles.map(p => p.scaled), 63, 150, 150)}
                        fill="#4ade8015"
                        stroke="#4ade80"
                        strokeWidth="2.5"
                      />
                      {/* Data polygon — player 2 (comparison, if selected) */}
                      {player2 && (
                        <polygon
                          points={buildRadarPoints(percentiles2.map(p => p.scaled), 63, 150, 150, 2)}
                          fill="#a855f715"
                          stroke="#a855f7"
                          strokeWidth="2.5"
                          strokeDasharray="6,3"
                        />
                      )}
                      {/* Data polygon — player 3 (comparison, if selected) */}
                      {player3 && (
                        <polygon
                          points={buildRadarPoints(percentiles3.map(p => p.scaled), 63, 150, 150, 4)}
                          fill="#f59e0b15"
                          stroke="#f59e0b"
                          strokeWidth="2.5"
                          strokeDasharray="2,2"
                        />
                      )}
                      {/* Data points — player 1 */}
                      {percentiles.map((p, i) => {
                        const angleStep = (2 * Math.PI) / percentiles.length;
                        const angle = i * angleStep - Math.PI / 2;
                        const r = (Math.max(0, Math.min(100, p.scaled)) / 100) * 63;
                        const x = 150 + r * Math.cos(angle);
                        const y = 150 + r * Math.sin(angle);
                        return <circle key={i} cx={x} cy={y} r="4" fill="#4ade80" />;
                      })}
                      {/* Data points — player 2 (comparison, if selected) */}
                      {player2 && percentiles2.map((p, i) => {
                        const angleStep = (2 * Math.PI) / percentiles2.length;
                        const angle = i * angleStep - Math.PI / 2;
                        const r = (Math.max(0, Math.min(100, p.scaled)) / 100) * 63 + 2;
                        const x = 150 + r * Math.cos(angle);
                        const y = 150 + r * Math.sin(angle);
                        return <circle key={`p2-${i}`} cx={x} cy={y} r="4" fill="#a855f7" />;
                      })}
                      {/* Data points — player 3 (comparison, if selected) */}
                      {player3 && percentiles3.map((p, i) => {
                        const angleStep = (2 * Math.PI) / percentiles3.length;
                        const angle = i * angleStep - Math.PI / 2;
                        const r = (Math.max(0, Math.min(100, p.scaled)) / 100) * 63 + 4;
                        const x = 150 + r * Math.cos(angle);
                        const y = 150 + r * Math.sin(angle);
                        return <circle key={`p3-${i}`} cx={x} cy={y} r="4" fill="#f59e0b" />;
                      })}
                    </svg>

                    {axes.map((axis, i) => {
                      const pos = buildAxisLabelPos(i, axes.length, 75, 150, 150);
                      const leftPct = (pos.x / 300) * 100;
                      const topPct = (pos.y / 300) * 100;
                      return (
                        <div key={i} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)", textAlign: "center", width: 90, background: "rgba(30,30,40,0.55)", borderRadius: 8, padding: "4px 6px" }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: "#e2e8f0" }}>{axis.label}</div>
                          <div style={{ fontSize: 13, fontWeight: 900, color: "#4ade80", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(percentiles[i]?.scaled)}</div>
                          {player2 && <div style={{ fontSize: 13, fontWeight: 900, color: "#a855f7", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(percentiles2[i]?.scaled)}</div>}
                          {player3 && <div style={{ fontSize: 13, fontWeight: 900, color: "#f59e0b", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(percentiles3[i]?.scaled)}</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </GraphicCard>
              <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download PNG"}
              </button>
              <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
                {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── POSITION RADAR (combines multiple stat types per position) ─────────────
function PositionRadarGraphic() {
  const cardRef = useRef(null);
  const [position, setPosition] = useState("striker");
  const [dataset1Text, setDataset1Text] = useState("");
  const [dataset2Text, setDataset2Text] = useState("");
  const [parsedDataset1, setParsedDataset1] = useState([]);
  const [parsedDataset2, setParsedDataset2] = useState([]);
  const [parseError1, setParseError1] = useState("");
  const [parseError2, setParseError2] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState("");
  const [comparePlayer, setComparePlayer] = useState("");
  const [comparePlayer3, setComparePlayer3] = useState("");
  const [downloading, setDownloading] = useState(false);

  // Each position defines which 1-2 stat-type datasets it needs, and which
  // specific metrics from each to show on the radar (up to 5 total axes).
  const POSITION_CONFIG = {
    striker: {
      label: "⚽ Striker",
      datasets: [{ type: "goalsxg", label: "Goals / xG Data" }],
      axes: [
        { source: 1, key: "goalsVsXg", label: "Finishing" },
        { source: 1, key: "convPct", label: "Conversion" },
        { source: 1, key: "xgPerShot", label: "Chance Quality" },
        { source: 1, key: "shots", label: "Shot Volume" },
        { source: 1, key: "sot", label: "Shot Accuracy" },
        { source: 1, key: "goals", label: "Goals" },
        { source: 1, key: "xg", label: "xG" },
      ],
    },
    winger: {
      label: "🏃 Winger",
      datasets: [{ type: "carrying", label: "Carrying Data" }, { type: "goalsxg", label: "Goals / xG Data" }],
      axes: [
        { source: 1, key: "totalCarries", label: "Carry Volume" },
        { source: 1, key: "endedChance", label: "Chance Creation" },
        { source: 2, key: "goalsVsXg", label: "Finishing" },
        { source: 2, key: "shots", label: "Shot Volume" },
        { source: 1, key: "endedShot", label: "Shot Creation" },
        { source: 1, key: "endedGoal", label: "Goal Creation" },
        { source: 2, key: "convPct", label: "Conversion" },
      ],
    },
    midfielder: {
      label: "🎨 Midfielder",
      datasets: [{ type: "passing", label: "Passing Data" }, { type: "carrying", label: "Carrying Data" }],
      axes: [
        { source: 1, key: "openPlayPct", label: "Passing Accuracy" },
        { source: 1, key: "throughBalls", label: "Through Balls" },
        { source: 2, key: "totalCarries", label: "Carry Volume" },
        { source: 2, key: "progCarries", label: "Progression" },
        { source: 2, key: "endedChance", label: "Chance Creation" },
        { source: 1, key: "finalThirdPct", label: "Final Third Passing" },
        { source: 2, key: "endedShot", label: "Shot Creation" },
      ],
    },
    defender: {
      label: "🛡️ Defender",
      datasets: [{ type: "passing", label: "Passing Data" }, { type: "defending", label: "Defending Data" }],
      axes: [
        { source: 1, key: "openPlayPct", label: "Passing Accuracy" },
        { source: 1, key: "finalThirdPct", label: "Final Third Passing" },
        { source: 2, key: "tackles", label: "Tackles" },
        { source: 2, key: "interceptions", label: "Interceptions" },
        { source: 2, key: "groundDuelPct", label: "Ground Duel %" },
        { source: 1, key: "crossesPct", label: "Cross Accuracy" },
        { source: 2, key: "aerialDuelPct", label: "Aerial Duel %" },
      ],
    },
    fullback: {
      label: "↔️ Fullback",
      datasets: [{ type: "carrying", label: "Carrying Data" }, { type: "passing", label: "Passing Data" }],
      axes: [
        { source: 1, key: "totalCarries", label: "Carry Volume" },
        { source: 1, key: "progCarries", label: "Progression" },
        { source: 2, key: "crossesTotal", label: "Delivery Volume" },
        { source: 2, key: "crossesPct", label: "Cross Accuracy" },
        { source: 2, key: "openPlayPct", label: "Passing Accuracy" },
        { source: 1, key: "endedChance", label: "Chance Creation" },
        { source: 2, key: "finalThirdPct", label: "Final Third Passing" },
      ],
    },
    goalkeeper: {
      label: "🧤 Goalkeeper",
      // Capped at 6 axes — the confirmed real 8-column format only has 6
      // usable stat fields total, so a 7th genuine metric isn't available.
      datasets: [{ type: "goalkeeping", label: "Goalkeeping Data" }],
      axes: [
        { source: 1, key: "goalsPrevented", label: "Goals Prevented" },
        { source: 1, key: "gpRate", label: "GK Rating" },
        { source: 1, key: "savePct", label: "Save %" },
        { source: 1, key: "saves", label: "Saves Made" },
        { source: 1, key: "xgotConceded", label: "xGOT Faced" },
        { source: 1, key: "goalsConceded", label: "Goals Conceded" },
      ],
    },
  };

  const config = POSITION_CONFIG[position];
  const needsTwoDatasets = config.datasets.length === 2;

  // Reuses the same parsing logic as our other tools, per stat type
  const parseDataset = (rawText, datasetType) => {
    const lines = rawText.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    const rows = [];
    let pendingName = null;
    const minCols = datasetType === "goalsxg" ? 9 : datasetType === "goalkeeping" ? 8 : datasetType === "defending" ? 13 : 12;

    for (const line of lines) {
      if (/^name$/i.test(line) || /^apps$/i.test(line) || /includes blocked/i.test(line) || /^\d+ of \d+$/i.test(line) || /^<|^>/.test(line) || /^all carries/i.test(line)) continue;

      const tabParts = line.split(/\t+/).map(p => p.trim());
      const looksLikeStatsRow = tabParts.length >= minCols && !isNaN(parseFloat(tabParts[0]));

      if (looksLikeStatsRow && pendingName) {
        if (datasetType === "goalsxg") {
          const [apps, mins, goals, xg, goalsVsXg, shots, sot, convPct, xgPerShot] = tabParts;
          rows.push({ name: pendingName, mins: parseInt(mins) || 0, goals: parseFloat(goals) || 0, xg: parseFloat(xg) || 0, goalsVsXg: parseFloat(goalsVsXg) || 0, convPct: parseFloat((convPct || "0").replace("%", "")) || 0, xgPerShot: parseFloat(xgPerShot) || 0, shots: parseInt(shots) || 0, sot: parseInt(sot) || 0 });
        } else if (datasetType === "carrying") {
          const [apps, mins, totalCarries, totalDist, avgDist, progCarries, progDist, progAvg, endedShot, endedGoal, endedChance, endedAssist] = tabParts;
          rows.push({ name: pendingName, mins: parseInt(mins) || 0, totalCarries: parseInt(totalCarries) || 0, progCarries: parseInt(progCarries) || 0, avgDistance: parseFloat(avgDist) || 0, endedShot: parseInt(endedShot) || 0, endedChance: parseInt(endedChance) || 0, endedGoal: parseInt(endedGoal) || 0, endedAssist: parseInt(endedAssist) || 0 });
        } else if (datasetType === "passing") {
          const [apps, mins, openPlayTotal, openPlaySuccessful, openPlayPct, finalThirdTotal, finalThirdSuccessful, finalThirdPct, crossesTotal, crossesSuccessful, crossesPct, throughBalls] = tabParts;
          rows.push({ name: pendingName, mins: parseInt(mins) || 0, openPlayPct: parseFloat(openPlayPct) || 0, finalThirdPct: parseFloat(finalThirdPct) || 0, crossesPct: parseFloat(crossesPct) || 0, throughBalls: parseInt(throughBalls) || 0, crossesTotal: parseInt(crossesTotal) || 0, openPlayTotal: parseInt(openPlayTotal) || 0, finalThirdTotal: parseInt(finalThirdTotal) || 0 });
        } else if (datasetType === "goalkeeping") {
          const [apps, mins, goalsConceded, saves, savePct, xgotConceded, goalsPrevented, gpRate] = tabParts;
          rows.push({ name: pendingName, mins: parseInt(mins) || 0, goalsPrevented: parseFloat(goalsPrevented) || 0, gpRate: parseFloat(gpRate) || 0, savePct: parseFloat(savePct) || 0, saves: parseInt(saves) || 0, xgotConceded: parseFloat(xgotConceded) || 0, goalsConceded: parseInt(goalsConceded) || 0 });
        } else {
          const [apps, mins, tackles, ints, posWon, blocks, clearances, groundTotal, groundWon, groundPct, aerialTotal, aerialWon, aerialPct] = tabParts;
          rows.push({ name: pendingName, mins: parseInt(mins) || 0, tackles: parseInt(tackles) || 0, interceptions: parseInt(ints) || 0, posWon: parseInt(posWon) || 0, blocks: parseInt(blocks) || 0, clearances: parseInt(clearances) || 0, groundDuelPct: parseFloat(groundPct) || 0, aerialDuelPct: parseFloat(aerialPct) || 0 });
        }
        pendingName = null;
      } else if (!looksLikeStatsRow) {
        pendingName = line.replace(/^team ?logo/i, "").trim();
      }
    }
    return rows;
  };

  const handleParse = () => {
    setParseError1(""); setParseError2("");
    try {
      const rows1 = parseDataset(dataset1Text, config.datasets[0].type);
      if (rows1.length < 5) {
        setParseError1(`Only found ${rows1.length} players. Paste a fuller dataset (10+ players ideally) for meaningful percentiles.`);
        setParsedDataset1([]);
        return;
      }
      setParsedDataset1(rows1);

      if (needsTwoDatasets) {
        const rows2 = parseDataset(dataset2Text, config.datasets[1].type);
        if (rows2.length < 5) {
          setParseError2(`Only found ${rows2.length} players. Paste a fuller dataset (10+ players ideally) for meaningful percentiles.`);
          setParsedDataset2([]);
          return;
        }
        setParsedDataset2(rows2);
      }
      setSelectedPlayer(rows1[0].name);
    } catch (e) {
      setParseError1("Parse error: " + e.message);
    }
  };

  const calculatePercentile = (value, allValues) => {
    const sorted = [...allValues].sort((a, b) => a - b);
    const rank = sorted.filter(v => v <= value).length;
    return Math.max(0, Math.min(100, Math.round((rank / sorted.length) * 100)));
  };

  // Standard ordinal percentile wording (e.g. "40th percentile"), rather
  // than "Top X%" framing.
  // "Top X%" wording — deliberately distinct from a standard percentile
  // chart's typical "Nth percentile" framing.
  const formatAsTopPct = (percentile) => {
    const topPct = 100 - percentile;
    return `Top ${Math.max(1, topPct)}%`;
  };

  // Finds a player's combined data by matching name across both datasets
  const getPlayerData = (name) => {
    const row1 = parsedDataset1.find(r => r.name === name);
    if (!row1) return null;
    if (!needsTwoDatasets) return { ...row1 };
    const row2 = parsedDataset2.find(r => r.name === name);
    if (!row2) return null; // player must exist in BOTH datasets to be usable
    return { ...row1, ...row2 };
  };

  const buildPercentilesFor = (name) => {
    const player = getPlayerData(name);
    if (!player) return null;
    return config.axes.map(axis => {
      const sourceRows = axis.source === 1 ? parsedDataset1 : parsedDataset2;
      const allVals = sourceRows.map(r => r[axis.key]);
      return { label: axis.label, scaled: calculatePercentile(player[axis.key], allVals) };
    });
  };

  const player1Percentiles = selectedPlayer ? buildPercentilesFor(selectedPlayer) : null;
  const player2Percentiles = comparePlayer ? buildPercentilesFor(comparePlayer) : null;
  const player3Percentiles = comparePlayer3 ? buildPercentilesFor(comparePlayer3) : null;

  const buildRadarPoints = (values, radius, centerX, centerY, nudge = 0) => {
    const angleStep = (2 * Math.PI) / values.length;
    return values.map((v, i) => {
      const clampedV = Math.max(0, Math.min(100, v));
      const angle = i * angleStep - Math.PI / 2;
      const r = (clampedV / 100) * radius + nudge;
      return `${centerX + r * Math.cos(angle)},${centerY + r * Math.sin(angle)}`;
    }).join(" ");
  };

  const buildAxisLabelPos = (index, total, radius, centerX, centerY) => {
    const angleStep = (2 * Math.PI) / total;
    const angle = index * angleStep - Math.PI / 2;
    const r = radius + 85;
    return { x: centerX + r * Math.cos(angle), y: centerY + r * Math.sin(angle) };
  };

  const download = async (transparent = false) => {
    setDownloading(true);
    try {
      await downloadCardImage(cardRef.current, `deep433-position-radar-${position}.png`, undefined, transparent);
    } catch { alert("Download failed"); }
    setDownloading(false);
  };

  const allPlayerNames = parsedDataset1.map(r => r.name).filter(name => !needsTwoDatasets || parsedDataset2.some(r2 => r2.name === name));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>Position-specific radars combining metrics from multiple stat types. Players must appear in both pasted datasets to be usable.</div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {Object.entries(POSITION_CONFIG).map(([key, cfg]) => (
          <button
            key={key}
            onClick={() => { setPosition(key); setDataset1Text(""); setDataset2Text(""); setParsedDataset1([]); setParsedDataset2([]); setParseError1(""); setParseError2(""); setSelectedPlayer(""); setComparePlayer(""); setComparePlayer3(""); }}
            style={{ background: position === key ? "#4ade8022" : "none", border: `1px solid ${position === key ? "#4ade80" : "#2a2a3a"}`, borderRadius: 8, color: position === key ? "#4ade80" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "7px 14px" }}
          >
            {cfg.label}
          </button>
        ))}
      </div>

      {position === "defender" && (
        <div style={{ fontSize: 10, color: "#f59e0b", background: "#f59e0b15", border: "1px solid #f59e0b40", borderRadius: 8, padding: "8px 12px" }}>
          ⚠️ Defending data format is still a placeholder — confirm with a real example before trusting these specific numbers.
        </div>
      )}

      <div>
        <div style={{ fontSize: 10, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{config.datasets[0].label}</div>
        <textarea
          value={dataset1Text}
          onChange={e => setDataset1Text(e.target.value)}
          placeholder="Paste this dataset here..."
          rows={5}
          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 12, padding: "9px 12px", outline: "none", fontFamily: "monospace", resize: "vertical" }}
        />
      </div>

      {needsTwoDatasets && (
        <div>
          <div style={{ fontSize: 10, color: "#a855f7", fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 }}>{config.datasets[1].label}</div>
          <textarea
            value={dataset2Text}
            onChange={e => setDataset2Text(e.target.value)}
            placeholder="Paste this dataset here..."
            rows={5}
            style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 12, padding: "9px 12px", outline: "none", fontFamily: "monospace", resize: "vertical" }}
          />
        </div>
      )}

      <button onClick={handleParse} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 800, padding: "10px" }}>
        Parse Data
      </button>

      {parseError1 && <div style={{ color: "#f87171", fontSize: 12 }}>{parseError1}</div>}
      {parseError2 && <div style={{ color: "#f87171", fontSize: 12 }}>{parseError2}</div>}
      {allPlayerNames.length > 0 && !parseError1 && !parseError2 && (
        <div style={{ fontSize: 12, color: "#4ade80" }}>✓ {allPlayerNames.length} players available (present in {needsTwoDatasets ? "both" : "the"} dataset{needsTwoDatasets ? "s" : ""})</div>
      )}

      {allPlayerNames.length > 0 && (
        <>
          <div>
            <div style={{ fontSize: 10, color: "#e2e8f0", fontWeight: 700, marginBottom: 6 }}>Select Player</div>
            <input list="posRadarPlayerList1" value={selectedPlayer} onChange={e => setSelectedPlayer(e.target.value)} placeholder="Type to search..." style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <datalist id="posRadarPlayerList1">
              {allPlayerNames.map((name, i) => <option key={i} value={name} />)}
            </datalist>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#a855f7", fontWeight: 700, marginBottom: 6 }}>Compare Against (optional)</div>
            <input list="posRadarPlayerList2" value={comparePlayer} onChange={e => setComparePlayer(e.target.value)} placeholder="Type to search, or leave blank..." style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <datalist id="posRadarPlayerList2">
              {allPlayerNames.map((name, i) => <option key={i} value={name} />)}
            </datalist>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#f59e0b", fontWeight: 700, marginBottom: 6 }}>3rd Player (optional, max 3 total)</div>
            <input list="posRadarPlayerList3" value={comparePlayer3} onChange={e => setComparePlayer3(e.target.value)} disabled={!comparePlayer} placeholder="Type to search, or leave blank..." style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: comparePlayer ? "#f0f0f0" : "#555", fontSize: 13, padding: "9px 12px", outline: "none", fontFamily: "inherit" }} />
            <datalist id="posRadarPlayerList3">
              {allPlayerNames.map((name, i) => <option key={i} value={name} />)}
            </datalist>
          </div>

          {player1Percentiles && (
            <>
              <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
                <div style={{ padding: "44px 48px 52px" }}>
                  <div style={{ textAlign: "center", marginTop: 8, marginBottom: 60 }}>
                    {player2Percentiles ? (
                      <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#4ade80" }}>● {selectedPlayer}</div>
                          <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{getPlayerData(selectedPlayer)?.mins} mins</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#a855f7" }}>● {comparePlayer}</div>
                          <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{getPlayerData(comparePlayer)?.mins} mins</div>
                        </div>
                        {player3Percentiles && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 900, color: "#f59e0b" }}>● {comparePlayer3}</div>
                            <div style={{ fontSize: 9, color: "#7E9485", fontWeight: 600 }}>{getPlayerData(comparePlayer3)?.mins} mins</div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <span style={{ fontSize: 22, fontWeight: 900, color: "#ffffff" }}>{selectedPlayer}</span>
                        <div style={{ fontSize: 11, color: "#7E9485", fontWeight: 600, marginTop: 2 }}>{getPlayerData(selectedPlayer)?.mins} mins</div>
                      </>
                    )}
                  </div>

                  <div style={{ position: "relative", width: "100%", maxWidth: 320, margin: "0 auto" }}>
                    <svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", width: "100%" }}>
                      <defs>
                        <marker id="dartHead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                          <path d="M0,0 L8,4 L0,8 L2,4 Z" fill="#5a5a6a" />
                        </marker>
                      </defs>
                      {[20, 40, 60, 80, 100].map((pct, i) => (
                        <polygon key={i} points={buildRadarPoints(config.axes.map(() => pct), 75, 150, 150)} fill="none" stroke={pct === 100 ? "#ffffff" : "#2a2a3a"} strokeWidth={pct === 100 ? "2" : "1"} />
                      ))}
                      {config.axes.map((axis, i) => {
                        const pos = buildAxisLabelPos(i, config.axes.length, 75, 150, 150);
                        return <line key={i} x1="150" y1="150" x2={pos.x} y2={pos.y} stroke="#5a5a6a" strokeWidth="1.5" markerEnd="url(#dartHead)" />;
                      })}
                      <polygon points={buildRadarPoints(player1Percentiles.map(p => p.scaled), 63, 150, 150)} fill="#4ade8015" stroke="#4ade80" strokeWidth="2.5" />
                      {player2Percentiles && <polygon points={buildRadarPoints(player2Percentiles.map(p => p.scaled), 63, 150, 150, 2)} fill="#a855f715" stroke="#a855f7" strokeWidth="2.5" strokeDasharray="6,3" />}
                      {player3Percentiles && <polygon points={buildRadarPoints(player3Percentiles.map(p => p.scaled), 63, 150, 150, 4)} fill="#f59e0b15" stroke="#f59e0b" strokeWidth="2.5" strokeDasharray="2,2" />}
                    </svg>
                    {config.axes.map((axis, i) => {
                      const pos = buildAxisLabelPos(i, config.axes.length, 75, 150, 150);
                      const leftPct = (pos.x / 300) * 100;
                      const topPct = (pos.y / 300) * 100;
                      return (
                        <div key={i} style={{ position: "absolute", left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)", textAlign: "center", width: 90, background: "rgba(30,30,40,0.55)", borderRadius: 8, padding: "4px 6px" }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: "#e2e8f0" }}>{axis.label}</div>
                          <div style={{ fontSize: 13, fontWeight: 900, color: "#4ade80", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(player1Percentiles[i]?.scaled)}</div>
                          {player2Percentiles && <div style={{ fontSize: 13, fontWeight: 900, color: "#a855f7", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(player2Percentiles[i]?.scaled)}</div>}
                          {player3Percentiles && <div style={{ fontSize: 13, fontWeight: 900, color: "#f59e0b", letterSpacing: 0.5, lineHeight: 1.3 }}>{formatAsTopPct(player3Percentiles[i]?.scaled)}</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </GraphicCard>
              <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                {downloading ? "Generating..." : "⬇ Download PNG"}
              </button>
              <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%", marginTop: 6 }}>
                {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─── LAST TWO ROUNDS COMPARISON (downloadable) ─────────────────────────────
// Compares the top 5 of any two saved rounds (defaults to the latest
// two) and shows where the points difference came from. Reads saved rounds
// from leaderboard_round_results, so it updates when a new round is saved.
const ROUND_COL_A = { main: "#818cf8", top: "#c4b5fd", parts: ["#ddd6fe", "#a78bfa", "#7c3aed"], text: ["#1e1b4b", "#1e1b4b", "#ffffff", "#ffffff"] };
const ROUND_COL_B = { main: "#4ade80", top: "#c8ff4d", parts: ["#c8ff4d", "#4ade80", "#2f8f66"], text: ["#0a1f17", "#0a1f17", "#0a1f17", "#ffffff"] };
function RoundCompareGraphic({ supabase }) {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [rounds, setRounds] = useState(FALLBACK_PAST_ROUNDS);
  const [fromSaved, setFromSaved] = useState(false);
  const [idxA, setIdxA] = useState(0);
  const [idxB, setIdxB] = useState(1);

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      try {
        const { data, error } = await supabase.from("leaderboard_round_results").select("*").order("round_order", { ascending: true });
        if (error || !data || data.length === 0) return;
        const g = groupRounds(data);
        if (g.length >= 2) { setRounds(g); setFromSaved(true); setIdxA(g.length - 2); setIdxB(g.length - 1); }
      } catch {}
    })();
  }, []);

  const rA = rounds[idxA] || rounds[0], rB = rounds[idxB] || rounds[rounds.length - 1];
  const sA = summariseRound(rA.rows), sB = summariseRound(rB.rows);
  const maxPts = Math.max(1, ...sA.paid.map(r => r.points), ...sB.paid.map(r => r.points));
  const diff = sB.avgPoints - sA.avgPoints;
  const outA = sA.avgExact + sA.avgOutcomeOnly, outB = sB.avgExact + sB.avgOutcomeOnly;
  const maxAvg = Math.max(sA.avgPoints, sB.avgPoints, 1);

  const download = async (transparent = false) => {
    setDownloading(true);
    try { await downloadCardImage(cardRef.current, "deep433-round-comparison.png", "#0a0a12", transparent); }
    catch { alert("Download failed"); }
    setDownloading(false);
  };

  const sel = { width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 13, padding: "8px 10px", outline: "none", fontFamily: "inherit" };
  const Block = ({ title, list, col }) => (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.6, color: col.main, marginBottom: 8, textTransform: "uppercase", display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: col.main, display: "inline-block" }} />{title}</div>
      {list.map(r => (
        <div key={title + r.name} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ width: 26, fontSize: 12, fontWeight: 800, color: "#94a3b8" }}>{r.tie ? "=" : ""}{r.place}</span>
          <span style={{ width: 112, fontSize: 12.5, fontWeight: 800, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
          <div style={{ flex: 1, height: 14, background: "#1a1a28", borderRadius: 4, overflow: "hidden" }}>
            <div style={{ width: `${Math.round((r.points / maxPts) * 100)}%`, height: "100%", background: r.place === 1 ? col.top : col.main }} />
          </div>
          <span style={{ width: 28, textAlign: "right", fontSize: 14, fontWeight: 900, color: "#fbbf24" }}>{r.points}</span>
        </div>
      ))}
    </div>
  );
  const Stack = ({ label, avg, parts, col }) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, color: col.main, fontWeight: 800, marginBottom: 4 }}>{label} <span style={{ color: "#f0f0f0", fontWeight: 900 }}>avg {avg.toFixed(1)}</span></div>
      <div style={{ display: "flex", height: 26, borderRadius: 6, overflow: "hidden", width: `${Math.max(30, Math.round((avg / maxAvg) * 100))}%`, minWidth: 200 }}>
        {parts.map(([v, c], i) => (
          <div key={c} style={{ flex: Math.max(v, 0.01), background: c, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, color: col.text[i] }}>{v.toFixed(1)}</div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: 11, color: "#e2e8f0" }}>
        Compares the top 5 of two finished rounds and shows where the points difference came from. {fromSaved ? "Using saved rounds." : "Using the built-in first two rounds. Save rounds from the Leaderboard Share Card to add more."}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <select value={idxA} onChange={e => setIdxA(Number(e.target.value))} style={sel}>
          {rounds.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
        </select>
        <select value={idxB} onChange={e => setIdxB(Number(e.target.value))} style={sel}>
          {rounds.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
        </select>
      </div>

      <GraphicCard cardRef={cardRef} label="Tap Download to save and share">
        <div style={{ padding: "40px 22px 26px" }}>
          <div style={{ textAlign: "center", marginBottom: 4 }}>
            <span style={{
              fontSize: 24, fontWeight: 900, textTransform: "uppercase", letterSpacing: 1.2,
              background: "linear-gradient(90deg,#4ade80,#818cf8,#f59e0b)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text",
            }}>🏅 Two Rounds Compared</span>
          </div>
          <div style={{ marginBottom: 20 }} />
          <Block title={rA.label} list={sA.paid} col={ROUND_COL_A} />
          <Block title={rB.label} list={sB.paid} col={ROUND_COL_B} />

          <div style={{ border: "1px solid #23232f", borderRadius: 12, background: "#13131f", padding: "14px 14px 10px", marginTop: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 10, textAlign: "center" }}>
              {Math.abs(diff) < 0.5 ? "Where the rounds differ" : diff >= 0 ? `Where the extra ${Math.round(diff)} points came from` : `Where the ${Math.round(-diff)} fewer points came from`}
            </div>
            <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#cbd5e1", fontWeight: 700, marginBottom: 8, flexWrap: "wrap", justifyContent: "center" }}>
                            <span><b style={{ color: "#e2e8f0" }}>■</b> Exact scores</span>
              <span><b style={{ color: "#94a3b8" }}>■</b> Outcomes</span>
              <span><b style={{ color: "#475569" }}>■</b> Over/Under</span>
              <span style={{ color: "#94a3b8" }}>(left to right)</span>
            </div>
            <Stack label={rA.label} avg={sA.avgPoints} parts={[[sA.ptsE, ROUND_COL_A.parts[0]], [sA.ptsO, ROUND_COL_A.parts[1]], [sA.ptsOU, ROUND_COL_A.parts[2]], ...(sA.ptsHead > 0.05 ? [[sA.ptsHead, "#64748b"]] : [])]} col={ROUND_COL_A} />
            <Stack label={rB.label} avg={sB.avgPoints} parts={[[sB.ptsE, ROUND_COL_B.parts[0]], [sB.ptsO, ROUND_COL_B.parts[1]], [sB.ptsOU, ROUND_COL_B.parts[2]], ...(sB.ptsHead > 0.05 ? [[sB.ptsHead, "#64748b"]] : [])]} col={ROUND_COL_B} />
            <div style={{ fontSize: 12, color: "#e2e8f0", lineHeight: 1.8 }}>
              <div><b style={{ color: "#c8ff4d" }}>{signed(outB - outA)}</b> correct outcomes per player ({outA.toFixed(1)} to {outB.toFixed(1)})</div>
              <div><b style={{ color: "#c8ff4d" }}>{signed(sB.avgExact - sA.avgExact)}</b> exact scores per player ({sA.avgExact.toFixed(1)} to {sB.avgExact.toFixed(1)})</div>
              <div><b style={{ color: "#c8ff4d" }}>{signed(sB.avgOU - sA.avgOU)}</b> Over/Under hits per player ({sA.avgOU.toFixed(1)} to {sB.avgOU.toFixed(1)})</div>
            </div>
          </div>
        </div>
      </GraphicCard>
      <button onClick={() => download(false)} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
        {downloading ? "Generating..." : "⬇ Download PNG"}
      </button>
      <button onClick={() => download(true)} disabled={downloading} style={{ background: "none", border: "1px dashed #666", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "9px", width: "100%" }}>
        {downloading ? "Generating..." : "⬇ Download Transparent PNG"}
      </button>
    </div>
  );
}

// ---------- Stats Lab menu: always-visible pills, grouped, no dropdown ----------
const LAB_ICON_PATHS = {
  chart: "M3 3v18h18M7 16V10M12 16V6M17 16v-4",
  swords: "M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5 18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2",
  star: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  sparkles: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  down: "M22 17l-8.5-8.5-5 5L2 7M16 17h6v-6",
  layers: "M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  calendar: "M3 5h18v16H3zM16 3v4M8 3v4M3 11h18",
  target: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  share: "M4 12v8h16v-8M16 6l-4-4-4 4M12 2v14",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  swap: "M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3",
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
};
function LabIcon({ name, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true">
      <path d={LAB_ICON_PATHS[name] || LAB_ICON_PATHS.chart} />
    </svg>
  );
}

// id -> [short pill label, icon, group]
const LAB_META = {
  match: ["Match Stats", "chart", "core"], matchh2h: ["H2H", "swords", "core"], motm: ["Highest Rated Player", "star", "core"],
  spotlight: ["Spotlight", "user", "core"], brilliant: ["Best", "sparkles", "core"], worst: ["Worst", "down", "core"],
  squaddepth: ["Squad Depth", "layers", "core"], leaguetable: ["League Table", "trophy", "core"],
  matchday: ["Matchday list", "list", "matches"], insights: ["Insights", "chart", "matches"], pitch: ["Pitch View", "grid", "matches"],
  teamnews: ["Team News", "list", "matches"], predictedlineup: ["Predicted XI", "list", "matches"], halftime: ["Halftime", "clock", "matches"],
  timing: ["Goal Timing", "clock", "matches"], fixtureresults: ["Fixtures", "calendar", "matches"], watchalong: ["Listen Along", "mic", "matches"],
  beyondscoresheet: ["Beyond Scoresheet", "target", "matches"], recap: ["Recap", "list", "matches"], bracket: ["Bracket", "trophy", "matches"],
  h2h: ["Player H2H", "swords", "players"], combinedxi: ["Combined XI", "star", "matches"], startingxi: ["Starting XI", "list", "matches"], leaguexi: ["League XI", "star", "players"], europexi: ["Europe XI", "star", "players"], worldxi: ["World XI", "star", "players"], formcard: ["Form Card", "chart", "matches"], player: ["Ratings", "star", "players"], playertrajectory: ["Trajectory", "chart", "players"],
  glove: ["Golden Glove", "shield", "players"], gameweekrating: ["GW Rating", "star", "players"], valuation: ["Valuation", "target", "players"],
  transfer: ["Transfer Fit", "swap", "players"], transferalert: ["Transfer Alerts", "swap", "players"], euroassists: ["Europe Players", "target", "players"],
  teamofweek: ["Team of Week", "star", "players"], percentileradar: ["Percentile Radar", "target", "players"], positionradar: ["Position Radar", "target", "players"],
  zoneofinfluence: ["Zone of Influence", "grid", "players"], advancedstats: ["Pass / GK / Def", "chart", "players"], awardrace: ["Award Race", "trophy", "players"],
  quickvs: ["The Battle", "swords", "players"],
  team: ["Team Stats", "shield", "teams"], teamcompare: ["Team Compare", "swords", "teams"], currentseasoncompare: ["Season Compare", "swords", "teams"],
  leaguetotals: ["League Totals", "chart", "teams"], bestofeurope: ["Best of Europe", "trophy", "teams"], teambattle: ["Team Battle", "swords", "teams"],
  backfourbattle: ["Back Four", "shield", "teams"], triobattle: ["Trio Battle", "swords", "teams"], statboard: ["Stat of the day", "chart", "teams"], seasoncompare: ["Season compare", "chart", "teams"], playerboard: ["Player stat of the day", "user", "players"],
  weeklypicks: ["Weekly Picks", "target", "predictions"], weeklyresults: ["Picks Results", "chart", "predictions"], lockedin: ["Locked In", "list", "predictions"],
  matchresults: ["Match Results", "chart", "predictions"], resultsroundup: ["Roundup", "sparkles", "predictions"], curatedmatches: ["Curated", "list", "predictions"],
  premiumcard: ["Premium card", "star", "predictions"], picksreport: ["Picks report", "list", "predictions"],
  leaderboardshare: ["Leaderboard Card", "trophy", "posts"], top5explained: ["Top 5 Explained", "trophy", "posts"], roundcompare: ["Round Compare", "chart", "posts"],
  top: ["Leaderboard", "trophy", "posts"], noticeboard: ["Notice Board", "list", "posts"], pastestats: ["Paste Stats", "share", "posts"],
};
const LAB_GROUPS = [
  { id: "core", label: "Core" }, { id: "matches", label: "Matches" }, { id: "players", label: "Players" },
  { id: "teams", label: "Teams" }, { id: "predictions", label: "Picks" }, { id: "posts", label: "Posts" }, { id: "all", label: "All" },
];

function LabMenu({ sections, active, onPick }) {
  const metaOf = id => LAB_META[id] || [null, "chart", "posts"];
  const [group, setGroup] = useState(() => metaOf(active)[2]);
  const headingRef = useRef(null);


  const fullName = id => (sections.find(x => x.id === id)?.label || "").replace(/^[^A-Za-z0-9]+/u, "").trim();
  const order = Object.keys(LAB_META);
  const gi = id => LAB_GROUPS.findIndex(g => g.id === metaOf(id)[2]);
  const visible = [...(group === "all" ? sections : sections.filter(x => metaOf(x.id)[2] === group))]
    .sort((p, q) => (gi(p.id) - gi(q.id)) || (order.indexOf(p.id) - order.indexOf(q.id)));
  const pill = (x, i) => {
    const [short, icon] = metaOf(x.id);
    const on = x.id === active;
    return (
      <button key={x.id + i} className={"d433-pill" + (on ? " on" : "")} onClick={() => { onPick(x.id); setGroup(g => g === "all" ? g : metaOf(x.id)[2]); }} aria-pressed={on}>
        <LabIcon name={icon} />
        <span>{short || fullName(x.id)}</span>
      </button>
    );
  };

  return (
    <>
      <style>{`
        .d433-pill{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:600;font-family:inherit;line-height:1;background:#111820;border:1px solid #1F2A36;color:#C9D1D9;cursor:pointer;white-space:nowrap;transition:border-color .15s,background .15s,box-shadow .15s;-webkit-tap-highlight-color:transparent}
        .d433-pill:hover,.d433-pill:active{border-color:#2EE66B}
        .d433-pill.on{background:#2EE66B;border-color:#2EE66B;color:#0A0F14;box-shadow:0 0 14px rgba(46,230,107,.35)}
        .d433-grp{height:28px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:700;font-family:inherit;background:none;border:1px solid transparent;color:#8B98A5;cursor:pointer;white-space:nowrap}
        .d433-grp.on{color:#2EE66B;border-color:#1F2A36;background:#0d141b}
        .d433-wrap{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-start}
        .d433-row{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
        .d433-row::-webkit-scrollbar{display:none}
        .d433-grps{gap:4px}
        @media(max-width:520px){.d433-grps{gap:0;justify-content:space-between}}
      `}</style>
      <div>
        {(
          <>
            <div className="d433-row d433-grps" style={{ marginBottom: 10 }}>
              {LAB_GROUPS.map(g => <button key={g.id} className={"d433-grp" + (group === g.id ? " on" : "")} onClick={() => setGroup(g.id)}>{g.label}</button>)}
            </div>
            <div className="d433-wrap">{visible.map(pill)}</div>
          </>
        )}
      </div>
      <div ref={headingRef} style={{ marginTop: 14, fontSize: 15, fontWeight: 800, color: "#e2e8f0", letterSpacing: 0.2 }}>{fullName(active)}</div>
    </>
  );
}

export default function DataGraphics({ history = [], supabase }) {
  const [activeSection, setActiveSectionRaw] = useState(() => {
    try { const v = localStorage.getItem("d433_lab_section"); if (v) return v; } catch (e) {}
    return "match";
  });
  const setActiveSection = id => { setActiveSectionRaw(id); try { localStorage.setItem("d433_lab_section", id); } catch (e) {} };
  const [board, setBoard] = useState("euro");
  ACTIVE_BOARD = board;

  const sections = [
    { id: "insights", label: "📊 Brief Insights" },
    { id: "pitch",    label: "⚽ Pitch View" },
    { id: "teamnews", label: "📋 Lineup, Subs & Suspensions" },
    { id: "transferalert", label: "🚨 Transfer Alerts" },
    { id: "weeklypicks", label: "🎯 Weekly Top Picks" },
    { id: "weeklyresults", label: "📊 Weekly Picks Results" },
    { id: "awardrace", label: "🏆 Award Race Comparison" },
    { id: "noticeboard", label: "📌 Weekly Notice Board" },
    { id: "leaderboardshare", label: "🏅 Leaderboard Share Card" },
    { id: "top5explained", label: "🏅 Top 5 Explained" },
    { id: "roundcompare", label: "📊 Last Two Rounds Compared" },
    { id: "lockedin", label: "🔒 Predictions Locked In" },
    { id: "matchresults", label: "📊 Match Results (how predictions went)" },
    { id: "resultsroundup", label: "🔥 Results Roundup (best and toughest matches)" },
    { id: "curatedmatches", label: "📋 Curated Matches Cards" },
    { id: "h2h",      label: "🆚 Player H2H" },
    { id: "matchh2h", label: "📋 Match H2H" },
    { id: "motm", label: "⭐ Highest Rated Player" },
    { id: "spotlight", label: "📸 Player Spotlight" },
    { id: "brilliant", label: "✨ Brilliant Performances" },
    { id: "worst", label: "📉 Worst Performances" },
    { id: "squaddepth", label: "📊 Squad Depth Chart" },
    { id: "leaguetable", label: "🏆 League Table" },
    { id: "fixtureresults", label: "📊 Fixture Results & Projections" },
    { id: "watchalong", label: "🎙️ Listen Along" },
    { id: "glove",    label: "Golden Glove" },
    { id: "transfer", label: "🔄 Transfer Fit" },
    { id: "timing",   label: "⏱️ Goal Timing" },
    { id: "halftime", label: "⏸ Halftime Recap" },
    { id: "match",    label: "📈 Match Stats" },
    { id: "matchday", label: "📅 Matchday list" },
    { id: "picksreport", label: "✅ Picks report card" },
    { id: "premiumcard", label: "⭐ Premium match card" },
    { id: "statboard", label: "📊 Stat of the day" },
    { id: "seasoncompare", label: "🆚 Season compare (one stat, one team)" },
    { id: "playerboard", label: "🧑 Player stat of the day" },
    { id: "player",   label: "⭐ Player Ratings" },
    { id: "startingxi", label: "📋 Starting XI (confirmed or pick)" },
    { id: "combinedxi", label: "🧩 Combined XI" },
    { id: "leaguexi", label: "⭐ League Starting XI" },
    { id: "europexi", label: "🇪🇺 Europe Best XI" },
    { id: "worldxi", label: "🌍 World Best XI" },
    { id: "formcard", label: "📈 Form card" },
    { id: "top",      label: "🥇 Leaderboard" },
    { id: "team",     label: "🛡 Team Stats" },
    { id: "teamcompare", label: "⚔️ Team Compare" },
    { id: "currentseasoncompare", label: "📊 Current Season Compare" },
    { id: "bestofeurope", label: "🏆 Best of Europe" },
    { id: "leaguetotals", label: "📊 League Totals" },
    { id: "euroassists", label: "🎯 Europe Players: Scorers, Assists, Cards" },
    { id: "predictedlineup", label: "📋 Predicted Lineup" },
    { id: "teamofweek", label: "⭐ Team of the Week" },
    { id: "playertrajectory", label: "📈 Player Trajectory" },
    { id: "pastestats", label: "📋 Paste Stats" },
    { id: "advancedstats", label: "🎯 Passing / GK / Defending" },
    { id: "percentileradar", label: "🕸️ Percentile Radar" },
    { id: "positionradar", label: "⚽ Position Radar" },
    { id: "zoneofinfluence", label: "⚔️ Zone of Influence" },
    { id: "quickvs", label: "⚡ The Battle" },
    { id: "gameweekrating", label: "🌟 Gameweek Rating" },
    { id: "valuation", label: "💰 Player Valuation" },
    { id: "teambattle", label: "🥊 Team Stat Battle" },
    { id: "beyondscoresheet", label: "👁️ Beyond The Scoresheet" },
    { id: "backfourbattle", label: "🛡️ Side by Side" },
    { id: "triobattle", label: "⚔️ Side by Side" },
    { id: "recap",    label: "📋 Recap" },
    { id: "bracket",  label: "🏆 Bracket" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&family=Barlow+Condensed:wght@700;800;900&display=swap');`}</style>

      <LabMenu sections={sections} active={activeSection} onPick={setActiveSection} />

      {activeSection === "insights" && <DeepInsightsGraphic history={history} />}
      {activeSection === "pitch"    && <MatchPitchViewGraphic />}
      {activeSection === "teamnews" && <LineupSubsSuspensionsGraphic />}
      {activeSection === "transferalert" && <TransferAlertGraphic />}
      {activeSection === "weeklypicks" && <WeeklyPicksGraphic />}
      {activeSection === "weeklyresults" && <WeeklyPicksResultsGraphic />}
      {activeSection === "awardrace" && <AwardRaceGraphic />}
      {activeSection === "noticeboard" && <NoticeBoardGraphic />}
      {["leaderboardshare", "top5explained", "lockedin", "matchresults", "resultsroundup"].includes(activeSection) && (
        <div style={{ display: "flex", gap: 8 }}>
          {Object.values(BOARDS).map(b => [b.id, `${b.emoji} ${b.switchLabel}`]).map(([id, label]) => (
            <button key={id} onClick={() => setBoard(id)} style={{ flex: 1, background: board === id ? "linear-gradient(135deg,#818cf8,#6366f1)" : "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: board === id ? "#fff" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "9px" }}>{label}</button>
          ))}
        </div>
      )}
      {activeSection === "leaderboardshare" && <LeaderboardGraphic key={board} supabase={supabase} />}
      {activeSection === "top5explained" && <Top5ExplainedGraphic key={board} supabase={supabase} />}
      {activeSection === "roundcompare" && <RoundCompareGraphic supabase={supabase} />}
      {activeSection === "lockedin" && <LockedInGraphic key={board} supabase={supabase} />}
      {activeSection === "matchresults" && <ResultsGraphic key={board} supabase={supabase} />}
      {activeSection === "resultsroundup" && <RoundupGraphic key={board} supabase={supabase} />}
      {activeSection === "curatedmatches" && <CuratedMatchesGraphic supabase={supabase} />}
      {activeSection === "h2h"      && <PlayerH2HGraphic />}
      {activeSection === "matchh2h" && <MatchH2HGraphic />}
      {activeSection === "motm" && <ManOfMatchGraphic />}
      {activeSection === "spotlight" && <PlayerSpotlightGraphic />}
      {activeSection === "brilliant" && <BrilliantPerformancesGraphic />}
      {activeSection === "worst" && <WorstPerformancesGraphic />}
      {activeSection === "squaddepth" && <SquadDepthGraphic />}
      {activeSection === "leaguetable" && <LeagueTableGraphic />}
      {activeSection === "fixtureresults" && <MatchFixtureGraphic />}
      {activeSection === "watchalong" && <WatchAlongPosterGraphic />}
      {activeSection === "glove"    && <GoldenGloveGraphic />}
      {activeSection === "transfer" && <TransferFitGraphic />}
      {activeSection === "timing"   && <GoalTimingGraphic />}
      {activeSection === "halftime" && <HalftimeRecapGraphic />}
      {activeSection === "match"    && <MatchStatsGraphic />}
      {activeSection === "matchday" && <MatchdayGraphic />}
      {activeSection === "picksreport" && <PicksReportGraphic />}
      {activeSection === "premiumcard" && <PremiumMatchGraphic />}
      {activeSection === "statboard" && <StatBoardGraphic />}
      {activeSection === "seasoncompare" && <SeasonCompareGraphic />}
      {activeSection === "playerboard" && <PlayerBoardGraphic />}
      {activeSection === "player"   && <PlayerRatingsGraphic />}
      {activeSection === "startingxi" && <StartingXIGraphic />}
      {activeSection === "combinedxi" && <CombinedXIGraphic />}
      {activeSection === "leaguexi" && <BestXIGraphic key="league" mode="league" />}
      {activeSection === "europexi" && <BestXIGraphic key="europe" mode="europe" />}
      {activeSection === "worldxi" && <BestXIGraphic key="world" mode="world" />}
      {activeSection === "formcard" && <FormCardGraphic />}
      {activeSection === "top"      && <TopScorersGraphic />}
      {activeSection === "team"     && <TeamStatsGraphic />}
      {activeSection === "teamcompare" && <TeamStatsCompareGraphic />}
      {activeSection === "currentseasoncompare" && <CurrentSeasonTeamCompareGraphic />}
      {activeSection === "bestofeurope" && <BestOfEuropeGraphic />}
      {activeSection === "leaguetotals" && <LeagueTotalsGraphic />}
      {activeSection === "euroassists" && <EuroAssistsGraphic />}
      {activeSection === "predictedlineup" && <PredictedLineupGraphic />}
      {activeSection === "teamofweek" && <TeamOfWeekGraphic />}
      {activeSection === "playertrajectory" && <PlayerTrajectoryGraphic />}
      {activeSection === "pastestats" && <PasteStatsGraphic />}
      {activeSection === "advancedstats" && <AdvancedStatsParserGraphic />}
      {activeSection === "percentileradar" && <PercentileRadarGraphic />}
      {activeSection === "positionradar" && <PositionRadarGraphic />}
      {activeSection === "zoneofinfluence" && <ZoneOfInfluenceGraphic />}
      {activeSection === "quickvs" && <QuickVSGraphic />}
      {activeSection === "gameweekrating" && <GameweekRatingGraphic />}
      {activeSection === "valuation" && <PlayerValuationGraphic />}
      {activeSection === "teambattle" && <TeamStatBattleGraphic />}
      {activeSection === "beyondscoresheet" && <BeyondScoresheetGraphic />}
      {activeSection === "backfourbattle" && <BackFourBattleGraphic />}
      {activeSection === "triobattle" && <TrioBattleGraphic />}
      {activeSection === "recap"    && <RecapGraphic history={history} supabase={supabase} />}
      {activeSection === "bracket"  && <BracketGraphic history={history} />}
    </div>
  );
}
