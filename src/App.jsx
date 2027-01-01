import { useState, useEffect, useRef } from "react";
import LandingPage from "./LandingPage";
import DataGraphics from "./DataGraphics";
import DeepInsightsPanel from "./DeepInsightsPanel";
import { createClient } from "@supabase/supabase-js";
import PublicTeamCompare from "./PublicTeamCompare";
import PremiumScoring from "./PremiumScoring";
import SquadPicker from "./SquadPicker";
const supabase = createClient(
  "https://idisdztwpvedtnroiian.supabase.co",
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlkaXNkenR3cHZlZHRucm9paWFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE0NTczOTQsImV4cCI6MjA5NzAzMzM5NH0.YmF0DqWmopuJs9Ci1hdFi0XDMoWRD0yfVwOuuG7WVyE"
);
// Builds a YYYY-MM-DD string from LOCAL date parts, not toISOString(),
// which converts to UTC first. That conversion can silently shift the
// calendar date depending on the user's time zone and time of day — e.g.
// late evening in a UTC+1 zone can roll over to the next UTC day, making
// "today" mean tomorrow. This was the actual cause of the date-picker
// buttons appearing one day off from the real local date.
function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
// ─── New round head start (display + scoring) ──────────────────────────────
// Carried over from the previous LEAGUE round's top 5 into the round that
// starts on 2026-10-09: 1st 5 points, 2nd 3, 3rd 2, 4th and 5th 1 each.
// Players tied on a place each get that place's value (Lumifootballhub and
// TUSH tied 2nd, so 3 each; Monez and Hayzey FC tied 5th, so 1 each).
// Keyed by user id. Delete this table (set to {}) when the round after this
// one begins.
// Head starts removed: no player gets points before the round begins. Keep this empty.
const ROUND_HEAD_START = {};
// Tie-breakers, used on every board. Level on points? Then most exact scores, then most correct results
// (exact + outcome), then most Over/Under hits, then whoever made their first prediction earlier.
const NO_TIME = 8.64e15;
const tieCmp = (a, b) =>
  (b.points - a.points) ||
  (b.exact - a.exact) ||
  ((b.exact + b.outcomeOnly) - (a.exact + a.outcomeOnly)) ||
  (b.overUnderHits - a.overUnderHits) ||
  ((a.firstAt ?? NO_TIME) - (b.firstAt ?? NO_TIME));
const sameTie = (a, b) => tieCmp(a, b) === 0;

// Display only: the round start used by the "X of 30 predicted" counter on the
// Predict tab. Keep in step with the cutoff in computeLeaderboard and submitAndReveal
// (and the database trigger) when a new round starts.
const COUNTER_ROUND_START = new Date("2027-01-01T00:00:00Z"); // Season League start

// European leaderboard (Champions League + Europa League): one combined table
// from Mon 12 Oct 01:00 UK (so early picks for Tuesday count), ongoing (no end date), with its own 30 prediction cap.
// When a new Euro round starts, change this date, the trigger date in euro_leaderboard.sql,
// and save the finished table in Stats Lab first.
// Its matches live in the euro_fixtures table, apart from the weekly leaderboard.
// Weekly league status. Round 3 ended Sun 11 Oct 23:59 UK. While the next round is not
// set up, the weekly counter shows "not open yet". When the next round is ready, set
// WEEKLY_ROUND_END to its end time and WEEKLY_ROUND_LABEL to e.g. "Round 4 ends Sunday 23:59".
const WEEKLY_ROUND_END = new Date("2027-05-31T22:59:00Z"); // Sun 31 May 23:59 UK
const WEEKLY_ROUND_LABEL = "Season League · January to May";
// Season League (the Weekly board, reused): one board from 1 Jan 2027 to 31 May 2027, everyone on zero, no cap on predictions.
// Keep in step with BOARDS.weekly.startIso in DataGraphics.jsx and the trigger and compute_board in season_league_2027.sql.
const SEASON_START_DATE = new Date("2027-01-01T00:00:00Z");
const SEASON_PREDICTION_CAP = 100; // Season League: max curated predictions, January to May
// Display only: text under the Euro counter.
const EURO_ROUND_LABEL = "🇪🇺 Euro Cups board · 30 predictions across 2 weeks · starts Tue 13 Oct";
const EURO_START_DATE = new Date("2026-10-12T00:00:00Z");
// Monday Night board: a one-night board on its own table (monday_fixtures). The leader after the night
// takes all 5K, top 10 shown. To run another Monday, change this date, clear monday_fixtures and add the new matches.
const MONDAY_START_DATE = new Date("2026-11-02T00:00:00Z");
// Daily board: a stand-alone board for days the Weekly round is not running. Own table (daily_fixtures), no prediction cap,
// 1st takes 7K, 2nd takes 3K, top 10 shown. To run another Daily round: change this date, clear daily_fixtures and add the new matches.
// Keep in step with BOARDS.daily.startIso in DataGraphics.jsx.
const DAILY_START_DATE = new Date("2026-11-01T00:00:00Z");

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
const ROUND_COL_A = { main: "#818cf8", top: "#c4b5fd", parts: ["#ddd6fe", "#a78bfa", "#7c3aed"], text: ["#1e1b4b", "#1e1b4b", "#ffffff", "#ffffff"] };
const ROUND_COL_B = { main: "#4ade80", top: "#c8ff4d", parts: ["#c8ff4d", "#4ade80", "#2f8f66"], text: ["#0a1f17", "#0a1f17", "#0a1f17", "#ffffff"] };
const signed = (d) => `${d >= 0 ? "+" : "-"}${Math.abs(d).toFixed(1)}`;

