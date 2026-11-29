const pptxgen = require("pptxgenjs");

const A = "/Volumes/bollard-dev/bollard/docs/submission/assets/";
const BG = "0C0D0E", SLAB = "151718", INK = "ECECE7", STEEL = "9AA0A6", SEAM = "2A2D30";
const ROPE = "5A71FF", ROPE_INK = "8C9BFF", OK = "3FBF7A", WARN = "E3A73A", BREACH = "FF5A45";
const HEAD = "Arial", BODY = "Arial", MONO = "Courier New";

const ONLY = (process.env.SLIDES || "").split(",").filter(Boolean).map(Number);
const want = (n) => ONLY.length === 0 || ONLY.includes(n);
const OUT = process.env.OUT || "/Volumes/bollard-dev/bollard/docs/submission/bollard-deck.pptx";
const pres = new pptxgen();
pres.layout = "LAYOUT_16x9"; // 10 x 5.625 in
pres.title = "Bollard: Credit lines for Solana";
pres.author = "Bollard";
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };

pres.defineSlideMaster({
  title: "BOLLARD_TITLE",
  background: { color: BG },
  objects: [],
});
pres.defineSlideMaster({
  title: "BOLLARD_CONTENT",
  background: { color: BG },
  objects: [
    { text: { text: "BOLLARD", options: { x: 0.5, y: 5.2, w: 3, h: 0.25, fontFace: MONO, fontSize: 9, color: STEEL, charSpacing: 3, margin: 0 } } },
    { placeholder: { options: { name: "title", type: "title", x: 0.5, y: 0.38, w: 9, h: 0.75, fontFace: HEAD, fontSize: 28, bold: true, color: INK, margin: 0, valign: "top" }, text: "" } },
  ],
  slideNumber: { x: 9.1, y: 5.2, w: 0.4, h: 0.25, fontFace: MONO, fontSize: 9, color: STEEL, align: "right" },
});

const t = (s, text, o) => s.addText(text, { isTextBox: true, margin: 0, fontFace: BODY, color: INK, ...o });
const label = (s, text, o) => t(s, text, { fontFace: MONO, fontSize: 10, color: STEEL, charSpacing: 2, ...o });
const source = (s, text) => t(s, text, { x: 0.5, y: 4.85, w: 9, h: 0.25, fontSize: 10, color: STEEL, italic: true });
const card = (s, x, y, w, h, name) => s.addShape(pres.shapes.RECTANGLE, { x, y, w, h, fill: { color: SLAB }, line: { color: SEAM, width: 0.75 }, objectName: name });
const content = (title) => { const s = pres.addSlide({ masterName: "BOLLARD_CONTENT" }); s.addText(title, { placeholder: "title" }); return s; };
const shot = (s, file, x, y, w) => {
  s.addShape(pres.shapes.RECTANGLE, { x: x - 0.04, y: y - 0.04, w: w + 0.08, h: w / 1.6 + 0.08, fill: { color: SEAM }, line: { color: SEAM, width: 0 } });
  s.addImage({ path: A + file, x, y, w, h: w / 1.6, altText: "Screenshot of the live Bollard app on Solana devnet" });
};

// 1 · Name and one-liner, nothing else
if (want(1)) {
  const s = pres.addSlide({ masterName: "BOLLARD_TITLE" });
  t(s, "BOLLARD", { x: 0.75, y: 1.35, w: 8.5, h: 0.45, fontFace: HEAD, fontSize: 20, bold: true, color: STEEL, charSpacing: 8 });
  t(s, "CREDIT LINES\nFOR SOLANA", { x: 0.75, y: 1.9, w: 8.5, h: 2.3, fontFace: HEAD, fontSize: 66, bold: true, color: INK, lineSpacingMultiple: 0.95, valign: "top" });
  s.addNotes("Bollard. Credit lines for Solana. USDC credit lines for trading firms, with every line's risk public.");
}

