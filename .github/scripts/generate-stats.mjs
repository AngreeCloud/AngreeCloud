import fs from "node:fs";
import path from "node:path";

const TOKEN = process.env.GITHUB_TOKEN;
const LOGIN = process.env.PROFILE_USER || "AngreeCloud";

if (!TOKEN) {
  throw new Error("GITHUB_TOKEN is not set");
}

const query = `
  query($login: String!) {
    user(login: $login) {
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
        totalCount
        nodes {
          stargazerCount
        }
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalRepositoriesWithContributedCommits
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`;

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `bearer ${TOKEN}`,
    "Content-Type": "application/json",
    "User-Agent": "angreecloud-profile-stats",
  },
  body: JSON.stringify({ query, variables: { login: LOGIN } }),
});

const payload = await response.json();

if (!response.ok || payload.errors) {
  throw new Error(JSON.stringify(payload.errors ?? payload, null, 2));
}

const user = payload.data.user;
const repos = user.repositories.nodes;
const contributions = user.contributionsCollection;

const stars = repos.reduce((total, repo) => total + repo.stargazerCount, 0);
const number = new Intl.NumberFormat("en-US").format;

const escapeXml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/* ---------------------------------------------------------------- stats card */

const CARD_W = 360;
const CARD_H = 214;

const rows = [
  ["Stars", stars],
  ["Commits", contributions.totalCommitContributions],
  ["Pull requests", contributions.totalPullRequestContributions],
  ["Issues", contributions.totalIssueContributions],
  ["Contributed to", contributions.totalRepositoriesWithContributedCommits],
];

const statsSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}" role="img" aria-label="GitHub stats">
  <style>
    text {
      font-family: 'Segoe UI', Ubuntu, 'Helvetica Neue', sans-serif;
      font-variant-numeric: tabular-nums;
    }
  </style>
  <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${CARD_H - 1}" rx="8" fill="#0d1117" stroke="#30363d" />
  <text x="28" y="40" fill="#58a6ff" font-size="18" font-weight="600">GitHub Stats</text>
  <line x1="28" y1="54" x2="${CARD_W - 28}" y2="54" stroke="#30363d" stroke-width="1" />
${rows
  .map(([label, value], index) => {
    const y = 84 + index * 26;
    return `  <text x="28" y="${y}" fill="#8b949e" font-size="14">${escapeXml(label)}</text>
  <text x="${CARD_W - 28}" y="${y}" text-anchor="end" fill="#e6edf3" font-size="14" font-weight="600">${number(value)}</text>`;
  })
  .join("\n")}
</svg>
`;

/* --------------------------------------------------------- contribution map */

const weeks = contributions.contributionCalendar.weeks;
const days = weeks.flatMap((week) => week.contributionDays);
const max = Math.max(1, ...days.map((day) => day.contributionCount));

const level = (count) => {
  if (count === 0) return "#161b22";
  if (count <= max * 0.25) return "#0e4429";
  if (count <= max * 0.5) return "#006d32";
  if (count <= max * 0.75) return "#26a641";
  return "#39d353";
};

const STEP = 13;
const CELL = 11;
const LEFT = 40;
const TOP = 26;
const RIGHT_PAD = 110;

const HEAT_W = LEFT + weeks.length * STEP + RIGHT_PAD;
const HEAT_H = TOP + 7 * STEP + 34;

const monthLabels = [];
weeks.forEach((week, index) => {
  for (const day of week.contributionDays) {
    const date = new Date(`${day.date}T00:00:00Z`);
    if (date.getUTCDate() !== 1) continue;
    const label = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    monthLabels.push(
      `<text x="${LEFT + index * STEP}" y="16" fill="#8b949e" font-size="11">${label}</text>`,
    );
  }
});

const cells = [];
weeks.forEach((week, i) => {
  week.contributionDays.forEach((day, j) => {
    cells.push(
      `<rect x="${LEFT + i * STEP}" y="${TOP + j * STEP}" width="${CELL}" height="${CELL}" rx="2" fill="${level(day.contributionCount)}" />`,
    );
  });
});

const legendY = TOP + 7 * STEP + 16;
const legendX = HEAT_W - RIGHT_PAD;
const legend = [
  `<text x="${legendX - 12}" y="${legendY + 9}" text-anchor="end" fill="#8b949e" font-size="11">Less</text>`,
  ...Array.from({ length: 5 }, (_, k) => {
    const value = k === 0 ? 0 : (max * k) / 4;
    return `<rect x="${legendX + k * STEP}" y="${legendY}" width="${CELL}" height="${CELL}" rx="2" fill="${level(value)}" />`;
  }),
  `<text x="${legendX + 5 * STEP + 8}" y="${legendY + 9}" fill="#8b949e" font-size="11">More</text>`,
].join("\n  ");

const heatSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${HEAT_W}" height="${HEAT_H}" viewBox="0 0 ${HEAT_W} ${HEAT_H}" role="img" aria-label="Contribution activity">
  <style>
    text {
      font-family: 'Segoe UI', Ubuntu, 'Helvetica Neue', sans-serif;
    }
  </style>
  ${monthLabels.join("\n  ")}
  ${cells.join("\n  ")}
  ${legend}
</svg>
`;

/* ------------------------------------------------------------------- output */

const outputDir = path.join(process.cwd(), "assets");
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "stats.svg"), statsSvg);
fs.writeFileSync(path.join(outputDir, "contributions.svg"), heatSvg);

console.log(
  `Generated stats for ${LOGIN}: ${stars} stars, ${contributions.totalCommitContributions} commits, ${contributions.contributionCalendar.totalContributions} contributions`,
);
