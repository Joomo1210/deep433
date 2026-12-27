import { useEffect, useMemo, useState } from "react";

// ─── helpers ───────────────────────────────────────────────────────────────
const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const pairKey = (h, a) => `${norm(h)}|${norm(a)}`;
const localDateString = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const LEAGUE_LABELS = {
  pl: "Premier League", laliga: "La Liga", seriea: "Serie A", bundesliga: "Bundesliga", ligue1: "Ligue 1",
  ucl: "Champions League", uel: "Europa League", championship: "Championship", leaguecup: "League Cup",
};
function timeLabel(statusRaw, elapsed) {
  switch (statusRaw) {
    case "1H": return elapsed ? `${elapsed}'` : "1H";
    case "HT": return "HT";
    case "2H": return elapsed > 90 ? `90+${elapsed - 90}'` : elapsed ? `${elapsed}'` : "2H";
    case "ET": return elapsed ? `${elapsed}'` : "ET";
    case "BT": return "BT";
    case "P": return "Pens";
    case "INT": return "INT";
    default: return statusRaw || "LIVE";
  }
}
function dayWord(iso) {
  const d = new Date(iso); const now = new Date();
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((d0 - t0) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");

// Today's scores for every league, one request, refreshed every 2 minutes.
function useLiveScores() {
  const [fixtures, setFixtures] = useState([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const r = await fetch(`/api/live-scores?leagueId=all&date=${localDateString()}`);
        const d = await r.json();
        if (!ignore) setFixtures(d.fixtures || []);
      } catch { if (!ignore) setFixtures([]); }
      if (!ignore) setLoaded(true);
    }
    load();
    const t = setInterval(load, 120000);
    return () => { ignore = true; clearInterval(t); };
  }, []);
  return { fixtures, loaded };
}

// Curated matches: the same four tables the Predict tab reads.
function useCurated(supabase) {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let ignore = false;
    async function load() {
      if (!supabase) { setLoaded(true); return; }
      try {
        const tables = ["leaderboard_fixtures", "euro_fixtures", "monday_fixtures", "daily_fixtures"];
        const res = await Promise.all(tables.map(t => supabase.from(t).select("home_team, away_team, kickoff, league_label")));
        const seen = new Set(); const out = [];
        res.forEach(r => (r.data || []).forEach(x => {
          if (!x.home_team || !x.away_team || !x.kickoff) return;
          const k = pairKey(x.home_team, x.away_team);
          if (seen.has(k)) return; seen.add(k); out.push(x);
        }));
        if (!ignore) setRows(out);
      } catch { if (!ignore) setRows([]); }
      if (!ignore) setLoaded(true);
    }
    load();
    return () => { ignore = true; };
  }, [supabase]);
  return { rows, loaded };
}

function Crest({ src, size = 20 }) {
  if (!src) return <span style={{ width: size, height: size, flexShrink: 0 }} />;
  return <img src={src} alt="" width={size} height={size} style={{ objectFit: "contain", flexShrink: 0 }} />;
}