// 2 · Problem
if (want(2)) {
  const s = content("On Solana, a trading firm must lock up more than it borrows");
  card(s, 0.5, 1.45, 4.35, 2.55, "stat-solana");
  label(s, "UNCOLLATERALIZED CREDIT ON SOLANA", { x: 0.75, y: 1.7, w: 3.9, h: 0.3 });
  t(s, "$0", { x: 0.75, y: 2.05, w: 3.9, h: 1.2, fontFace: MONO, fontSize: 72, bold: true, color: ROPE_INK });
  t(s, "Every loan on Kamino ($772M) and Jupiter Lend ($859M) is backed by more collateral than it lends.", { x: 0.75, y: 3.2, w: 3.9, h: 0.7, fontSize: 13, color: STEEL });
  card(s, 5.15, 1.45, 4.35, 2.55, "stat-elsewhere");
  label(s, "BORROWED ON OTHER CHAINS", { x: 5.4, y: 1.7, w: 3.9, h: 0.3 });
  t(s, "≈$850M", { x: 5.4, y: 2.05, w: 3.9, h: 1.2, fontFace: MONO, fontSize: 60, bold: true, color: INK });
  t(s, "Through protocols that lend against a firm's whole book, not only the collateral it posts.", { x: 5.4, y: 3.2, w: 3.9, h: 0.7, fontSize: 13, color: STEEL });
  t(s, "Working capital is a trading firm's inventory. On Solana it sits locked as collateral.", { x: 0.5, y: 4.25, w: 9, h: 0.4, fontSize: 15 });
  source(s, "Source: DefiLlama, uncollateralized-lending category and lending markets, Nov 2026");
  s.addNotes("Solana has deep lending, but all of it is overcollateralized. About 850 million dollars is borrowed through uncollateralized protocols on other chains. On Solana, zero.");
}

// 3 · Demand already exists
if (want(3)) {
  const s = content("Solana lenders already buy credit yield made elsewhere");
  const stats = [
    ["$85M", "of Huma's PST sits in Kamino and Jupiter Lend"],
    ["$44.5M", "of Maple's syrupUSDC sits in Kamino"],
    ["8.5–11%", "what top market makers pay for unsecured USDC lines on Wildcat"],
  ];
  stats.forEach(([n, d], i) => {
    const x = 0.5 + i * 3.05;
    card(s, x, 1.45, 2.85, 2.7, `demand-${i}`);
    t(s, n, { x: x + 0.25, y: 1.75, w: 2.4, h: 0.9, fontFace: MONO, fontSize: 36, bold: true, color: i === 2 ? ROPE_INK : INK });
    t(s, d, { x: x + 0.25, y: 2.75, w: 2.4, h: 1.2, fontSize: 14, color: STEEL, valign: "top" });
  });
  t(s, "Demand for credit yield is proven. The credit itself is still made off Solana.", { x: 0.5, y: 4.35, w: 9, h: 0.4, fontSize: 15 });
  source(s, "Sources: DefiLlama and Kamino API (Nov 2026); DefiLlama yields for Wildcat markets (28 Nov 2026)");
  s.addNotes("Lenders on Solana already hold credit tokens minted elsewhere and post them as collateral. Market makers already pay 8.5 to 11 percent for unsecured lines. Bollard makes that credit natively on Solana.");
}