const LEAGUE_LOGOS = {
  wc2026:     "https://media.api-sports.io/football/leagues/1.png",
  pl:         "https://media.api-sports.io/football/leagues/39.png",
  laliga:     "https://media.api-sports.io/football/leagues/140.png",
  seriea:     "https://media.api-sports.io/football/leagues/135.png",
  bundesliga: "https://media.api-sports.io/football/leagues/78.png",
  ligue1:     "https://media.api-sports.io/football/leagues/61.png",
  ucl:        "https://media.api-sports.io/football/leagues/2.png",
  uel:        "https://media.api-sports.io/football/leagues/3.png",
  facup:      "https://media.api-sports.io/football/leagues/45.png",
  copadelrey: "https://media.api-sports.io/football/leagues/143.png",
  afcon:      "https://media.api-sports.io/football/leagues/6.png",
  copamerica: "https://media.api-sports.io/football/leagues/9.png",
  championship: "https://media.api-sports.io/football/leagues/40.png",
  segunda:      "https://media.api-sports.io/football/leagues/141.png",
  ligue2:       "https://media.api-sports.io/football/leagues/62.png",
  bundesliga2:  "https://media.api-sports.io/football/leagues/79.png",
  serieb:       "https://media.api-sports.io/football/leagues/136.png",
  npfl:         "https://media.api-sports.io/football/leagues/399.png",
  scotprem:     "https://media.api-sports.io/football/leagues/179.png",
  communityshield: "https://media.api-sports.io/football/leagues/528.png",
  leaguecup: "https://media.api-sports.io/football/leagues/48.png",
  dflsupercup: "https://media.api-sports.io/football/leagues/529.png",
  tropheedeschampions: "https://media.api-sports.io/football/leagues/526.png",
  supercoppa: "https://media.api-sports.io/football/leagues/547.png",
  uefanationsleague: "https://media.api-sports.io/football/leagues/5.png",
  afconqualifiers: "https://media.api-sports.io/football/leagues/36.png",
  concacafnationsleague: "https://media.api-sports.io/football/leagues/536.png",
  austrianbl: "https://media.api-sports.io/football/leagues/218.png",
  superlig: "https://media.api-sports.io/football/leagues/203.png",
  eredivisie: "https://media.api-sports.io/football/leagues/88.png",
  belgianpro: "https://media.api-sports.io/football/leagues/144.png",
  primeiraliga: "https://media.api-sports.io/football/leagues/94.png",
  superleaguegr: "https://media.api-sports.io/football/leagues/197.png",
  ukraine: "https://media.api-sports.io/football/leagues/235.png",
  swisssl: "https://media.api-sports.io/football/leagues/207.png",
  czechfl: "https://media.api-sports.io/football/leagues/345.png",
  croatiahnl: "https://media.api-sports.io/football/leagues/210.png",
  danishsl: "https://media.api-sports.io/football/leagues/119.png",
  eliteserien: "https://media.api-sports.io/football/leagues/103.png",
  serbiasl: "https://media.api-sports.io/football/leagues/286.png",
};
// Lucide-style line icons (inline so no extra package is needed). Same size and colour as the text.
// ── Mobile match list helpers ─────────────────────────────────────────────
const crestInitials = (name) => {
  const w = (name || "?").trim().split(/\s+/);
  if (w[0].length <= 3 && w[0] === w[0].toUpperCase()) return w[0];
  if (w.length === 1) return w[0].slice(0, 3).toUpperCase();
  return (w[0][0] + w[1][0]).toUpperCase();
};
const Crest = ({ src, name }) => {
  const [bad, setBad] = useState(false);
  if (!src || bad) {
    return <span style={{ width: 24, height: 24, borderRadius: "50%", background: "#1F2A36", color: "#fff", fontSize: 10, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{crestInitials(name)}</span>;
  }
  return <img src={src} alt="" onError={() => setBad(true)} style={{ width: 24, height: 24, objectFit: "contain", flex: "none" }} />;
};
const compInitials = (label) => {
  const w = (label || "?").replace(/[()]/g, "").split(/\s+/).filter(Boolean);
  return (w.length === 1 ? w[0].slice(0, 3) : w.slice(0, 3).map(x => x[0]).join("")).toUpperCase();
};
// Competition logo on a light tile so dark crests (Champions League, Europa League) stay visible on the dark page.
// Falls back to initials when a logo is missing or fails to load.
const CompLogo = ({ src, label, size = 40 }) => {
  const [bad, setBad] = useState(false);
  const tile = { width: size, height: size, borderRadius: Math.round(size / 4), background: "#EEF2F6", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none", overflow: "hidden" };
  if (!src || bad) {
    return <span style={{ ...tile, background: "#1F2A36", color: "#2EE66B", fontWeight: 800, fontSize: Math.max(9, Math.round(size / 3.2)), letterSpacing: 0.3 }}>{compInitials(label)}</span>;
  }
  return <span style={tile}><img src={src} alt="" onError={() => setBad(true)} style={{ width: "76%", height: "76%", objectFit: "contain" }} /></span>;
};
const logoForCompetition = (label) => {
  const l = (label || "").toLowerCase();
  if (!l) return null;
  if (l.includes("champions league") && !l.includes("conference")) return LEAGUE_LOGOS.ucl;
  if (l.includes("europa league") && !l.includes("conference")) return LEAGUE_LOGOS.uel;
  const hit = LEAGUES.find(x => x.label.toLowerCase() === l || x.short.toLowerCase() === l);
  return hit ? LEAGUE_LOGOS[hit.id] || null : null;
};

const ICON_PATHS = {
  crown: <><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z" /><path d="M5 20h14" /></>,
  target: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  zap: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  history: <><path d="M3 3v5h5" /><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" /><path d="M12 7v5l4 2" /></>,
  activity: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  brain: <path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V4a3 3 0 0 0-3 0Zm6 0a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" />,
  chart: <><path d="M3 3v18h18" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" /></>,
  trophy: <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-1.04 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98 1.04 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></>,
};
const NavIcon = ({ name, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
    {ICON_PATHS[name]}
  </svg>
);
// Shared page width. Header, tab bar and all page content use this so their edges line up.
const PAGE_MAX_WIDTH = 760;

// Home screen config. Display only.
// PRIZE_AMOUNTS: leave as null to show "Top 5 win every round" with no amounts.
// To show amounts, set it to e.g. ["£20","£12","£8","£5","£5"] (1st to 5th).
// ── Premium match (predicted on X, not in the app) ──────────────────────────
// One featured match per matchday, worth more points. Players predict it in the comments on X.
// To feature one, add an entry here (kickoff in UTC) and redeploy; remove it when the day is done.
//   { home: "Atlético", away: "United", kickoff: "2026-10-14T19:00:00Z", league: "Champions League",
//     xUrl: "https://x.com/Deep_433/status/<post id>" }   // xUrl optional: falls back to the profile
// Premium matches appear at 06:00 UK time on the day of kickoff (handles BST/GMT automatically).
function premiumRevealMs(kickoff) {
  const k = new Date(kickoff);
  const day = k.toLocaleDateString("en-CA", { timeZone: "Europe/London" }); // YYYY-MM-DD in UK
  const guess = new Date(day + "T06:00:00Z");
  const ukHour = Number(guess.toLocaleString("en-GB", { timeZone: "Europe/London", hour: "2-digit", hour12: false }));
  return guess.getTime() - (ukHour - 6) * 3600000;
}
// Curated Season League matches open to players at 00:00 UK time on the day of kickoff (the database enforces the same match-day rule).
function curatedRevealMs(kickoff) {
  const day = new Date(kickoff).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const guess = new Date(day + "T00:00:00Z");
  const ukHour = Number(guess.toLocaleString("en-GB", { timeZone: "Europe/London", hour: "2-digit", hour12: false })) % 24;
  return guess.getTime() - ukHour * 3600000;
}
const PREMIUM_MATCHES = [
  { home: "Manchester City", away: "PSG", kickoff: "2026-10-14T19:00:00Z", league: "Champions League" }, // add xUrl: "https://x.com/Deep_433/status/<post id>" once the post is up
  { home: "Roma", away: "Real Madrid", kickoff: "2026-10-14T19:00:00Z", league: "Champions League" }, // add xUrl: "https://x.com/Deep_433/status/<post id>" once the post is up
];
const PREMIUM_POINTS = { exact: 10, outcome: 5, ou: 3 };
const STANDARD_POINTS_LINE = "Exact 5 · Outcome 3 · O/U +1";
const X_PROFILE_URL = "https://x.com/Deep_433";

const PRIZE_AMOUNTS = null; // From January: top 3 share up to £300, no per-place split, so no podium amounts. To show amounts again, set an array here (1st to 5th).
const PRIZE_POOL = "Up to £300";                // gold part of the headline
const PRIZE_HEADLINE_REST = "shared by the top 3";   // rest of the headline   // rest of the headline
const PRIZE_EYEBROW = "JANUARY TO MAY";
const PRIZE_SUBLINE = "Fresh start 1st January. Follow @Deep_433 on X to qualify.";
const PRIZE_TITLES = ["DeepSharp", "DeepBrain", "DeepTarget"]; // named titles for 1st, 2nd, 3rd
const SCORING_CHIPS = [["Exact score", "+5"], ["Outcome", "+3"], ["Over/Under", "+1"]];
const POPULAR_LEAGUE_IDS = ["pl", "laliga", "seriea", "bundesliga", "ucl", "uel"];
const LEAGUES = [
  { id: "wc2026", label: "FIFA World Cup 2026", short: "FIFA World Cup 2026" },
  { id: "pl", label: "Premier League", short: "Premier League" },
  { id: "laliga", label: "La Liga", short: "La Liga" },
  { id: "seriea", label: "Serie A", short: "Serie A" },
  { id: "bundesliga", label: "Bundesliga", short: "Bundesliga" },
  { id: "ligue1", label: "Ligue 1", short: "Ligue 1" },
  { id: "ucl", label: "Champions League", short: "Champions League" },
  { id: "uel", label: "Europa League", short: "Europa League" },
  { id: "facup", label: "FA Cup", short: "FA Cup" },
  { id: "copadelrey", label: "Copa del Rey", short: "Copa del Rey" },
  { id: "afcon", label: "AFCON", short: "AFCON" },
  { id: "copamerica", label: "Copa America", short: "Copa America" },
  { id: "communityshield", label: "Community Shield", short: "Community Shield" },
  { id: "leaguecup", label: "EFL Cup (League Cup)", short: "League Cup" },
  { id: "dflsupercup", label: "DFL-Supercup", short: "DFL-Supercup" },
  { id: "tropheedeschampions", label: "Trophée des Champions", short: "Trophée des Champions" },
  { id: "supercoppa", label: "Supercoppa Italiana", short: "Supercoppa Italiana" },
  { id: "championship", label: "Championship", short: "Championship" },
  { id: "segunda", label: "Segunda Division", short: "Segunda Division" },
  { id: "ligue2", label: "Ligue 2", short: "Ligue 2" },
  { id: "bundesliga2", label: "2. Bundesliga", short: "2. Bundesliga" },
  { id: "serieb", label: "Serie B", short: "Serie B" },
  { id: "npfl", label: "NPFL", short: "NPFL" },
  { id: "scotprem", label: "Scottish Premiership", short: "Scottish Premiership" },
  { id: "uefanationsleague", label: "UEFA Nations League", short: "UEFA Nations League" },
  { id: "afconqualifiers", label: "AFCON Qualification", short: "AFCON Qualification" },
  { id: "concacafnationsleague", label: "CONCACAF Nations League", short: "CONCACAF Nations League" },
  { id: "austrianbl", label: "Austria Bundesliga", short: "Austria Bundesliga" },
  { id: "superlig", label: "Turkey Süper Lig", short: "Süper Lig" },
  { id: "eredivisie", label: "Netherlands Eredivisie", short: "Eredivisie" },
  { id: "belgianpro", label: "Belgium Pro League", short: "Belgian Pro League" },
  { id: "primeiraliga", label: "Portugal Primeira Liga", short: "Primeira Liga" },
  { id: "superleaguegr", label: "Greece Super League", short: "Super League Greece" },
  { id: "ukraine", label: "Ukraine Premier League", short: "Ukraine Premier League" },
  { id: "swisssl", label: "Switzerland Super League", short: "Swiss Super League" },
  { id: "czechfl", label: "Czech First League", short: "Czech First League" },
  { id: "croatiahnl", label: "Croatia HNL", short: "Croatia HNL" },
  { id: "danishsl", label: "Denmark Superliga", short: "Danish Superliga" },
  { id: "eliteserien", label: "Norway Eliteserien", short: "Eliteserien" },
  { id: "serbiasl", label: "Serbia SuperLiga", short: "Serbia SuperLiga" },
];
const BADGE_DEFS = [
  { icon: "⚽", name: "Sunday League Scout", desc: "First prediction made", color: "#e2e8f0", condition: (s) => s.total >= 1 },
  { icon: "🤖", name: "AI Beater", desc: "Beat the AI once", color: "#60a5fa", condition: (s) => s.beatAI >= 1 },
  { icon: "🎯", name: "Sharp Eye", desc: "Beat the AI 3 times", color: "#a78bfa", condition: (s) => s.beatAI >= 3 },
  { icon: "🔥", name: "On Fire", desc: "Beat the AI 5 times", color: "#f97316", condition: (s) => s.beatAI >= 5 },
  { icon: "🧠", name: "Analyst", desc: "Beat the AI 10 times", color: "#4ade80", condition: (s) => s.beatAI >= 10 },
  { icon: "👑", name: "AI Destroyer", desc: "Beat the AI 20 times", color: "#fbbf24", condition: (s) => s.beatAI >= 20 },
];
// Deep433 board badges: awarded from the nightly position snapshots (see player_badges view).
// Display only. Months are calendar months, awarded once the month has finished (Hot Streak is live).
const BOARD_BADGES = [
  { code: "champion", icon: "🥇", name: "Deep433 Champion", desc: "Finished a month in 1st place", color: "#fbbf24" },
  { code: "top5", icon: "🏆", name: "Deep433 Top 5", desc: "Finished a month in the top 5", color: "#2EE66B" },
  { code: "top10", icon: "🔟", name: "Deep433 Top 10", desc: "Finished a month in the top 10", color: "#60a5fa" },
  { code: "iron_grip", icon: "🧱", name: "Deep433 Iron Grip", desc: "In the top 5 every night of a month (20+ nights)", color: "#a78bfa" },
  { code: "hot_streak", icon: "🔥", name: "Deep433 Hot Streak", desc: "In the top 5 for 7 nights in a row", color: "#f97316" },
  { code: "climber", icon: "🚀", name: "Deep433 Climber", desc: "Climbed 5 or more places in a month", color: "#f472b6" },
];
// Cash prize per monthly finish badge, in pounds. Set an amount to show it on the badge card; 0 hides it.
// Display only: prizes are handed out by hand, nothing here moves money.
const BOARD_BADGE_CASH = { champion: 10, top5: 3, top10: 0 };
const badgeMonthLabel = (period) => period ? new Date(`${String(period).slice(0, 10)}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "Live";
function getRank(stats) {
  const earned = BADGE_DEFS.filter(b => b.condition(stats));
  return earned.length > 0 ? earned[earned.length - 1] : null;
}
function computeStats(history) {
  const verified = history.filter(h => h.actual_score);
  const userCorrect = verified.filter(h => h.user_prediction === h.actual_score).length;
  const aiCorrect = verified.filter(h => h.ai_prediction === h.actual_score).length;
  const beatAI = verified.filter(h => h.result === "user").length;
  return { total: history.length, verified: verified.length, userCorrect, aiCorrect, beatAI };
}
const TEAM_CODES = {
  "Mexico": "mx", "South Africa": "za", "Korea Republic": "kr", "Czechia": "cz",
  "Canada": "ca", "Bosnia and Herzegovina": "ba", "Bosnia-Herzegovina": "ba",
  "United States": "us", "USA": "us", "Paraguay": "py", "Qatar": "qa",
  "Switzerland": "ch", "Brazil": "br", "Morocco": "ma", "Haiti": "ht",
  "Scotland": "gb-sct", "Australia": "au", "Türkiye": "tr", "Germany": "de",
  "Curaçao": "cw", "Netherlands": "nl", "Japan": "jp", "Côte d'Ivoire": "ci",
  "Ecuador": "ec", "Sweden": "se", "Tunisia": "tn", "Spain": "es",
  "Cabo Verde": "cv", "Belgium": "be", "Egypt": "eg", "Saudi Arabia": "sa",
  "Uruguay": "uy", "IR Iran": "ir", "New Zealand": "nz", "France": "fr",
  "Senegal": "sn", "Iraq": "iq", "Norway": "no", "Argentina": "ar",
  "Algeria": "dz", "Austria": "at", "Jordan": "jo", "Portugal": "pt",
  "Congo DR": "cd", "England": "gb-eng", "Croatia": "hr", "Ghana": "gh",
  "Panama": "pa", "Uzbekistan": "uz", "Colombia": "co",
  "Cape Verde Islands": "cv",
};
const TEAM_LOGOS = {};
function TeamFlag({ team, logo, size = 20 }) {
  const src = logo || TEAM_LOGOS[team];
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      crossOrigin="anonymous"
      style={{ width: size, height: size, objectFit: "contain", display: "block", flexShrink: 0 }}
    />
  );
}
const TEAM_FLAGS = {
  "Mexico": "🇲🇽", "South Africa": "🇿🇦", "Korea Republic": "🇰🇷", "Czechia": "🇨🇿",
  "Canada": "🇨🇦", "Bosnia and Herzegovina": "🇧🇦", "USA": "🇺🇸", "Paraguay": "🇵🇾",
  "Qatar": "🇶🇦", "Switzerland": "🇨🇭", "Brazil": "🇧🇷", "Morocco": "🇲🇦",
  "Haiti": "🇭🇹", "Scotland": "🏴 SCO", "Australia": "🇦🇺", "Türkiye": "🇹🇷",
  "Germany": "🇩🇪", "Curaçao": "🇨🇼", "Netherlands": "🇳🇱", "Japan": "🇯🇵",
  "Côte d'Ivoire": "🇨🇮", "Ecuador": "🇪🇨", "Sweden": "🇸🇪", "Tunisia": "🇹🇳",
  "Spain": "🇪🇸", "Cabo Verde": "🇨🇻", "Belgium": "🇧🇪", "Egypt": "🇪🇬",
  "Saudi Arabia": "🇸🇦", "Uruguay": "🇺🇾", "IR Iran": "🇮🇷", "New Zealand": "🇳🇿",
  "France": "🇫🇷", "Senegal": "🇸🇳", "Iraq": "🇮🇶", "Norway": "🇳🇴",
  "Argentina": "🇦🇷", "Algeria": "🇩🇿", "Austria": "🇦🇹", "Jordan": "🇯🇴",
  "Portugal": "🇵🇹", "Congo DR": "🇨🇩", "England": "🏴 ENG", "Croatia": "🇭🇷",
  "Ghana": "🇬🇭", "Panama": "🇵🇦", "Uzbekistan": "🇺🇿", "Colombia": "🇨🇴",
  "Cape Verde Islands": "🇨🇻",
};
function capStatShare(val, counterVal) {
  if (!val) return val;
  const num = parseFloat(val);
  if (isNaN(num)) return val;
  const capped = Math.min(Math.max(num, 20), 70);
  if (counterVal !== undefined) {
    const counter = parseFloat(counterVal);
    if (!isNaN(counter)) {
      const cappedCounter = Math.min(Math.max(counter, 20), 70);
      const total = capped + cappedCounter;
      if (total !== 100) {
        return Math.round((capped / total) * 100) + "%";
      }
    }
  }
  return capped + "%";
}
function StatBarShare({ leftVal, rightVal }) {
  const left = parseFloat(leftVal) || 50;
  const right = parseFloat(rightVal) || 50;
  const total = left + right;
  const leftPct = Math.round((left / total) * 100);
  const rightPct = 100 - leftPct;
  return (
    <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", width: "100%" }}>
      <div style={{ width: `${leftPct}%`, background: "#4ade80", flexShrink: 0 }} />
      <div style={{ width: `${rightPct}%`, background: "#f59e0b", opacity: 0.6, flexShrink: 0 }} />
    </div>
  );
}
function H2HSummaryShare({ h2h, homeTeam, awayTeam }) {
  if (!h2h?.length) return null;
  const parse = (r) => {
    const parts = r.match(/^(.+?)\s+(\d+)-(\d+)\s+(.+)$/);
    if (!parts) return null;
    return { homeTeam: parts[1].trim(), hg: parseInt(parts[2]), ag: parseInt(parts[3]), awayTeam: parts[4].trim() };
  };
  const hn = normalize(homeTeam);
  const an = normalize(awayTeam);
  const normalize = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  let hw = 0, aw = 0, d = 0;
  const dots = h2h.map(r => {
    const p = parse(r);
    if (!p) { d++; return "D"; }
    const { hg, ag } = p;
    const matchHomeIsOurHome = normalize(p.homeTeam) === hn;
    const matchHomeIsOurAway = normalize(p.homeTeam) === an;
    if (hg === ag) { d++; return "D"; }
    const matchHomeWon = hg > ag;
    const ourHomeWon = (matchHomeIsOurHome && matchHomeWon) || (matchHomeIsOurAway && !matchHomeWon);
    if (ourHomeWon) { hw++; return "W"; }
    aw++; return "L";
  });
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-around", marginBottom: 10 }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#4ade80" }}>{hw}</div>
          <div style={{ fontSize: 13, color: "#4ade80", marginTop: 8, fontWeight: 600 }}>{homeTeam.split(" ")[0]}</div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#a78bfa" }}>{d}</div>
          <div style={{ fontSize: 12, color: "#a78bfa", marginTop: 2 }}>Draws</div>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#f59e0b" }}>{aw}</div>
          <div style={{ fontSize: 13, color: "#f59e0b", marginTop: 8, fontWeight: 600 }}>{awayTeam.split(" ")[0]}</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 5, justifyContent: "center", marginBottom: 8 }}>
        {dots.map((dot, i) => (
          <div key={i} style={{ width: 26, height: 26, borderRadius: "50%", background: dot === "W" ? "#4ade80" : dot === "L" ? "#f59e0b" : "#a78bfa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, color: "#0a0a0f" }}>{dot}</div>
        ))}
      </div>
      {h2h.map((r, i) => {
        const p = parse(r);
        if (!p) return <div key={i} style={{ fontSize: 13, color: "#444", textAlign: "center" }}>{r}</div>;
        const { hg, ag } = p;
        const homeColor = hg > ag ? "#4ade80" : hg < ag ? "#f87171" : "#e2e8f0";
        const awayColor = ag > hg ? "#4ade80" : ag < hg ? "#f87171" : "#e2e8f0";
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "3px 0", borderBottom: "1px solid #1a1a2a" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: homeColor, flex: 1 }}>{p.homeTeam}</span>
            <span style={{ fontSize: 15, fontWeight: 900, color: "#f0f0f0", margin: "0 8px" }}>{hg}-{ag}</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: awayColor, flex: 1, textAlign: "right" }}>{p.awayTeam}</span>
          </div>
        );
      })}
    </div>
  );
}
function SocialShareCard({ homeTeam, awayTeam, homeLogo, awayLogo, userPrediction, aiPrediction, leagueLabel, deepInsights, onClose }) {
  const cardRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [variant, setVariant] = useState("square");
  const isLandscape = variant === "landscape";
  const downloadImage = async () => {
    if (!cardRef.current) return;
    setDownloading(true);
    try {
      if (!window.html2canvas) {
        const s = document.createElement("script");
        s.src = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
        document.head.appendChild(s);
        await new Promise((res, rej) => { s.onload = res; s.onerror = rej; });
      }
      const canvas = await window.html2canvas(cardRef.current, {
        backgroundColor: "#0a0a0f", scale: 2, useCORS: true, logging: false,
      });
      const link = document.createElement("a");
      link.download = `deep433-${homeTeam}-vs-${awayTeam}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch { alert("Download failed — try screenshotting manually"); }
    setDownloading(false);
  };
  const stats = [
    { label: "Attack",  home: deepInsights?.comparison?.attackHome,  away: deepInsights?.comparison?.attackAway },
    { label: "Defence", home: deepInsights?.comparison?.defenceHome, away: deepInsights?.comparison?.defenceAway },
    { label: "Form",    home: deepInsights?.comparison?.formHome,    away: deepInsights?.comparison?.formAway },
  ].filter(s => s.home && s.away);
  const TeamLogo = ({ src, size = 48 }) => src
    ? <img src={src} alt="" crossOrigin="anonymous" style={{ width: size, height: size, objectFit: "contain", display: "block" }} />
    : null;
  const CardHeader = () => (
    <>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />
      <div style={{ position: "absolute", top: 12, right: 14, zIndex: 2, display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 14, fontWeight: 900, color: "#4ade80", letterSpacing: 1 }}>DEEP433</span>
        
      </div>
      <div style={{ position: "absolute", bottom: 10, left: 10, pointerEvents: "none", zIndex: 0 }}>
        <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 34, height: 34, opacity: 0.35, objectFit: "contain", borderRadius: "50%", userSelect: "none" }} />
      </div>
      <div style={{ textAlign: "center", paddingTop: 18, paddingBottom: 4 }}>
        <span style={{ fontSize: 12, color: "#e2e8f0", letterSpacing: 2, textTransform: "uppercase", fontWeight: 600 }}>{leagueLabel}</span>
      </div>
    </>
  );
  const StatsSection = () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>📊 Deep Insights</div>
      {stats.map(s => {
        const hv = parseFloat(s.home) || 0;
        const av = parseFloat(s.away) || 0;
        const total = hv + av || 1;
        const hp = Math.round((hv / total) * 100);
        const ap = 100 - hp;
        return (
          <div key={s.label}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <span style={{ fontSize: 20, fontWeight: 900, color: "#4ade80" }}>{hp}%</span>
              <span style={{ fontSize: 12, color: "#e2e8f0", textTransform: "uppercase", letterSpacing: 1, fontWeight: 600 }}>{s.label}</span>
              <span style={{ fontSize: 20, fontWeight: 900, color: "#f59e0b" }}>{ap}%</span>
            </div>
            <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden" }}>
              <div style={{ width: hp + "%", background: "#4ade80" }} />
              <div style={{ width: ap + "%", background: "#f59e0b", opacity: 0.6 }} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 9, fontSize: 13, color: "#e2e8f0" }}>
              <span style={{ color: "#4ade80", fontWeight: 600 }}>{homeTeam.split(" ")[0]}</span><span style={{ color: "#f59e0b", fontWeight: 600 }}>{awayTeam.split(" ")[0]}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.92)", zIndex: 60, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
        {["square", "landscape"].map(v => (
          <button key={v} onClick={() => setVariant(v)} style={{ background: variant === v ? "#4ade80" : "none", border: "1px solid " + (variant === v ? "#4ade80" : "#333"), borderRadius: 6, color: variant === v ? "#0a0f0a" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, padding: "6px 14px" }}>
            {v === "square" ? "1:1" : "16:9"}
          </button>
        ))}
        <button onClick={downloadImage} disabled={downloading} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 800, padding: "6px 16px", opacity: downloading ? 0.6 : 1 }}>
          {downloading ? "Generating..." : "⬇ Download PNG"}
        </button>
        <button onClick={onClose} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, padding: "6px 12px" }}>✕ Close</button>
      </div>
      <div
        ref={cardRef}
        style={{
          width: isLandscape ? Math.min(760, window.innerWidth - 32) : Math.min(480, window.innerWidth - 32),
          aspectRatio: isLandscape ? "16/9" : "1/1",
          background: "linear-gradient(145deg, #0a0a0f 0%, #0d0d1a 60%, #0a0f0a 100%)",
          borderRadius: 14, overflow: "hidden", position: "relative",
          display: "flex", flexDirection: isLandscape ? "row" : "column",
          border: "1px solid #1e1e30",
        }}
      >
        <CardHeader />
        {isLandscape ? (
          <>
            <div style={{ width: "45%", padding: "36px 20px 20px", display: "flex", flexDirection: "column", justifyContent: "space-between", borderRight: "1px solid #1a1a2a" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8 }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><TeamLogo src={homeLogo} size={44} /></div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#4ade80", marginBottom: 4 }}>{homeTeam}</div>
                  <div style={{ fontSize: 52, fontWeight: 900, color: "#4ade80", lineHeight: 1, letterSpacing: -1 }}>{userPrediction.split("-")[0]}</div>
                </div>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 13, color: "#4ade80", fontWeight: 700, letterSpacing: 1, marginBottom: 4 }}>YOUR CALL</div>
                  <div style={{ fontSize: 18, color: "#333", marginBottom: 6 }}>—</div>
                  <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 700, background: "rgba(129,140,248,0.08)", border: "1px solid rgba(129,140,248,0.2)", borderRadius: 5, padding: "3px 8px", whiteSpace: "nowrap" }}>AI {aiPrediction}</div>
                </div>
                <div style={{ textAlign: "center" }}>
                  <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><TeamLogo src={awayLogo} size={44} /></div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#f59e0b", marginBottom: 4 }}>{awayTeam}</div>
                  <div style={{ fontSize: 52, fontWeight: 900, color: "#f59e0b", lineHeight: 1, letterSpacing: -1 }}>{userPrediction.split("-")[1]}</div>
                </div>
              </div>
            </div>
            <div style={{ flex: 1, padding: "36px 20px 20px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
              <StatsSection />
            </div>
          </>
        ) : (
          <div style={{ flex: 1, padding: "20px", display: "flex", flexDirection: "column", gap: 14, paddingTop: 36 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8 }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><TeamLogo src={homeLogo} size={44} /></div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#4ade80", marginBottom: 4 }}>{homeTeam}</div>
                <div style={{ fontSize: 54, fontWeight: 900, color: "#4ade80", lineHeight: 1, letterSpacing: -1 }}>{userPrediction.split("-")[0]}</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 13, color: "#4ade80", fontWeight: 700, letterSpacing: 1, marginBottom: 4 }}>YOUR CALL</div>
                <div style={{ fontSize: 18, color: "#333", marginBottom: 6 }}>—</div>
                <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 700, background: "rgba(129,140,248,0.08)", border: "1px solid rgba(129,140,248,0.2)", borderRadius: 5, padding: "3px 8px", whiteSpace: "nowrap" }}>AI {aiPrediction}</div>
              </div>
              <div style={{ textAlign: "center" }}>
                <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><TeamLogo src={awayLogo} size={44} /></div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#f59e0b", marginBottom: 4 }}>{awayTeam}</div>
                <div style={{ fontSize: 54, fontWeight: 900, color: "#f59e0b", lineHeight: 1, letterSpacing: -1 }}>{userPrediction.split("-")[1]}</div>
              </div>
            </div>
            <div style={{ height: 1, background: "#1a1a2a" }} />
            <StatsSection />
          </div>
        )}
      </div>
      <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 10 }}>Tap Download PNG to save and share</div>
    </div>
  );
}
function PitchView({ homeTeam, awayTeam, homeFormation, awayFormation, homeLineupNames, awayLineupNames, lineupSource }) {
  const homeFlag = TEAM_FLAGS[homeTeam] || "🏳️";
  const awayFlag = TEAM_FLAGS[awayTeam] || "🏳️";
  const parseFormation = (f) => {
    if (!f) return [4, 3, 3];
    return f.split("-").map(Number);
  };
  const hForm = parseFormation(homeFormation);
  const aForm = parseFormation(awayFormation);
  const surname = (fullName) => {
    if (!fullName) return "";
    const parts = fullName.trim().split(" ");
    return parts[parts.length - 1];
  };
  const splitIntoRows = (names, formation) => {
    if (!names || !names.length) return [];
    const rows = [1, ...formation];
    const result = [];
    let idx = 0;
    rows.forEach((count, rowIdx) => {
      const rowNames = names.slice(idx, idx + count);
      const label = rowIdx === 0 ? "GK" : rowIdx === rows.length - 1 ? "ATT" : rowIdx === 1 ? "DEF" : "MID";
      result.push({ label, names: rowNames });
      idx += count;
    });
    return result;
  };
  const homeRows = splitIntoRows(homeLineupNames, hForm);
  const awayRows = splitIntoRows(awayLineupNames, aForm);
  const PlayerRow = ({ row, border, flag, isAway, rowIndex }) => (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", gap: 3, marginBottom: 8,
      opacity: 0,
      animation: `pitchRowReveal 0.4s ease-out ${rowIndex * 0.3}s forwards`,
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: isAway ? "#ffffff" : border, letterSpacing: 1, textTransform: "uppercase", opacity: 0.8 }}>{row.label}</div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 5 }}>
        {row.names.map((name, i) => (
          <div key={i} style={{ background: "rgba(0,0,0,0.82)", border: "1px solid " + border + "66", borderRadius: 4, padding: "4px 10px", fontSize: 17, fontWeight: 700, color: isAway ? "#a855f7" : "#ffffff", whiteSpace: "nowrap" }}>
            {name ? surname(name) : flag}
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div style={{ width: "100%", borderRadius: 10, overflow: "hidden" }}>
      <style>{`
        @keyframes pitchRowReveal {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
      {lineupSource && (
        <div style={{ textAlign: "center", padding: "6px", background: "#0d0d18" }}>
          <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 10, background: lineupSource === "confirmed" ? "#22c55e22" : "#f59e0b22", color: lineupSource === "confirmed" ? "#4ade80" : "#f59e0b", border: "1px solid " + (lineupSource === "confirmed" ? "#22c55e44" : "#f59e0b44") }}>
            {lineupSource === "confirmed" ? "✓ CONFIRMED LINEUP" : "LIKELY LINEUP"}
          </span>
        </div>
      )}
      <div style={{ background: "repeating-linear-gradient(180deg,#1a7a1a 0px,#1a7a1a 28px,#1f8c1f 28px,#1f8c1f 56px)", padding: "12px 14px 8px" }}>
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: "#4ade80", background: "rgba(0,0,0,0.65)", padding: "4px 12px", borderRadius: 6 }}>{homeFlag} {homeTeam} · {homeFormation || "4-3-3"}</span>
        </div>
        {homeRows.map((row, i) => <PlayerRow key={i} row={row} border="#4ade80" flag={homeFlag} isAway={false} rowIndex={i} />)}
      </div>
      <div style={{ background: "#0d0d18", display: "flex", alignItems: "center", gap: 8, padding: "5px 14px" }}>
        <div style={{ flex: 1, height: 1, background: "#1e1e30" }} />
        <div style={{ width: 36, height: 36, borderRadius: "50%", background: "linear-gradient(135deg, #1a1a2e, #16213e)", border: "2px solid #2a2a4a", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
          <img className="brand-logo" src="/deep433.jpg" alt="Deep433" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
        <div style={{ flex: 1, height: 1, background: "#1e1e30" }} />
      </div>
      <div style={{ background: "repeating-linear-gradient(180deg,#1f8c1f 0px,#1f8c1f 28px,#1a7a1a 28px,#1a7a1a 56px)", padding: "8px 14px 12px" }}>
        {[...awayRows].reverse().map((row, i) => <PlayerRow key={i} row={row} border="#a855f7" flag={awayFlag} isAway={true} rowIndex={i} />)}
        <div style={{ textAlign: "center", marginTop: 12 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: "#ffffff", background: "rgba(0,0,0,0.65)", padding: "4px 12px", borderRadius: 6 }}>{awayFlag} {awayTeam} · {awayFormation || "4-3-3"}</span>
        </div>
      </div>
    </div>
  );
}
function getTimeLabel(statusRaw, elapsed) {
  switch(statusRaw) {
    case "1H":  return elapsed ? `${elapsed}'` : "1H";
    case "HT":  return "HT";
    case "2H":  return elapsed > 90 ? `90+${elapsed - 90}'` : elapsed ? `${elapsed}'` : "2H";
    case "ET":  return elapsed ? `${elapsed}'` : "ET";
    case "BT":  return "BT";
    case "P":   return "Pens";
    case "INT": return "INT";
    case "FT":  return "FT";
    case "AET": return "AET";
    case "PEN": return "PEN";
    default:    return statusRaw || "";
  }
}
function PasswordPanel({ recovery, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  const save = async () => {
    if (pw.length < 6) { setErr("Use at least 6 characters."); return; }
    if (pw !== pw2) { setErr("The two passwords do not match."); return; }
    setBusy(true); setErr("");
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setOk(true);
  };
  const inp = { width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 10, color: "#f0f0f0", fontSize: 17, padding: "12px 16px", outline: "none", marginBottom: 12, fontFamily: "inherit" };
  return (
    <div style={{ position: recovery ? "static" : "fixed", inset: 0, zIndex: 9999, minHeight: "100vh", background: recovery ? "#0a0a0f" : "rgba(0,0,0,0.78)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Inter','Helvetica Neue',sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 400, background: "#13131f", border: "1px solid #1e1e30", borderRadius: 16, padding: 24 }}>
        <div style={{ fontSize: 22, fontWeight: 900, color: "#fff", marginBottom: 6 }}>{recovery ? "Set a new password" : "Change password"}</div>
        <div style={{ fontSize: 14, color: "#94a3b8", marginBottom: 16, lineHeight: 1.5 }}>{ok ? "Your password has been saved." : "Choose a password you will remember."}</div>
        {!ok && (<>
          <input type="password" placeholder="New password" value={pw} onChange={e => setPw(e.target.value)} style={inp} />
          <input type="password" placeholder="Repeat new password" value={pw2} onChange={e => setPw2(e.target.value)} onKeyDown={e => e.key === "Enter" && save()} style={inp} />
          {err && <div style={{ color: "#f87171", fontSize: 15, marginBottom: 12 }}>{err}</div>}
          <button onClick={save} disabled={busy} style={{ width: "100%", background: "linear-gradient(135deg, #4ade80, #22c55e)", border: "none", borderRadius: 10, color: "#0a0f0a", fontSize: 18, fontWeight: 800, padding: 13, cursor: "pointer", fontFamily: "inherit" }}>{busy ? "..." : "Save password"}</button>
        </>)}
        {ok && <button onClick={onDone} style={{ width: "100%", background: "linear-gradient(135deg, #4ade80, #22c55e)", border: "none", borderRadius: 10, color: "#0a0f0a", fontSize: 18, fontWeight: 800, padding: 13, cursor: "pointer", fontFamily: "inherit" }}>Continue</button>}
        {!ok && !recovery && <button onClick={onDone} style={{ width: "100%", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontFamily: "inherit", fontSize: 15, marginTop: 12 }}>Cancel</button>}
      </div>
    </div>
  );
}
function AuthScreen({ onGuestMode }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showEmail, setShowEmail] = useState(false);
  const handleEmail = async () => {
    if (!email || !password) { setError("Enter email and password."); return; }
    setLoading(true); setError(""); setMessage("");
    try {
      if (mode === "signup") {
        if (password.length < 6) { setError("Use a password of at least 6 characters."); setLoading(false); return; }
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: "https://deep433.com" } });
        if (error) throw error;
        if (!data.session) setMessage("Check your email and tap the link to confirm your account. Look in spam too.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (e) { setError(e.message); }
    setLoading(false);
  };
  const handleForgot = async () => {
    if (!email) { setError("Type your email above first, then tap Forgot password."); return; }
    setLoading(true); setError(""); setMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: "https://deep433.com" });
    setLoading(false);
    if (error) { setError(error.message); return; }
    setMessage("Check your email for a link to set a new password. Look in spam too.");
  };
  const handleGoogle = async () => {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "https://deep433.com" } });
    if (error) { setError(error.message); setLoading(false); }
  };
  return (
    <div style={{ minHeight: "100vh", background: "#0a0a0f", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Inter','Helvetica Neue',sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;900&display=swap'); * { box-sizing: border-box; margin: 0; padding: 0; }`}</style>
      <div style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <img src="/deep433.jpg" alt="Deep433" style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover", marginBottom: 8 }} />
          <div style={{ fontSize: 28, fontWeight: 900, color: "#4ade80", textShadow: "0 0 30px rgba(74,222,128,0.4)" }}>DEEP433</div>
          <div style={{ fontSize: 16, color: "#e2e8f0", marginTop: 4 }}>DATA-DRIVEN FOOTBALL INSIGHTS</div>
        </div>
        <div style={{ background: "#13131f", border: "1px solid #1e1e30", borderRadius: 16, padding: 24 }}>
          <button onClick={handleGoogle} disabled={loading} style={{ width: "100%", background: "#fff", border: "none", borderRadius: 10, color: "#111", cursor: "pointer", fontSize: 18, fontWeight: 700, padding: "16px 20px", marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontFamily: "inherit" }}>
            <svg width="20" height="20" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 6.29C4.672 4.163 6.656 3.58 9 3.58z"/></svg>
            Continue with Google
          </button>
          <div style={{ textAlign: "center", fontSize: 13, color: "#94a3b8", lineHeight: 1.5 }}>Free to join. Uses your Google name and email only, and we never post for you.</div>
          {error && !showEmail && <div style={{ color: "#f87171", fontSize: 15, marginTop: 12, textAlign: "center" }}>{error}</div>}
          {!showEmail && (
            <div style={{ textAlign: "center", marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              <button onClick={() => { setMode("signup"); setShowEmail(true); }} style={{ background: "none", border: "none", color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, textDecoration: "underline" }}>Or sign up with email</button>
              <button onClick={() => { setMode("login"); setShowEmail(true); }} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", fontFamily: "inherit", fontSize: 14, textDecoration: "underline" }}>Already a member? Sign in with email</button>
            </div>
          )}
          {showEmail && (<>
          <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0 16px" }}>
            <div style={{ flex: 1, height: 1, background: "#1e1e30" }} />
            <span style={{ color: "#e2e8f0", fontSize: 15 }}>or</span>
            <div style={{ flex: 1, height: 1, background: "#1e1e30" }} />
          </div>
          <input type="email" placeholder="Email address" value={email} onChange={e => setEmail(e.target.value)} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 10, color: "#f0f0f0", fontSize: 17, padding: "12px 16px", outline: "none", marginBottom: 10, fontFamily: "inherit" }}/>
          <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === "Enter" && handleEmail()} style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 10, color: "#f0f0f0", fontSize: 17, padding: "12px 16px", outline: "none", marginBottom: 16, fontFamily: "inherit" }}/>
          {error && <div style={{ color: "#f87171", fontSize: 16, marginBottom: 12 }}>{error}</div>}
          {message && <div style={{ color: "#4ade80", fontSize: 16, marginBottom: 12 }}>{message}</div>}
          <button onClick={handleEmail} disabled={loading} style={{ width: "100%", background: "linear-gradient(135deg, #4ade80, #22c55e)", border: "none", borderRadius: 10, color: "#0a0f0a", fontSize: 18, fontWeight: 800, padding: "13px", cursor: "pointer", fontFamily: "inherit", marginBottom: 14 }}>
            {loading ? "..." : mode === "login" ? "Sign In" : "Create Account"}
          </button>
          {mode === "login" && <div style={{ textAlign: "center", marginBottom: 12 }}><button onClick={handleForgot} disabled={loading} style={{ background: "none", border: "none", color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 15, textDecoration: "underline" }}>Forgot password?</button></div>}
          <div style={{ textAlign: "center", fontSize: 16, color: "#e2e8f0" }}>
            {mode === "login" ? (<>New here? <button onClick={() => { setMode("signup"); setError(""); setMessage(""); }} style={{ background: "none", border: "none", color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 700 }}>Create account</button></>) : (<>Already have an account? <button onClick={() => { setMode("login"); setError(""); setMessage(""); }} style={{ background: "none", border: "none", color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 700 }}>Sign in</button></>)}
          </div>
          </>)}
        </div>
        <button onClick={onGuestMode} style={{ width: "100%", background: "none", border: "1px solid #2a2a3a", borderRadius: 10, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, fontWeight: 700, padding: "13px", marginTop: 14 }}>
          ⚡ Try Predict without an account
        </button>
        <div style={{ textAlign: "center", marginTop: 16, fontSize: 13, color: "#94a3b8" }}>By continuing you agree to our <a href="/terms" style={{ color: "#94a3b8" }}>Terms</a> and <a href="/privacy" style={{ color: "#94a3b8" }}>Privacy Policy</a>.</div>
      </div>
    </div>
  );
}
export default function FootballPredictor() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showLanding, setShowLanding] = useState(() => !(typeof window !== "undefined" && /^\/join\/?$/.test(window.location.pathname)));
  const [showTeamCompare, setShowTeamCompare] = useState(false);
  const [guestMode, setGuestMode] = useState(false);
  const [tab, setTab] = useState("predict");
  const [homeTeam, setHomeTeam] = useState("");
  const [awayTeam, setAwayTeam] = useState("");
  const [userHome, setUserHome] = useState("");
  const [userAway, setUserAway] = useState("");
  const [userOutcome, setUserOutcome] = useState("");
  const [userOverUnder, setUserOverUnder] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [userPrediction, setUserPrediction] = useState("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [loggingIdx, setLoggingIdx] = useState(null);
  const [logScore, setLogScore] = useState("");
  const [copied, setCopied] = useState(false);
  const [selectedLeague, setSelectedLeague] = useState("pl");
  const [step, setStep] = useState(1);
  const [fixtureSearch, setFixtureSearch] = useState("");
  const [showMoreComps, setShowMoreComps] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [showPwPanel, setShowPwPanel] = useState(false);
  useEffect(() => {
    if (!userMenuOpen) return;
    const close = (e) => { if (!e.target.closest || !e.target.closest("[data-user-menu]")) setUserMenuOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [userMenuOpen]);
  const [historySearch, setHistorySearch] = useState("");
  const [liveData, setLiveData] = useState([]);
  const [scoresDate, setScoresDate] = useState(getLocalDateString());
  const [scoresLeagueFilter, setScoresLeagueFilter] = useState("all");
  const [liveEvents, setLiveEvents] = useState({});
  const [expandedLive, setExpandedLive] = useState(null);
  const [showShareCard, setShowShareCard] = useState(false);
  const [selectedHomeLogo, setSelectedHomeLogo] = useState(null);
  const [selectedAwayLogo, setSelectedAwayLogo] = useState(null);
  const [userRole, setUserRole] = useState("user");
  // Premium matches come from the premium_matches table; the PREMIUM_MATCHES constant is only a fallback.
  const [premiumDb, setPremiumDb] = useState(null);
  const [, setPremiumTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPremiumTick(n => n + 1), 60000); // re-check every minute so the 06:00 reveal happens without a refresh
    return () => clearInterval(t);
  }, []);
  const [username, setUsername] = useState("");
  const [usernameDraft, setUsernameDraft] = useState("");
  const [leaderboard, setLeaderboard] = useState([]);
  const [boardBadges, setBoardBadges] = useState([]);
  const [badgeNames, setBadgeNames] = useState({});
  const [liveTop, setLiveTop] = useState({ date: null, rows: [] });
  const [leaderboardFixtures, setLeaderboardFixtures] = useState([]);
  // "weekly" = the usual weekly leaderboard, "euro" = Champions League + Europa League board.
  const [contest, setContest] = useState("weekly");
  const fxTable = contest === "euro" ? "euro_fixtures" : contest === "monday" ? "monday_fixtures" : contest === "daily" ? "daily_fixtures" : "leaderboard_fixtures";
  const [euroBadgeKeys, setEuroBadgeKeys] = useState(() => new Set());
  const [mondayBadgeKeys, setMondayBadgeKeys] = useState(() => new Set());
  const [dailyBadgeKeys, setDailyBadgeKeys] = useState(() => new Set());
  // Display only: set of curated match keys (lowercased home|away) used to
  // badge fixtures that count toward the leaderboard. Never used for scoring.
  const [curatedBadgeKeys, setCuratedBadgeKeys] = useState(() => new Set());
  // Display only: toggles the "Last two rounds" comparison on the Leaderboard tab.
  const [showPastRounds, setShowPastRounds] = useState(false);
  const [pastRoundsData, setPastRoundsData] = useState(null);
  const [allPendingPredictions, setAllPendingPredictions] = useState([]);
  const [allPendingLoading, setAllPendingLoading] = useState(false);
  const [newFixtureHome, setNewFixtureHome] = useState("");
  const [adminFixtureLeague, setAdminFixtureLeague] = useState("pl");
  const [adminFixtureOptions, setAdminFixtureOptions] = useState([]);
  const [adminFixturesLoading, setAdminFixturesLoading] = useState(false);
  const [newFixtureAway, setNewFixtureAway] = useState("");
  // Kickoff time and league label captured from the real fixture at the
  // moment it's picked, so the curated list (and the downloadable curated
  // matches cards) can show when and where each match is played.
  const [newFixtureKickoff, setNewFixtureKickoff] = useState("");
  const [newFixtureLeagueLabel, setNewFixtureLeagueLabel] = useState("");
  const [adminUpcomingOnly, setAdminUpcomingOnly] = useState(true);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [fixturesRaw, setFixtures] = useState([]);
  // Curated matches can be loaded for the whole round up front. Players only see a match from 00:00 UK on
  // its matchday (revealAt); admins see everything from day one. The tick above re-runs this every minute.
  const fixtures = fixturesRaw.filter(f => !f.revealAt || Date.now() >= f.revealAt);
  const hiddenUntilMatchday = fixturesRaw.length - fixtures.length;
  const [fixturesLoading, setFixturesLoading] = useState(false);
  // Removed: bracketRounds/bracketLoading state, only ever used by the
  // now-removed standalone Bracket tab. Season Awards has its own separate
  // bracket fetch (below) using a local variable, unaffected by this.
  const [awardsLeague, setAwardsLeague] = useState("wc2026");
  const [remainingTeams, setRemainingTeams] = useState([]);
  const [awardsLoading, setAwardsLoading] = useState(false);
  const [tournamentPred, setTournamentPred] = useState(null);
  const [awardsStep, setAwardsStep] = useState(1);
  const [awardsForm, setAwardsForm] = useState({ sf1: "", sf2: "", sf3: "", sf4: "", finalist1: "", finalist2: "", winner: "" });
  const [awardsSubmitting, setAwardsSubmitting] = useState(false);
  const [awardsError, setAwardsError] = useState("");
  const [awardsDownloading, setAwardsDownloading] = useState(false);
  const awardsCardRef = useRef(null);
  const [confirmedLineup, setConfirmedLineup] = useState(null);
  const [lineupFetching, setLineupFetching] = useState(false);
  const [viewingPitch, setViewingPitch] = useState(null);
  const [viewingAnalysis, setViewingAnalysis] = useState(null);
  const [savedPredictionId, setSavedPredictionId] = useState(null);
  const [deepInsights, setDeepInsights] = useState(null);
  const [selectedFixtureId, setSelectedFixtureId] = useState(null);
  const isWorldCup = selectedLeague === "wc2026";
  const leagueLabel = LEAGUES.find(l => l.id === selectedLeague)?.short || "World Cup 2026";
  const ESTIMATED_MATCH_MINUTES = 105;
  const normalize = (s) =>
    (s || "")
      .toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");
  const findFixture = (homeTeam, awayTeam) => {
    const h = normalize(homeTeam);
    const a = normalize(awayTeam);
    return fixtures.find(f =>
      (normalize(f.home) === h && normalize(f.away) === a) ||
      (normalize(f.home) === a && normalize(f.away) === h)
    );
  };
  const findLiveFixture = (homeTeam, awayTeam) => {
    const h = normalize(homeTeam);
    const a = normalize(awayTeam);
    return liveData.find(f =>
      (normalize(f.home) === h && normalize(f.away) === a) ||
      (normalize(f.home) === a && normalize(f.away) === h)
    );
  };
  // Actively checks for a specific pending prediction's result, rather than
  // depending on whatever liveData already happens to be loaded (which
  // only ever reflects whatever date the Scores tab currently has open —
  // the actual reason so many older predictions were stuck pending: they
  // were never checked against their own real match date at all).
  const [checkingResultId, setCheckingResultId] = useState(null);
  const checkResultManually = async (h) => {
    setCheckingResultId(h.id);
    try {
      const created = new Date(h.created_at);
      // Check the creation date and the following day, since a prediction
      // is usually made shortly before kickoff and some matches finish
      // past midnight local time.
      const datesToCheck = [
        getLocalDateString(created),
        getLocalDateString(new Date(created.getTime() + 86400000)),
      ];
      for (const dateStr of datesToCheck) {
        // One request per date for every league (it used to be 13 per date).
        for (const league of [{ id: "all" }]) {
          try {
            const res = await cachedFetch(`/api/live-scores?leagueId=all&date=${dateStr}`, 120000);
            if (!res.ok) continue;
            const data = await res.json();
            const match = (data.fixtures || []).find(f => {
              const fh = normalize(f.home), fa = normalize(f.away);
              const hh = normalize(h.home_team), ha = normalize(h.away_team);
              return (fh === hh && fa === ha) || (fh === ha && fa === hh);
            });
            if (match && match.status === "finished" && match.score?.home != null && match.score?.away != null) {
              await logResult(h.id, `${match.score.home}-${match.score.away}`);
              setCheckingResultId(null);
              return;
            }
          } catch {}
        }
      }
      alert("No finished result found for this match yet — it may still be pending, or you can enter the score manually.");
    } finally {
      setCheckingResultId(null);
    }
  };
  const [manualEntryId, setManualEntryId] = useState(null);
  const [manualScoreDraft, setManualScoreDraft] = useState("");
  const submitManualResult = async (id) => {
    // Guarded here too, not just by hiding the button — someone predicting
    // their own match could otherwise type in whatever score matches their
    // own guess and hand themselves points. Only admin can override a
    // result manually; everyone else gets the automated lookup only.
    if (userRole !== "admin") return;
    const cleaned = manualScoreDraft.trim().replace(/\s/g, "");
    if (!/^\d+-\d+$/.test(cleaned)) {
      alert("Enter the score as two numbers separated by a dash, e.g. 2-1");
      return;
    }
    await logResult(id, cleaned);
    setManualEntryId(null);
    setManualScoreDraft("");
  };
  const getMatchStatus = (homeTeam, awayTeam) => {
    const live = findLiveFixture(homeTeam, awayTeam);
    if (live) return live.status;
    const fixture = findFixture(homeTeam, awayTeam);
    if (!fixture || !fixture.kickoff) return "unknown";
    const now = new Date();
    const kickoff = new Date(fixture.kickoff);
    const finish = new Date(kickoff.getTime() + ESTIMATED_MATCH_MINUTES * 60000);
    if (now < kickoff) return "upcoming";
    if (now < finish) return "live";
    return "finished";
  };
  const isLocked = (homeTeam, awayTeam) => {
    const status = getMatchStatus(homeTeam, awayTeam);
    return status === "live" || status === "finished";
  };
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session); setAuthLoading(false);
      if (session) { loadHistory(session.user.id); loadUserRole(session.user.id); }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (_event === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(session);
      if (session) { loadHistory(session.user.id); loadUserRole(session.user.id); }
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (tab !== "awards" || !session) return;
    setAwardsLoading(true);
    setAwardsError("");
    setTournamentPred(null);
    setAwardsStep(1);
    setAwardsForm({ sf1: "", sf2: "", sf3: "", sf4: "", finalist1: "", finalist2: "", winner: "" });
    Promise.all([
      cachedFetch(`/api/bracket?leagueId=${awardsLeague}`, 1800000).then(r => r.json()),
      supabase.from("tournament_predictions").select("*").eq("user_id", session.user.id).eq("league_id", awardsLeague).maybeSingle(),
    ]).then(([bracketData, predResult]) => {
      const teams = new Set();
      (bracketData.rounds || []).forEach(r => {
        r.matches.forEach(m => {
          if (m.home) teams.add(m.home);
          if (m.away) teams.add(m.away);
        });
      });
      setRemainingTeams([...teams].sort());
      if (predResult.data) setTournamentPred(predResult.data);
    }).catch(() => setAwardsError("Failed to load teams")).finally(() => setAwardsLoading(false));
  }, [tab, awardsLeague, session]);
  const [leaderboardDebug, setLeaderboardDebug] = useState(null);
  const [showLeaderboardDebug, setShowLeaderboardDebug] = useState(false);
  // Daily reveal: players (and guests) see the leaderboard only from 12:00 UK time each day, to build
  // anticipation for the X reveal. Admins always see it. Checked on the client and re-checked every 30 seconds.
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNowTick(Date.now()), 30000); return () => clearInterval(t); }, []);
  const ukMinutesNow = (() => {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(nowTick));
    return parseInt(parts.find(p => p.type === "hour").value) % 24 * 60 + parseInt(parts.find(p => p.type === "minute").value);
  })();
  const LEADERBOARD_REVEAL_MIN = 12 * 60; // opens 12:00 UK
  const LEADERBOARD_LOCK_MIN = 20 * 60;   // locks again 20:00 UK
  const lbLocked = userRole !== "admin" && (ukMinutesNow < LEADERBOARD_REVEAL_MIN || ukMinutesNow >= LEADERBOARD_LOCK_MIN);
  const lbMinsLeft = ukMinutesNow < LEADERBOARD_REVEAL_MIN ? LEADERBOARD_REVEAL_MIN - ukMinutesNow : 24 * 60 - ukMinutesNow + LEADERBOARD_REVEAL_MIN;
  const lbAfterLock = ukMinutesNow >= LEADERBOARD_LOCK_MIN;
  const computeLeaderboard = async () => {
    setLeaderboardLoading(true);
    setLeaderboard([]);
    // Fixed round-start date — this used to also roll forward to the 1st
    // of the current month automatically, intended as a "fresh month"
    // reset, but that silently wiped out every prediction for an entire
    // ongoing round the moment the calendar flipped to October, with no
    // warning and nothing to undo it. A round's cutoff should only ever
    // move when someone deliberately changes this line for a genuinely
    // new round, never on its own just because the month changed.
    const LEADERBOARD_START_DATE = contest === "euro" ? EURO_START_DATE : contest === "monday" ? MONDAY_START_DATE : contest === "daily" ? DAILY_START_DATE : SEASON_START_DATE;
    const cutoff = LEADERBOARD_START_DATE.toISOString();
    // Supabase returns at most 1000 rows per request, so a busy round was silently cut off
    // (newest predictions dropped). Fetch in pages until everything is loaded.
    let preds = [], predsError = null;
    for (let from = 0; ; from += 1000) {
      const { data: page, error: pageErr } = await supabase
        .from("predictions")
        .select("id, user_id, home_team, away_team, user_prediction, user_outcome, user_over_under, actual_score, created_at")
        .gte("created_at", cutoff)
        .not("actual_score", "is", null)
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (pageErr) { predsError = pageErr; break; }
      preds = preds.concat(page || []);
      if (!page || page.length < 1000) break;
    }
    if (predsError) {
      setLeaderboardDebug({ step: "fetching predictions", error: predsError.message });
      setLeaderboardLoading(false);
      return;
    }
    if (!preds || preds.length === 0) {
      // Nothing has a final score yet. Count the saved-but-unscored predictions so this reads as
      // "waiting for results", not as "the board isn't fetching".
      const { count: waiting } = await supabase
        .from("predictions")
        .select("id", { count: "exact", head: true })
        .gte("created_at", cutoff)
        .is("actual_score", null);
      setLeaderboardDebug({
        step: "waiting for results",
        predsFetched: 0,
        predictionsWaitingForResults: waiting ?? "unknown",
        board: contest === "euro" ? "Euro Cups" : contest === "monday" ? "Monday Night" : contest === "daily" ? "Daily" : "Weekly",
        note: "No finished matches have been scored yet, so the board is empty. Predictions are saved and will score once results are confirmed (use the pending predictions list to confirm a result).",
      });
      setLeaderboardLoading(false); return;
    }

    // Only count predictions for matches deliberately curated for the
    // leaderboard, not every prediction anyone happens to submit through
    // the app. Matched by team name pair (case-insensitive), since
    // predictions store plain team name text, not a fixture ID.
    const { data: fixturesData, error: fixturesError } = await supabase.from(fxTable).select("home_team, away_team");
    if (fixturesError) {
      setLeaderboardDebug({ step: "fetching curated fixtures", error: fixturesError.message });
      setLeaderboardLoading(false);
      return;
    }
    const eligibleKeys = new Set(
      (fixturesData || []).map(f => `${f.home_team.trim().toLowerCase()}|${f.away_team.trim().toLowerCase()}`)
    );
    const eligiblePreds = preds.filter(p =>
      eligibleKeys.has(`${(p.home_team || "").trim().toLowerCase()}|${(p.away_team || "").trim().toLowerCase()}`)
    );
    if (eligiblePreds.length === 0) {
      setLeaderboardDebug({
        step: "matching against curated fixtures",
        predsFetched: preds.length,
        curatedFixturesCount: (fixturesData || []).length,
        note: "None of the fetched predictions matched a curated fixture.",
        samplePredKeys: preds.slice(0, 5).map(p => `${(p.home_team||"").trim().toLowerCase()}|${(p.away_team||"").trim().toLowerCase()}`),
        curatedKeys: Array.from(eligibleKeys),
      });
      setLeaderboardLoading(false); return;
    }
    // Points system: exact scoreline = 5, correct outcome without the
    // exact score = 3, correct over/under = 1 (additive, on top of
    // whichever of the above applies). "Player to score" isn't scored
    // here at all — the prediction form has no field for it yet, so
    // there's nothing stored to check it against. That would need a new
    // input added first, the same way outcome and over/under were.
    const byUser = {};
    const scoringTrace = [];
    eligiblePreds.forEach(p => {
      if (!byUser[p.user_id]) byUser[p.user_id] = { total: 0, points: 0, exact: 0, outcomeOnly: 0, overUnderHits: 0, firstAt: NO_TIME };
      byUser[p.user_id].total += 1;
      { const t = Date.parse(p.created_at); if (!Number.isNaN(t) && t < byUser[p.user_id].firstAt) byUser[p.user_id].firstAt = t; }

      const [actualHome, actualAway] = (p.actual_score || "").split("-").map(n => parseInt(n));
      const hasActual = !Number.isNaN(actualHome) && !Number.isNaN(actualAway);
      const actualOutcome = hasActual
        ? (actualHome > actualAway ? "Home Win" : actualAway > actualHome ? "Away Win" : "Draw")
        : null;
      const actualOverUnder = hasActual
        ? ((actualHome + actualAway) > 2.5 ? "Over 2.5" : "Under 2.5")
        : null;

      let points = 0;
      if (p.user_prediction === p.actual_score) {
        points += 5;
        byUser[p.user_id].exact += 1;
      } else if (p.user_outcome && actualOutcome && p.user_outcome === actualOutcome) {
        points += 3;
        byUser[p.user_id].outcomeOnly += 1;
      }
      if (p.user_over_under && actualOverUnder && p.user_over_under === actualOverUnder) {
        points += 1;
        byUser[p.user_id].overUnderHits += 1;
      }
      byUser[p.user_id].points += points;

      // Full per-prediction trace so a scoring mismatch can be seen
      // directly rather than guessed at — exactly what was compared
      // against what, and what it produced.
      scoringTrace.push({
        user_id: p.user_id,
        home: p.home_team, away: p.away_team,
        user_prediction: p.user_prediction, actual_score: p.actual_score,
        exactMatch: p.user_prediction === p.actual_score,
        stored_user_outcome: p.user_outcome, computed_actualOutcome: actualOutcome,
        outcomeMatch: p.user_outcome === actualOutcome,
        stored_user_over_under: p.user_over_under, computed_actualOverUnder: actualOverUnder,
        ouMatch: p.user_over_under === actualOverUnder,
        pointsAwarded: points,
      });
    });
    setLeaderboardDebug({
      step: "OK",
      predsFetched: preds.length,
      eligibleCount: eligiblePreds.length,
      curatedFixturesCount: (fixturesData || []).length,
      scoringTrace,
    });

    const userIds = Object.keys(byUser);
    // Bonus points (Premium matches, scored by hand) live in the bonus_points table, per board.
    const bonusById = {};
    const bonusKindById = {}; // "bonus" = only Bonus-match rows, "premium" = only Premium rows, "both" = a mix
    try {
      const { data: bonusData } = await supabase.from("bonus_points").select("user_id, points, reason").eq("board", contest).gte("created_at", cutoff); // only this round's Premium points
      (bonusData || []).forEach(b => {
        bonusById[b.user_id] = (bonusById[b.user_id] || 0) + (b.points || 0);
        const kind = /^\s*bonus/i.test(b.reason || "") ? "bonus" : "premium";
        bonusKindById[b.user_id] = !bonusKindById[b.user_id] || bonusKindById[b.user_id] === kind ? kind : "both";
      });
    } catch (e) { /* table missing: no bonus */ }
    const { data: profilesData } = await supabase
      .from("profiles")
      .select("id, username, role")
      .in("id", userIds);
    const nameById = {};
    const roleById = {};
    (profilesData || []).forEach(p => { nameById[p.id] = p.username; roleById[p.id] = p.role; });

    const allRows = userIds
      .map(id => ({
        userId: id,
        name: nameById[id] || null, // null = never set a display name
        role: roleById[id],
        total: byUser[id].total,
        points: byUser[id].points + (contest !== "weekly" ? 0 : (ROUND_HEAD_START[id] || 0)) + (bonusById[id] || 0),
        bonus: bonusById[id] || 0,
        bonusKind: bonusKindById[id] || "premium",
        headStart: contest !== "weekly" ? 0 : (ROUND_HEAD_START[id] || 0),
        exact: byUser[id].exact,
        outcomeOnly: byUser[id].outcomeOnly,
        overUnderHits: byUser[id].overUnderHits,
        firstAt: byUser[id].firstAt,
      }));
    // Squad board: when the admin has switched "Squad only" on for this board, only the hand-picked players show.
    let squadIds = null;
    try {
      const { data: sqSet } = await supabase.from("squad_settings").select("enabled").eq("board", contest).maybeSingle();
      if (sqSet?.enabled) {
        const { data: sq } = await supabase.from("squad_members").select("user_id").eq("board", contest);
        squadIds = new Set((sq || []).map(x => x.user_id));
      }
    } catch (e) { /* tables missing: no squad filter */ }
    const rowsSorted = allRows
      .filter(r => r.name) // leave out anyone without a display name rather than show a raw ID
      .filter(r => !squadIds || squadIds.has(r.userId))
      // The admin runs the contest and picks which matches count — letting
      // that account also compete on the same board it controls isn't a
      // fair contest, so it's excluded regardless of its own points.
      .filter(r => r.role !== "admin")
      .sort(tieCmp);
    // Top 20 (Monday Night: top 10), but anyone level on points with the last place stays on the board too.
    const boardCap = contest === "monday" || contest === "daily" ? 10 : 20;
    const rows = rowsSorted.length > boardCap ? rowsSorted.filter(r => tieCmp(r, rowsSorted[boardCap - 1]) <= 0) : rowsSorted;

    // Full visibility into every user who had eligible predictions this
    // period, including anyone left off the final board and why — instead
    // of asking someone to check identities by hand, this shows every
    // exclusion reason directly, no username, or role === admin.
    if (userRole === "admin") {
      setLeaderboardDebug(prev => ({
        ...prev,
        allComputedUsers: allRows.map(r => ({
          userId: r.userId, name: r.name, role: r.role, points: r.points, total: r.total,
          excludedReason: !r.name ? "no display name set" : r.role === "admin" ? "role is admin" : null,
        })),
        // Adds the display name onto each per-prediction trace entry too —
        // built after nameById exists, since scoringTrace itself was set
        // earlier in this function before usernames were even fetched.
        // This is what lets a specific person's performance be pulled and
        // posted after a round without cross-referencing raw user IDs.
        scoringTrace: (prev.scoringTrace || []).map(t => ({
          predictorName: nameById[t.user_id] || "(no display name)",
          ...t,
        })),
      }));
    }

    setLeaderboard(rows);
    setLeaderboardLoading(false);
  };
  useEffect(() => {
    if (tab !== "leaderboard") return;
    if (userRole === "admin") { loadLeaderboardFixtures(); loadAllPendingPredictions(); }
    if (lbLocked) { setLeaderboard([]); setLeaderboardLoading(false); return; }
    computeLeaderboard();
  }, [tab, session, contest, lbLocked]);
  // Display only: Deep433 board badges from the player_badges view. Players load their own;
  // admins load everyone's. Any failure just means no badges are shown.
  useEffect(() => {
    if (!session || (tab !== "leaderboard" && tab !== "badges")) return;
    (async () => {
      try {
        let q = supabase.from("player_badges").select("user_id, board, badge, period");
        const { data } = await q;
        setBoardBadges(data || []);
        if (userRole === "admin") {
          try {
            const { data: lastRow } = await supabase.from("leaderboard_snapshots").select("snap_date").order("snap_date", { ascending: false }).limit(1);
            const d = lastRow && lastRow[0] && lastRow[0].snap_date;
            if (d) {
              const { data: top } = await supabase.from("leaderboard_snapshots").select("board, user_id, position, points").eq("snap_date", d).lte("position", 5).order("position");
              const tids = [...new Set((top || []).map(t => t.user_id))];
              const { data: tp } = tids.length ? await supabase.from("profiles").select("id, username").in("id", tids) : { data: [] };
              const nm = Object.fromEntries((tp || []).map(p => [p.id, p.username]));
              setLiveTop({ date: d, rows: (top || []).map(t => ({ ...t, name: nm[t.user_id] || t.user_id })) });
            }
          } catch (e) { /* display only */ }
        }
        if (userRole === "admin" && data && data.length) {
          const ids = [...new Set(data.map(b => b.user_id))];
          const { data: profs } = await supabase.from("profiles").select("id, username").in("id", ids);
          setBadgeNames(Object.fromEntries((profs || []).map(p => [p.id, p.username])));
        }
      } catch (e) { setBoardBadges([]); }
    })();
  }, [tab, session, userRole]);
  // Display only: load curated keys so the Predict tab can badge fixtures
  // that count toward the leaderboard. Any failure just means no badges.
  useEffect(() => {
    if (tab !== "predict") return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.from("leaderboard_fixtures").select("home_team, away_team");
        if (cancelled || !data) return;
        setCuratedBadgeKeys(new Set(data.map(f => `${(f.home_team || "").trim().toLowerCase()}|${(f.away_team || "").trim().toLowerCase()}`)));
      } catch (e) { /* no badges, nothing else affected */ }
      try {
        const { data: ed } = await supabase.from("euro_fixtures").select("home_team, away_team");
        if (cancelled || !ed) return;
        setEuroBadgeKeys(new Set(ed.map(f => `${(f.home_team || "").trim().toLowerCase()}|${(f.away_team || "").trim().toLowerCase()}`)));
      } catch (e) { /* no euro badges, nothing else affected */ }
      try {
        const { data: md } = await supabase.from("monday_fixtures").select("home_team, away_team");
        if (cancelled || !md) return;
        setMondayBadgeKeys(new Set(md.map(f => `${(f.home_team || "").trim().toLowerCase()}|${(f.away_team || "").trim().toLowerCase()}`)));
      } catch (e) { /* no monday badges, nothing else affected */ }
      try {
        const { data: dd } = await supabase.from("daily_fixtures").select("home_team, away_team");
        if (cancelled || !dd) return;
        setDailyBadgeKeys(new Set(dd.map(f => `${(f.home_team || "").trim().toLowerCase()}|${(f.away_team || "").trim().toLowerCase()}`)));
      } catch (e) { /* no daily badges, nothing else affected */ }
    })();
    return () => { cancelled = true; };
  }, [tab]);
  // Display only: load saved round results for the "Last two rounds" section.
  // Any problem leaves the built-in fallback in place.
  useEffect(() => {
    if (tab !== "leaderboard") return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("leaderboard_round_results").select("*").order("round_order", { ascending: true });
        if (cancelled || error || !data || data.length === 0) return;
        const grouped = groupRounds(data);
        if (grouped.length >= 2) setPastRoundsData(grouped);
      } catch (e) { /* keep fallback */ }
    })();
    return () => { cancelled = true; };
  }, [tab]);
  const downloadAwardsCard = async () => {
    if (!awardsCardRef.current) return;
    setAwardsDownloading(true);
    try {
      if (!window.html2canvas) {
        const s = document.createElement("script");
        s.src = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
        document.head.appendChild(s);
        await new Promise((res, rej) => { s.onload = res; s.onerror = rej; });
      }
      const canvas = await window.html2canvas(awardsCardRef.current, { backgroundColor: "#0a0a0f", scale: 2, useCORS: true, logging: false });
      const link = document.createElement("a");
      link.download = `deep433-season-awards-${awardsLeague}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch { alert("Download failed — try screenshotting manually"); }
    setAwardsDownloading(false);
  };
  const submitTournamentPrediction = async () => {
    const { sf1, sf2, sf3, sf4, finalist1, finalist2, winner } = awardsForm;
    if (!sf1 || !sf2 || !sf3 || !sf4 || !finalist1 || !finalist2 || !winner) {
      setAwardsError("Please complete all selections");
      return;
    }
    setAwardsSubmitting(true);
    setAwardsError("");
    const { data, error } = await supabase.from("tournament_predictions").upsert({
      user_id: session.user.id,
      league_id: awardsLeague,
      semi_finalist_1: sf1,
      semi_finalist_2: sf2,
      semi_finalist_3: sf3,
      semi_finalist_4: sf4,
      finalist_1: finalist1,
      finalist_2: finalist2,
      winner,
      submitted_at: new Date().toISOString(),
    }, { onConflict: "user_id,league_id" }).select().single();
    if (error) setAwardsError(error.message);
    else setTournamentPred(data);
    setAwardsSubmitting(false);
  };
  // Players only see the curated matches (leaderboard_fixtures + euro_fixtures), read straight from the
  // database, so no API-Football call is made for them. Admins keep the full fixture list from the API
  // so they can still pick matches to curate.
  const onPredictTab = tab === "predict";
  // Automatic AI warm-up. Whenever an admin has the Predict tab open, every curated match kicking off in the
  // next 36 hours gets its AI analysis generated (once; already-saved ones are returned from the cache for
  // free), so players see "You vs AI" without anyone running matches by hand.
  const warmedAi = useRef(new Set());
  useEffect(() => {
    if (!onPredictTab || userRole !== "admin" || !session?.access_token) return;
    let cancelled = false;
    (async () => {
      try {
        const [w, e, m, d] = await Promise.all([
          supabase.from("leaderboard_fixtures").select("home_team, away_team, kickoff, league_label"),
          supabase.from("euro_fixtures").select("home_team, away_team, kickoff, league_label"),
          supabase.from("monday_fixtures").select("home_team, away_team, kickoff, league_label"),
          supabase.from("daily_fixtures").select("home_team, away_team, kickoff, league_label"),
        ]);
        const now = Date.now();
        const todo = [...(w.data || []), ...(e.data || []), ...(m.data || []), ...(d.data || [])].filter(r =>
          r.home_team && r.away_team && r.kickoff &&
          new Date(r.kickoff).getTime() > now && new Date(r.kickoff).getTime() < now + 36 * 3600e3 &&
          !warmedAi.current.has(`${r.home_team}|${r.away_team}`));
        if (todo.length === 0) return;
        const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const leagueCache = {};
        for (const r of todo) {
          if (cancelled) return;
          const lg = LEAGUES.find(l => (l.label || "").toLowerCase() === (r.league_label || "").toLowerCase() || (l.short || "").toLowerCase() === (r.league_label || "").toLowerCase());
          if (!lg) continue;
          if (!leagueCache[lg.id]) {
            try { leagueCache[lg.id] = (await (await cachedFetch(`/api/fixtures?leagueId=${lg.id}`, 600000)).json()).fixtures || []; } catch { leagueCache[lg.id] = []; }
          }
          const hit = leagueCache[lg.id].find(f => (norm(f.home) === norm(r.home_team) && norm(f.away) === norm(r.away_team)));
          if (!hit?.fixtureId) continue;
          warmedAi.current.add(`${r.home_team}|${r.away_team}`);
          try {
            await fetch("/api/predict", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
              body: JSON.stringify({ homeTeam: r.home_team, awayTeam: r.away_team, league: lg.short, fixtureId: hit.fixtureId }),
            });
          } catch { warmedAi.current.delete(`${r.home_team}|${r.away_team}`); }
        }
      } catch (err) { /* best effort, never blocks anything */ }
    })();
    return () => { cancelled = true; };
  }, [onPredictTab, userRole, session?.access_token]);
  useEffect(() => {
    if (tab !== "predict") return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("premium_matches").select("home, away, kickoff, league, x_url").eq("active", true);
        if (cancelled || error || !data) return;
        setPremiumDb(data.map(r => ({ home: r.home, away: r.away, kickoff: r.kickoff, league: r.league || "", xUrl: r.x_url || "" })));
      } catch (e) { /* keep the fallback list */ }
    })();
    return () => { cancelled = true; };
  }, [tab]);
  useEffect(() => {
    if (userRole !== "admin") {
      if (!onPredictTab) return;
      let cancelled = false;
      setFixturesLoading(true);
      (async () => {
        try {
          const [w, e, m, d] = await Promise.all([
            supabase.from("leaderboard_fixtures").select("home_team, away_team, kickoff, league_label"),
            supabase.from("euro_fixtures").select("home_team, away_team, kickoff, league_label"),
            supabase.from("monday_fixtures").select("home_team, away_team, kickoff, league_label"),
            supabase.from("daily_fixtures").select("home_team, away_team, kickoff, league_label"),
          ]);
          if (cancelled) return;
          const cutoff = Date.now() - 150 * 60000; // keep a match visible (locked) until about 2.5h after kickoff
          // Match-day reveal: a curated match only shows to players from 00:00 UK time on the day it kicks off,
          // even if the admin listed it days earlier. (The database enforces the same rule on save.)
          const ukDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
          const todayUk = ukDay(Date.now());
          const list = [...(w.data || []), ...(e.data || []), ...(m.data || []), ...(d.data || [])]
            .filter(r => r.home_team && r.away_team && (!r.kickoff || new Date(r.kickoff).getTime() > cutoff))
            .filter(r => !r.kickoff || ukDay(r.kickoff) <= todayUk)
            .map(r => ({
              home: r.home_team,
              away: r.away_team,
              kickoff: r.kickoff || null,
              revealAt: r.kickoff ? curatedRevealMs(r.kickoff) : 0,
              date: getLocalDateString(r.kickoff ? new Date(r.kickoff) : new Date()),
              round: r.league_label || "",
              homeLogo: TEAM_LOGOS[r.home_team] || "",
              awayLogo: TEAM_LOGOS[r.away_team] || "",
            }))
            .sort((x, y) => (x.kickoff ? new Date(x.kickoff).getTime() : 0) - (y.kickoff ? new Date(y.kickoff).getTime() : 0));
          setFixtures(list);
        } catch (err) { /* leave the list as it was */ }
        finally { if (!cancelled) setFixturesLoading(false); }
      })();
      return () => { cancelled = true; };
    }
    setFixturesLoading(true);
    setFixtures([]);
    cachedFetch(`/api/fixtures?leagueId=${selectedLeague}`, 600000)
      .then(r => r.json())
      .then(d => {
        const fixtureList = d.fixtures || [];
        fixtureList.forEach(f => {
          if (f.home && f.homeLogo) TEAM_LOGOS[f.home] = f.homeLogo;
          if (f.away && f.awayLogo) TEAM_LOGOS[f.away] = f.awayLogo;
        });
        setFixtures(fixtureList);
      })
      .catch(() => {})
      .finally(() => setFixturesLoading(false));
  }, [selectedLeague, session, userRole, onPredictTab]);
  useEffect(() => {
    if (tab !== "leaderboard" || userRole !== "admin") return;
    setAdminFixturesLoading(true);
    setAdminFixtureOptions([]);
    cachedFetch(`/api/fixtures?leagueId=${adminFixtureLeague}`, 600000)
      .then(r => r.json())
      .then(d => setAdminFixtureOptions(d.fixtures || []))
      .catch(() => {})
      .finally(() => setAdminFixturesLoading(false));
  }, [tab, userRole, adminFixtureLeague]);