export default function LandingPage({ onGetStarted, onTeamCompare, supabase }) {
  const { fixtures: live, loaded: liveLoaded } = useLiveScores();
  const { rows: curatedRows, loaded: curatedLoaded } = useCurated(supabase);

  // Curated list: still to play, or kicked off in the last 3 hours (so live games stay visible), soonest first.
  const curated = useMemo(() => {
    const byPair = {};
    live.forEach(f => { byPair[pairKey(f.home, f.away)] = f; });
    const now = Date.now();
    return curatedRows
      .filter(r => new Date(r.kickoff).getTime() > now - 3 * 3600e3)
      .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))
      .slice(0, 8)
      .map(r => ({ ...r, live: byPair[pairKey(r.home_team, r.away_team)] }));
  }, [curatedRows, live]);

  // Live scores list: live first, then coming up, then finished.
  const scores = useMemo(() => {
    const rank = (f) => (f.status === "live" ? 0 : f.status === "finished" ? 2 : 1);
    return [...live].sort((a, b) => rank(a) - rank(b) || new Date(a.kickoff) - new Date(b.kickoff)).slice(0, 12);
  }, [live]);
  const liveCount = live.filter(f => f.status === "live").length;

  return (
    <div style={{ minHeight: "100vh", background: "#0a0010", color: "#f0f0f0", fontFamily: "'Inter','Helvetica Neue',sans-serif", overflowX: "hidden" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700;900&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .pulse { animation: pulse 2s ease-in-out infinite; }
        @keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:0.5 } }
        .cta-btn { background: linear-gradient(135deg, #4ade80, #22c55e); border: none; border-radius: 12px; color: #060f06; cursor: pointer; font-family: inherit; font-size: 17px; font-weight: 800; padding: 16px 40px; transition: opacity 0.2s, transform 0.15s; text-decoration: none; display: inline-block; }
        .cta-btn:hover { opacity: 0.9; transform: translateY(-2px); }
        .cta-btn-purple { background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; border-radius: 12px; color: #fff; cursor: pointer; font-family: inherit; font-size: 17px; font-weight: 800; padding: 16px 40px; transition: opacity 0.2s, transform 0.15s; text-decoration: none; display: inline-block; }
        .cta-btn-purple:hover { opacity: 0.9; transform: translateY(-2px); }
        .ghost-btn { background: none; border: 1.5px solid #3a2a5a; border-radius: 10px; color: #888; cursor: pointer; font-family: inherit; font-size: 14px; font-weight: 600; padding: 10px 24px; transition: all 0.2s; text-decoration: none; display: inline-block; }
        .ghost-btn:hover { border-color: #7c3aed; color: #a78bfa; }
        .nav-cta-btn { background: #4ade80; border: none; border-radius: 8px; color: #0a0f0a; cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 800; padding: 8px 14px; white-space: nowrap; flex-shrink: 0; transition: background 0.2s; }
        .nav-cta-btn:hover { background: #22c55e; }
        .post-card { display: block; background: #13102a; border: 1px solid #2a1f4a; border-radius: 14px; padding: 22px; text-decoration: none; transition: border-color 0.2s, transform 0.15s; }
        .post-card:hover { border-color: #4ade80; transform: translateY(-2px); }
        .predict-strip { background: linear-gradient(135deg, #13102a, #0d0018); border: 1px solid #2a1f4a; border-radius: 16px; padding: 28px; display: flex; justify-content: space-between; align-items: center; gap: 20px; flex-wrap: wrap; }
        @media (max-width: 768px) {
          .posts-grid { grid-template-columns: 1fr !important; }
          .hero-title { font-size: 17px !important; }
        }
        @media (max-width: 480px) {
          .nav-subtitle { display: none !important; }
          .nav-cta-btn { font-size: 11px !important; padding: 7px 10px !important; }
        }
      `}</style>

      {/* NAV */}
      <nav style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 100, background: "rgba(10,0,16,0.95)", backdropFilter: "blur(12px)", borderBottom: "1px solid #2a1f4a", padding: "0 24px", height: 64, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src="/deep433.jpg" alt="Deep433" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} />
          <div>
            <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, color: "#4ade80", letterSpacing: 2 }}>DEEP433</div>
            <div className="nav-subtitle" style={{ fontSize: 9, color: "#7c3aed", letterSpacing: 2, fontWeight: 700 }}>DATA-DRIVEN FOOTBALL INSIGHTS</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <button className="nav-cta-btn" onClick={onGetStarted}>Predict a Match</button>
        </div>
      </nav>

      {/* HERO */}
      <section style={{ padding: "90px 24px 20px", maxWidth: 900, margin: "0 auto", textAlign: "center" }}>
        <div className="hero-title" style={{ fontSize: 20, fontWeight: 800, color: "#f0f0f0", lineHeight: 1.4, marginBottom: 10 }}>
          The data has spoken. <span style={{ color: "#7c3aed" }}>The AI has its call.</span> <span style={{ color: "#4ade80" }}>What's yours?</span>
        </div>
        <p style={{ fontSize: 14, color: "#94a3b8", lineHeight: 1.5, marginBottom: 0 }}>
          Predict free, beat the AI and climb the leaderboard.
        </p>
        <div style={{ margin: "18px auto 0", maxWidth: 520, background: "linear-gradient(135deg,#1a1405,#0d0018)", border: "1px solid #f59e0b66", borderRadius: 16, padding: "18px 20px", textAlign: "center", boxShadow: "0 0 30px rgba(245,158,11,0.12)" }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 2, color: "#f59e0b", marginBottom: 6 }}>JANUARY TO MAY</div>
          <div style={{ fontSize: 24, fontWeight: 900, color: "#f0f0f0", lineHeight: 1.2 }}><span style={{ color: "#f59e0b" }}>Up to £300</span> shared by the top 3</div>
          <div style={{ fontSize: 14, color: "#94a3b8", lineHeight: 1.5, marginTop: 8 }}>Predict free on curated matches. Everyone starts on a clean slate from 1st January. The top 3 on the leaderboard in May share the prize.</div>
          <button className="cta-btn" onClick={onGetStarted} style={{ marginTop: 14, padding: "13px 28px", fontSize: 16 }}>⚡ Predict free</button>
        </div>
      </section>

      {/* CURATED MATCHES */}
      <section style={{ maxWidth: 900, margin: "0 auto", padding: "24px 20px 10px" }}>
        <div style={{ textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#f0f0f0" }}>Curated Matches</div>
          <div style={{ fontSize: 14, color: "#94a3b8", marginTop: 4 }}>Hand-picked matches to predict, free.</div>
        </div>
        {!curatedLoaded && <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14 }}>Loading matches…</div>}
        {curatedLoaded && curated.length === 0 && (
          <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14, background: "#13102a", border: "1px solid #2a1f4a", borderRadius: 12, padding: "18px 16px" }}>No curated matches right now. New ones appear here whenever they are available.</div>
        )}
        <div style={{ display: "grid", gap: 10 }}>
          {curated.map((r, i) => {
            const lf = r.live;
            const isLive = lf?.status === "live";
            const isDone = lf?.status === "finished";
            return (
              <div key={i} style={{ background: "#13102a", border: `1px solid ${isLive ? "#ef444455" : "#2a1f4a"}`, borderRadius: 12, padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 74, flexShrink: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: isLive ? "#ef4444" : "#4ade80", letterSpacing: 0.4 }}>{isLive ? `🔴 ${timeLabel(lf.statusRaw, lf.elapsed)}` : isDone ? "FT" : dayWord(r.kickoff)}</div>
                  <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>{isLive || isDone ? "" : clock(r.kickoff)}</div>
                </div>
                <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 15, fontWeight: 800, color: "#f0f0f0" }}>
                    <Crest src={lf?.homeLogo} size={18} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.home_team}</span>
                    {(isLive || isDone) && <span style={{ marginLeft: "auto", color: isLive ? "#ef4444" : "#e2e8f0" }}>{lf.score?.home ?? 0}</span>}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 15, fontWeight: 800, color: "#f0f0f0", marginTop: 3 }}>
                    <Crest src={lf?.awayLogo} size={18} /><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.away_team}</span>
                    {(isLive || isDone) && <span style={{ marginLeft: "auto", color: isLive ? "#ef4444" : "#e2e8f0" }}>{lf.score?.away ?? 0}</span>}
                  </div>
                  {r.league_label && <div style={{ fontSize: 10.5, color: "#818cf8", fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 4 }}>{r.league_label}</div>}
                </div>
                {!isDone && !isLive && <button onClick={onGetStarted} style={{ background: "#4ade80", border: "none", borderRadius: 8, color: "#0a0f0a", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 800, padding: "8px 14px", flexShrink: 0 }}>Predict →</button>}
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginTop: 22 }}>
          <button className="cta-btn" onClick={onGetStarted}>⚡ Predict a Match</button>
          <button className="cta-btn-purple" onClick={onTeamCompare}>⚔️ Team Compare</button>
        </div>
      </section>

      {/* LIVE SCORES */}
      <section style={{ maxWidth: 900, margin: "0 auto", padding: "40px 20px 40px" }}>
        <div style={{ textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#f0f0f0" }}>Live Scores</div>
          <div style={{ fontSize: 14, color: "#94a3b8", marginTop: 4 }}>{liveCount > 0 ? `${liveCount} live now · updates every 2 minutes` : "Today's matches across the major leagues"}</div>
        </div>
        {!liveLoaded && <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14 }}>Loading scores…</div>}
        {liveLoaded && scores.length === 0 && (
          <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 14, background: "#13102a", border: "1px solid #2a1f4a", borderRadius: 12, padding: "18px 16px" }}>No matches today. Check back on matchday.</div>
        )}
        <div style={{ display: "grid", gap: 8 }}>
          {scores.map((f, i) => {
            const isLive = f.status === "live";
            const isDone = f.status === "finished";
            return (
              <div key={i} style={{ background: "#13102a", border: `1px solid ${isLive ? "#ef444455" : "#2a1f4a"}`, borderRadius: 10, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 52, flexShrink: 0, fontSize: 12, fontWeight: 800, color: isLive ? "#ef4444" : isDone ? "#e2e8f0" : "#4ade80" }}>{isLive ? timeLabel(f.statusRaw, f.elapsed) : isDone ? (f.statusRaw === "AET" ? "AET" : f.statusRaw === "PEN" ? "PEN" : "FT") : clock(f.kickoff)}</div>
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.home}</span>
                  <Crest src={f.homeLogo} size={18} />
                </div>
                <div style={{ minWidth: 46, textAlign: "center", fontSize: 15, fontWeight: 900, color: isLive ? "#ef4444" : "#f0f0f0", flexShrink: 0 }}>{isLive || isDone ? `${f.score?.home ?? 0}-${f.score?.away ?? 0}` : "v"}</div>
                <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <Crest src={f.awayLogo} size={18} />
                  <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f0f0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.away}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ textAlign: "center", marginTop: 16 }}>
          <button onClick={onGetStarted} style={{ background: "none", border: "none", fontSize: 14, color: "#4ade80", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>All scores in the app →</button>
        </div>
      </section>

      {/* What's inside */}
      <section style={{ background: "#f6f7f5", padding: "48px 20px 60px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ textAlign: "center", marginBottom: 32 }}>
            <div style={{ fontSize: 28, fontWeight: 900, color: "#111", marginBottom: 6 }}>Everything in One App</div>
            <div style={{ fontSize: 14, color: "#4ade80", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5 }}>Your Toolkit</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            {[
              { icon: "⚡", title: "Predict", desc: "Make your call before kickoff and compare it with the AI's prediction.", go: onGetStarted },
              { icon: "🏆", title: "Leaderboard", desc: "Score points on every prediction and climb the board.", go: onGetStarted },
              { icon: "🔴", title: "Live Scores", desc: "Real-time scores across every major league and tournament.", go: onGetStarted },
              { icon: "🆚", title: "You vs AI", desc: "Track your prediction record against the AI all season.", go: onGetStarted },
              { icon: "📋", title: "History", desc: "Every prediction you've made, all in one place.", go: onGetStarted },
              { icon: "⚔️", title: "Team Compare", desc: "Put any two teams head to head on the numbers.", go: onTeamCompare },
            ].map(item => (
              <button key={item.title} onClick={item.go} style={{ display: "block", textAlign: "left", cursor: "pointer", fontFamily: "inherit", background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "18px 16px" }}>
                <div style={{ fontSize: 24, marginBottom: 8 }}>{item.icon}</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#111", marginBottom: 4 }}>{item.title}</div>
                <div style={{ fontSize: 12.5, color: "#777", lineHeight: 1.5 }}>{item.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* PREDICT STRIP */}
      <section style={{ padding: "50px 24px 100px", maxWidth: 900, margin: "0 auto" }}>
        <div className="predict-strip">
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2, color: "#4ade80", textTransform: "uppercase", marginBottom: 8 }}>Your Turn</div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>Make your own prediction.</div>
            <div style={{ fontSize: 14, color: "#94a3b8", marginTop: 6 }}>Lock in a scoreline and see how it compares to the AI's guess. Free to play.</div>
          </div>
          <button className="cta-btn" onClick={onGetStarted}>⚡ Predict Now</button>
        </div>
      </section>

      {/* FOOTER */}
      <footer style={{ borderTop: "1px solid #2a1f4a", padding: "32px 24px", textAlign: "center" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 8 }}>
          <img src="/deep433.jpg" alt="Deep433" style={{ width: 24, height: 24, borderRadius: "50%", objectFit: "cover" }} />
          <div style={{ fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, color: "#4ade80", letterSpacing: 2 }}>DEEP433</div>
        </div>
        <div style={{ fontSize: 12, color: "#444", marginBottom: 8 }}>Data-driven football insights, brought to you by deep433.com</div>
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 16, marginTop: 4 }}>
          <a href="/privacy" style={{ fontSize: 12, color: "#94a3b8", textDecoration: "none" }}>Privacy</a>
          <a href="/terms" style={{ fontSize: 12, color: "#94a3b8", textDecoration: "none" }}>Terms</a>
          <a href="https://x.com/Deep_433" target="_blank" rel="noreferrer" aria-label="Follow Deep433 on X" style={{ display: "inline-flex", color: "#94a3b8" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
          </a>
        </div>
      </footer>
    </div>
  );
}
