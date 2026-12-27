// Privacy policy and terms pages for deep433.com. Served at /privacy and /terms.
// Change CONTACT_EMAIL below if you want a different contact address on both pages.
const CONTACT_EMAIL = "info@deep433.com";
const UPDATED = "27 December 2026";

const PRIVACY = [
  ["Who we are", "Deep433 is a football analytics and match prediction website run by Joseph Ojo in the United Kingdom. This page explains what information we collect when you use deep433.com and what we do with it."],
  ["What we collect", "When you sign in with Google, we receive your name and email address from your Google account. When you use the site we store your username, the predictions you make, your points and your position on the leaderboard. We do not receive your Google password."],
  ["How we use it", "We use this information to create and run your account, to save and score your predictions, to show leaderboards, and to contact you about your account or a round you took part in. We do not sell your personal information and we do not show you third party adverts based on it."],
  ["Google sign-in", "Google sign-in only shares your basic profile details (name and email address) with us. We never post on your behalf and we never read your emails, contacts or files."],
  ["Who else handles your data", "We use trusted services to run the site: Supabase (database and sign-in), Vercel (hosting) and Google (sign-in). Football data comes from a sports data provider and does not involve your personal information."],
  ["Cookies and storage", "We use your browser's storage only to keep you signed in and to remember basic settings. We do not use it to track you across other websites."],
  ["How long we keep it", "We keep your account information and predictions for as long as your account exists. If you ask us to delete your account, we remove your personal information, except where we need to keep a record to comply with the law."],
  ["Your rights", "You can ask us to show you the information we hold about you, correct it, or delete it. Email us at the address below and we will reply as soon as we can."],
  ["Children", "Deep433 is not aimed at children under 13 and we do not knowingly collect their information."],
  ["Changes", "If we change this policy we will update the date at the top of this page."],
];

const TERMS = [
  ["Using Deep433", "Deep433 is a free football analytics and prediction game. By signing in or making predictions you agree to these terms. If you do not agree, please do not use the site."],
  ["Your account", "Keep your sign-in details safe. You are responsible for what happens on your account. Please use one account per person."],
  ["Predictions and scoring", "Predictions are made for entertainment. Points are given for an exact score, a correct result and a correct over or under, as shown on the site. Final scores and points are decided by Deep433 and our decision on results and scoring is final."],
  ["Fair play", "Do not cheat, use more than one account, or try to interfere with the site. We may remove predictions, points or accounts that break these rules."],
  ["Rounds and rewards", "Rounds, start dates and any rewards are announced on our official channels and may change. We may end, pause or change a round when we need to, and we will tell you where we can."],
  ["Information on the site", "Statistics, ratings and match information are provided in good faith for interest only. We do not guarantee that they are complete or error free, and nothing on the site is betting, financial or professional advice."],
  ["Availability", "We work hard to keep the site running, but we cannot promise it will always be available or free of errors."],
  ["Our content", "The Deep433 name, logo, cards and the way the site is put together belong to us. Please do not copy or reuse them without asking."],
  ["Changes and law", "We may update these terms from time to time. These terms are governed by the law of England and Wales."],
];

export default function LegalPage({ kind }) {
  const isPrivacy = kind === "privacy";
  const rows = isPrivacy ? PRIVACY : TERMS;
  return (
    <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#e2e8f0", fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif", padding: "28px 20px 60px" }}>
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <a href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, textDecoration: "none", marginBottom: 26 }}>
          <img src="/deep433.jpg" alt="Deep433" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} />
          <span style={{ fontSize: 20, fontWeight: 900, color: "#4ade80" }}>DEEP433</span>
        </a>
        <h1 style={{ fontSize: 32, fontWeight: 900, color: "#fff", margin: "0 0 6px" }}>{isPrivacy ? "Privacy Policy" : "Terms of Service"}</h1>
        <div style={{ fontSize: 14, color: "#94a3b8", marginBottom: 28 }}>Last updated {UPDATED}</div>
        {rows.map(([h, p]) => (
          <section key={h} style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: "#fbbf24", margin: "0 0 6px" }}>{h}</h2>
            <p style={{ fontSize: 16, lineHeight: 1.65, margin: 0 }}>{p}</p>
          </section>
        ))}
        <section style={{ marginTop: 30, paddingTop: 20, borderTop: "1px solid #1e1e30" }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: "#fbbf24", margin: "0 0 6px" }}>Contact</h2>
          <p style={{ fontSize: 16, lineHeight: 1.65, margin: 0 }}>Questions about {isPrivacy ? "your information" : "these terms"}? Email <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "#4ade80" }}>{CONTACT_EMAIL}</a>.</p>
        </section>
        <div style={{ marginTop: 30, fontSize: 14, display: "flex", gap: 18 }}>
          <a href="/privacy" style={{ color: "#94a3b8" }}>Privacy</a>
          <a href="/terms" style={{ color: "#94a3b8" }}>Terms</a>
          <a href="/" style={{ color: "#94a3b8" }}>Home</a>
        </div>
      </div>
    </div>
  );
}
