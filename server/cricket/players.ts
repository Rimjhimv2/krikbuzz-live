import type { TeamInfo } from '../db/types.js';

export const TEAM_INDIA: TeamInfo = {
  code: 'IND',
  name: 'India',
  color: '#2563EB',
  players: [
    'R. Sharma',
    'Y. Jaiswal',
    'V. Kohli',
    'S. Yadav',
    'R. Pant',
    'H. Pandya',
    'R. Jadeja',
    'A. Patel',
    'K. Yadav',
    'J. Bumrah',
    'A. Singh',
  ],
  bowlers: ['J. Bumrah', 'A. Singh', 'H. Pandya', 'A. Patel', 'K. Yadav', 'R. Jadeja'],
};

export const TEAM_AUSTRALIA: TeamInfo = {
  code: 'AUS',
  name: 'Australia',
  color: '#EAB308',
  players: [
    'T. Head',
    'M. Marsh',
    'S. Smith',
    'G. Maxwell',
    'J. Inglis',
    'M. Stoinis',
    'T. David',
    'P. Cummins',
    'M. Starc',
    'A. Zampa',
    'J. Hazlewood',
  ],
  bowlers: ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell', 'M. Stoinis'],
};

export const TEAM_ENGLAND: TeamInfo = {
  code: 'ENG',
  name: 'England',
  color: '#DC2626',
  players: [
    'P. Salt',
    'J. Buttler',
    'W. Jacks',
    'H. Brook',
    'L. Livingstone',
    'J. Bethell',
    'S. Curran',
    'J. Archer',
    'A. Rashid',
    'M. Wood',
    'R. Topley',
  ],
  bowlers: ['J. Archer', 'M. Wood', 'S. Curran', 'A. Rashid', 'R. Topley', 'L. Livingstone'],
};

export const SHOT_DESCRIPTIONS: Record<string, string[]> = {
  dot: [
    'defended solidly back down the pitch',
    'sharp seam movement, beaten outside off',
    'punched straight to mid-off',
    'cramped for room, tapped to point',
    'accurate yorker, dug out safely',
  ],
  single: [
    'tucked neatly into the leg side for one',
    'driven firmly to deep cover for a single',
    'guided down to third man for one',
    'worked through mid-wicket for a quick single',
  ],
  two: [
    'placed into the vacant deep square gap for two',
    'lofted over extra cover, well chased for a couple',
    'clipped off the pads into deep mid-wicket for two',
  ],
  three: [
    'timed beautifully through covers, brilliant chase saves the boundary, three taken',
    'flicked deep into wide long-on, three runs',
  ],
  four: [
    'cracked through extra cover for a scorching FOUR',
    'pulled authoritatively in front of square for FOUR',
    'delicate late cut past backward point for FOUR',
    'lofted cleanly inside-out over cover for FOUR',
    'whipped off the pads past fine leg for FOUR',
  ],
  six: [
    'launched high and handsome over long-on for a massive SIX',
    'dispatched effortlessly over deep mid-wicket for SIX',
    'stepped down and hammered straight back over the bowler for SIX',
    'picked up early and slog-swept into the second tier for SIX',
  ],
  wide: [
    'sprayed well down the leg side, called wide',
    'pushed too wide outside the tramline, wide signaled',
  ],
  noball: [
    'overstepped the popping crease, no-ball signaled',
    'high full toss above waist height, called no-ball',
  ],
  bye: ['beats the keeper and races away for byes'],
  legbye: ['deflects off the thigh pad for leg-byes'],
  bowled: ['cleans him up! Timber disturbed right at the base of off stump'],
  caught: ['miscued high into the night sky and safely pouched in the deep'],
  lbw: ['trapped plumb in front of middle stump, finger goes up'],
  stumped: ['beaten in the flight, keeper whips the bails off in a flash'],
  runout: ['direct hit at the non-striker end! Short of the crease'],
};