// Shared in-memory cache for read-only /api GET calls. Identical requests
// within the TTL reuse the earlier answer, and identical requests made at the
// same moment share one network call, so tab switches, repeat clicks and
// result checks stop spending upstream API quota. Failed responses are never
// cached.
const _apiCache = new Map();
const _apiInflight = new Map();
async function cachedFetch(url, ttlMs = 120000) {
  const hit = _apiCache.get(url);
  if (hit && Date.now() - hit.t < ttlMs) return { ok: true, status: 200, json: async () => hit.data };
  let p = _apiInflight.get(url);
  if (!p) {
    p = fetch(url)
      .then(async res => {
        if (!res.ok) return { ok: false, status: res.status };
        const data = await res.json();
        _apiCache.set(url, { t: Date.now(), data });
        return { ok: true, status: res.status, data };
      })
      .finally(() => _apiInflight.delete(url));
    _apiInflight.set(url, p);
  }
  const r = await p;
  if (!r.ok) return { ok: false, status: r.status, json: async () => ({}) };
  return { ok: true, status: r.status, json: async () => r.data };
}
const SCORES_TAB_LEAGUES = [
  { id: "pl", label: "Premier League" },
  { id: "laliga", label: "La Liga" },
  { id: "seriea", label: "Serie A" },
  { id: "bundesliga", label: "Bundesliga" },
  { id: "ligue1", label: "Ligue 1" },
  { id: "ucl", label: "Champions League" },
  { id: "uel", label: "Europa League" },
  { id: "championship", label: "Championship" },
  { id: "communityshield", label: "Community Shield" },
  { id: "leaguecup", label: "League Cup" },
  { id: "uefanationsleague", label: "UEFA Nations League" },
  { id: "afconqualifiers", label: "AFCON Qualification" },
  { id: "concacafnationsleague", label: "CONCACAF Nations League" },
];
useEffect(() => {
  const fetchLive = async () => {
    try {
      // One request for the whole day, shared by every league and every viewer, instead of one per league.
      const allFixtures = [];
      const labelByKey = {};
      SCORES_TAB_LEAGUES.forEach(l => { labelByKey[l.id] = l.label; });
      try {
        const res = await cachedFetch(`/api/live-scores?leagueId=all&date=${scoresDate}`, scoresDate === getLocalDateString() ? 120000 : 600000);
        if (res.ok) {
          const data = await res.json();
          (data.fixtures || []).forEach(f => {
            if (labelByKey[f.leagueKey]) allFixtures.push({ ...f, leagueLabel: labelByKey[f.leagueKey] });
          });
        }
      } catch {}
      setLiveData(allFixtures);
      setScoresLeagueFilter("all");
    } catch {
    }
  };
  fetchLive();
  // Only auto-refresh every 3 minutes while looking at today — a future or
  // past date's fixtures don't change minute to minute the way a live
  // match does, so polling them on the same interval was pointless.
  const isToday = scoresDate === getLocalDateString();
  if (!isToday) return;
  const interval = setInterval(() => { if (!document.hidden) fetchLive(); }, 3 * 60 * 1000);
  return () => clearInterval(interval);
}, [session, scoresDate]);