// 4 · Product
if (want(4)) {
  const s = content("USDC credit lines, with every check on-chain");
  const rows = [
    ["Lines", "Part-secured revolving USDC lines for vetted trading desks"],
    ["Senior · Fender", "Lenders pick protection (blUSDC) or first-loss yield (bfUSDC)"],
    ["Harbormaster", "Posts signed attestations and can only tighten a line"],
    ["Lookthrough", "Every line's collateral, covenants and state, public and live"],
  ];
  rows.forEach(([h, d], i) => {
    const y = 1.45 + i * 0.85;
    s.addShape(pres.shapes.OVAL, { x: 0.5, y: y + 0.06, w: 0.28, h: 0.28, fill: { color: ROPE }, line: { color: ROPE, width: 0 } });
    t(s, h, { x: 0.95, y, w: 3.6, h: 0.32, fontSize: 15, bold: true });
    t(s, d, { x: 0.95, y: y + 0.33, w: 3.6, h: 0.45, fontSize: 12, color: STEEL, valign: "top" });
  });
  shot(s, "02-app-overview.png", 4.9, 1.45, 4.6);
  t(s, "app.bollard.credit · live on devnet", { x: 4.9, y: 4.45, w: 4.6, h: 0.3, fontFace: MONO, fontSize: 10, color: STEEL });
  s.addNotes("Four pieces. Lines for borrowers. Two tokens for lenders. Harbormaster, a risk engine that can only tighten. Lookthrough, a public page with every line's risk.");
}

// 5 · How a line works
if (want(5)) {
  const s = content("How a line works");
  const steps = [
    ["Approve", "Risk Council opens the line; it activates after a public timelock"],
    ["Draw", "The program checks 9 rules on every draw, each with its own error"],
    ["Watch", "Harbormaster attests equity every 10 minutes; reports are hashed on-chain"],
    ["Tighten", "Freeze, cut the limit or margin-call. Never loosen"],
    ["Cure or default", "Repay or post collateral; otherwise losses hit Fender first"],
  ];
  s.addShape(pres.shapes.LINE, { x: 0.85, y: 1.85, w: 8.1, h: 0, line: { color: SEAM, width: 1.5 } });
  steps.forEach(([h, d], i) => {
    const x = 0.5 + i * 1.8;
    s.addShape(pres.shapes.OVAL, { x: x + 0.1, y: 1.6, w: 0.5, h: 0.5, fill: { color: i === 3 ? BREACH : ROPE }, line: { color: BG, width: 2 } });
    t(s, String(i + 1), { x: x + 0.1, y: 1.6, w: 0.5, h: 0.5, fontFace: MONO, fontSize: 14, bold: true, align: "center", valign: "middle", color: "FFFFFF" });
    t(s, h, { x, y: 2.35, w: 1.65, h: 0.35, fontSize: 15, bold: true });
    t(s, d, { x, y: 2.75, w: 1.65, h: 1.5, fontSize: 12, color: STEEL, valign: "top" });
  });
  t(s, "Fast to tighten, slow to loosen: every loosening change waits on a public timelock.", { x: 0.5, y: 4.4, w: 9, h: 0.4, fontSize: 15 });
  s.addNotes("Approve, draw, watch, tighten, cure or default. The asymmetry is the point: tightening is instant, loosening is slow and public.");
}

// 6 · Order of loss
if (want(6)) {
  const s = content("One order of loss, enforced by the program");
  t(s, [
    { text: "Illustrative pool: ", options: { bold: true, color: INK } },
    { text: "$20M. Senior $16M, Fender $4M including a $0.5M manager stake.", options: { color: STEEL, breakLine: true } },
    { text: "A desk defaults ", options: { bold: true, color: INK } },
    { text: "on $4M drawn. Its $1.6M of on-chain collateral is sold at 5% slippage, leaving a $2.48M loss.", options: { color: STEEL, breakLine: true } },
    { text: "The rule: ", options: { bold: true, color: INK } },
    { text: "no line's unsecured exposure may exceed Fender's size, so one default never reaches Senior.", options: { color: STEEL } },
  ], { x: 0.5, y: 1.45, w: 4.1, h: 3.0, fontSize: 14, valign: "top", paraSpaceAfter: 10 });
  s.addChart(pres.charts.BAR, [{ name: "Loss absorbed ($M)", labels: ["Manager stake", "Fender holders", "Senior"], values: [0.5, 1.98, 0] }], {
    x: 4.9, y: 1.4, w: 4.6, h: 3.2, barDir: "bar", chartColors: [ROPE],
    showTitle: true, title: "Who absorbs a $2.48M loss ($M)", titleColor: INK, titleFontSize: 12, titleFontFace: BODY,
    showValue: true, dataLabelPosition: "outEnd", dataLabelColor: INK, dataLabelFontSize: 11, dataLabelFontFace: BODY, dataLabelFormatCode: "0.00",
    catAxisLabelColor: STEEL, catAxisLabelFontSize: 11, catAxisLabelFontFace: BODY, catAxisOrientation: "maxMin",
    valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, showLegend: false,
  });
  source(s, "Illustrative example, not live data. Mirrors the program's pool-value formulas.");
  s.addNotes("Losses run in a fixed order: on-chain collateral, the manager's own stake, Fender, and only then Senior. The program enforces a rule that keeps any single default away from Senior.");
}

