export interface TeamRoster {
  code: string;
  name: string;
  batters: readonly string[];
  bowlers: readonly string[];
}

export const DEMO_TEAMS: readonly [TeamRoster, TeamRoster] = [
  {
    code: "MUM",
    name: "Mumbai Mavericks",
    batters: [
      "A. Sharma",
      "R. Iyer",
      "S. Nair",
      "K. Patel",
      "V. Rao",
      "D. Kulkarni",
      "H. Mehta",
      "N. Joshi",
      "P. Deshmukh",
      "T. Verma",
      "M. Khan",
    ],
    bowlers: [
      "M. Khan",
      "T. Verma",
      "P. Deshmukh",
      "N. Joshi",
      "H. Mehta",
      "K. Patel",
    ],
  },
  {
    code: "BLR",
    name: "Bengaluru Blazers",
    batters: [
      "K. Gowda",
      "D. Padikkal",
      "S. Shetty",
      "A. Menon",
      "R. Singh",
      "P. Hegde",
      "V. Kumar",
      "J. Thomas",
      "Y. Chahal",
      "S. Ahmed",
      "B. Kumar",
    ],
    bowlers: [
      "B. Kumar",
      "S. Ahmed",
      "Y. Chahal",
      "J. Thomas",
      "V. Kumar",
      "R. Singh",
    ],
  },
];

export const DEMO_MATCH_ID = "demo";
export const DEMO_MATCH_TITLE = "Mumbai Mavericks vs Bengaluru Blazers";
export const DEMO_VENUE = "Krikbuzz Arena, Bengaluru";
export const T20_OVERS_PER_INNINGS = 20;
export const MAX_WICKETS = 10;