useEffect(() => {
  if (!liveData.length || !history.length) return;
  history.forEach(h => {
    if (h.actual_score) return;
    const live = findLiveFixture(h.home_team, h.away_team);
    if (!live || live.status !== "finished") return;
    if (live.score.home == null || live.score.away == null) return;
    const score = `${live.score.home}-${live.score.away}`;
    logResult(h.id, score);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [liveData, history]);
  const loadHistory = async (userId) => {
    const { data } = await supabase.from("predictions").select("*, confirmed_lineup").eq("user_id", userId).order("created_at", { ascending: false });
    if (data) setHistory(data);
  };
  const loadUserRole = async (userId) => {
    const { data } = await supabase.from("profiles").select("role, username").eq("id", userId).single();
    if (data?.role) setUserRole(data.role);
    setUsername(data?.username || "");
  };
  const [usernameError, setUsernameError] = useState("");
  const saveUsername = async (name) => {
    if (!session || !name.trim()) return;
    setUsernameError("");
    // upsert since a profiles row may or may not already exist for this
    // user depending on when they first signed up
    const { error } = await supabase.from("profiles").upsert({ id: session.user.id, username: name.trim() }, { onConflict: "id" });
    if (error) {
      // Postgres unique-constraint violations carry code 23505 — surfaced
      // here as a plain, friendly message instead of the raw database
      // error, since "duplicate key value violates unique constraint"
      // means nothing to someone just trying to pick a name.
      if (error.code === "23505") {
        setUsernameError("That name is already taken — try another one.");
      } else {
        // Most likely cause otherwise: a Row Level Security policy on
        // profiles that allows reading but not updating.
        setUsernameError(error.message || "Save failed — check Supabase RLS policy on profiles allows UPDATE.");
      }
      return;
    }
    setUsername(name.trim());
  };
  const loadLeaderboardFixtures = async () => {
    const { data } = await supabase.from(fxTable).select("*").order("created_at", { ascending: false });
    setLeaderboardFixtures(data || []);
  };
  // Lets admin resolve anyone's pending prediction directly, without ever
  // needing that person's login — admin should never need or have access
  // to another user's account credentials to do this.
  const loadAllPendingPredictions = async () => {
    setAllPendingLoading(true);
    const { data: preds } = await supabase
      .from("predictions")
      .select("*")
      .is("actual_score", null)
      .order("created_at", { ascending: false });
    // Only ever concerned with curated matches — this panel exists to
    // resolve leaderboard results, not every pending prediction anyone's
    // ever made through the app, most of which were never eligible to
    // score at all and just make it harder to find the ones that matter.
    const { data: fixturesData } = await supabase.from(fxTable).select("home_team, away_team");
    const curatedKeys = new Set(
      (fixturesData || []).map(f => `${f.home_team.trim().toLowerCase()}|${f.away_team.trim().toLowerCase()}`)
    );
    const curatedPending = (preds || []).filter(p =>
      curatedKeys.has(`${(p.home_team || "").trim().toLowerCase()}|${(p.away_team || "").trim().toLowerCase()}`)
    );
    const userIds = [...new Set(curatedPending.map(p => p.user_id))];
    const { data: profilesData } = await supabase.from("profiles").select("id, username").in("id", userIds);
    const nameById = {};
    (profilesData || []).forEach(p => { nameById[p.id] = p.username; });
    setAllPendingPredictions(curatedPending.map(p => ({ ...p, predictorName: nameById[p.user_id] || "(no display name)" })));
    setAllPendingLoading(false);
  };
  const [fixtureAdminError, setFixtureAdminError] = useState("");
  const addLeaderboardFixture = async () => {
    if (!newFixtureHome.trim() || !newFixtureAway.trim()) return;
    setFixtureAdminError("");
    // Checked against the already-loaded list before inserting — nothing
    // stopped the same fixture being added twice before this, which the
    // scoring itself would silently absorb (it dedupes internally), but
    // left the admin list itself cluttered and confusing to review.
    const alreadyAdded = leaderboardFixtures.some(f =>
      f.home_team.trim().toLowerCase() === newFixtureHome.trim().toLowerCase() &&
      f.away_team.trim().toLowerCase() === newFixtureAway.trim().toLowerCase()
    );
    if (alreadyAdded) {
      setFixtureAdminError("This fixture is already on the curated list.");
      return;
    }
    let { error } = await supabase.from(fxTable).insert({
      home_team: newFixtureHome.trim(),
      away_team: newFixtureAway.trim(),
      kickoff: newFixtureKickoff || null,
      league_label: newFixtureLeagueLabel || null,
    });
    if (error && /kickoff|league_label|column/i.test(error.message || "")) {
      // The two new columns haven't been created in Supabase yet. Save the
      // match anyway so adding one is never blocked, but say so plainly
      // instead of silently dropping the date and league.
      const retry = await supabase.from(fxTable).insert({
        home_team: newFixtureHome.trim(),
        away_team: newFixtureAway.trim(),
      });
      error = retry.error;
      if (!retry.error) {
        setFixtureAdminError("Saved, but WITHOUT its date and league — the kickoff and league_label columns don't exist in Supabase yet. Run the SQL first, then re-add this match.");
      }
    }
    if (error) {
      // This was failing completely silently before — the button appeared
      // to work, loadLeaderboardFixtures ran, but if the insert itself was
      // rejected (an RLS policy, a constraint, anything) nothing was ever
      // actually saved, which is consistent with the table coming back
      // empty despite going through this "Add" flow multiple times.
      setFixtureAdminError(error.message || "Failed to save this fixture.");
      return;
    }
    setNewFixtureHome(""); setNewFixtureAway("");
    setNewFixtureKickoff(""); setNewFixtureLeagueLabel("");
    loadLeaderboardFixtures();
    computeLeaderboard();
  };
  // The admin dropdown's fixtures, soonest first, with upcoming-only on by
  // default — a season-long unsorted list is unusable when picking dozens
  // of matches for one weekend.
  const adminFixtureList = [...adminFixtureOptions]
    .filter(f => !adminUpcomingOnly || f.status === "upcoming")
    .sort((a, b) => new Date(a.kickoff || 0) - new Date(b.kickoff || 0));
  const fmtAdminKickoff = (k) => k
    ? new Date(k).toLocaleString("en-GB", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";
  const removeLeaderboardFixture = async (id) => {
    setFixtureAdminError("");
    const { error } = await supabase.from(fxTable).delete().eq("id", id);
    if (error) { setFixtureAdminError(error.message || "Failed to remove this fixture."); return; }
    loadLeaderboardFixtures();
    computeLeaderboard();
  };
  const signOut = async () => {
    await supabase.auth.signOut();
    setHistory([]); setStep(1); setResult(null);
    setHomeTeam(""); setAwayTeam("");
  };
  const stats = computeStats(history);
  const rank = getRank(stats);
  const badges = BADGE_DEFS.map(b => ({ ...b, earned: b.condition(stats) }));
  const confidenceColor = (c) => c === "High" ? "#22c55e" : c === "Medium" ? "#f59e0b" : "#ef4444";
  const outcomeColor = (o) => o === "Home Win" ? "#60a5fa" : o === "Away Win" ? "#f87171" : "#a78bfa";
  const resultColor = (r) => r === "user" ? "#4ade80" : r === "ai" ? "#f87171" : r === "tie" ? "#f59e0b" : "#e2e8f0";
  const selectFixture = (fix) => {
    setHomeTeam(fix.home);
    setAwayTeam(fix.away);
    setFixtureSearch("");
    setSelectedHomeLogo(fix.homeLogo || null);
    setSelectedAwayLogo(fix.awayLogo || null);
  };
  const hasExistingPrediction = (homeTeam, awayTeam) => {
    const h = normalize(homeTeam);
    const a = normalize(awayTeam);
    return history.some(item =>
      (normalize(item.home_team) === h && normalize(item.away_team) === a) ||
      (normalize(item.home_team) === a && normalize(item.away_team) === h)
    );
  };
  const goToStep2 = (fix) => {
    // Called with a fixture from the featured card, or with no argument (or a click event) from the normal button.
    const h = fix && fix.home ? fix.home : homeTeam;
    const a = fix && fix.away ? fix.away : awayTeam;
    if (!h || !a) { setError("Select a fixture first."); return; }
    if (hasExistingPrediction(h, a)) {
      setError("You've already predicted this match — check History to edit it.");
      return;
    }
    const status = getMatchStatus(h, a);
    if (status === "live") { setError("This match is already in progress — predictions are closed."); return; }
    if (status === "finished") { setError("This match has finished — predictions are closed."); return; }
    setError(""); setStep(2);
  };
  const submitLock = useRef(false);
  const submitAndReveal = async () => {
    // Double-tap guard: ignore a second submit while one is running or just finished (stops duplicate rows).
    if (submitLock.current) return;
    submitLock.current = true;
    try { await submitAndRevealInner(); } finally { setTimeout(() => { submitLock.current = false; }, 2500); }
  };
  const submitAndRevealInner = async () => {
    if (userHome === "" || userAway === "") { setError("Enter your predicted score."); return; }
    // Outcome and Over/Under come straight from the scoreline now, never a
    // separate pick, so the two can't contradict each other.
    const hGoals = parseInt(userHome), aGoals = parseInt(userAway);
    if (Number.isNaN(hGoals) || Number.isNaN(aGoals)) { setError("Enter your predicted score."); return; }
    const derivedOutcome = hGoals > aGoals ? "Home Win" : aGoals > hGoals ? "Away Win" : "Draw";
    const derivedOverUnder = (hGoals + aGoals) > 2.5 ? "Over 2.5" : "Under 2.5";
    setUserOutcome(derivedOutcome);
    setUserOverUnder(derivedOverUnder);
    // Invite-only: when the admin has switched it on, only invited players (and admins) can save predictions.
    // The database enforces this too (invite_only.sql); this check just gives a friendly message first.
    if (userRole !== "admin") {
      try {
        const { data: inv } = await supabase.from("squad_settings").select("enabled").eq("board", "invite").maybeSingle();
        if (inv?.enabled) {
          const { data: me } = await supabase.from("squad_members").select("user_id").eq("board", "invite").eq("user_id", session.user.id).maybeSingle();
          if (!me) { setError("Predictions are by invitation only right now. Follow Deep433 on X to get invited."); return; }
        }
      } catch (e) { /* tables missing: invite-only is not set up, so nothing is blocked */ }
    }
    // Caps each user at 30 CURATED-match predictions for the contest
    // period, matching the "winner after 30 matches" framing. Fetched
    // fresh here rather than relying on the admin-only leaderboardFixtures
    // state, since that's never populated for a regular user submitting a
    // prediction. Matched the same case-insensitive home|away key
    // comparison already used for leaderboard scoring, for consistency.
    const CONTEST_START_DATE = SEASON_START_DATE;
    const keyOf = (h, a) => `${(h || "").trim().toLowerCase()}|${(a || "").trim().toLowerCase()}`;
    // European board has its own 30 cap. A missing euro_fixtures table or a
    // failed lookup just means no euro match is recognised, so nothing breaks.
    let euroKeysForCap = new Set();
    try {
      const { data: euroFx } = await supabase.from("euro_fixtures").select("home_team, away_team");
      euroKeysForCap = new Set((euroFx || []).map(f => keyOf(f.home_team, f.away_team)));
    } catch (e) { /* weekly cap logic below still applies */ }
    // Daily matches (daily_fixtures) have no cap, unless the match is also on another board.
    let dailyOnlyForCap = false;
    try {
      const { data: dayFx } = await supabase.from("daily_fixtures").select("home_team, away_team");
      const dayKeys = new Set((dayFx || []).map(f => keyOf(f.home_team, f.away_team)));
      dailyOnlyForCap = dayKeys.has(keyOf(homeTeam, awayTeam));
    } catch (e) { /* no daily table yet */ }
    // Monday Night matches (monday_fixtures) have their own cap of 5 per player.
    let mondayOnlyForCap = false;
    let monKeys = new Set();
    try {
      const { data: monFx } = await supabase.from("monday_fixtures").select("home_team, away_team");
      monKeys = new Set((monFx || []).map(f => keyOf(f.home_team, f.away_team)));
      mondayOnlyForCap = monKeys.has(keyOf(homeTeam, awayTeam)) && !euroKeysForCap.has(keyOf(homeTeam, awayTeam));
    } catch (e) { /* no monday table yet */ }
    // Daily-only = on the Daily list and on no other board, so no cap applies.
    let dailyNoCap = false;
    if (dailyOnlyForCap && !euroKeysForCap.has(keyOf(homeTeam, awayTeam)) && !monKeys.has(keyOf(homeTeam, awayTeam))) {
      try {
        const { data: wkFx } = await supabase.from("leaderboard_fixtures").select("home_team, away_team");
        dailyNoCap = !(wkFx || []).some(f => keyOf(f.home_team, f.away_team) === keyOf(homeTeam, awayTeam));
      } catch (e) { /* assume weekly rules */ }
    }
    if (dailyNoCap) {
      // no cap for the Daily board
    } else if (mondayOnlyForCap) {
      const mondayCount = history.filter(h =>
        new Date(h.created_at) >= MONDAY_START_DATE && monKeys.has(keyOf(h.home_team, h.away_team))
      ).length;
      if (mondayCount >= 5) {
        setError("You've reached the 5 prediction limit for the Monday Night leaderboard.");
        return;
      }
    } else if (euroKeysForCap.has(keyOf(homeTeam, awayTeam))) {
      const euroCount = history.filter(h =>
        new Date(h.created_at) >= EURO_START_DATE && euroKeysForCap.has(keyOf(h.home_team, h.away_team))
      ).length;
      if (euroCount >= 30) {
        setError("You've reached the 30 prediction limit for the European leaderboard.");
        return;
      }
    } else {
      const { data: curatedFixturesForCap } = await supabase.from("leaderboard_fixtures").select("home_team, away_team");
      const curatedKeysForCap = new Set(
        (curatedFixturesForCap || []).map(f => `${f.home_team.trim().toLowerCase()}|${f.away_team.trim().toLowerCase()}`)
      );
      const contestPredictionsCount = history.filter(h =>
        new Date(h.created_at) >= CONTEST_START_DATE &&
        curatedKeysForCap.has(`${(h.home_team || "").trim().toLowerCase()}|${(h.away_team || "").trim().toLowerCase()}`)
      ).length;
      // Season League: 100 predictions over January to May.
      if (contestPredictionsCount >= SEASON_PREDICTION_CAP) {
        setError(`You've reached the ${SEASON_PREDICTION_CAP} prediction limit for the Season League.`);
        return;
      }
    }
    const up = `${userHome}-${userAway}`;
    setUserPrediction(up);
    setError(""); setLoading(true); setResult(null);
    // Everyone gets the AI comparison now that only curated matches can be predicted. Players are served
    // from the cached analysis only (see /api/predict), so they never spend API-Football quota. If the AI
    // is unavailable for any reason, the player's own scoreline is still saved so entries are never blocked.
    const savePlain = async () => {
      try {
        if (session) {
          const plainPayload = {
            user_id: session.user.id, home_team: homeTeam, away_team: awayTeam,
            user_prediction: up, ai_prediction: "", ai_verdict: "", ai_data: null,
          };
          let { data: saved, error: saveError } = await supabase.from("predictions").insert({
            ...plainPayload,
            user_outcome: derivedOutcome, user_over_under: derivedOverUnder,
          }).select().single();
          if (saveError) {
            ({ data: saved } = await supabase.from("predictions").insert(plainPayload).select().single());
          }
          if (!saved) {
            setError("Couldn't save your prediction. Please try again.");
            setLoading(false);
            return;
          }
          setHistory(prev => [saved, ...prev]);
          setSavedPredictionId(saved.id);
        }
        setStep(4);
      } catch (e) { setError(e.message || "Something went wrong. Try again."); }
      setLoading(false);
    };
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ homeTeam, awayTeam, league: leagueLabel, fixtureId: selectedFixtureId || findLiveFixture(homeTeam, awayTeam)?.fixtureId || null }),
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || `Error ${res.status}`); }
      const parsed = await res.json();
      if (userRole !== "admin" && (parsed.available === false || !parsed.scoreline)) { await savePlain(); return; }
      setResult(parsed);
      setStep(3);
      const aiPrediction = (parsed.scoreline || "").replace(" - ", "-").replace(" – ", "-");
      if (session) {
        const basePayload = {
          user_id: session.user.id, home_team: homeTeam, away_team: awayTeam,
          user_prediction: up, ai_prediction: aiPrediction, ai_verdict: parsed.verdict,
          ai_data: parsed,
        };
        // Try saving with the new outcome/over-under fields first. If the
        // database columns for those don't exist yet, Supabase rejects the
        // whole insert — which was silently breaking prediction-saving
        // entirely, not just the two new fields. Falls back to the
        // original, known-working payload so saving a prediction can never
        // be fully blocked by this addition, whether or not the columns
        // have been created yet.
        let { data: saved, error: saveError } = await supabase.from("predictions").insert({
          ...basePayload,
          user_outcome: derivedOutcome, user_over_under: derivedOverUnder,
        }).select().single();
        if (saveError) {
          ({ data: saved } = await supabase.from("predictions").insert(basePayload).select().single());
        }
        if (saved) {
          setHistory(prev => [saved, ...prev]);
          setSavedPredictionId(saved.id);
        }
      }
    } catch (e) {
      if (userRole !== "admin") { await savePlain(); return; }
      setError(e.message || "Something went wrong. Try again.");
    }
    setLoading(false);
  };
  const resetPredict = () => {
    setStep(1); setResult(null); setHomeTeam(""); setAwayTeam("");
    setUserHome(""); setUserAway(""); setUserPrediction(""); setError(""); setFixtureSearch("");
    setSelectedFixtureId(null); setDeepInsights(null); setSelectedHomeLogo(null); setSelectedAwayLogo(null);
  };
  const logResult = async (id, score) => {
    // Falls back to a direct Supabase lookup when the prediction isn't in
    // this account's own local history — needed for the admin panel that
    // resolves *other* users' pending predictions, which were never loaded
    // into the admin's own history in the first place.
    let item = history.find(h => h.id === id);
    if (!item) {
      const { data } = await supabase.from("predictions").select("*").eq("id", id).single();
      item = data;
    }
    if (!item) return;
    try {
      const [uh, ua] = item.user_prediction.split("-").map(Number);
      const [ah, aa] = item.ai_prediction.split("-").map(Number);
      const [rh, ra] = score.split("-").map(Number);
      const outcomeOf = (h, a) => h > a ? "home" : a > h ? "away" : "draw";
      const actualOutcome = outcomeOf(rh, ra);
      const userOutcomeRight = outcomeOf(uh, ua) === actualOutcome;
      const aiOutcomeRight = outcomeOf(ah, aa) === actualOutcome;
      const userExact = uh === rh && ua === ra;
      const aiExact = ah === rh && aa === ra;
      const userDiff = Math.abs(uh-rh)+Math.abs(ua-ra);
      const aiDiff = Math.abs(ah-rh)+Math.abs(aa-ra);
      // Getting the actual outcome right (who won, or a draw) always beats
      // getting the outcome wrong, no matter how numerically "close" the
      // wrong prediction's raw goal count happens to land — a home-win
      // prediction on a match that finished as an away win is a genuine
      // miss regardless of how the digits compare. Only when both sides
      // match on outcome (or both miss it) does exact-score, then raw
      // distance, decide it.
      let r;
      if (userOutcomeRight && !aiOutcomeRight) r = "user";
      else if (aiOutcomeRight && !userOutcomeRight) r = "ai";
      else if (userExact && !aiExact) r = "user";
      else if (aiExact && !userExact) r = "ai";
      else r = userDiff < aiDiff ? "user" : aiDiff < userDiff ? "ai" : "tie";
      const { error } = await supabase.from("predictions").update({ actual_score: score, result: r }).eq("id", id);
      if (error) {
        // Almost certainly the same class of RLS issue as elsewhere this
        // session — the predictions table's UPDATE policy very likely only
        // lets a user update their OWN rows, which silently blocks admin
        // from resolving anyone else's pending prediction through this
        // panel. The empty catch below was hiding this completely.
        alert(`Couldn't save this result: ${error.message}`);
        setLoggingIdx(null); setLogScore("");
        return;
      }
      setHistory(prev => prev.map(h => h.id === id ? { ...h, actual_score: score, result: r } : h));
    } catch (e) {
      alert(`Couldn't save this result: ${e.message || "unknown error"}`);
    }
    setLoggingIdx(null); setLogScore("");
  };
  const deletePredict = async (id) => {
    if (userRole !== "admin") return; // players cannot remove a locked-in prediction
    await supabase.from("predictions").delete().eq("id", id);
    setHistory(prev => prev.filter(h => h.id !== id));
  };
  const editPredict = async (id, newScore) => {
    // Outcome and Over/Under are always derived from the scoreline, so they
    // have to be re-derived when the scoreline is edited — otherwise an edit
    // would quietly leave the old outcome behind and recreate exactly the
    // scoreline-versus-outcome contradiction the separate pickers allowed.
    const [eh, ea] = (newScore || "").split("-").map(n => parseInt(n));
    const changes = { user_prediction: newScore };
    if (!Number.isNaN(eh) && !Number.isNaN(ea)) {
      changes.user_outcome = eh > ea ? "Home Win" : ea > eh ? "Away Win" : "Draw";
      changes.user_over_under = (eh + ea) > 2.5 ? "Over 2.5" : "Under 2.5";
    }
    await supabase.from("predictions").update(changes).eq("id", id);
    setHistory(prev => prev.map(h => h.id === id ? { ...h, ...changes } : h));
    setLoggingIdx(null); setLogScore("");
  };
  const shareText = result && userPrediction ? `⚽ DEEP433 — YOU vs AI\n${leagueLabel}: ${homeTeam} vs ${awayTeam}\n\nMy prediction: ${userPrediction}\nAI prediction: ${result.scoreline || "N/A"}\n\n"${result.verdict?.slice(0, 100)}..."\n\nChallenge the AI at deep433.com` : "";
  const copyShare = () => { navigator.clipboard.writeText(shareText).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };
  const getDateLabel = (dateStr) => {
    const now = new Date();
    const localDate = (d) => {
      const yr = d.getFullYear();
      const mo = String(d.getMonth()+1).padStart(2,"0");
      const dy = String(d.getDate()).padStart(2,"0");
      return `${yr}-${mo}-${dy}`;
    };
    const today = localDate(now);
    const tomorrow = localDate(new Date(now.getTime() + 86400000));
    if (dateStr === today) return "Today";
    if (dateStr === tomorrow) return "Tomorrow";
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  };
  const openFixtures = fixtures.filter(f => !hasExistingPrediction(f.home, f.away));
  const filteredFixtures = fixtureSearch.trim()
    ? openFixtures.filter(f => f.home.toLowerCase().includes(fixtureSearch.toLowerCase()) || f.away.toLowerCase().includes(fixtureSearch.toLowerCase()))
    : openFixtures;
  const fixturesByDate = filteredFixtures.reduce((acc, f) => {
    const label = getDateLabel(f.date);
    if (!acc[label]) acc[label] = [];
    acc[label].push(f);
    return acc;
  }, {});
  useEffect(() => {
    if (!homeTeam || !awayTeam || !session) return;
    const live = findLiveFixture(homeTeam, awayTeam);
    if (live?.fixtureId) { setSelectedFixtureId(live.fixtureId); return; }
    const h = homeTeam.toLowerCase().replace(/[^a-z0-9]/g, "");
    const a = awayTeam.toLowerCase().replace(/[^a-z0-9]/g, "");
    const match = (fixtures || []).find(f => {
      const fh = (f.home || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const fa = (f.away || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      return (fh === h && fa === a) || (fh === a && fa === h);
    });
    setSelectedFixtureId(match?.fixtureId || null);
  }, [homeTeam, awayTeam, selectedLeague, session, fixtures]);
  const fetchConfirmedLineup = async (home, away, league, predictionId) => {
    setLineupFetching(true);
    const pid = predictionId || savedPredictionId || (() => {
      const h = normalize(home);
      const a = normalize(away);
      const match = history.find(item =>
        (normalize(item.home_team) === h && normalize(item.away_team) === a) ||
        (normalize(item.home_team) === a && normalize(item.away_team) === h)
      );
      return match?.id || null;
    })();
    const now = new Date();
    const dates = [
      getLocalDateString(new Date(now.getTime() - 86400000)),
      getLocalDateString(now),
      getLocalDateString(new Date(now.getTime() + 86400000)),
    ];
    for (const date of dates) {
      try {
        const res = await cachedFetch(`/api/match-lineup?leagueId=${league}&date=${date}&home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}`, 60000);
        const data = await res.json();
        if (data.available) {
          setConfirmedLineup(data);
          setViewingPitch(prev => prev ? { ...prev, confirmed_lineup: data } : prev);
          try {
            localStorage.setItem(`lineup_${home}_${away}`, JSON.stringify(data));
          } catch {}
          if (pid) {
            const { error } = await supabase.from("predictions")
              .update({ confirmed_lineup: data })
              .eq("id", pid);
            if (!error) {
              setHistory(prev => prev.map(h => h.id === pid
                ? { ...h, confirmed_lineup: data }
                : h
              ));
            }
          }
          setLineupFetching(false);
          return;
        }
      } catch {}
    }
    setLineupFetching(false);
  };
  useEffect(() => {
    if (step !== 3 || !result) return;
    setDeepInsights(null);
    const existingPrediction = savedPredictionId
      ? history.find(h => h.id === savedPredictionId)
      : null;
    if (existingPrediction?.confirmed_lineup) {
      setConfirmedLineup(existingPrediction.confirmed_lineup);
    } else {
      setConfirmedLineup(null);
      fetchConfirmedLineup(homeTeam, awayTeam, selectedLeague, savedPredictionId);
    }
    const fid = selectedFixtureId || findLiveFixture(homeTeam, awayTeam)?.fixtureId;
    if (fid) {
      cachedFetch(`/api/fixture-insights?fixtureId=${fid}`, 300000)
        .then(r => r.json())
        .then(data => { if (data.available) setDeepInsights(data); })
        .catch(() => {});
    }
  }, [step, result, homeTeam, awayTeam, selectedLeague]);
  const capStat = (val) => {
    if (!val) return val;
    const num = parseFloat(val);
    if (isNaN(num)) return val;
    const capped = Math.min(Math.max(num, 20), 70);
    return capped + '%';
  };
  const TABS = !session ? [
    { id: "predict", label: "Predict", icon: "zap" },
  ] : [
    { id: "predict",     label: "Predict",     icon: "zap" },
    { id: "history",     label: "History",     icon: "history" },
    { id: "scores",      label: "Scores",      icon: "activity" },
    { id: "standings",   label: "You vs AI",   icon: "brain" },
    ...(userRole === "admin" ? [{ id: "graphics", label: "Stats Lab", icon: "chart" }] : []),
    { id: "leaderboard", label: "Leaderboard", icon: "trophy" },
  ];
  if (authLoading) return (
    <div style={{ minHeight: "100vh", background: "#0a0a0f", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: 36, height: 36, border: "3px solid #1e1e30", borderTop: "3px solid #4ade80", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
if (showTeamCompare) {
  return (
    <PublicTeamCompare
      onBack={() => setShowTeamCompare(false)}
      onSignUp={() => { setShowTeamCompare(false); setShowLanding(false); }}
    />
  );
}
if (recovering) return <PasswordPanel recovery onDone={() => { setRecovering(false); if (typeof window !== "undefined") window.history.replaceState(null, "", "/"); }} />;
if (!session && !guestMode) {
 if (showLanding) return <LandingPage supabase={supabase} onGetStarted={() => setShowLanding(false)} onTeamCompare={() => setShowTeamCompare(true)} />;
  return <AuthScreen onGuestMode={() => setGuestMode(true)} />;
}
  return (
    <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#f0f0f0", fontFamily: "'Inter','Helvetica Neue',sans-serif" }}>
      {showPwPanel && <PasswordPanel onDone={() => setShowPwPanel(false)} />}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;900&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .glow { text-shadow: 0 0 30px rgba(74,222,128,0.4); }
        .card { background: #13131f; border: 1px solid #1e1e30; border-radius: 14px; padding: 20px; }
        .score-input { background: #1a1a24; border: 2px solid #2a2a3a; border-radius: 10px; color: #f0f0f0; font-size: 32px; font-weight: 900; padding: 12px; width: 75px; outline: none; text-align: center; font-family: inherit; transition: border-color 0.2s; -moz-appearance: textfield; }
        .score-input::-webkit-outer-spin-button, .score-input::-webkit-inner-spin-button { -webkit-appearance: none; }
        .score-input:focus { border-color: #4ade80; }
        .team-input { background: #1a1a24; border: 1.5px solid #2a2a3a; border-radius: 10px; color: #f0f0f0; font-size: 15px; padding: 12px 16px; width: 100%; outline: none; font-family: inherit; transition: border-color 0.2s; }
        .team-input:focus { border-color: #4ade80; }
        .team-input.away:focus { border-color: #f87171; }
        .team-input::placeholder { color: #444; }
        .search-input { background: #1a1a24; border: 1.5px solid #2a2a3a; border-radius: 10px; color: #f0f0f0; font-size: 14px; padding: 10px 14px; width: 100%; outline: none; font-family: inherit; }
        .search-input::placeholder { color: #444; }
        .predict-btn { background: linear-gradient(135deg, #4ade80, #22c55e); border: none; border-radius: 10px; color: #0a0f0a; font-size: 16px; font-weight: 800; padding: 14px 32px; cursor: pointer; width: 100%; transition: opacity 0.2s; font-family: inherit; }
        .predict-btn:hover { opacity: 0.9; }
        .predict-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .ghost-btn { background: none; border: 1.5px solid #2a2a3a; border-radius: 10px; color: #e2e8f0; font-size: 14px; font-weight: 600; padding: 12px; cursor: pointer; width: 100%; font-family: inherit; }
        .hdr { background: #0d0d18; border-bottom: 1px solid #1F2A36; position: sticky; top: 0; z-index: 30; }
        .hdr-in { max-width: ${PAGE_MAX_WIDTH}px; margin: 0 auto; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .user-chip { display: flex; align-items: center; gap: 10px; background: #111820; border: 1px solid #1F2A36; border-radius: 999px; padding: 5px 14px 5px 5px; cursor: pointer; font-family: inherit; color: #fff; }
        .user-chip:hover { border-color: #2EE66B; }
        .user-avatar { width: 32px; height: 32px; border-radius: 50%; background: #2EE66B; color: #0A0F14; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 15px; flex: none; }
        .user-menu { position: absolute; right: 0; top: calc(100% + 8px); min-width: 170px; background: #111820; border: 1px solid #1F2A36; border-radius: 12px; padding: 6px; box-shadow: 0 12px 30px rgba(0,0,0,.5); }
        .user-menu button { display: block; width: 100%; text-align: left; background: none; border: none; color: #C9D1D9; font-family: inherit; font-size: 14px; font-weight: 600; padding: 9px 12px; border-radius: 8px; cursor: pointer; }
        .user-menu button:hover { background: #1a2430; color: #fff; }
        .user-menu button.out { color: #f87171; border-top: 1px solid #1F2A36; border-radius: 0 0 8px 8px; margin-top: 4px; }
        .tabbar { background: #0d0d18; border-bottom: 1px solid #1a1a2e; }
        .tabbar-in { max-width: ${PAGE_MAX_WIDTH}px; margin: 0 auto; padding: 0 16px; position: relative; }
        .tabbar-in::after { content: ""; position: absolute; top: 0; right: 16px; bottom: 0; width: 28px; pointer-events: none; background: linear-gradient(90deg, rgba(13,13,24,0), #0d0d18); }
        .tabbar-scroll { display: flex; gap: 8px; overflow-x: auto; padding: 10px 24px 10px 0; scrollbar-width: none; }
        .tabbar-scroll::-webkit-scrollbar { display: none; }
        .nav-tab { display: inline-flex; align-items: center; gap: 8px; flex: none; background: #111820; border: 1px solid #1F2A36; border-radius: 999px; color: #C9D1D9; cursor: pointer; font-family: inherit; font-size: 14px; font-weight: 600; padding: 8px 16px; transition: all 0.15s; white-space: nowrap; }
        .nav-tab:hover { border-color: #2EE66B; color: #fff; }
        .nav-tab.gold { border-color: #F5C518; color: #F5C518; }
        .nav-tab.gold:hover { border-color: #F5C518; color: #ffd84d; }
        .nav-tab.active, .nav-tab.active:hover { background: #2EE66B; border-color: #2EE66B; color: #0A0F14; box-shadow: 0 0 12px rgba(46,230,107,0.35); }
        .tab-count { background: #2EE66B; color: #0A0F14; border-radius: 999px; min-width: 18px; height: 18px; padding: 0 5px; font-size: 11px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
        .nav-tab.active .tab-count { background: #0A0F14; color: #2EE66B; }
        @media (max-width: 480px) {
          .brand-tag { display: none; }
          .user-chip { padding: 0; border: none; background: none; }
          .user-chip .user-text { display: none; }
        }
        .comp-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .comp-card { background: #111820; border: 1px solid #1f2a35; border-radius: 14px; color: #f2f5f7; cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 700; padding: 14px 6px 12px; text-align: center; transition: border-color 0.15s; }
        .comp-card img { width: 34px; height: 34px; object-fit: contain; display: block; margin: 0 auto 8px; }
        .comp-card.active { border-color: #2EE66B; background: #2EE66B0d; }
        .comp-more { background: #111820; border: 1px solid #1f2a35; border-radius: 14px; color: #8b98a5; cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 700; margin-top: 10px; padding: 12px; width: 100%; }
        .tag { display: inline-block; border-radius: 6px; font-size: 12px; font-weight: 700; padding: 4px 10px; text-transform: uppercase; }
        .player-chip { background: #1a1a28; border: 1px solid #2a2a40; border-radius: 6px; font-size: 12px; padding: 5px 10px; color: #ccc; }
        .spinner { width: 36px; height: 36px; border: 3px solid #1e1e30; border-top: 3px solid #4ade80; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .reveal-box { background: linear-gradient(135deg, #0d1f0d, #0f1a2e); border: 1px solid #2a3a2a; border-radius: 16px; padding: 24px; }
        .history-row { background: #0f0f1a; border: 1px solid #1a1a2a; border-radius: 10px; padding: 12px 14px; }
        .badge-card { background: #13131f; border: 1px solid #1e1e30; border-radius: 12px; padding: 16px 10px; text-align: center; }
        .badge-card.locked { opacity: 0.35; filter: grayscale(1); }
        .copy-btn { background: #4ade80; border: none; border-radius: 8px; color: #0a0f0a; cursor: pointer; font-family: inherit; font-size: 14px; font-weight: 800; padding: 12px 24px; width: 100%; transition: opacity 0.2s; }
        .log-input { background: #1a1a24; border: 1.5px solid #2a2a3a; border-radius: 6px; color: #f0f0f0; font-size: 13px; padding: 6px 10px; width: 80px; outline: none; font-family: inherit; text-align: center; }
        .league-btn { background: #1a1a24; border: 1.5px solid #2a2a3a; border-radius: 20px; color: #e2e8f0; cursor: pointer; font-family: inherit; font-size: 12px; font-weight: 600; padding: 7px 14px; transition: all 0.12s; white-space: nowrap; }
        .league-btn.active { background: #4ade8018; border-color: #4ade80; color: #4ade80; }
        .fixture-row { background: #111820; border: 1px solid #1f2a35; border-radius: 14px; padding: 10px 14px; cursor: pointer; transition: border-color 0.15s; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .fixture-row:hover { border-color: #4ade80; }
        .fixture-row.selected { border-color: #4ade80; background: #4ade8008; }
        .fx-mob-only, .fx-sticky { display: none; }
        .fx-list-desk { max-height: 320px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
        @media (max-width: 480px) {
          html, body { overflow-x: hidden; }
          html { scroll-padding-top: 72px; }
          .hdr-in { padding: 10px 16px; }
          .brand-logo { width: 40px !important; height: 40px !important; }
          .user-avatar { width: 36px; height: 36px; }
          .card.step1 { background: none; border: none; padding: 0; }
          .fx-list-desk, .fx-desk-btn, .fx-desk-search { display: none !important; }
          .fx-mob-only { display: block; }
          .fx-list-mob { padding-bottom: 100px; }
          .fx-search { position: relative; margin-bottom: 4px; }
          .fx-search svg { position: absolute; left: 14px; top: 13px; pointer-events: none; }
          .fx-search input { width: 100%; height: 44px; border-radius: 12px; background: #111820; border: 1px solid #1F2A36; color: #fff; font-family: inherit; font-size: 14px; padding: 0 14px 0 42px; outline: none; }
          .fx-search input::placeholder { color: #8B98A5; }
          .fx-search input:focus { border-color: #2EE66B; }
          .fx-group { display: flex; align-items: center; gap: 8px; margin: 16px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #8B98A5; font-weight: 700; min-width: 0; }
                    .fx-group .fx-gname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
          .fx-pill { margin-left: auto; flex: none; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 2px 8px; border-radius: 999px; background: rgba(46,230,107,0.12); color: #2EE66B; }
          .fx-card { position: relative; background: #111820; border: 1px solid #1F2A36; border-radius: 14px; padding: 12px 14px; margin-bottom: 8px; cursor: pointer; transition: background .15s; min-width: 0; overflow-wrap: anywhere; }
          .fx-card:active { background: #16212c; }
          .fx-card.selected { border: 1.5px solid #2EE66B; background: rgba(46,230,107,0.06); padding: 11.5px 13.5px; }
          .fx-card.locked { opacity: 0.45; cursor: default; }
          .fx-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: #8B98A5; margin-bottom: 4px; }
          .fx-top b { color: #fff; font-weight: 800; }
          .fx-pts { font-size: 11px; font-weight: 600; color: #8B98A5; margin-top: 8px; }
          .fx-team { display: flex; align-items: center; gap: 10px; min-width: 0; font-size: 15px; font-weight: 600; color: #fff; margin-top: 8px; }
          .fx-team span.fx-tn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
          .fx-card.selected .fx-team { padding-right: 34px; }
          .fx-check { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); width: 22px; height: 22px; border-radius: 50%; background: #2EE66B; display: flex; align-items: center; justify-content: center; }
          .fx-sticky { display: block; position: fixed; left: 0; right: 0; bottom: 0; z-index: 25; padding: 28px 16px calc(12px + env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(10,10,15,0), #0a0a0f 45%); pointer-events: none; }
          .fx-sticky button { pointer-events: auto; width: 100%; height: 52px; border: none; border-radius: 14px; background: #2EE66B; color: #0A0F14; font-family: inherit; font-size: 16px; font-weight: 800; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0 16px; box-shadow: 0 0 22px rgba(46,230,107,0.35); cursor: pointer; }
          .fx-sticky button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
          .fx-sticky button:disabled { background: #1F2A36; color: #8B98A5; box-shadow: none; cursor: default; }
        }
        .step-dot { width: 8px; height: 8px; border-radius: 50%; background: #1a1a2a; transition: background 0.2s; }
        .step-dot.active { background: #4ade80; }
        .step-dot.done { background: #22c55e; }
      `}</style>
      <div className="hdr">
        <div className="hdr-in">
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <img src="/deep433.jpg" alt="Deep433" style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover", border: "2px solid #2EE66B", flex: "none" }} />
            <div>
              <div style={{ fontSize: 22, fontWeight: 900, color: "#fff", letterSpacing: 0.5, lineHeight: 1 }}>DEEP<span style={{ color: "#2EE66B" }}>433</span></div>
              <div className="brand-tag" style={{ fontSize: 10, color: "#8b98a5", marginTop: 3, lineHeight: 1.3 }}>Football Intelligence.<br />Predictions. Analysis</div>
            </div>
          </div>
          {session ? (
            <div data-user-menu style={{ position: "relative" }}>
              <button className="user-chip" onClick={() => setUserMenuOpen(o => !o)} aria-haspopup="menu" aria-expanded={userMenuOpen}>
                <span className="user-avatar">{(username || "?").trim().charAt(0).toUpperCase()}</span>
                <span className="user-text" style={{ textAlign: "left", lineHeight: 1.15 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 800, color: "#fff" }}>{username || "Player"}</span>
                  {rank && <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#2EE66B" }}>{rank.icon} {rank.name}</span>}
                </span>
              </button>
              {userMenuOpen && (
                <div className="user-menu" role="menu">
                  <button role="menuitem" onClick={() => { setTab("badges"); setUserMenuOpen(false); }}>Profile</button>
                  <button role="menuitem" onClick={() => { setTab("history"); setUserMenuOpen(false); }}>History</button>
                  <button role="menuitem" onClick={() => { setShowPwPanel(true); setUserMenuOpen(false); }}>Change password</button>
                  <button role="menuitem" className="out" onClick={() => { setUserMenuOpen(false); signOut(); }}>Sign out</button>
                </div>
              )}
            </div>
          ) : (
            <button onClick={() => setGuestMode(false)} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, padding: "5px 12px" }}>Sign In</button>
          )}
        </div>
      </div>
      <div className="tabbar">
        <div className="tabbar-in">
          <div className="tabbar-scroll">
            {TABS.map(t => {
              const histCount = t.id === "history" ? history.filter(h => new Date(h.created_at) >= COUNTER_ROUND_START).length : 0;
              return (
                <button key={t.id} className={`nav-tab${t.id === "history" && tab !== "history" ? " gold" : ""}${tab === t.id ? " active" : ""}`} onClick={() => setTab(t.id)}>
                  <NavIcon name={t.icon} />
                  {t.label}
                  {histCount > 0 && <span className="tab-count">{histCount}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {/* Prize banner. Display only. Headline and amounts come from PRIZE_HEADLINE / PRIZE_AMOUNTS near the top of this file. */}
      {tab === "predict" && step === 1 && (
        <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "16px 16px 0" }}>
          <style>{`
            .pz-card { position: relative; overflow: hidden; width: 100%; border-radius: 18px; padding: 18px; border: 1px solid rgba(46,230,107,0.35); background: radial-gradient(ellipse at 50% 62%, rgba(245,197,24,0.10), transparent 60%), linear-gradient(135deg, #0F2A1A, #0A1510); font-family: 'Inter','Helvetica Neue',sans-serif; }
            .pz-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
            .pz-eyebrow { display: flex; align-items: center; gap: 6px; min-width: 0; color: #F5C518; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; }
            .pz-link { flex: none; background: none; border: none; padding: 0; color: #2EE66B; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
            .pz-h { margin: 8px 0 0; color: #fff; font-size: clamp(17px, 5.4vw, 22px); font-weight: 800; line-height: 1.2; white-space: normal; overflow-wrap: anywhere; }
            .pz-h b { color: #F5C518; font-weight: 800; }
            .pz-sub { margin-top: 4px; color: #A9B4C0; font-size: 13px; }
            .pz-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
            .pz-chip { font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 999px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.10); color: #fff; white-space: nowrap; }
            .pz-chip b { color: #2EE66B; font-weight: 700; }
            .pz-podium { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; align-items: end; margin-top: 18px; padding-top: 14px; }
            .pz-block { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; border-radius: 14px; padding: 12px 4px; min-width: 0; text-align: center; }
            .pz-circle { display: flex; align-items: center; justify-content: center; border-radius: 50%; color: #14100a; margin-bottom: 6px; flex: none; }
            .pz-title { max-width: 100%; font-weight: 800; line-height: 1.3; padding-bottom: 1px; white-space: nowrap; letter-spacing: -0.2px; -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
            .pz-pos { font-size: 11px; color: #A9B4C0; }
            .pz-amt { font-weight: 800; color: #fff; }
            .pz-crown { position: absolute; top: 6px; left: 50%; transform: translateX(-50%); color: #FFD54A; filter: drop-shadow(0 0 6px rgba(245,197,24,0.6)); }
            .pz-shimmer { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(105deg, transparent 35%, rgba(255,226,130,0.22) 50%, transparent 65%); transform: translateX(-120%); animation: pz-sweep 4s ease-in-out infinite; }
            @keyframes pz-sweep { 0%, 60% { transform: translateX(-120%); } 100% { transform: translateX(120%); } }
            @media (prefers-reduced-motion: reduce) { .pz-shimmer { animation: none; display: none; } }
            .pz-rest { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
            .pz-pill { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 12px; background: rgba(255,255,255,0.04); border: 1px solid #1F2A36; min-width: 0; }
            .pz-num { flex: none; width: 22px; height: 22px; border-radius: 50%; background: #3b82f6; color: #fff; font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
            .pz-pill span.l { font-size: 12px; color: #A9B4C0; }
            .pz-pill span.a { margin-left: auto; font-size: 14px; font-weight: 800; color: #fff; }
          `}</style>
          <div className="pz-card">
            <div className="pz-top">
              <div className="pz-eyebrow"><span style={{ color: "#F5C518", display: "inline-flex" }}><NavIcon name="trophy" size={20} /></span>{PRIZE_EYEBROW}</div>
              <button className="pz-link" onClick={() => setTab("leaderboard")}>See board →</button>
            </div>
            <h2 className="pz-h"><b>{PRIZE_POOL}</b> {PRIZE_HEADLINE_REST}</h2>
            <div className="pz-sub">{PRIZE_SUBLINE}</div>
            <div className="pz-chips">
              {SCORING_CHIPS.map(([label, pts]) => <span key={label} className="pz-chip">{label} <b>{pts}</b></span>)}
            </div>
            {PRIZE_AMOUNTS && (() => {
              const podium = [
                { i: 1, pos: "2nd", h: 130, icon: "brain", circle: 40, grad: "linear-gradient(135deg,#E6EBF0,#9AA5B1)", text: "linear-gradient(180deg,#F1F4F7,#9AA5B1)", border: "1px solid rgba(200,208,218,0.55)", bg: "rgba(200,208,218,0.06)", ts: 13, as: 18 },
                { i: 0, pos: "1st", h: 150, icon: "zap", circle: 44, grad: "linear-gradient(135deg,#FFD54A,#F5A300)", text: "linear-gradient(180deg,#FFE27A,#F5A300)", border: "1.5px solid #F5C518", bg: "rgba(245,197,24,0.08)", ts: 14, as: 20, first: true },
                { i: 2, pos: "3rd", h: 124, icon: "target", circle: 38, grad: "linear-gradient(135deg,#E39A5B,#A0582A)", text: "linear-gradient(180deg,#EDB07C,#B8743A)", border: "1px solid rgba(205,127,50,0.55)", bg: "rgba(205,127,50,0.06)", ts: 13, as: 18 },
              ];
              return (
                <div className="pz-podium">
                  {podium.map(p => (
                    <div key={p.pos} className="pz-block" style={{ height: p.h, border: p.border, background: p.bg, paddingTop: p.first ? 26 : 12 }}>
                      {p.first && <><span className="pz-shimmer" aria-hidden="true" /><span className="pz-crown"><NavIcon name="crown" size={18} /></span></>}
                      <div className="pz-circle" style={{ width: p.circle, height: p.circle, background: p.grad, boxShadow: p.first ? "0 0 16px rgba(245,197,24,0.55)" : "none" }}><NavIcon name={p.icon} size={p.first ? 22 : 20} /></div>
                      <div className="pz-title" style={{ fontSize: `min(${p.ts}px, 3.6vw)`, backgroundImage: p.text }}>{PRIZE_TITLES[p.i]}</div>
                      <div className="pz-pos">{p.pos}</div>
                      <div className="pz-amt" style={{ fontSize: p.as }}>{PRIZE_AMOUNTS[p.i]}</div>
                    </div>
                  ))}
                </div>
              );
            })()}
            {PRIZE_AMOUNTS && (
              <div className="pz-rest">
                {[3, 4].map(i => (
                  <div key={i} className="pz-pill"><span className="pz-num">{i + 1}</span><span className="l">{i + 1}th</span><span className="a">{PRIZE_AMOUNTS[i]}</span></div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Prediction counter: how many curated leaderboard predictions this player has
          made towards the 30 cap. Display only. Same count the cap itself uses. */}
      {tab === "predict" && session && new Date() > WEEKLY_ROUND_END && (
        <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "12px 16px 0" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, background: "#111820", border: "1px solid #1F2A36", borderRadius: 14, padding: 14 }}>
            <span style={{ color: "#F5C518", display: "inline-flex", marginTop: 1 }}><NavIcon name="clock" size={20} /></span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: "#F5C518" }}>Season League: not open yet</div>
              <div style={{ fontSize: 13, color: "#A9B4C0", marginTop: 3 }}>The Season League ran from January to May. Euro matches below are open now.</div>
            </div>
          </div>
        </div>
      )}
      {tab === "predict" && session && curatedBadgeKeys.size > 0 && new Date() <= WEEKLY_ROUND_END && (() => {
        const made = history.filter(h =>
          new Date(h.created_at) >= COUNTER_ROUND_START &&
          curatedBadgeKeys.has(`${(h.home_team || "").trim().toLowerCase()}|${(h.away_team || "").trim().toLowerCase()}`)
        ).length;
        const shown = Math.min(made, SEASON_PREDICTION_CAP);
        const left = Math.max(0, SEASON_PREDICTION_CAP - made);
        const colour = left === 0 ? "#f87171" : left <= 5 ? "#fbbf24" : "#4ade80";
        return (
          <div style={{ background: "#0d0d18", borderBottom: "1px solid #1a1a2e", padding: "10px 16px" }}>
            <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div style={{ fontSize: "clamp(18px, 5.4vw, 22px)", fontWeight: 900, color: colour, letterSpacing: -0.3, whiteSpace: "nowrap" }}>{made} / {SEASON_PREDICTION_CAP} predicted</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8", whiteSpace: "nowrap" }}>
                  {left} left
                </div>
              </div>
              <div style={{ height: 4, background: "#1a1a2e", borderRadius: 3, marginTop: 6, overflow: "hidden" }}>
                <div style={{ width: `${(shown / SEASON_PREDICTION_CAP) * 100}%`, height: "100%", background: colour, borderRadius: 3, transition: "width .3s" }} />
              </div>
              {/* Display only: change this text when a new round starts. */}
              <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", marginTop: 5 }}>{WEEKLY_ROUND_LABEL}</div>
            </div>
          </div>
        );
      })()}
      {/* European leaderboard counter: predictions made on curated Champions League / Europa League matches. Display only. */}
      {tab === "predict" && session && euroBadgeKeys.size > 0 && (() => {
        const made = history.filter(h =>
          new Date(h.created_at) >= EURO_START_DATE &&
          euroBadgeKeys.has(`${(h.home_team || "").trim().toLowerCase()}|${(h.away_team || "").trim().toLowerCase()}`)
        ).length;
        const shown = Math.min(made, 30);
        const left = Math.max(0, 30 - made);
        const colour = left === 0 ? "#f87171" : left <= 5 ? "#fbbf24" : "#4ade80";
        return (
          <div style={{ background: "#0d0d18", borderBottom: "1px solid #1a1a2e", padding: "10px 16px" }}>
            <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: colour, letterSpacing: -0.3 }}>🇪🇺 {shown} of 30 predicted</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8" }}>
                  {left === 0 ? "All 30 Euro picks made" : `${left} left on the Euro board`}
                </div>
              </div>
              <div style={{ height: 6, background: "#1a1a2e", borderRadius: 3, marginTop: 6, overflow: "hidden" }}>
                <div style={{ width: `${(shown / 30) * 100}%`, height: "100%", background: colour, borderRadius: 3, transition: "width .3s" }} />
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#a5b4fc", marginTop: 5 }}>{EURO_ROUND_LABEL}</div>
              <div style={{ fontSize: 11, fontWeight: 600, color: "#94a3b8", marginTop: 3 }}>Champions League and Europa League matches only. This is a separate board from the weekly league, with its own 30 predictions. Both run side by side.</div>
            </div>
          </div>
        );
      })()}
      {/* One-time prompt to set a display name — predictions were only ever
          linked to an internal user ID, meaningless on a public leaderboard.
          Shown until the user actually sets one, then never again. */}
      {session && !username && (
        <div style={{ background: "#1a1400", borderBottom: "1px solid #4ade8033", padding: "10px 20px" }}>
          <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, color: "#fbbf24", fontWeight: 700 }}>Set a display name to appear on the leaderboard:</span>
            <input
              value={usernameDraft}
              onChange={e => setUsernameDraft(e.target.value)}
              placeholder="Your name..."
              style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 13, padding: "5px 10px", outline: "none", fontFamily: "inherit" }}
            />
            <button onClick={() => saveUsername(usernameDraft)} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "5px 12px" }}>Save</button>
            {usernameError && (
              <div style={{ width: "100%", fontSize: 12, color: "#f87171", fontWeight: 600 }}>{usernameError}</div>
            )}
          </div>
        </div>
      )}
      {liveData.filter(f => f.status === "live").length > 0 && (
        <div style={{ background: "#0f0f0f", borderBottom: "1px solid #1a0000" }}>
          {liveData.filter(f => f.status === "live").map(f => (
            <div key={f.fixtureId}>
              <div
                onClick={() => setExpandedLive(expandedLive === f.fixtureId ? null : f.fixtureId)}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", cursor: "pointer", maxWidth: PAGE_MAX_WIDTH, margin: "0 auto" }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                  <div style={{ width: 7, height: 7, borderRadius: "50%", background: "#ef4444", animation: "pulse 1.5s infinite" }} />
                  <span style={{ fontSize: 14, color: "#ef4444", fontWeight: 700 }}>{getTimeLabel(f.statusRaw, f.elapsed)}</span>
                </div>
                <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", flex: 1 }}>
                  {f.home} <span style={{ color: "#4ade80" }}>{f.score.home ?? 0}</span>
                  <span style={{ color: "#e2e8f0", margin: "0 4px" }}>-</span>
                  <span style={{ color: "#4ade80" }}>{f.score.away ?? 0}</span> {f.away}
                </span>
                {f.possession?.home && (
                  <span style={{ fontSize: 13, color: "#e2e8f0" }}>⚽ {f.possession.home}</span>
                )}
                <span style={{ fontSize: 13, color: "#e2e8f0" }}>{expandedLive === f.fixtureId ? "▲" : "▼"}</span>
              </div>
              {expandedLive === f.fixtureId && (
                <div style={{ background: "#0a0a0a", borderTop: "1px solid #1a1a1a", padding: "12px 16px", maxWidth: PAGE_MAX_WIDTH, margin: "0 auto" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 8, alignItems: "center", marginBottom: 12 }}>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0", marginBottom: 4 }}>{f.home}</div>
                      <div style={{ fontSize: 36, fontWeight: 900, color: "#4ade80" }}>{f.score.home ?? 0}</div>
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 14, color: "#ef4444", fontWeight: 700, marginBottom: 4 }}>🔴 LIVE</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: "#ef4444" }}>{getTimeLabel(f.statusRaw, f.elapsed)}</div>
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0", marginBottom: 4 }}>{f.away}</div>
                      <div style={{ fontSize: 36, fontWeight: 900, color: "#f59e0b" }}>{f.score.away ?? 0}</div>
                    </div>
                  </div>
                  {f.possession?.home && (
                    <div style={{ marginBottom: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#e2e8f0", marginBottom: 4 }}>
                        <span style={{ color: "#4ade80", fontWeight: 700 }}>{f.possession.home}</span>
                        <span style={{ color: "#e2e8f0" }}>Possession</span>
                        <span style={{ color: "#f59e0b", fontWeight: 700 }}>{f.possession.away}</span>
                      </div>
                      <div style={{ display: "flex", height: 6, borderRadius: 3, overflow: "hidden" }}>
                        <div style={{ width: f.possession.home, background: "#4ade80" }} />
                        <div style={{ flex: 1, background: "#f59e0b" }} />
                      </div>
                    </div>
                  )}
                  {(f.cards?.home?.yellow > 0 || f.cards?.away?.yellow > 0 || f.cards?.home?.red > 0 || f.cards?.away?.red > 0) && (
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12, fontSize: 15 }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        {Array.from({ length: f.cards?.home?.yellow || 0 }).map((_, i) => <span key={i}>🟨</span>)}
                        {Array.from({ length: f.cards?.home?.red || 0 }).map((_, i) => <span key={i}>🟥</span>)}
                      </div>
                      <div style={{ fontSize: 13, color: "#e2e8f0" }}>Cards</div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {Array.from({ length: f.cards?.away?.yellow || 0 }).map((_, i) => <span key={i}>🟨</span>)}
                        {Array.from({ length: f.cards?.away?.red || 0 }).map((_, i) => <span key={i}>🟥</span>)}
                      </div>
                    </div>
                  )}
                  {f.events?.length > 0 && (
                    <div style={{ borderTop: "1px solid #1a1a1a", paddingTop: 10 }}>
                      <div style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Match Events</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 240, overflowY: "auto" }}>
                        {[...f.events].reverse().map((e, i) => (
                          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15 }}>
                            <span style={{ color: "#e2e8f0", minWidth: 32, fontWeight: 700, fontSize: 14 }}>{e.minute}{e.extra}'</span>
                            <span style={{ fontSize: 17 }}>{e.icon}</span>
                            <span style={{ color: "#f0f0f0", fontWeight: 600, flex: 1 }}>{e.label}</span>
                            <span style={{ color: "#444", fontSize: 13 }}>{e.team?.split(" ").slice(-1)[0]}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`}</style>
        </div>
      )}
      <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "20px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
        {tab === "predict" && (
          <>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              {[1,2,3].map(s => <div key={s} className={`step-dot${step === s ? " active" : step > s ? " done" : ""}`} />)}
            </div>
            {step === 1 && (
              <div className="card step1">
                {userRole !== "admin" && (
                  <div style={{ fontSize: 12, color: "#C9D1D9", background: "#2EE66B0d", border: "1px solid #2EE66B33", borderRadius: 10, padding: "9px 12px", marginBottom: 16 }}>
                    🏅 Season League: only Deep433 curated matches are open, with up to 100 predictions across the season. Each match opens on match day (UK time) and closes at kick-off. If you can't see a match yet, it hasn't opened. Check back on match day.
                  </div>
                )}
                {userRole === "admin" && (<>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <div style={{ fontSize: 15, color: "#fff", fontWeight: 900, textTransform: "uppercase", letterSpacing: 0.4 }}>Choose a competition</div>
                  <div style={{ display: "flex", gap: 14, fontSize: 12, fontWeight: 700 }}>
                    <button onClick={() => setShowMoreComps(false)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: showMoreComps ? "#8b98a5" : "#2EE66B", textDecoration: showMoreComps ? "none" : "underline", textUnderlineOffset: 4 }}>Popular</button>
                    <button onClick={() => setShowMoreComps(true)} style={{ background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: showMoreComps ? "#2EE66B" : "#8b98a5", textDecoration: showMoreComps ? "underline" : "none", textUnderlineOffset: 4 }}>More ⌄</button>
                  </div>
                </div>
                <div className="comp-grid">
                  {LEAGUES.filter(l => showMoreComps || POPULAR_LEAGUE_IDS.includes(l.id) || l.id === selectedLeague).map(l => (
                    <button key={l.id} className={`comp-card${selectedLeague === l.id ? " active" : ""}`}
                      onClick={() => { setSelectedLeague(l.id); setHomeTeam(""); setAwayTeam(""); setFixtureSearch(""); }}>
                      <div style={{ marginBottom: 8 }}><CompLogo src={LEAGUE_LOGOS[l.id]} label={l.short} size={40} /></div>
                      {l.short}
                    </button>
                  ))}
                </div>
                {!showMoreComps && (
                  <button className="comp-more" onClick={() => setShowMoreComps(true)}>⌄ More competitions ({LEAGUES.length - POPULAR_LEAGUE_IDS.length})</button>
                )}
                <div style={{ height: 20 }} />
                </>)}
                {/* Featured match: the next curated leaderboard match in the chosen competition, else the next match. Display only. */}
                {(() => {
                  const keyOf = f => `${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`;
                  const upcoming = fixtures
                    .filter(f => f.kickoff && new Date(f.kickoff) > new Date() && !hasExistingPrediction(f.home, f.away) && getMatchStatus(f.home, f.away) !== "finished" && getMatchStatus(f.home, f.away) !== "live")
                    .sort((x, y) => new Date(x.kickoff) - new Date(y.kickoff));
                  const feat = upcoming.find(f => curatedBadgeKeys.has(keyOf(f)) || euroBadgeKeys.has(keyOf(f)) || mondayBadgeKeys.has(keyOf(f)) || dailyBadgeKeys.has(keyOf(f))) || upcoming[0];
                  if (!feat) return null;
                  const k = new Date(feat.kickoff);
                  const dayTxt = k.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).replace(",", "");
                  const timeTxt = k.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
                  const predicted = hasExistingPrediction(feat.home, feat.away);
                  const crest = (logo, name) => logo
                    ? <img src={logo} alt="" style={{ width: 52, height: 52, objectFit: "contain" }} />
                    : <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#1a2430", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 14 }}>{(name || "?").slice(0, 3).toUpperCase()}</div>;
                  return (
                    <div style={{ background: "#111820", border: "1.5px solid #2EE66B", borderRadius: 14, padding: 14, boxShadow: "0 0 24px rgba(46,230,107,.08)", marginBottom: 20 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span style={{ background: "#2EE66B", color: "#04120a", fontSize: 10, fontWeight: 900, borderRadius: 6, padding: "5px 8px", letterSpacing: 0.4, whiteSpace: "nowrap", flex: "none" }}>FEATURED MATCH</span>
                        <span style={{ fontSize: 10.5, color: "#8b98a5", textAlign: "right" }}>📅 {dayTxt} • {timeTxt}</span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", margin: "18px 0 14px", textAlign: "center" }}>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 14 }}>{crest(feat.homeLogo, feat.home)}{feat.home}</div>
                        <div style={{ color: "#8b98a5", fontWeight: 800, fontSize: 13, padding: "0 8px" }}>VS</div>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, fontWeight: 800, fontSize: 14 }}>{crest(feat.awayLogo, feat.away)}{feat.away}</div>
                      </div>
                      {(curatedBadgeKeys.has(keyOf(feat)) || euroBadgeKeys.has(keyOf(feat)) || mondayBadgeKeys.has(keyOf(feat)) || dailyBadgeKeys.has(keyOf(feat))) && (
                        <div style={{ textAlign: "center", fontSize: 11, fontWeight: 800, color: curatedBadgeKeys.has(keyOf(feat)) ? "#fbbf24" : dailyBadgeKeys.has(keyOf(feat)) && !euroBadgeKeys.has(keyOf(feat)) ? "#5eead4" : mondayBadgeKeys.has(keyOf(feat)) && !euroBadgeKeys.has(keyOf(feat)) ? "#c4b5fd" : "#818cf8" }}>
                          {curatedBadgeKeys.has(keyOf(feat)) ? "🏅 CURATED · Leaderboard match" : euroBadgeKeys.has(keyOf(feat)) ? "🇪🇺 CURATED · Euro board match" : dailyBadgeKeys.has(keyOf(feat)) ? "📅 CURATED · Daily match" : "🌙 CURATED · Monday Night match"}
                        </div>
                      )}
                      <button
                        disabled={predicted}
                        onClick={() => { selectFixture(feat); goToStep2(feat); }}
                        style={{ width: "100%", marginTop: 12, background: predicted ? "#1a2430" : "#2EE66B", color: predicted ? "#8b98a5" : "#04120a", border: "none", borderRadius: 12, padding: 14, fontWeight: 900, fontSize: 15, cursor: predicted ? "default" : "pointer", fontFamily: "inherit" }}
                      >
                        {predicted ? "✅ Already predicted" : "🧠 Make Your Prediction →"}
                      </button>
                    </div>
                  );
                })()}
                <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Live &amp; Upcoming</div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#4ade80", background: "#4ade8018", border: "1px solid #4ade8033", borderRadius: 5, padding: "2px 7px" }}>Exact score 5</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#818cf8", background: "#818cf818", border: "1px solid #818cf833", borderRadius: 5, padding: "2px 7px" }}>Outcome 3</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#fbbf24", background: "#fbbf2418", border: "1px solid #fbbf2433", borderRadius: 5, padding: "2px 7px" }}>Over/Under +1</span>
                </div>
                <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 12 }}>
                  {userRole === "admin"
                    ? "Pick a league above, then choose a match marked 🏅 Leaderboard to play for the prize. Select it from the list so your prediction is recognised and scored."
                    : "Pick a match to predict. Every match counts towards the leaderboard."}
                </div>
                {(() => {
                  const live = (premiumDb ?? PREMIUM_MATCHES).filter(m => m.kickoff && new Date(m.kickoff).getTime() > Date.now() - 150 * 60000 && (userRole === "admin" || Date.now() >= premiumRevealMs(m.kickoff))).sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
                  if (live.length === 0) return null;
                  return live.map((m, i) => {
                    const k = new Date(m.kickoff);
                    const when = `${k.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${k.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
                    return (
                      <div key={i} style={{ background: "linear-gradient(180deg, rgba(245,197,24,0.10), rgba(245,197,24,0.03))", border: "1.5px solid #F5C518", borderRadius: 14, padding: 14, marginBottom: 16, boxShadow: "0 0 22px rgba(245,197,24,0.10)", minWidth: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <span style={{ background: "#F5C518", color: "#1a1300", fontSize: 10, fontWeight: 900, borderRadius: 6, padding: "4px 8px", letterSpacing: 0.5, whiteSpace: "nowrap", flex: "none" }}>⭐ PREMIUM MATCH</span>
                          <span style={{ fontSize: 11, color: "#8b98a5", textAlign: "right" }}>{when}{m.league ? ` · ${m.league}` : ""}</span>
                        </div>
                        {userRole === "admin" && Date.now() < premiumRevealMs(m.kickoff) && (
                          <div style={{ marginTop: 10, fontSize: 11, fontWeight: 800, color: "#fbbf24", background: "#fbbf2418", border: "1px solid #fbbf2455", borderRadius: 6, padding: "4px 8px", display: "inline-block" }}>👁 Admin preview. Players see this from 06:00 UK on matchday.</div>
                        )}
                        <div style={{ marginTop: 12, fontSize: 16, fontWeight: 700, color: "#fff", overflowWrap: "anywhere" }}>{m.home} <span style={{ color: "#8b98a5", fontWeight: 600 }}>vs</span> {m.away}</div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: "#F5C518", background: "#F5C51822", border: "1px solid #F5C51855", borderRadius: 6, padding: "3px 8px" }}>Exact score {PREMIUM_POINTS.exact} pts</span>
                          <span style={{ fontSize: 11, fontWeight: 800, color: "#F5C518", background: "#F5C51822", border: "1px solid #F5C51855", borderRadius: 6, padding: "3px 8px" }}>Outcome {PREMIUM_POINTS.outcome} pts</span>
                          <span style={{ fontSize: 11, fontWeight: 800, color: "#F5C518", background: "#F5C51822", border: "1px solid #F5C51855", borderRadius: 6, padding: "3px 8px" }}>Over/Under {PREMIUM_POINTS.ou} pts</span>
                        </div>
                        <div style={{ fontSize: 12, color: "#C9D1D9", marginTop: 10 }}>Predict Premium on X for {PREMIUM_POINTS.exact}, {PREMIUM_POINTS.outcome} and {PREMIUM_POINTS.ou} points. Drop your scoreline in the comments before kickoff.</div>
                        <a href={m.xUrl || X_PROFILE_URL} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", justifyContent: "center", marginTop: 12, height: 44, borderRadius: 12, background: "#F5C518", color: "#1a1300", fontWeight: 800, fontSize: 14, textDecoration: "none" }}>Predict Premium on X →</a>
                      </div>
                    );
                  });
                })()}
                <div className="fx-search fx-mob-only">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B98A5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                  <input placeholder="Search team…" value={fixtureSearch} onChange={e => setFixtureSearch(e.target.value)} />
                </div>
                <input className="search-input fx-desk-search" placeholder="🔍 Search team..." value={fixtureSearch} onChange={e => setFixtureSearch(e.target.value)} style={{ marginBottom: 12 }} />
                {fixturesLoading && (
                  <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "20px 0" }}>Loading fixtures...</div>
                )}
                {!fixturesLoading && openFixtures.length === 0 && (
                  <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14, padding: "20px 0" }}>{fixtures.length > 0 ? "✅ You've predicted every open match. See History for your picks, and check back for the next matchday." : userRole === "admin" ? "No upcoming fixtures found for this competition" : hiddenUntilMatchday > 0 ? "Today's matches open at midnight UK time on matchday. Check back then, and join the Premium match on X in the meantime." : "No curated matches are open right now. Check back on matchday."}</div>
                )}
                <div className="fx-list-desk">
                  {Object.entries(fixturesByDate).map(([date, dateFixtures]) => (
                    <div key={date}>
                      <div style={{ fontSize: 13, color: date === "Today" ? "#4ade80" : date === "Tomorrow" ? "#f59e0b" : "#444", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6, marginTop: 4 }}>{date}</div>
                      {dateFixtures.map((f, i) => {
                        const status = getMatchStatus(f.home, f.away);
                        const isLocked = status === "finished" || status === "live";
                        return (
                          <div key={i} className={`fixture-row${homeTeam === f.home && awayTeam === f.away ? " selected" : ""}`}
                            onClick={() => { if (!isLocked) selectFixture(f); }}
                            style={{ marginBottom: 5, opacity: isLocked ? 0.4 : 1, cursor: isLocked ? "default" : "pointer" }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                              <img src={f.homeLogo || ""} alt="" style={{ width: 26, height: 26, objectFit: "contain" }} />
                              <span style={{ fontSize: 15, fontWeight: 700, color: "#f0f0f0" }}>{f.home}</span>
                            </div>
                            <div style={{ textAlign: "center", minWidth: 60 }}>
                              {isLocked && status === "finished"
                                ? <span style={{ fontSize: 15, fontWeight: 800, color: "#e2e8f0" }}>{f.score ? `${f.score.home}-${f.score.away}` : "FT"}</span>
                                : status === "live"
                                ? <span style={{ fontSize: 13, color: "#ef4444", fontWeight: 700 }}>🔴 LIVE</span>
                                : <span style={{ fontSize: 13, color: "#e2e8f0" }}>
                                    {new Date(f.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} BST
                                  </span>
                              }
                              <div style={{ fontSize: 12, color: "#8b98a5", marginTop: 2 }}>{f.round}</div>
                              {curatedBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) && (
                                <div style={{ display: "inline-block", fontSize: 10, fontWeight: 900, color: "#fbbf24", background: "#fbbf2418", border: "1px solid #fbbf2466", borderRadius: 6, padding: "2px 7px", marginTop: 4, whiteSpace: "nowrap", letterSpacing: 0.4 }}>🏅 CURATED</div>
                              )}
                              {euroBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) && (
                                <div style={{ display: "inline-block", fontSize: 10, fontWeight: 900, color: "#a5b4fc", background: "#818cf818", border: "1px solid #818cf866", borderRadius: 6, padding: "2px 7px", marginTop: 4, whiteSpace: "nowrap", letterSpacing: 0.4 }}>🇪🇺 CURATED · EURO</div>
                              )}
                              {mondayBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) && (
                                <div style={{ display: "inline-block", fontSize: 10, fontWeight: 900, color: "#c4b5fd", background: "#a855f718", border: "1px solid #a855f766", borderRadius: 6, padding: "2px 7px", marginTop: 4, marginLeft: 4, whiteSpace: "nowrap", letterSpacing: 0.4 }}>🌙 CURATED · MONDAY NIGHT</div>
                              )}
                              {dailyBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) && (
                                <div style={{ display: "inline-block", fontSize: 10, fontWeight: 900, color: "#5eead4", background: "#14b8a618", border: "1px solid #14b8a666", borderRadius: 6, padding: "2px 7px", marginTop: 4, marginLeft: 4, whiteSpace: "nowrap", letterSpacing: 0.4 }}>📅 CURATED · DAILY</div>
                              )}
                              {(curatedBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) || mondayBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) || dailyBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`) || euroBadgeKeys.has(`${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`)) && (
                                <div style={{ fontSize: 10, fontWeight: 600, color: "#8b98a5", marginTop: 4, whiteSpace: "nowrap" }}>{STANDARD_POINTS_LINE}</div>
                              )}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, justifyContent: "flex-end" }}>
                              <span style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0" }}>{f.away}</span>
                              <img src={f.awayLogo || ""} alt="" style={{ width: 26, height: 26, objectFit: "contain" }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                {/* Mobile list: compact cards grouped by competition. Desktop keeps the list above. */}
                <div className="fx-mob-only fx-list-mob">
                  {(() => {
                    const keyOf = f => `${(f.home || "").trim().toLowerCase()}|${(f.away || "").trim().toLowerCase()}`;
                    const isCur = f => curatedBadgeKeys.has(keyOf(f)) || euroBadgeKeys.has(keyOf(f)) || mondayBadgeKeys.has(keyOf(f)) || dailyBadgeKeys.has(keyOf(f));
                    const flat = Object.values(fixturesByDate).flat();
                    const groups = [];
                    flat.forEach(f => {
                      const name = f.round || "Matches";
                      let g = groups.find(x => x.name === name);
                      if (!g) { g = { name, items: [] }; groups.push(g); }
                      g.items.push(f);
                    });
                    return groups.map(g => {
                      const allCur = g.items.every(isCur);
                      const logo = logoForCompetition(g.name);
                      return (
                        <div key={g.name}>
                          <div className="fx-group">
                            <CompLogo src={logo} label={g.name} size={22} />
                            <span className="fx-gname">{g.name}</span>
                            {allCur && <span className="fx-pill">Curated</span>}
                          </div>
                          {g.items.map((f, i) => {
                            const status = getMatchStatus(f.home, f.away);
                            const isLocked = status === "finished" || status === "live";
                            const selected = homeTeam === f.home && awayTeam === f.away;
                            const dl = getDateLabel(f.date);
                            return (
                              <div key={i} className={`fx-card${selected ? " selected" : ""}${isLocked ? " locked" : ""}`}
                                onClick={() => { if (!isLocked) selectFixture(f); }}>
                                <div className="fx-top">
                                  <span>
                                    {status === "live" ? <b style={{ color: "#ef4444" }}>LIVE</b>
                                      : status === "finished" ? <b>{f.score ? `${f.score.home}-${f.score.away}` : "FT"}</b>
                                      : <><b>{new Date(f.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</b> · {dl}</>}
                                  </span>
                                  {!allCur && isCur(f) && <span className="fx-pill">Curated</span>}
                                </div>
                                <div className="fx-team"><Crest src={f.homeLogo} name={f.home} /><span className="fx-tn">{f.home}</span></div>
                                <div className="fx-team"><Crest src={f.awayLogo} name={f.away} /><span className="fx-tn">{f.away}</span></div>
                                {isCur(f) && <div className="fx-pts">{STANDARD_POINTS_LINE}</div>}
                                {selected && (
                                  <span className="fx-check">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#0A0F14" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    });
                  })()}
                </div>
                {error && <div style={{ color: "#f87171", fontSize: 16, margin: "12px 0" }}>{error}</div>}
                <button className="predict-btn fx-desk-btn" onClick={() => goToStep2()} disabled={!homeTeam || !awayTeam} style={{ marginTop: 16 }}>
                  ⚡ Predict This Match
                </button>
                {filteredFixtures.length > 0 && <div className="fx-sticky">
                  <button onClick={() => goToStep2()} disabled={!homeTeam || !awayTeam}>
                    {homeTeam && awayTeam ? (
                      <>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="#0A0F14" stroke="#0A0F14" strokeWidth="1.5" strokeLinejoin="round" style={{ flex: "none" }}><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>
                        <span>Predict: {homeTeam} vs {awayTeam} →</span>
                      </>
                    ) : "Select a match"}
                  </button>
                </div>}
              </div>
            )}
            {step === 2 && (
              <div className="card">
                <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Your Prediction</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#f0f0f0", marginBottom: 4 }}>{homeTeam} vs {awayTeam}</div>
                <div style={{ fontSize: 16, color: "#e2e8f0", marginBottom: 28 }}>{leagueLabel}</div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, marginBottom: 20 }}>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 15, color: "#4ade80", fontWeight: 700, marginBottom: 8, textTransform: "uppercase" }}>{homeTeam}</div>
                    <input className="score-input" type="number" min="0" max="20" placeholder="0" value={userHome} onChange={e => setUserHome(e.target.value)} />
                  </div>
                  <div style={{ fontSize: 28, color: "#333", fontWeight: 300, marginTop: 24 }}>—</div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: 15, color: "#f87171", fontWeight: 700, marginBottom: 8, textTransform: "uppercase" }}>{awayTeam}</div>
                    <input className="score-input" type="number" min="0" max="20" placeholder="0" value={userAway} onChange={e => setUserAway(e.target.value)} />
                  </div>
                </div>

                {/* No separate Outcome / Goals pickers any more. The outcome and
                    the Over/Under are worked out from the scoreline itself, so
                    everyone is scored on one coherent pick and nobody can hedge
                    with a scoreline and an outcome that contradict each other. */}
                <div style={{ textAlign: "center", marginBottom: 18 }}>
                  {userHome !== "" && userAway !== "" ? (
                    <div style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700 }}>
                      Your scoreline means:{" "}
                      <span style={{ color: "#4ade80" }}>
                        {parseInt(userHome) > parseInt(userAway) ? `${homeTeam} win` : parseInt(userAway) > parseInt(userHome) ? `${awayTeam} win` : "Draw"}
                      </span>
                      {" · "}
                      <span style={{ color: "#fbbf24" }}>
                        {(parseInt(userHome) + parseInt(userAway)) > 2.5 ? "Over 2.5 goals" : "Under 2.5 goals"}
                      </span>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>
                      Your outcome and goals pick are read from your scoreline — just enter the score.
                    </div>
                  )}
                </div>
                {error && <div style={{ color: "#f87171", fontSize: 16, marginBottom: 12 }}>{error}</div>}
                <button className="predict-btn" onClick={submitAndReveal} disabled={loading} style={{ marginBottom: 10 }}>
                  {loading ? (userRole === "admin" ? "AI is thinking..." : "Locking in...") : (userRole === "admin" ? "🤖 Submit & See What AI Predicts" : "🔒 Lock In My Prediction")}
                </button>
                <button className="ghost-btn" onClick={() => setStep(1)}>← Back</button>
              </div>
            )}
            {loading && (
              <div className="card" style={{ textAlign: "center", padding: "40px 20px" }}>
                <div className="spinner" style={{ marginBottom: 16 }} />
                <div style={{ color: "#e2e8f0", fontSize: 16 }}>{userRole === "admin" ? "AI is analysing the match..." : "Saving your prediction..."}</div>
              </div>
            )}
            {step === 4 && !loading && (
              <div className="card" style={{ textAlign: "center", padding: "32px 20px" }}>
                <div style={{ fontSize: 40, marginBottom: 8 }}>🔒</div>
                <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>{homeTeam} vs {awayTeam} · {leagueLabel}</div>
                <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, marginBottom: 6, textTransform: "uppercase" }}>👤 Your Call</div>
                <div style={{ fontSize: 56, fontWeight: 900, color: "#4ade80", marginBottom: 12 }}>{userPrediction}</div>
                <div style={{ fontSize: 16, color: "#e2e8f0", marginBottom: 20 }}>Prediction locked in. Good luck! 🍀</div>
                <button className="predict-btn" onClick={resetPredict}>Predict another match</button>
              </div>
            )}
            {step === 3 && result && !loading && (
              <>
                {confirmedLineup && (
                  <PitchView
                    homeTeam={homeTeam}
                    awayTeam={awayTeam}
                    homeFormation={confirmedLineup.home?.formation}
                    awayFormation={confirmedLineup.away?.formation}
                    homeLineupNames={confirmedLineup.home.players.map(p => p.name)}
                    awayLineupNames={confirmedLineup.away.players.map(p => p.name)}
                    lineupSource="confirmed"
                  />
                )}
                {!confirmedLineup && (
                  <button
                    onClick={() => fetchConfirmedLineup(homeTeam, awayTeam, selectedLeague, savedPredictionId)}
                    disabled={lineupFetching}
                    style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 15, padding: "8px 16px", width: "100%", marginTop: 4 }}
                  >
                    {lineupFetching ? "Checking for confirmed lineup..." : "🔄 Refresh Lineup"}
                  </button>
                )}
                <div className="reveal-box">
                  <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 16, textAlign: "center" }}>{homeTeam} vs {awayTeam} · {leagueLabel}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 12, alignItems: "center" }}>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, marginBottom: 8, textTransform: "uppercase" }}>👤 Your Call</div>
                      <div style={{ fontSize: 48, fontWeight: 900, color: "#4ade80" }}>{userPrediction}</div>
                    </div>
                    <div style={{ textAlign: "center", fontSize: 20, color: "#333", fontWeight: 700 }}>vs</div>
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, marginBottom: 8, textTransform: "uppercase" }}>🤖 AI Predicts</div>
                      <div style={{ fontSize: 48, fontWeight: 900, color: "#f59e0b" }}>{result.scoreline || "N/A"}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 16, flexWrap: "wrap" }}>
                    <span className="tag" style={{ background: outcomeColor(result.outcome) + "22", color: outcomeColor(result.outcome), border: `1px solid ${outcomeColor(result.outcome)}44` }}>{result.outcome}</span>
                    <span className="tag" style={{ background: confidenceColor(result.confidence) + "22", color: confidenceColor(result.confidence), border: `1px solid ${confidenceColor(result.confidence)}44` }}>{result.confidence} Confidence</span>
                  </div>
                </div>
                <div className="card">
                  <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>🤖 AI Verdict</div>
                  <p style={{ fontSize: 17, lineHeight: 1.7, color: "#ccc" }}>{result.verdict}</p>
                </div>
                <div className="card">
                  <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>⚔️ Key Tactical Battle</div>
                  <p style={{ fontSize: 17, color: "#e2e8f0", lineHeight: 1.6 }}>{result.keyBattle}</p>
                </div>
                {result.injuries && (result.injuries.home?.length > 0 || result.injuries.away?.length > 0) && (
                  <div className="card">
                    <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>🩹 Injuries & Suspensions</div>
                    {result.injuries.home?.length > 0 && (
                      <p style={{ fontSize: 15, color: "#e2e8f0", lineHeight: 1.6, marginBottom: result.injuries.away?.length > 0 ? 8 : 0 }}>
                        <strong>{homeTeam}:</strong> {result.injuries.home.map(p => `${p.name} (${p.reason})`).join(", ")}
                      </p>
                    )}
                    {result.injuries.away?.length > 0 && (
                      <p style={{ fontSize: 15, color: "#e2e8f0", lineHeight: 1.6 }}>
                        <strong>{awayTeam}:</strong> {result.injuries.away.map(p => `${p.name} (${p.reason})`).join(", ")}
                      </p>
                    )}
                  </div>
                )}
                <div className="card" style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>🪑 Bench & Managers</div>
                  <div style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontSize: 15, fontWeight: 700, color: "#4ade80" }}>{homeTeam}</span>
                      {confirmedLineup?.home?.coach && (
                        <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {confirmedLineup.home.coach}</span>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                      {(confirmedLineup?.home?.substitutes || []).map((p, i) => (
                        <div key={i} style={{ background: "#1a1a28", border: "1px solid #2a2a40", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                          <span style={{ color: "#4ade80", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                        </div>
                      ))}
                      {!confirmedLineup && <span style={{ fontSize: 15, color: "#333", fontStyle: "italic" }}>Available after lineup confirmation</span>}
                    </div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <span style={{ fontSize: 15, fontWeight: 700, color: "#a855f7" }}>{awayTeam}</span>
                      {confirmedLineup?.away?.coach && (
                        <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {confirmedLineup.away.coach}</span>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                      {(confirmedLineup?.away?.substitutes || []).map((p, i) => (
                        <div key={i} style={{ background: "#1a1a28", border: "1px solid #2a2a40", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                          <span style={{ color: "#a855f7", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                        </div>
                      ))}
                      {!confirmedLineup && <span style={{ fontSize: 15, color: "#333", fontStyle: "italic" }}>Available after lineup confirmation</span>}
                    </div>
                  </div>
                </div>
                {result.wildcard && (
                  <div className="card" style={{ borderColor: "#2a1f00", background: "#13100a" }}>
                    <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>🃏 Wildcard Factor</div>
                    <p style={{ fontSize: 17, color: "#e2e8f0", lineHeight: 1.6 }}>{result.wildcard}</p>
                  </div>
                )}
                {deepInsights && (
                  <div className="card" style={{ borderColor: "#3730a322", background: "#0f0f1f" }}>
                    <DeepInsightsPanel insights={deepInsights} homeTeam={homeTeam} awayTeam={awayTeam} aiPrediction={result?.scoreline} userPrediction={userPrediction} userOutcome={userOutcome} userOverUnder={userOverUnder} leagueId={selectedLeague} />
                  </div>
                )}
                <div className="card" style={{ borderColor: "#4ade8033" }}>
                  <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>📤 Challenge Your Friends</div>
                  <div style={{ background: "linear-gradient(135deg, #0d1a0d, #0a0a1f)", border: "1px solid #2a3a2a", borderRadius: 12, padding: 16, marginBottom: 12, textAlign: "center" }}>
                    <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, letterSpacing: 2, marginBottom: 10 }}>⚽ DEEP433 — YOU vs AI</div>
                    <div style={{ fontSize: 15, color: "#e2e8f0", marginBottom: 12, textTransform: "uppercase" }}>{leagueLabel}: {homeTeam} vs {awayTeam}</div>
                    <div style={{ display: "flex", justifyContent: "center", gap: 24, marginBottom: 12 }}>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 13, color: "#4ade80", fontWeight: 700, marginBottom: 4 }}>👤 MY CALL</div>
                        <div style={{ fontSize: 28, fontWeight: 900, color: "#4ade80" }}>{userPrediction}</div>
                      </div>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: 13, color: "#f59e0b", fontWeight: 700, marginBottom: 4 }}>🤖 AI SAYS</div>
                        <div style={{ fontSize: 28, fontWeight: 900, color: "#f59e0b" }}>{result.scoreline || "N/A"}</div>
                      </div>
                    </div>
                    <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700 }}>deep433.com</div>
                  </div>
                  <button className="copy-btn" onClick={copyShare} style={{ marginBottom: 10 }}>{copied ? "✓ Copied!" : "📋 Copy & Share"}</button>
                  {deepInsights && (
                    <button onClick={() => setShowShareCard(true)} style={{ background: "linear-gradient(135deg, #818cf8, #6366f1)", border: "none", borderRadius: 8, color: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px 24px", width: "100%", marginBottom: 10 }}>
                      📸 Create Share Card
                    </button>
                  )}
                  <button className="ghost-btn" onClick={resetPredict}>⚡ Predict Another Match</button>
                </div>
              </>
            )}
          </>
        )}
        {tab === "scores" && (
          <>
            {liveData.filter(f => f.status === "finished").length > 0 && (
              <div style={{ background: "#0d0d18", borderRadius: 10, padding: "10px 0", overflow: "hidden", position: "relative" }}>
                <div style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, padding: "0 14px", marginBottom: 8 }}>FT Results</div>
                <div style={{ display: "flex", gap: 12, overflowX: "auto", padding: "0 14px 4px", scrollbarWidth: "none" }}>
                  {liveData.filter(f => f.status === "finished").map((f, i) => (
                    <div key={i} style={{ background: "#13131f", border: "1px solid #1e1e30", borderRadius: 8, padding: "8px 14px", flexShrink: 0, textAlign: "center", minWidth: 130 }}>
                      <div style={{ fontSize: 13, color: "#e2e8f0", marginBottom: 6 }}>FT</div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", textAlign: "right", flex: 1 }}>{f.home.split(" ").slice(-1)[0]}</span>
                        <span style={{ fontSize: 18, fontWeight: 900, color: "#f0f0f0" }}>{f.score.home ?? 0}-{f.score.away ?? 0}</span>
                        <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", textAlign: "left", flex: 1 }}>{f.away.split(" ").slice(-1)[0]}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {[0, 1, 2].map(offset => {
                const d = new Date();
                d.setDate(d.getDate() + offset);
                const dateStr = getLocalDateString(d);
                const label = offset === 0 ? "Today" : offset === 1 ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "short" });
                return (
                  <button
                    key={offset}
                    onClick={() => setScoresDate(dateStr)}
                    style={{
                      background: scoresDate === dateStr ? "#4ade8022" : "none",
                      border: `1.5px solid ${scoresDate === dateStr ? "#4ade80" : "#2a2a3a"}`,
                      borderRadius: 8, color: scoresDate === dateStr ? "#4ade80" : "#e2e8f0",
                      cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "6px 12px",
                    }}
                  >{label}</button>
                );
              })}
              <input
                type="date"
                value={scoresDate}
                onChange={e => setScoresDate(e.target.value)}
                style={{ background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", fontSize: 13, padding: "6px 10px", outline: "none", fontFamily: "inherit" }}
              />
            </div>
            <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1 }}>
              {scoresDate === getLocalDateString() ? "Today's Fixtures" : `Fixtures — ${new Date(scoresDate).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}`}
            </div>
            {/* League filter tabs — with 30+ fixtures across 6+ leagues on a
                full Saturday, one continuous list stopped being scannable.
                Lets the user narrow to one league at a time instead of
                scrolling past everything else to find it. */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
              {["all", ...new Set(liveData.map(f => f.leagueLabel).filter(Boolean))].map(lg => (
                <button
                  key={lg}
                  onClick={() => setScoresLeagueFilter(lg)}
                  style={{
                    background: scoresLeagueFilter === lg ? "#4ade8022" : "none",
                    border: `1.5px solid ${scoresLeagueFilter === lg ? "#4ade80" : "#2a2a3a"}`,
                    borderRadius: 8, color: scoresLeagueFilter === lg ? "#4ade80" : "#e2e8f0",
                    cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 11px",
                  }}
                >{lg === "all" ? "All" : lg}</button>
              ))}
            </div>
            {liveData.length === 0 && (
              <div style={{ textAlign: "center", color: "#444", fontSize: 17, padding: "40px 0" }}>No fixtures today — check back on matchday</div>
            )}
            {liveData.filter(f => scoresLeagueFilter === "all" || f.leagueLabel === scoresLeagueFilter).map((f, i) => {
              const isLive = f.status === "live";
              const isFinished = f.status === "finished";
              const isUpcoming = !isLive && !isFinished;
              const statusColor = isLive ? "#ef4444" : isFinished ? "#e2e8f0" : "#4ade80";
              const statusLabel = isLive ? `🔴 ${getTimeLabel(f.statusRaw, f.elapsed)}` : isFinished ? (f.statusRaw === "AET" ? "AET" : f.statusRaw === "PEN" ? "PEN" : "FT") : "Soon";

              // Upcoming fixtures get a compact single-line row instead of
              // the full tall card below — with 30+ fixtures on a matchday,
              // the tall format made a screenshot of the whole list far too
              // long to actually use as a clean fixtures announcement.
              // Live and finished matches keep the richer layout, since
              // that detail (events, live score) matters when watching
              // actively, not just browsing what's coming up.
              if (isUpcoming) {
                return (
                  <div key={i} style={{
                    display: "flex", alignItems: "center", gap: 10,
                    background: "linear-gradient(135deg, #4ade8010, #13131f)",
                    border: "1px solid #1e1e30", borderRadius: 10, padding: "10px 14px",
                  }}>
                    {f.leagueLabel && (
                      <span style={{ fontSize: 9.5, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.4, width: 62, flexShrink: 0, lineHeight: 1.2 }}>{f.leagueLabel}</span>
                    )}
                    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", minWidth: 0 }}>
                      <span style={{ fontSize: 13.5, color: "#f0f0f0", fontWeight: 800, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.home}</span>
                      <TeamFlag team={f.home} logo={f.homeLogo} size={18} />
                    </div>
                    <div style={{ minWidth: 56, textAlign: "center", flexShrink: 0 }}>
                      <span style={{ fontSize: 12.5, color: "#4ade80", fontWeight: 900 }}>{new Date(f.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <TeamFlag team={f.away} logo={f.awayLogo} size={18} />
                      <span style={{ fontSize: 13.5, color: "#f0f0f0", fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.away}</span>
                    </div>
                  </div>
                );
              }

              return (
                <div key={i} style={{ background: "#13131f", border: `1px solid ${isLive ? "#ef444433" : "#1e1e30"}`, borderRadius: 12, overflow: "hidden" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "14px 16px", gap: 8 }}>
                    <div style={{ textAlign: "center" }}>
                      <TeamFlag team={f.home} logo={f.homeLogo} size={24} />
                      <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginTop: 4 }}>{f.home}</div>
                      <div style={{ fontSize: 36, fontWeight: 900, color: isFinished ? "#e2e8f0" : "#f0f0f0", marginTop: 2 }}>{isLive || isFinished ? (f.score.home ?? 0) : ""}</div>
                    </div>
                    <div style={{ textAlign: "center", minWidth: 60 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: statusColor, marginBottom: 4 }}>{statusLabel}</div>
                      {!isLive && !isFinished && <div style={{ fontSize: 14, color: "#e2e8f0" }}>{new Date(f.kickoff).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} BST</div>}
                      {isLive && f.possession?.home && (
                        <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 4 }}>⚽ {f.possession.home}</div>
                      )}
                    </div>
                    <div style={{ textAlign: "center" }}>
                      <TeamFlag team={f.away} logo={f.awayLogo} size={24} />
                      <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginTop: 4 }}>{f.away}</div>
                      <div style={{ fontSize: 36, fontWeight: 900, color: isFinished ? "#e2e8f0" : "#f0f0f0", marginTop: 2 }}>{isLive || isFinished ? (f.score.away ?? 0) : ""}</div>
                    </div>
                  </div>
                  {isLive && f.possession?.home && (
                    <div style={{ display: "flex", height: 3 }}>
                      <div style={{ width: f.possession.home, background: "#4ade80" }} />
                      <div style={{ flex: 1, background: "#f59e0b", opacity: 0.5 }} />
                    </div>
                  )}
                  {(isLive || isFinished) && f.events?.length > 0 && (
                    <div style={{ padding: "8px 16px 12px", borderTop: "1px solid #1a1a2a" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {f.events.filter(e => e.type === "Goal" || e.type === "Card").map((e, j) => (
                          <div key={j} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15 }}>
                            <span style={{ color: "#e2e8f0", minWidth: 32, fontSize: 14, fontWeight: 700 }}>{e.minute}'</span>
                            <span style={{ fontSize: 16 }}>{e.icon}</span>
                            <span style={{ color: "#ccc", fontWeight: 600, flex: 1 }}>{e.label}</span>
                            <span style={{ color: "#444", fontSize: 13 }}>{e.team?.split(" ").slice(-1)[0]}</span>
                          </div>
                        ))}
                      </div>
                      {f.events.filter(e => e.type === "subst").length > 0 && (
                        <div style={{ marginTop: 6, fontSize: 13, color: "#444" }}>
                          🔄 {f.events.filter(e => e.type === "subst").length} substitution{f.events.filter(e => e.type === "subst").length !== 1 ? "s" : ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
        {tab === "awards" && (
          <>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                { id: "wc2026",     label: "World Cup 2026" },
                { id: "ucl",        label: "Champions League" },
                { id: "uel",        label: "Europa League" },
                { id: "facup",      label: "FA Cup" },
                { id: "copadelrey", label: "Copa del Rey" },
                { id: "afcon",      label: "AFCON" },
                { id: "copamerica", label: "Copa America" },
              ].map(l => (
                <button key={l.id} className={`league-btn${awardsLeague === l.id ? " active" : ""}`}
                  onClick={() => setAwardsLeague(l.id)}>
                  {LEAGUE_LOGOS[l.id] && <img src={LEAGUE_LOGOS[l.id]} alt={l.label} style={{ width: 16, height: 16, objectFit: "contain", marginRight: 5, verticalAlign: "middle" }} crossOrigin="anonymous" />}
                  {l.label}
                </button>
              ))}
            </div>
            {awardsLoading && (
              <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 16, padding: "30px 0" }}>Loading...</div>
            )}
            {!awardsLoading && tournamentPred && (
              <>
                <div
                  ref={awardsCardRef}
                  style={{
                    background: "linear-gradient(145deg, #0a0a0f 0%, #0d0d1a 60%, #0a0f0a 100%)",
                    border: "1px solid #1e1e30", borderRadius: 14, overflow: "hidden",
                    position: "relative", padding: "28px 20px 20px",
                    fontFamily: "'Inter',sans-serif",
                  }}
                >
                  <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#4ade80,#a855f7,#f59e0b)" }} />
                  <div style={{ position: "absolute", top: 12, right: 14, display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 900, color: "#4ade80", letterSpacing: 1 }}>DEEP433</span>
                    
                  </div>
                  <div style={{ position: "absolute", bottom: 12, left: 12, pointerEvents: "none" }}>
                    <img src="/deep433.jpg" alt="" crossOrigin="anonymous" style={{ width: 32, height: 32, opacity: 0.35, objectFit: "contain", borderRadius: "50%", userSelect: "none" }} />
                  </div>
                  <div style={{ textAlign: "center", marginBottom: 16, marginTop: 6, position: "relative", zIndex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                      {awardsLeague === "wc2026" && <img src="/fifa.png" alt="" crossOrigin="anonymous" style={{ width: 22, height: 22, objectFit: "contain" }} />}
                      <div style={{ fontSize: 16, color: "#f0f0f0", fontWeight: 900, textTransform: "uppercase", letterSpacing: 2 }}>
                        {LEAGUES.find(l => l.id === awardsLeague)?.label || awardsLeague}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: "center", marginBottom: 16, position: "relative", zIndex: 1 }}>
                    <div style={{ fontSize: 12, color: "#fbbf24", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8 }}>🏆 Winner</div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                      <TeamFlag team={tournamentPred.winner} logo={TEAM_LOGOS[tournamentPred.winner]} size={40} />
                      <span style={{ fontSize: 22, fontWeight: 900, color: "#fbbf24" }}>{tournamentPred.winner}</span>
                    </div>
                  </div>
                  <div style={{ height: 1, background: "#1a1a2a", marginBottom: 14, position: "relative", zIndex: 1 }} />
                  <div style={{ textAlign: "center", marginBottom: 14, position: "relative", zIndex: 1 }}>
                    <div style={{ fontSize: 12, color: "#c0c0c0", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 8 }}>🥈 Runner-up</div>
                    {(() => {
                      const runnerUp = [tournamentPred.finalist_1, tournamentPred.finalist_2].find(f => f !== tournamentPred.winner);
                      return (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                          <TeamFlag team={runnerUp} logo={TEAM_LOGOS[runnerUp]} size={28} />
                          <span style={{ fontSize: 17, fontWeight: 800, color: "#f0f0f0" }}>{runnerUp}</span>
                        </div>
                      );
                    })()}
                  </div>
                  <div style={{ height: 1, background: "#1a1a2a", marginBottom: 14, position: "relative", zIndex: 1 }} />
                  <div style={{ position: "relative", zIndex: 1 }}>
                    <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 1.5, textAlign: "center", marginBottom: 10 }}>Semi-Finalists</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      {[tournamentPred.semi_finalist_1, tournamentPred.semi_finalist_2, tournamentPred.semi_finalist_3, tournamentPred.semi_finalist_4].map((team, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, background: "#13131f", borderRadius: 8, padding: "8px 10px" }}>
                          <TeamFlag team={team} logo={TEAM_LOGOS[team]} size={18} />
                          <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{team}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: "#444", textAlign: "center", marginTop: 16, position: "relative", zIndex: 1 }}>
                    Submitted {new Date(tournamentPred.submitted_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </div>
                </div>
                <button onClick={downloadAwardsCard} disabled={awardsDownloading} style={{ marginTop: 12, background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                  {awardsDownloading ? "Generating..." : "⬇ Download Prediction Card"}
                </button>
                <button onClick={() => {
                  setAwardsForm({
                    sf1: tournamentPred.semi_finalist_1, sf2: tournamentPred.semi_finalist_2,
                    sf3: tournamentPred.semi_finalist_3, sf4: tournamentPred.semi_finalist_4,
                    finalist1: tournamentPred.finalist_1, finalist2: tournamentPred.finalist_2,
                    winner: tournamentPred.winner,
                  });
                  setAwardsStep(1);
                  setTournamentPred(null);
                }} style={{ marginTop: 8, background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 700, padding: "10px", width: "100%" }}>
                  ✏️ Edit Prediction
                </button>
              </>
            )}
            {!awardsLoading && !tournamentPred && remainingTeams.length > 0 && (
              <div className="card" style={{ padding: "24px" }}>
                <div style={{ display: "flex", gap: 6, marginBottom: 20 }}>
                  {[1, 2, 3].map(s => (
                    <div key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: awardsStep >= s ? "#4ade80" : "#2a2a3a" }} />
                  ))}
                </div>
                {awardsStep === 1 && (
                  <>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginBottom: 4 }}>Step 1 of 3 — Semi-Finalists</div>
                    <div style={{ fontSize: 14, color: "#e2e8f0", marginBottom: 20 }}>Pick the 4 teams you predict will reach the Semi-Finals.</div>
                    {["sf1", "sf2", "sf3", "sf4"].map((key, i) => (
                      <div key={key} style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: 14, color: "#818cf8", fontWeight: 700, marginBottom: 6 }}>Semi-Finalist {i + 1}</div>
                        <select
                          value={awardsForm[key]}
                          onChange={e => setAwardsForm(prev => ({ ...prev, [key]: e.target.value }))}
                          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 17, padding: "10px 14px", outline: "none", fontFamily: "inherit" }}
                        >
                          <option value="">— Select team —</option>
                          {remainingTeams.filter(t => ![awardsForm.sf1, awardsForm.sf2, awardsForm.sf3, awardsForm.sf4].includes(t) || awardsForm[key] === t).map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                    ))}
                    {awardsError && <div style={{ color: "#f87171", fontSize: 15, marginBottom: 12 }}>{awardsError}</div>}
                    <button onClick={() => {
                      if (!awardsForm.sf1 || !awardsForm.sf2 || !awardsForm.sf3 || !awardsForm.sf4) { setAwardsError("Select all 4 semi-finalists"); return; }
                      setAwardsError(""); setAwardsStep(2);
                    }} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px", width: "100%" }}>
                      Next: Pick Finalists →
                    </button>
                  </>
                )}
                {awardsStep === 2 && (
                  <>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginBottom: 4 }}>Step 2 of 3 — Finalists</div>
                    <div style={{ fontSize: 14, color: "#e2e8f0", marginBottom: 20 }}>Which 2 of your semi-finalists reach the Final?</div>
                    {["finalist1", "finalist2"].map((key, i) => (
                      <div key={key} style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: 14, color: "#c084fc", fontWeight: 700, marginBottom: 6 }}>Finalist {i + 1}</div>
                        <select
                          value={awardsForm[key]}
                          onChange={e => setAwardsForm(prev => ({ ...prev, [key]: e.target.value }))}
                          style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 17, padding: "10px 14px", outline: "none", fontFamily: "inherit" }}
                        >
                          <option value="">— Select team —</option>
                          {[awardsForm.sf1, awardsForm.sf2, awardsForm.sf3, awardsForm.sf4].filter(t => t && (![awardsForm.finalist1, awardsForm.finalist2].includes(t) || awardsForm[key] === t)).map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                    ))}
                    {awardsError && <div style={{ color: "#f87171", fontSize: 15, marginBottom: 12 }}>{awardsError}</div>}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button onClick={() => setAwardsStep(1)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 700, padding: "12px 20px" }}>← Back</button>
                      <button onClick={() => {
                        if (!awardsForm.finalist1 || !awardsForm.finalist2) { setAwardsError("Select both finalists"); return; }
                        setAwardsError(""); setAwardsStep(3);
                      }} style={{ flex: 1, background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px" }}>
                        Next: Pick Winner →
                      </button>
                    </div>
                  </>
                )}
                {awardsStep === 3 && (
                  <>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginBottom: 4 }}>Step 3 of 3 — Winner</div>
                    <div style={{ fontSize: 14, color: "#e2e8f0", marginBottom: 20 }}>Who lifts the trophy?</div>
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ fontSize: 14, color: "#fbbf24", fontWeight: 700, marginBottom: 6 }}>🏆 Winner</div>
                      <select
                        value={awardsForm.winner}
                        onChange={e => setAwardsForm(prev => ({ ...prev, winner: e.target.value }))}
                        style={{ width: "100%", background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 8, color: "#f0f0f0", fontSize: 17, padding: "10px 14px", outline: "none", fontFamily: "inherit" }}
                      >
                        <option value="">— Select team —</option>
                        {[awardsForm.finalist1, awardsForm.finalist2].filter(Boolean).map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                    {awardsError && <div style={{ color: "#f87171", fontSize: 15, marginBottom: 12 }}>{awardsError}</div>}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button onClick={() => setAwardsStep(2)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 8, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 700, padding: "12px 20px" }}>← Back</button>
                      <button onClick={submitTournamentPrediction} disabled={awardsSubmitting} style={{ flex: 1, background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 17, fontWeight: 800, padding: "12px" }}>
                        {awardsSubmitting ? "Submitting..." : "🔒 Submit Final Prediction"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {!awardsLoading && !tournamentPred && remainingTeams.length === 0 && (
              <div style={{ textAlign: "center", color: "#444", fontSize: 16, padding: "30px 0" }}>No teams found for this competition</div>
            )}
          </>
        )}
        {tab === "graphics" && (
          userRole === "admin"
            ? <DataGraphics history={history} supabase={supabase} />
            : <div className="card" style={{ textAlign: "center", padding: "40px 24px" }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>📊</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#f0f0f0", marginBottom: 8 }}>Authorised Users Only</div>
                <div style={{ fontSize: 16, color: "#e2e8f0", lineHeight: 1.6 }}>This section is available to authorised Deep433 users. Contact us to request access.</div>
              </div>
        )}
        {tab === "standings" && (
          <>
            <div className="card" style={{ textAlign: "center", padding: "28px 20px" }}>
              <div style={{ fontSize: 16, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 20 }}>Head to Head Record</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 16, alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, marginBottom: 8 }}>👤 YOU</div>
                  <div style={{ fontSize: 56, fontWeight: 900, color: "#4ade80" }}>{stats.userCorrect}</div>
                  <div style={{ fontSize: 14, color: "#e2e8f0", marginTop: 4 }}>exact scores</div>
                </div>
                <div style={{ fontSize: 22, color: "#333", fontWeight: 700 }}>vs</div>
                <div>
                  <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, marginBottom: 8 }}>🤖 AI</div>
                  <div style={{ fontSize: 56, fontWeight: 900, color: "#f59e0b" }}>{stats.aiCorrect}</div>
                  <div style={{ fontSize: 14, color: "#e2e8f0", marginTop: 4 }}>exact scores</div>
                </div>
              </div>
              <div style={{ marginTop: 20, padding: "12px 20px", background: "#0f0f1a", borderRadius: 10 }}>
                <div style={{ fontSize: 16, color: "#e2e8f0" }}>You've beaten the AI <span style={{ color: "#4ade80", fontWeight: 700 }}>{stats.beatAI}</span> time{stats.beatAI !== 1 ? "s" : ""}</div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[{ label: "Predictions Made", value: stats.total, color: "#60a5fa" }, { label: "Results Logged", value: stats.verified, color: "#a78bfa" }].map(s => (
                <div key={s.label} className="card" style={{ textAlign: "center", padding: "14px 10px" }}>
                  <div style={{ fontSize: 24, fontWeight: 900, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 4, textTransform: "uppercase", letterSpacing: 0.5 }}>{s.label}</div>
                </div>
              ))}
            </div>
            {stats.total === 0 && <div style={{ textAlign: "center", color: "#444", fontSize: 17, padding: "32px 0" }}>Make your first prediction to start the battle!</div>}
          </>
        )}
        {tab === "badges" && (
          <>
            <div className="card" style={{ textAlign: "center", padding: "16px 20px" }}>
              <div style={{ fontSize: 16, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Your Rank</div>
              {rank ? <div style={{ fontSize: 22, fontWeight: 900, color: rank.color }}>{rank.icon} {rank.name}</div> : <div style={{ fontSize: 18, color: "#444" }}>Beat the AI to earn your first badge</div>}
              <div style={{ fontSize: 15, color: "#e2e8f0", marginTop: 4 }}>{badges.filter(b => b.earned).length} of {badges.length} badges earned</div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              {badges.map(b => (
                <div key={b.name} className={`badge-card${b.earned ? "" : " locked"}`}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>{b.icon}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: b.earned ? b.color : "#e2e8f0", marginBottom: 4, lineHeight: 1.3 }}>{b.name}</div>
                  <div style={{ fontSize: 13, color: "#444", lineHeight: 1.4 }}>{b.desc}</div>
                  {!b.earned && <div style={{ fontSize: 13, color: "#2a2a2a", marginTop: 6 }}>🔒 Locked</div>}
                </div>
              ))}
            </div>
            <div className="card" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Deep433 Board Badges</div>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 10 }}>Earned from your position on the board. Positions are saved every night, and monthly badges are awarded on the 1st.{Object.values(BOARD_BADGE_CASH).some(v => v > 0) ? " Champion and Top 5 finishes carry a cash prize, and joint finishes share it." : ""}</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                {BOARD_BADGES.map(d => {
                  const got = boardBadges.filter(b => b.badge === d.code && b.user_id === session?.user?.id);
                  const earned = got.length > 0;
                  return (
                    <div key={d.code} className={`badge-card${earned ? "" : " locked"}`}>
                      <div style={{ fontSize: 28, marginBottom: 8 }}>{d.icon}</div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: earned ? d.color : "#e2e8f0", marginBottom: 4, lineHeight: 1.3 }}>{d.name}</div>
                      <div style={{ fontSize: 13, color: "#444", lineHeight: 1.4 }}>{d.desc}</div>
                      {BOARD_BADGE_CASH[d.code] > 0 && <div style={{ fontSize: 13, fontWeight: 900, color: "#fbbf24", marginTop: 6 }}>💷 £{BOARD_BADGE_CASH[d.code]} prize</div>}
                      {earned ? <div style={{ fontSize: 12, color: d.color, marginTop: 6 }}>{got.map(g => `${g.board === "euro" ? "🇪🇺 Euro" : g.board === "monday" ? "🌙 Monday Night" : g.board === "daily" ? "📅 Daily" : "🏅 Weekly"}${g.period ? " · " + badgeMonthLabel(g.period) : ""}`).join(", ")}</div> : <div style={{ fontSize: 13, color: "#2a2a2a", marginTop: 6 }}>🔒 Locked</div>}
                    </div>
                  );
                })}
              </div>
            </div>
            {userRole === "admin" && (() => {
              const wins = boardBadges.filter(b => b.badge === "champion" || b.badge === "top5");
              const groups = {};
              wins.forEach(b => { const k = `${b.period || ""}|${b.board}`; (groups[k] = groups[k] || []).push(b); });
              const keys = Object.keys(groups).sort().reverse();
              return (
                <div className="card" style={{ marginTop: 14, border: "1px solid #fbbf2455" }}>
                  <div style={{ fontSize: 14, color: "#fbbf24", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Admin: monthly winners and prizes</div>
                  <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 10 }}>Champion £{BOARD_BADGE_CASH.champion}, Top 5 £{BOARD_BADGE_CASH.top5} each. Joint finishes share the prize. Only you can see this.</div>
                  {liveTop.rows.length > 0 && (
                    <div style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", marginBottom: 6 }}>Leading now · last night's snapshot ({new Date(liveTop.date).toLocaleDateString("en-GB")})</div>
                      {["weekly", "euro", "monday", "daily"].map(bd => {
                        const r = liveTop.rows.filter(x => x.board === bd);
                        if (!r.length) return null;
                        return (
                          <div key={bd} style={{ background: "#0d0d18", border: "1px solid #2a2a3a", borderRadius: 8, padding: 10, marginBottom: 8 }}>
                            <div style={{ fontSize: 12, fontWeight: 800, color: "#818cf8", marginBottom: 4 }}>{bd === "euro" ? "🇪🇺 Euro board" : bd === "monday" ? "🌙 Monday Night board" : bd === "daily" ? "📅 Daily board" : "🏅 Weekly board"}</div>
                            {r.map((x, i) => <div key={i} style={{ fontSize: 13, color: "#e2e8f0" }}>{x.position === 1 ? "🥇" : "🏆"} {x.position}. <b>{x.name}</b> · {x.points} pts</div>)}
                          </div>
                        );
                      })}
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>Champion is the best average position across the whole month. Joint averages share the prize.</div>
                    </div>
                  )}
                  {keys.length === 0 && <div style={{ fontSize: 13, color: "#e2e8f0" }}>No monthly badges awarded yet. The first are awarded on 1 Nov 2026.</div>}
                  {keys.map(k => {
                    const [period, board] = k.split("|");
                    const champs = groups[k].filter(b => b.badge === "champion");
                    const top5 = groups[k].filter(b => b.badge === "top5");
                    const nm = b => badgeNames[b.user_id] || b.user_id;
                    return (
                      <div key={k} style={{ background: "#0d0d18", border: "1px solid #2a2a3a", borderRadius: 8, padding: 10, marginBottom: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 800, color: "#f0f0f0", marginBottom: 6 }}>{badgeMonthLabel(period)} · {board === "euro" ? "🇪🇺 Euro board" : "🏅 Weekly board"}</div>
                        {champs.length > 0 && <div style={{ fontSize: 13, color: "#e2e8f0", marginBottom: 4 }}>🥇 Champion: <b>{champs.map(nm).join(", ")}</b> · £{(BOARD_BADGE_CASH.champion / champs.length).toFixed(2)} each</div>}
                        {top5.length > 0 && <div style={{ fontSize: 13, color: "#e2e8f0" }}>🏆 Top 5: <b>{top5.map(nm).join(", ")}</b> · £{BOARD_BADGE_CASH.top5} each</div>}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </>
        )}
        {tab === "history" && (
          <>
            <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 2 }}>Prediction History</div>
            {history.filter(h => !h.actual_score).length > 0 && (
              <div style={{ fontSize: 13, color: "#818cf8", fontWeight: 700, marginBottom: 10 }}>
                ⏳ {history.filter(h => !h.actual_score).length} prediction{history.filter(h => !h.actual_score).length === 1 ? "" : "s"} still pending a result
              </div>
            )}
            <input className="search-input" placeholder="🔍 Search by team..." value={historySearch} onChange={e => setHistorySearch(e.target.value)} />
            {history.length === 0 && <div style={{ textAlign: "center", color: "#444", fontSize: 17, padding: "40px 0" }}>No predictions yet — go predict a match!</div>}
            {history.filter(h => !historySearch.trim() || h.home_team.toLowerCase().includes(historySearch.toLowerCase()) || h.away_team.toLowerCase().includes(historySearch.toLowerCase())).map((h) => {
              const wc = resultColor(h.result);
              const matchStatus = getMatchStatus(h.home_team, h.away_team);
              return (
                <div key={h.id} className="history-row">
                  <div style={{ marginBottom: 10, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f0f0", marginBottom: 2 }}>{h.home_team} vs {h.away_team}</div>
                      <div style={{ fontSize: 14, color: "#e2e8f0" }}>{new Date(h.created_at).toLocaleDateString("en-GB")}</div>
                    </div>
                    {h.ai_data && (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => {
                          const cached = (() => { try { const s = localStorage.getItem(`lineup_${h.home_team}_${h.away_team}`); return s ? JSON.parse(s) : null; } catch { return null; } })();
                          setViewingPitch(cached ? { ...h, confirmed_lineup: cached } : h);
                        }} style={{ background: "none", border: "1px solid #4ade8044", borderRadius: 6, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "5px 10px", whiteSpace: "nowrap" }}>⚽ Pitch</button>
                        <button onClick={() => setViewingAnalysis(h)} style={{ background: "none", border: "1px solid #818cf844", borderRadius: 6, color: "#818cf8", cursor: "pointer", fontFamily: "inherit", fontSize: 14, padding: "5px 10px", whiteSpace: "nowrap" }}>📊 Analysis</button>
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
                    <div style={{ flex: 1, textAlign: "center", background: "#13131f", borderRadius: 8, padding: "8px 4px" }}>
                      <div style={{ fontSize: 13, color: "#4ade80", fontWeight: 700, marginBottom: 4 }}>👤 YOU</div>
                      <div style={{ fontSize: 20, fontWeight: 900, color: "#4ade80" }}>{h.user_prediction}</div>
                    </div>
                    {h.ai_prediction && <div style={{ fontSize: 15, color: "#333" }}>vs</div>}
                    {h.ai_prediction && (
                    <div style={{ flex: 1, textAlign: "center", background: "#13131f", borderRadius: 8, padding: "8px 4px" }}>
                      <div style={{ fontSize: 13, color: "#f59e0b", fontWeight: 700, marginBottom: 4 }}>🤖 AI</div>
                      <div style={{ fontSize: 20, fontWeight: 900, color: "#f59e0b" }}>{h.ai_prediction}</div>
                    </div>
                    )}
                    {h.actual_score && (
                      <div style={{ flex: 1, textAlign: "center", background: "#13131f", borderRadius: 8, padding: "8px 4px" }}>
                        <div style={{ fontSize: 13, color: "#e2e8f0", fontWeight: 700, marginBottom: 4 }}>RESULT</div>
                        <div style={{ fontSize: 20, fontWeight: 900, color: "#f0f0f0" }}>{h.actual_score}</div>
                      </div>
                    )}
                  </div>
                  {(h.user_outcome || h.user_over_under) && (
                    <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 8, flexWrap: "wrap" }}>
                      {h.user_outcome && <div style={{ background: "#4ade8018", border: "1px solid #4ade8044", borderRadius: 6, padding: "3px 9px", fontSize: 12, color: "#4ade80", fontWeight: 700 }}>{h.user_outcome}</div>}
                      {h.user_over_under && <div style={{ background: "#4ade8018", border: "1px solid #4ade8044", borderRadius: 6, padding: "3px 9px", fontSize: 12, color: "#4ade80", fontWeight: 700 }}>{h.user_over_under}</div>}
                    </div>
                  )}
                  {!h.actual_score && matchStatus !== "live" && (
                    <div style={{ padding: "6px", background: "#818cf811", border: "1px solid #818cf833", borderRadius: 8, marginBottom: 8 }}>
                      <div style={{ textAlign: "center", fontSize: 13, fontWeight: 700, color: "#818cf8", marginBottom: 6 }}>
                        ⏳ Pending — waiting on kickoff and a final result
                      </div>
                      <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
                        <button
                          onClick={() => checkResultManually(h)}
                          disabled={checkingResultId === h.id}
                          style={{ background: "none", border: "1px solid #818cf855", borderRadius: 6, color: "#818cf8", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "4px 10px" }}
                        >
                          {checkingResultId === h.id ? "Checking..." : "🔄 Check for result"}
                        </button>
                        {userRole === "admin" && (
                          <button
                            onClick={() => { setManualEntryId(manualEntryId === h.id ? null : h.id); setManualScoreDraft(""); }}
                            style={{ background: "none", border: "1px solid #4ade8055", borderRadius: 6, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "4px 10px" }}
                          >
                            ✍️ Enter manually (admin)
                          </button>
                        )}
                      </div>
                      {userRole === "admin" && manualEntryId === h.id && (
                        <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 8 }}>
                          <input
                            value={manualScoreDraft}
                            onChange={e => setManualScoreDraft(e.target.value)}
                            placeholder="e.g. 2-1"
                            style={{ width: 80, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 13, padding: "5px 8px", outline: "none", fontFamily: "inherit", textAlign: "center" }}
                          />
                          <button onClick={() => submitManualResult(h.id)} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 12px" }}>Save</button>
                        </div>
                      )}
                    </div>
                  )}
                  {h.result && h.ai_prediction && (
                    <div style={{ textAlign: "center", padding: "8px", background: wc + "11", border: `1px solid ${wc}33`, borderRadius: 8, fontSize: 16, fontWeight: 700, color: wc, marginBottom: 8 }}>
                      {h.result === "user" ? "🏆 You beat the AI!" : h.result === "ai" ? "🤖 AI wins this one" : "🤝 It's a tie"}
                    </div>
                  )}
                  {matchStatus === "live" && (
                    <div style={{ fontSize: 14, color: "#ef4444", fontWeight: 700, textAlign: "center", padding: "6px", marginTop: 4 }}>🔴 Match in progress</div>
                  )}
                  {matchStatus === "live" && (() => {
                    const live = findLiveFixture(h.home_team, h.away_team);
                    const events = live?.events;
                    if (!events?.length) return null;
                    return (
                      <div style={{ marginTop: 8, background: "#0d0d18", borderRadius: 8, padding: "10px 12px" }}>
                        <div style={{ fontSize: 13, color: "#ef4444", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>
                          🔴 {getTimeLabel(live.statusRaw, live.elapsed)}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                          {events.map((e, i) => (
                            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15 }}>
                              <span style={{ color: "#e2e8f0", minWidth: 32, fontWeight: 700 }}>{e.minute}{e.extra}'</span>
                              <span style={{ fontSize: 17 }}>{e.icon}</span>
                              <span style={{ color: "#f0f0f0", fontWeight: 600 }}>{e.label}</span>
                              <span style={{ color: "#e2e8f0", fontSize: 14, marginLeft: "auto" }}>{e.team?.split(" ").pop()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                  {matchStatus === "finished" && !h.actual_score && (
                    <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, textAlign: "center", padding: "6px", marginTop: 4 }}>🏁 Fetching final score...</div>
                  )}
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    {userRole === "admin" && <button onClick={() => deletePredict(h.id)} style={{ background: "none", border: "1px solid #f8717133", borderRadius: 6, color: "#f87171", cursor: "pointer", fontFamily: "inherit", fontSize: 15, padding: "6px 12px", flex: 1 }}>🗑️ Delete</button>}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
      {viewingPitch && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.92)", zIndex: 50, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "#0d0d18", borderBottom: "1px solid #1a1a2a", flexShrink: 0 }}>
            <div style={{ fontSize: 16, color: "#f0f0f0", fontWeight: 700 }}>{viewingPitch.home_team} vs {viewingPitch.away_team}</div>
            <div style={{ display: "flex", gap: 8 }}>
              {!viewingPitch.confirmed_lineup && (
                <button
                  onClick={() => fetchConfirmedLineup(viewingPitch.home_team, viewingPitch.away_team, selectedLeague, viewingPitch.id)}
                  disabled={lineupFetching}
                  style={{ background: "none", border: "1px solid #f59e0b44", borderRadius: 6, color: "#f59e0b", cursor: "pointer", fontFamily: "inherit", fontSize: 15, padding: "6px 12px" }}
                >
                  {lineupFetching ? "Checking..." : "🔄 Refresh Lineup"}
                </button>
              )}
              <button onClick={() => setViewingPitch(null)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, padding: "6px 14px" }}>✕ Close</button>
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 16, maxWidth: 500, width: "100%", margin: "0 auto" }}>
            <PitchView
              homeTeam={viewingPitch.home_team}
              awayTeam={viewingPitch.away_team}
              homeFormation={viewingPitch.confirmed_lineup?.home?.formation || viewingPitch.ai_data?.homeFormation}
              awayFormation={viewingPitch.confirmed_lineup?.away?.formation || viewingPitch.ai_data?.awayFormation}
              homeLineupNames={viewingPitch.confirmed_lineup ? viewingPitch.confirmed_lineup.home.players.map(p => p.name) : viewingPitch.ai_data?.homeLineup}
              awayLineupNames={viewingPitch.confirmed_lineup ? viewingPitch.confirmed_lineup.away.players.map(p => p.name) : viewingPitch.ai_data?.awayLineup}
              lineupSource={viewingPitch.confirmed_lineup ? "confirmed" : "predicted"}
            />
            {viewingPitch.confirmed_lineup && (
              <div className="card" style={{ marginTop: 12, padding: "14px 16px" }}>
                <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>🪑 Bench & Managers</div>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#4ade80" }}>{viewingPitch.home_team}</span>
                    {viewingPitch.confirmed_lineup.home?.coach && (
                      <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {viewingPitch.confirmed_lineup.home.coach}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                    {(viewingPitch.confirmed_lineup.home?.substitutes || []).map((p, i) => (
                      <div key={i} style={{ background: "#1a1a28", border: "1px solid #4ade8044", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                        <span style={{ color: "#4ade80", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#a855f7" }}>{viewingPitch.away_team}</span>
                    {viewingPitch.confirmed_lineup.away?.coach && (
                      <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {viewingPitch.confirmed_lineup.away.coach}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                    {(viewingPitch.confirmed_lineup.away?.substitutes || []).map((p, i) => (
                      <div key={i} style={{ background: "#1a1a28", border: "1px solid #a855f744", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                        <span style={{ color: "#a855f7", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {tab === "leaderboard" && (
        <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "14px 12px" }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
            {[{ id: "weekly", label: "🏅 Season League" }, { id: "euro", label: "🇪🇺 Champions & Europa League" }, { id: "monday", label: "🌙 Monday Night" }, { id: "daily", label: "📅 Daily" }].map(c => (
              <button key={c.id}
                onClick={() => { setContest(c.id); setAdminFixtureLeague(c.id === "euro" ? "ucl" : "pl"); }}
                style={{ flex: 1, background: contest === c.id ? "linear-gradient(135deg,#818cf8,#6366f1)" : "none", border: `1px solid ${contest === c.id ? "#818cf8" : "#2a2a3a"}`, borderRadius: 8, color: contest === c.id ? "#fff" : "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 800, padding: "8px 6px" }}>
                {c.label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 16, fontWeight: 900, color: "#f0f0f0", marginBottom: 2 }}>{contest === "euro" ? "🇪🇺 European Leaderboard" : contest === "monday" ? "🌙 Monday Night Leaderboard" : contest === "daily" ? "📅 Daily Leaderboard" : "🏅 Leaderboard"}</div>
          {contest === "euro" && (
            <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", marginBottom: 6 }}>Champions League Tue and Wed, Europa League Thu · started Tue 13 Oct · one running table</div>
          )}
          <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 6 }}>
            Exact: 5pts · Outcome only: 3pts · O/U: +1pt
          </div>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#fbbf24", marginBottom: 10 }}>
            {contest === "monday" ? "🏆 Predict free · The leader after Monday night takes all 5K" : contest === "daily" ? "🏆 Predict free · 1st takes 7K · 2nd takes 3K · no limit on predictions" : "🏆 Predict free · Top 3 share up to £300 · January to May · 100 predictions max"}
          </div>
          {userRole === "admin" && (
            <button
              onClick={() => setShowLeaderboardDebug(v => !v)}
              style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 11, padding: "4px 9px", marginBottom: 8 }}
            >
              {showLeaderboardDebug ? "▲ Hide debug info" : "▼ Show debug info"}
            </button>
          )}
          {userRole === "admin" && showLeaderboardDebug && leaderboardDebug && (
            <div style={{ background: leaderboardDebug.error ? "#f8717118" : leaderboardDebug.step === "OK" ? "#4ade8018" : "#fbbf2418", border: `1px solid ${leaderboardDebug.error ? "#f8717155" : leaderboardDebug.step === "OK" ? "#4ade8055" : "#fbbf2455"}`, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 11, color: "#e2e8f0", fontFamily: "monospace", whiteSpace: "pre-wrap", overflowX: "auto", maxHeight: 300, overflowY: "auto" }}>
              {JSON.stringify(leaderboardDebug, null, 2)}
            </div>
          )}
          {userRole === "admin" && (
            <div style={{ background: "#0d0d18", border: "1px solid #2a2a3a", borderRadius: 8, padding: "10px", marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 700, marginBottom: 6 }}>Matches counting toward the leaderboard (admin)</div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 8 }}>
                Pick a league, then a real fixture from it — typing team names by hand was the actual cause of matches silently not scoring: "Man UTD" and "Manchester United" don't match as the same team, even though a real prediction stores the full name. Picking from here guarantees the exact same spelling predictions use.
              </div>
              <select
                value={adminFixtureLeague}
                onChange={e => setAdminFixtureLeague(e.target.value)}
                style={{ width: "100%", background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit", marginBottom: 6 }}
              >
                {(contest === "euro" ? LEAGUES.filter(l => l.id === "ucl" || l.id === "uel") : LEAGUES).map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
              <select
                onChange={e => {
                  const fx = adminFixtureList[parseInt(e.target.value)];
                  if (fx) {
                    setNewFixtureHome(fx.home); setNewFixtureAway(fx.away);
                    setNewFixtureKickoff(fx.kickoff || "");
                    setNewFixtureLeagueLabel(LEAGUES.find(l => l.id === adminFixtureLeague)?.label || "");
                  }
                  e.target.value = "";
                }}
                value=""
                style={{ width: "100%", background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "6px 8px", outline: "none", fontFamily: "inherit", marginBottom: 8 }}
              >
                <option value="">{adminFixturesLoading ? "Loading fixtures..." : adminFixtureList.length ? "Select a fixture..." : "No fixtures found for this league"}</option>
                {adminFixtureList.map((f, i) => (
                  <option key={i} value={i}>{fmtAdminKickoff(f.kickoff)} · {f.home} vs {f.away}</option>
                ))}
              </select>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#94a3b8", marginBottom: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={adminUpcomingOnly} onChange={e => setAdminUpcomingOnly(e.target.checked)} />
                Upcoming matches only (untick to find a match that has already been played)
              </label>
              {newFixtureHome && newFixtureAway && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12, color: "#4ade80" }}>
                  <span style={{ flex: 1 }}>Selected: {newFixtureHome} vs {newFixtureAway}{newFixtureKickoff ? ` · ${fmtAdminKickoff(newFixtureKickoff)}` : ""}</span>
                  <button onClick={addLeaderboardFixture} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "5px 10px" }}>Add</button>
                </div>
              )}
              {fixtureAdminError && (
                <div style={{ fontSize: 12, color: "#f87171", fontWeight: 600, marginBottom: 8 }}>⚠️ {fixtureAdminError}</div>
              )}
              {leaderboardFixtures.length === 0 && <div style={{ fontSize: 11, color: "#666" }}>No matches added yet — nothing will score until at least one is added.</div>}
              {leaderboardFixtures.map(f => (
                <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#e2e8f0", padding: "4px 0" }}>
                  <span style={{ flex: 1 }}>
                    {f.home_team} vs {f.away_team}
                    {(f.kickoff || f.league_label) && (
                      <span style={{ color: "#94a3b8", fontSize: 11 }}> · {[fmtAdminKickoff(f.kickoff), f.league_label].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  <button onClick={() => removeLeaderboardFixture(f.id)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 4, color: "#f87171", cursor: "pointer", fontSize: 11, padding: "2px 6px" }}>Remove</button>
                </div>
              ))}
            </div>
          )}
          {userRole === "admin" && (
            <div style={{ background: "#0d0d18", border: "1px solid #2a2a3a", borderRadius: 8, padding: "10px", marginBottom: 14 }}>
              <div style={{ fontSize: 12, color: "#818cf8", fontWeight: 700, marginBottom: 6 }}>
                Pending curated-match predictions ({allPendingPredictions.length}) — resolve any user's result directly, no need to log in as them
              </div>
              {allPendingLoading && <div style={{ fontSize: 11, color: "#94a3b8" }}>Loading...</div>}
              {!allPendingLoading && allPendingPredictions.length === 0 && (
                <div style={{ fontSize: 11, color: "#666" }}>No pending predictions right now.</div>
              )}
              {allPendingPredictions.map(p => (
                <div key={p.id} style={{ borderBottom: "1px solid #1a1a2a", padding: "8px 0" }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, color: "#f0f0f0", fontWeight: 700 }}>{p.home_team} vs {p.away_team}</span>
                    <span style={{ fontSize: 10.5, color: "#666", fontWeight: 600 }}>
                      predicted {new Date(p.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 6 }}>
                    {p.predictorName} predicted {p.user_prediction}
                    {p.user_outcome ? ` · ${p.user_outcome}` : ""}
                    {p.user_over_under ? ` · ${p.user_over_under}` : ""}
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      onClick={async () => { await checkResultManually(p); loadAllPendingPredictions(); computeLeaderboard(); }}
                      disabled={checkingResultId === p.id}
                      style={{ background: "none", border: "1px solid #818cf855", borderRadius: 6, color: "#818cf8", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "4px 9px" }}
                    >
                      {checkingResultId === p.id ? "Checking..." : "🔄 Check for result"}
                    </button>
                    <button
                      onClick={() => { setManualEntryId(manualEntryId === p.id ? null : p.id); setManualScoreDraft(""); }}
                      style={{ background: "none", border: "1px solid #4ade8055", borderRadius: 6, color: "#4ade80", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "4px 9px" }}
                    >
                      ✍️ Enter manually
                    </button>
                  </div>
                  {manualEntryId === p.id && (
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <input
                        value={manualScoreDraft}
                        onChange={e => setManualScoreDraft(e.target.value)}
                        placeholder="e.g. 2-1"
                        style={{ width: 80, background: "#1a1a24", border: "1.5px solid #2a2a3a", borderRadius: 6, color: "#f0f0f0", fontSize: 12, padding: "5px 8px", outline: "none", fontFamily: "inherit", textAlign: "center" }}
                      />
                      <button
                        onClick={async () => { await submitManualResult(p.id); loadAllPendingPredictions(); computeLeaderboard(); }}
                        style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 11, fontWeight: 700, padding: "5px 10px" }}
                      >Save</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {/* Rank nudge + progress. Display only, reads the computed board. */}
          {lbLocked && (
            <div style={{ background: "linear-gradient(145deg,#13131f,#1a1530)", border: "1px solid #F5C51855", borderRadius: 12, padding: "28px 16px", textAlign: "center", margin: "10px 0 14px" }}>
              <div style={{ fontSize: 34, marginBottom: 6 }}>🔒</div>
              <div style={{ fontSize: 17, fontWeight: 900, color: "#F5C518", marginBottom: 6 }}>{lbAfterLock ? "Leaderboard is locked until 12:00 UK" : "Leaderboard reveals at 12:00 UK"}</div>
              <div style={{ fontSize: 13, color: "#e2e8f0", lineHeight: 1.6 }}>{lbAfterLock ? "The board is closed for tonight. It opens again at midday tomorrow, so watch X for the reveal." : "Every day at midday we reveal who is leading and who is chasing the top 5. Watch X for the big reveal."}</div>
              <div style={{ fontSize: 15, fontWeight: 900, color: "#fff", marginTop: 12 }}>
                Opens in {Math.floor(lbMinsLeft / 60) > 0 ? `${Math.floor(lbMinsLeft / 60)}h ` : ""}{lbMinsLeft % 60}m
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 8 }}>Your predictions still count. Keep predicting.</div>
            </div>
          )}
          {!lbLocked && !leaderboardLoading && (() => {
            const boxStyle = { background: "#13131f", border: "1px solid #fbbf2433", borderRadius: 10, padding: "10px 12px", marginBottom: 12 };
            if (!session) {
              return (
                <div style={boxStyle}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#f0f0f0", marginBottom: 6 }}>Sign up free to see where you would rank</div>
                  <button onClick={() => setGuestMode(false)} style={{ background: "linear-gradient(135deg,#4ade80,#22c55e)", border: "none", borderRadius: 6, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, padding: "6px 14px" }}>Sign up free</button>
                </div>
              );
            }
            const me = leaderboard.find(r => r.userId === session.user.id);
            if (!me) {
              return (
                <div style={boxStyle}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#f0f0f0" }}>You are not on the board yet</div>
                  <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>Predict a 🏅 Leaderboard match and finish the game to get on it.</div>
                </div>
              );
            }
            const myRank = 1 + leaderboard.filter(r => tieCmp(r, me) < 0).length;
            const topN = contest === "daily" ? 2 : 5; // Daily board: 1st and 2nd win
            const fifth = leaderboard.length >= topN ? [...leaderboard].sort(tieCmp)[topN - 1] : null;
            const gap = fifth ? Math.max(0, fifth.points - me.points) : 0;
            if (userRole !== "admin") {
              // Players see their own points and their own position (shared ranks on ties). No other player's name or points.
              const ord = n => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
              const tied = leaderboard.filter(r => sameTie(r, me)).length > 1;
              const posText = `You are currently in ${tied ? "joint " : ""}${ord(myRank)} position`;
              const band = {
                text: myRank === 1 ? `${posText} 🔥` : myRank <= topN ? `${posText} 🏆` : posText,
                sub: myRank === 1 ? "You are leading the board. Hold your place."
                  : myRank <= topN ? `You are in the top ${topN}. Keep your picks sharp.`
                  : fifth ? `${gap} pt${gap === 1 ? "" : "s"} off the top ${topN}. Every exact score moves you up.`
                  : "Keep predicting, every exact score moves you up.",
              };
              const pctMe = Math.min(100, Math.round((me.total / 30) * 100));
              return (
                <div style={{ background: "#111820", border: "1px solid #2EE66B44", borderRadius: 14, padding: "18px 16px", marginBottom: 12, textAlign: "center" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#8b98a5", textTransform: "uppercase", letterSpacing: 1 }}>Your points</div>
                  <div style={{ fontSize: 54, fontWeight: 900, color: "#fbbf24", lineHeight: 1.05, margin: "4px 0 8px" }}>{me.points}</div>
                  <div style={{ fontSize: 16, fontWeight: 900, color: "#2EE66B" }}>{band.text}</div>
                  <div style={{ fontSize: 12, color: "#C9D1D9", marginTop: 3 }}>{band.sub}</div>
                  {boardBadges.filter(b => b.user_id === session.user.id && b.board === contest).length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", marginTop: 10 }}>
                      {boardBadges.filter(b => b.user_id === session.user.id && b.board === contest).map((b, i) => {
                        const def = BOARD_BADGES.find(d => d.code === b.badge);
                        if (!def) return null;
                        return <span key={i} style={{ fontSize: 11, fontWeight: 800, color: def.color, background: `${def.color}18`, border: `1px solid ${def.color}44`, borderRadius: 999, padding: "3px 9px" }}>{def.icon} {def.name}{b.period ? ` · ${badgeMonthLabel(b.period)}` : ""}</span>;
                      })}
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "#94a3b8", margin: "14px 0 4px" }}>{contest === "daily" || contest === "weekly" ? `${me.total} prediction${me.total === 1 ? "" : "s"} made` : `${me.total} of 30 predictions made`}</div>
                  <div style={{ height: contest === "daily" || contest === "weekly" ? 0 : 6, background: "#1a1a2e", borderRadius: 4, overflow: "hidden" }}>
                    <div style={{ width: `${pctMe}%`, height: "100%", background: "linear-gradient(90deg,#4ade80,#22c55e)" }} />
                  </div>
                </div>
              );
            }
            const msg = myRank === 1 ? "You are leading 🔥"
              : myRank <= topN ? `You are in the top ${topN} 🏆`
              : fifth ? `${gap} pt${gap === 1 ? "" : "s"} off the top ${topN}`
              : "Keep predicting to climb";
            const pct = Math.min(100, Math.round((me.total / 30) * 100));
            return (
              <div style={boxStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#f0f0f0" }}>You are {myRank}{myRank % 10 === 1 && myRank !== 11 ? "st" : myRank % 10 === 2 && myRank !== 12 ? "nd" : myRank % 10 === 3 && myRank !== 13 ? "rd" : "th"} · {me.points} pts</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#fbbf24" }}>{msg}</div>
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8", margin: "8px 0 4px" }}>{contest === "daily" || contest === "weekly" ? `${me.total} predictions made` : `${me.total} of 30 leaderboard predictions made`}</div>
                <div style={{ height: contest === "daily" || contest === "weekly" ? 0 : 6, background: "#1a1a2e", borderRadius: 4, overflow: "hidden" }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: "linear-gradient(90deg,#4ade80,#22c55e)" }} />
                </div>
              </div>
            );
          })()}
          {!lbLocked && leaderboardLoading && <div style={{ textAlign: "center", color: "#e2e8f0", fontSize: 14, padding: "20px 0" }}>Loading...</div>}
          {!lbLocked && !leaderboardLoading && leaderboard.length === 0 && (
            <div style={{ textAlign: "center", color: "#666", fontSize: 14, padding: "20px 0" }}>No confirmed results yet.</div>
          )}
          {(lbLocked ? [] : leaderboard).map((row, i) => (
            <div key={row.userId} style={{
              display: "flex", alignItems: "center", gap: 12,
              background: "#0d0d18", border: `1px solid ${session && row.userId === session.user.id ? "#4ade8066" : "#1a1a2e"}`, borderRadius: 10,
              padding: "10px 12px", marginBottom: 6,
            }}>
              <span style={{ fontSize: 15, fontWeight: 900, color: "#818cf8", width: 20, flexShrink: 0, textAlign: "center" }}>{leaderboard.findIndex(x => sameTie(x, row)) + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginBottom: 4 }}>{row.name}{boardBadges.filter(b => b.user_id === row.userId && b.board === contest).map((b, i) => { const def = BOARD_BADGES.find(d => d.code === b.badge); return def ? <span key={i} title={`${def.name}${b.period ? " · " + badgeMonthLabel(b.period) : ""}`} style={{ marginLeft: 4 }}>{def.icon}</span> : null; })}</div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#4ade80", background: "#4ade8018", border: "1px solid #4ade8033", borderRadius: 5, padding: "2px 6px" }}>{row.exact} E</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#818cf8", background: "#818cf818", border: "1px solid #818cf833", borderRadius: 5, padding: "2px 6px" }}>{row.outcomeOnly} O</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#fbbf24", background: "#fbbf2418", border: "1px solid #fbbf2433", borderRadius: 5, padding: "2px 6px" }}>{row.overUnderHits} OU</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8" }}>{row.total} preds</span>
                  {row.bonus > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: "#F5C518", background: "#F5C51818", border: "1px solid #F5C51833", borderRadius: 5, padding: "2px 6px" }}>+{row.bonus} {row.bonusKind === "bonus" ? "Bonus" : row.bonusKind === "both" ? "Premium + Bonus" : "Premium"}</span>}
                  {row.headStart > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: "#c4b5fd", background: "#818cf818", border: "1px solid #818cf833", borderRadius: 5, padding: "2px 6px" }}>+{row.headStart} head start</span>}
                </div>
                {userRole === "admin" && (
                  <div style={{ fontSize: 9, color: "#666", fontFamily: "monospace", marginTop: 3 }}>id: {row.userId}</div>
                )}
              </div>
              <div style={{ textAlign: "center", flexShrink: 0 }}>
                <div style={{ fontSize: 20, color: "#fbbf24", fontWeight: 900, lineHeight: 1 }}>{row.points}</div>
                <div style={{ fontSize: 9, color: "#666", textTransform: "uppercase", letterSpacing: 0.3 }}>pts</div>
              </div>
            </div>
          ))}
          {!lbLocked && leaderboard.length > 1 && (
            <div style={{ fontSize: 11, color: "#94a3b8", textAlign: "center", margin: "6px 0 2px" }}>Level on points? Most exact scores decide, then most correct results, then Over/Under hits, then who predicted first.</div>
          )}
          {userRole === "admin" && (
            <PremiumScoring supabase={supabase} defaultBoard={contest} onSaved={computeLeaderboard} />
          )}
          {userRole === "admin" && (
            <SquadPicker supabase={supabase} board={contest} onSaved={computeLeaderboard} />
          )}
          {userRole === "admin" && (
            <SquadPicker supabase={supabase} board="invite" />
          )}
          {/* Last two rounds comparison. Reads saved rounds from leaderboard_round_results. Display only. */}
          {userRole === "admin" && contest === "weekly" && (() => {
            const rounds = (pastRoundsData && pastRoundsData.length >= 2 ? pastRoundsData : FALLBACK_PAST_ROUNDS).slice(-2);
            const [rA, rB] = rounds;
            const sA = summariseRound(rA.rows), sB = summariseRound(rB.rows);
            const maxPts = Math.max(1, ...sA.paid.map(r => r.points), ...sB.paid.map(r => r.points));
            const diff = sB.avgPoints - sA.avgPoints;
            const outA = sA.avgExact + sA.avgOutcomeOnly, outB = sB.avgExact + sB.avgOutcomeOnly;
            const Block = ({ title, list, col }) => (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: col.main, marginBottom: 6, textTransform: "uppercase", display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: col.main, display: "inline-block" }} />{title}</div>
                {list.map((r) => (
                  <div key={title + r.name} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                    <span style={{ width: 28, fontSize: 12, fontWeight: 800, color: "#94a3b8" }}>{r.tie ? "=" : ""}{r.place}</span>
                    <span style={{ width: 118, fontSize: 12, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
                    <div style={{ flex: 1, height: 12, background: "#1a1a2e", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ width: `${Math.round((r.points / maxPts) * 100)}%`, height: "100%", background: r.place === 1 ? col.top : col.main }} />
                    </div>
                    <span style={{ width: 26, textAlign: "right", fontSize: 13, fontWeight: 900, color: "#fbbf24" }}>{r.points}</span>
                  </div>
                ))}
              </div>
            );
            const Stack = ({ label, avg, parts, col }) => (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, color: col.main, fontWeight: 800, marginBottom: 4 }}>{label} <span style={{ color: "#f0f0f0", fontWeight: 900 }}>avg {avg.toFixed(1)}</span></div>
                <div style={{ display: "flex", height: 26, borderRadius: 6, overflow: "hidden", width: `${Math.max(30, Math.round((avg / Math.max(sA.avgPoints, sB.avgPoints, 1)) * 100))}%`, minWidth: 220 }}>
                  {parts.map(([v, c], i) => (
                    <div key={c} style={{ flex: Math.max(v, 0.01), background: c, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900, color: col.text[i] }}>{v.toFixed(1)}</div>
                  ))}
                </div>
              </div>
            );
            return (
              <div style={{ marginTop: 18, background: "#0d0d18", border: "1px solid #1a1a2e", borderRadius: 10, padding: "12px" }}>
                <button
                  onClick={() => setShowPastRounds(v => !v)}
                  style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", padding: 0 }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <img src="/deep433.jpg" alt="" style={{ width: 22, height: 22, borderRadius: "50%", objectFit: "cover" }} />
                    <span style={{ fontSize: 14, fontWeight: 900, color: "#f0f0f0" }}>Last two rounds compared</span>
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#4ade80" }}>{showPastRounds ? "Hide ▲" : "Show ▼"}</span>
                </button>
                {showPastRounds && (
                  <div style={{ marginTop: 12 }}>
                    <Block title={rA.label} list={sA.paid} col={ROUND_COL_A} />
                    <Block title={rB.label} list={sB.paid} col={ROUND_COL_B} />
                    <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: "#94a3b8", margin: "4px 0 8px" }}>
                      {diff >= 0 ? `WHERE THE EXTRA ${Math.round(diff)} POINTS CAME FROM` : `WHERE THE ${Math.round(-diff)} FEWER POINTS CAME FROM`}
                    </div>
                    <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#cbd5e1", fontWeight: 700, marginBottom: 8, flexWrap: "wrap" }}>
                                            <span><b style={{ color: "#e2e8f0" }}>■</b> Exact scores</span>
                      <span><b style={{ color: "#94a3b8" }}>■</b> Outcomes</span>
                      <span><b style={{ color: "#475569" }}>■</b> Over/Under</span>
                      <span style={{ color: "#94a3b8" }}>(left to right)</span>
                    </div>
                    <Stack label={rA.label} avg={sA.avgPoints} parts={[[sA.ptsE, ROUND_COL_A.parts[0]], [sA.ptsO, ROUND_COL_A.parts[1]], [sA.ptsOU, ROUND_COL_A.parts[2]], ...(sA.ptsHead > 0.05 ? [[sA.ptsHead, "#64748b"]] : [])]} col={ROUND_COL_A} />
                    <Stack label={rB.label} avg={sB.avgPoints} parts={[[sB.ptsE, ROUND_COL_B.parts[0]], [sB.ptsO, ROUND_COL_B.parts[1]], [sB.ptsOU, ROUND_COL_B.parts[2]], ...(sB.ptsHead > 0.05 ? [[sB.ptsHead, "#64748b"]] : [])]} col={ROUND_COL_B} />
                    <div style={{ fontSize: 12, color: "#cbd5e1", lineHeight: 1.7 }}>
                      <div><b style={{ color: "#c8ff4d" }}>{signed(outB - outA)}</b> correct outcomes per player ({outA.toFixed(1)} to {outB.toFixed(1)})</div>
                      <div><b style={{ color: "#c8ff4d" }}>{signed(sB.avgExact - sA.avgExact)}</b> exact scores per player ({sA.avgExact.toFixed(1)} to {sB.avgExact.toFixed(1)})</div>
                      <div><b style={{ color: "#c8ff4d" }}>{signed(sB.avgOU - sA.avgOU)}</b> Over/Under hits per player ({sA.avgOU.toFixed(1)} to {sB.avgOU.toFixed(1)})</div>
                    </div>
                    <div style={{ fontSize: 10, color: "#666", marginTop: 8 }}>Average of the top 5 in each round.</div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {viewingAnalysis && (
        <div style={{ position: "fixed", inset: 0, background: "#0a0a0f", zIndex: 50, overflowY: "auto" }}>
          <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "16px 16px 60px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0" }}>
              <div style={{ fontSize: 17, color: "#f0f0f0", fontWeight: 700 }}>{viewingAnalysis.home_team} vs {viewingAnalysis.away_team}</div>
              <button onClick={() => setViewingAnalysis(null)} style={{ background: "none", border: "1px solid #2a2a3a", borderRadius: 6, color: "#e2e8f0", cursor: "pointer", fontFamily: "inherit", fontSize: 16, padding: "6px 14px" }}>✕ Close</button>
            </div>
            <div className="reveal-box">
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 12, alignItems: "center" }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, marginBottom: 8 }}>👤 Your Call</div>
                  <div style={{ fontSize: 42, fontWeight: 900, color: "#4ade80", letterSpacing: -0.5 }}>{viewingAnalysis.user_prediction}</div>
                </div>
                <div style={{ textAlign: "center", fontSize: 18, color: "#333" }}>vs</div>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, marginBottom: 8 }}>🤖 AI Predicts</div>
                  <div style={{ fontSize: 42, fontWeight: 900, color: "#f59e0b", letterSpacing: -0.5 }}>{viewingAnalysis.ai_prediction}</div>
                </div>
              </div>
              {viewingAnalysis.actual_score && (
                <div style={{ textAlign: "center", marginTop: 12, padding: "8px", background: resultColor(viewingAnalysis.result) + "11", borderRadius: 8, fontSize: 16, fontWeight: 700, color: resultColor(viewingAnalysis.result) }}>
                  Final: {viewingAnalysis.actual_score} · {viewingAnalysis.result === "user" ? "🏆 You beat the AI!" : viewingAnalysis.result === "ai" ? "🤖 AI wins" : "🤝 Tie"}
                </div>
              )}
            </div>
            {viewingAnalysis.ai_data?.verdict && (
              <div className="card">
                <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>🤖 AI Verdict</div>
                <p style={{ fontSize: 17, lineHeight: 1.7, color: "#ccc" }}>{viewingAnalysis.ai_data.verdict}</p>
              </div>
            )}
            {viewingAnalysis.ai_data?.keyBattle && (
              <div className="card">
                <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>⚔️ Key Tactical Battle</div>
                <p style={{ fontSize: 16, color: "#e2e8f0", lineHeight: 1.6 }}>{viewingAnalysis.ai_data.keyBattle}</p>
              </div>
            )}
            {viewingAnalysis.ai_data?.injuries && (viewingAnalysis.ai_data.injuries.home?.length > 0 || viewingAnalysis.ai_data.injuries.away?.length > 0) && (
              <div className="card">
                <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>🩹 Injuries & Suspensions</div>
                {viewingAnalysis.ai_data.injuries.home?.length > 0 && (
                  <p style={{ fontSize: 15, color: "#e2e8f0", lineHeight: 1.6, marginBottom: viewingAnalysis.ai_data.injuries.away?.length > 0 ? 8 : 0 }}>
                    <strong>{viewingAnalysis.home_team}:</strong> {viewingAnalysis.ai_data.injuries.home.map(p => `${p.name} (${p.reason})`).join(", ")}
                  </p>
                )}
                {viewingAnalysis.ai_data.injuries.away?.length > 0 && (
                  <p style={{ fontSize: 15, color: "#e2e8f0", lineHeight: 1.6 }}>
                    <strong>{viewingAnalysis.away_team}:</strong> {viewingAnalysis.ai_data.injuries.away.map(p => `${p.name} (${p.reason})`).join(", ")}
                  </p>
                )}
              </div>
            )}
            {viewingAnalysis.ai_data?.wildcard && (
              <div className="card" style={{ borderColor: "#2a1f00", background: "#13100a" }}>
                <div style={{ fontSize: 14, color: "#f59e0b", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>🃏 Wildcard</div>
                <p style={{ fontSize: 16, color: "#e2e8f0", lineHeight: 1.6 }}>{viewingAnalysis.ai_data.wildcard}</p>
              </div>
            )}
            {viewingAnalysis.confirmed_lineup && (
              <div className="card" style={{ padding: "14px 16px" }}>
                <div style={{ fontSize: 14, color: "#e2e8f0", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>🪑 Bench & Managers</div>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#4ade80" }}>{viewingAnalysis.home_team}</span>
                    {viewingAnalysis.confirmed_lineup.home?.coach && (
                      <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {viewingAnalysis.confirmed_lineup.home?.coach}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                    {(viewingAnalysis.confirmed_lineup.home?.substitutes || []).map((p, i) => (
                      <div key={i} style={{ background: "#1a1a28", border: "1px solid #2a2a40", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                        <span style={{ color: "#4ade80", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: "#a855f7" }}>{viewingAnalysis.away_team}</span>
                    {viewingAnalysis.confirmed_lineup.away?.coach && (
                      <span style={{ fontSize: 14, color: "#e2e8f0" }}>👔 {viewingAnalysis.confirmed_lineup.away?.coach}</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
                    {(viewingAnalysis.confirmed_lineup.away?.substitutes || []).map((p, i) => (
                      <div key={i} style={{ background: "#1a1a28", border: "1px solid #2a2a40", borderRadius: 20, padding: "4px 10px", fontSize: 15, fontWeight: 600, color: "#ccc", whiteSpace: "nowrap", flexShrink: 0 }}>
                        <span style={{ color: "#a855f7", marginRight: 4, fontSize: 14 }}>{p.number}</span>{p.name?.split(" ").pop()}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