// 7 · Built after Drift
if (want(7)) {
  const s = content("Built after Drift");
  card(s, 0.5, 1.45, 3.9, 3.05, "drift-stat");
  label(s, "DRIFT, 1 APR 2026", { x: 0.75, y: 1.7, w: 3.4, h: 0.3 });
  t(s, "$285M", { x: 0.75, y: 2.05, w: 3.4, h: 0.9, fontFace: MONO, fontSize: 48, bold: true, color: BREACH });
  t(s, "Two of five signers were tricked into pre-signing durable-nonce transactions. No timelock. No smart-contract bug.", { x: 0.75, y: 3.0, w: 3.4, h: 1.3, fontSize: 13, color: STEEL, valign: "top" });
  const ctrls = [
    ["Durable-nonce guard", "Admin and keeper instructions fail if the transaction starts with AdvanceNonceAccount"],
    ["Public timelock", "Raising a limit or restoring a factor waits as a PendingChange anyone can see"],
    ["Tighten-only keeper", "Harbormaster's key cannot loosen, liquidate or move funds"],
  ];
  ctrls.forEach(([h, d], i) => {
    const y = 1.45 + i * 1.03;
    s.addShape(pres.shapes.OVAL, { x: 4.75, y: y + 0.06, w: 0.28, h: 0.28, fill: { color: OK }, line: { color: OK, width: 0 } });
    t(s, h, { x: 5.2, y, w: 4.3, h: 0.32, fontSize: 15, bold: true });
    t(s, d, { x: 5.2, y: y + 0.34, w: 4.3, h: 0.6, fontSize: 12, color: STEEL, valign: "top" });
  });
  source(s, "Sources: BlockSec (3 Apr 2026), CoinDesk (2 Apr 2026). All three controls are live in the devnet program.");
  s.addNotes("Drift lost 285 million dollars without a code bug, through pre-signed admin transactions. Bollard refuses admin instructions in durable-nonce transactions, puts every loosening on a public timelock, and gives its risk engine a key that can only tighten.");
}

// 8 · Live on devnet
if (want(8)) {
  const s = content("Live on Solana devnet today");
  const facts = [
    ["18", "instructions in one Anchor 1.0 program"],
    ["20", "tests passing, including the nonce guard and default waterfall"],
    ["3", "fictional demo desks: Active, Frozen for stale data, Delinquent"],
  ];
  facts.forEach(([n, d], i) => {
    const y = 1.45 + i * 0.85;
    t(s, n, { x: 0.5, y, w: 0.9, h: 0.6, fontFace: MONO, fontSize: 30, bold: true, color: ROPE_INK });
    t(s, d, { x: 1.45, y: y + 0.08, w: 3.0, h: 0.6, fontSize: 13, color: STEEL, valign: "top" });
  });
  t(s, "Every attestation carries its report in a Memo; the program stores the hash, so anyone can verify it on Explorer.", { x: 0.5, y: 4.0, w: 4.0, h: 0.65, fontSize: 12, color: INK, valign: "top" });
  shot(s, "04-line-detail-cedar.png", 4.9, 1.45, 4.6);
  t(s, "Program CSTyG7iZghTmKro5hNnhFzAxDmdR131NsLWmwiAU1vvi", { x: 4.9, y: 4.45, w: 4.6, h: 0.3, fontFace: MONO, fontSize: 8, color: STEEL });
  s.addNotes("Everything shown is live on devnet: the program, a seeded pool and three fictional desks in three different states, with attestations you can verify on Explorer.");
}

// 9 · Business model
if (want(9)) {
  const s = content("We earn on the spread, like a credit fund");
  card(s, 0.5, 1.45, 2.85, 2.4, "bm-fee");
  t(s, "1.25%", { x: 0.75, y: 1.7, w: 2.4, h: 0.8, fontFace: MONO, fontSize: 36, bold: true, color: ROPE_INK });
  t(s, "of drawn USDC a year, taken as a share of the interest borrowers pay", { x: 0.75, y: 2.55, w: 2.4, h: 1.1, fontSize: 13, color: STEEL, valign: "top" });
  card(s, 3.55, 1.45, 2.85, 2.4, "bm-orig");
  t(s, "0.25–0.5%", { x: 3.8, y: 1.7, w: 2.4, h: 0.8, fontFace: MONO, fontSize: 32, bold: true, color: INK });
  t(s, "origination fee on each approved limit", { x: 3.8, y: 2.55, w: 2.4, h: 1.1, fontSize: 13, color: STEEL, valign: "top" });
  card(s, 6.6, 1.45, 2.9, 2.4, "bm-bench");
  t(s, "≈1.3%", { x: 6.85, y: 1.7, w: 2.4, h: 0.8, fontFace: MONO, fontSize: 36, bold: true, color: INK });
  t(s, "what Maple keeps of loans outstanding: $15.0M on $1.13B", { x: 6.85, y: 2.55, w: 2.4, h: 1.1, fontSize: 13, color: STEEL, valign: "top" });
  t(s, "$100M drawn earns about $1.25M a year before origination fees.", { x: 0.5, y: 4.1, w: 9, h: 0.4, fontSize: 15 });
  source(s, "Benchmark: DefiLlama, Maple revenue and loans outstanding, Nov 2026. Fees are v0 parameters, not live revenue.");
  s.addNotes("The protocol takes a share of interest, about 1.25 percent of drawn a year, plus origination. Maple, the closest benchmark, keeps about 1.3 percent.");
}

// 10 · Competition
if (want(10)) {
  const s = content("Where Bollard sits");
  const H = { bold: true, color: INK, fill: { color: SLAB }, fontFace: BODY, fontSize: 12 };
  const C = (v, o = {}) => ({ text: v, options: { color: STEEL, fontFace: BODY, fontSize: 12, ...o } });
  const rows = [
    [{ text: "", options: H }, { text: "Collateral", options: H }, { text: "On Solana", options: H }, { text: "Borrowers", options: H }],
    [C("Maple", { bold: true, color: INK }), C("About 150% (syrupUSDC book)"), C("Bridged token"), C("Institutions")],
    [C("Wildcat", { bold: true, color: INK }), C("None"), C("No"), C("Top market makers")],
    [C("Kamino, Jupiter Lend", { bold: true, color: INK }), C("Over 100%"), C("Yes"), C("Anyone")],
    [C("Bollard", { bold: true, color: ROPE_INK }), C("35%+ on-chain, rest underwritten", { color: INK }), C("Native", { color: INK }), C("Vetted trading desks", { color: INK })],
  ];
  s.addTable(rows, { x: 0.5, y: 1.45, w: 9, colW: [2.3, 2.9, 1.7, 2.1], rowH: 0.52, border: { type: "solid", color: SEAM, pt: 0.75 }, fill: { color: BG }, valign: "middle", margin: 0.08 });
  t(s, "The middle ground: secured enough to liquidate on-chain, underwritten enough to be worth borrowing.", { x: 0.5, y: 4.3, w: 9, h: 0.4, fontSize: 15 });
  source(s, "Sources: maple.finance transparency page (24 Nov 2026); DefiLlama (Nov 2026).");
  s.addNotes("Maple lends at about 150 percent collateral. Wildcat lends unsecured, off Solana. Kamino and Jupiter Lend are overcollateralized. Bollard is part-secured on-chain, native to Solana, for vetted desks.");
}

// 11 · Next 90 days
if (want(11)) {
  const s = content("Next 90 days");
  const ms = [
    ["Validate", "15 trading-desk and 10 lender calls. Pass mark: 3 term sheets of $1M+ and $5M of soft lender commitments"],
    ["Harden", "Audit; SOL and LST collateral via Pyth; Token ACL for Fender; Risk Council on Squads; a USDG pool"],
    ["Launch", "Guarded mainnet pool of $5–20M with 2–3 desks; then Senior in an isolated Kamino market"],
  ];
  ms.forEach(([h, d], i) => {
    const x = 0.5 + i * 3.05;
    card(s, x, 1.45, 2.85, 2.85, `ms-${i}`);
    label(s, `0${i + 1}`, { x: x + 0.25, y: 1.7, w: 1, h: 0.3, color: ROPE_INK });
    t(s, h, { x: x + 0.25, y: 2.05, w: 2.4, h: 0.4, fontSize: 18, bold: true });
    t(s, d, { x: x + 0.25, y: 2.55, w: 2.4, h: 1.6, fontSize: 12, color: STEEL, valign: "top" });
  });
  s.addNotes("Validate with real desks and lenders, harden with an audit and v1 features, then launch a small guarded pool.");
}

// 12 · Team and ask
if (want(12)) {
  const s = content("Team and ask");
  card(s, 0.5, 1.45, 4.35, 3.0, "team");
  label(s, "TEAM", { x: 0.75, y: 1.7, w: 3.9, h: 0.3 });
  [["Kunal Drall", "Co-founder · Lead architect"], ["Daksh Drall", "Co-founder · Marketing"]].forEach(([n, r], i) => {
    const y = 2.1 + i * 1.0;
    s.addShape(pres.shapes.OVAL, { x: 0.75, y: y + 0.05, w: 0.5, h: 0.5, fill: { color: ROPE }, line: { color: ROPE, width: 0 } });
    t(s, n.split(" ").map((w) => w[0]).join(""), { x: 0.75, y: y + 0.05, w: 0.5, h: 0.5, fontFace: MONO, fontSize: 13, bold: true, color: "FFFFFF", align: "center", valign: "middle" });
    t(s, n, { x: 1.45, y, w: 3.2, h: 0.32, fontSize: 16, bold: true });
    t(s, r, { x: 1.45, y: y + 0.34, w: 3.2, h: 0.3, fontSize: 12, color: STEEL });
  });
  card(s, 5.15, 1.45, 4.35, 3.0, "ask");
  label(s, "ASK", { x: 5.4, y: 1.7, w: 3.9, h: 0.3 });
  t(s, [
    { text: "Pilot desks that want a USDC line on Solana", options: { bullet: true, breakLine: true } },
    { text: "Fender capital for a $5–20M guarded pool", options: { bullet: true, breakLine: true } },
    { text: "Intros to Kamino and Jupiter Lend risk teams", options: { bullet: true } },
  ], { x: 5.4, y: 2.1, w: 3.9, h: 2.1, fontSize: 14, paraSpaceAfter: 8, valign: "top" });
  t(s, "app.bollard.credit  ·  bollard.credit/docs  ·  github.com/kunal-drall/bollard", { x: 0.5, y: 4.6, w: 9, h: 0.3, fontFace: MONO, fontSize: 10, color: ROPE_INK });
  s.addNotes("Close with who you are and what you need: pilot desks, first-loss capital, and introductions to Solana lending risk teams.");
}

pres.writeFile({ fileName: OUT }).then((f) => console.log("wrote", f));
