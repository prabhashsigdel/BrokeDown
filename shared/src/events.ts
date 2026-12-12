// World News events. Each event is data plus a handler that uses the EventApi
// the engine provides, so this file contains no flow-control logic of its own.

import { AIRPORT_TILES, BOARD_SIZE, COUNTRY_TILES, REGIONS, REGION_IDS, isOwnable, tileDef } from './board.js';
import { availableCash, netWorth, propertiesOf } from './rules.js';
import { MAX_CARDS } from './board.js';
import type { Creditor, Effect, GameState, Player, PlayerId, RegionId } from './types.js';

export interface EventApi {
  state: GameState;
  /** The player who drew the event. */
  player: Player;
  random(): number;
  pick<T>(items: readonly T[]): T;
  gain(playerId: PlayerId, amount: number, reason: string): void;
  /**
   * Make a player pay. Creates a debt if they cannot afford it.
   * `reactable` lets the drawer use a Tax Haven card when paying the bank.
   */
  charge(playerId: PlayerId, amount: number, to: Creditor, reason: string, reactable?: boolean): void;
  /** Move the drawer to a tile and resolve it. */
  moveTo(index: number, collectSalary: boolean): void;
  /** Move the drawer by a number of steps (negative = backwards) and resolve the tile. */
  moveBy(steps: number): void;
  sendToDetained(): void;
  addEffect(effect: Omit<Effect, 'id'>): void;
  /** Gives a random ability card. Returns false if the hand is full. */
  giveCard(playerId: PlayerId): boolean;
  /** Removes a random card. Returns false if the player has none. */
  removeRandomCard(playerId: PlayerId): boolean;
  /** Destroy one building level (owners may react with Insurance). */
  destroyBuilding(index: number, reason: string): void;
  /** Multiply the stock price (e.g. 0.7 for -30%). */
  stockMultiply(factor: number): void;
  scheduleStockCrash(inRounds: number): void;
  /** Buy an unowned property remotely at a given price. */
  buyProperty(index: number, price: number): void;
}

export interface EventOption {
  label: string;
  /** Whether the drawer can pick this option right now. */
  available?: (api: EventApi) => boolean;
  apply: (api: EventApi) => string;
}

export interface WorldEvent {
  id: string;
  title: string;
  /** Static description shown before a choice is made. */
  text: string;
  category: 'personal' | 'choice' | 'global';
  weight: number;
  canDraw?: (state: GameState, drawer: Player) => boolean;
  /** For personal/global events: apply and return the text shown in the news flash. */
  apply?: (api: EventApi) => string;
  /** For choice events. */
  options?: EventOption[];
}

const money = (n: number) => `$${n.toLocaleString('en-US')}`;

function activeIds(state: GameState): PlayerId[] {
  return state.order.filter((id) => state.players.find((p) => p.id === id)?.status === 'active');
}

function nextUnownedAhead(state: GameState, from: number): number | null {
  for (let step = 1; step < BOARD_SIZE; step++) {
    const i = (from + step) % BOARD_SIZE;
    if (isOwnable(i) && !state.tiles[i]?.owner) return i;
  }
  return null;
}

function builtCountries(state: GameState): number[] {
  return COUNTRY_TILES.filter((i) => (state.tiles[i]?.level ?? 0) > 0);
}

function regionName(id: RegionId): string {
  return REGIONS[id].name;
}

export const EVENTS: WorldEvent[] = [
  // -------------------------------------------------------------- personal
  {
    id: 'inheritance',
    title: 'Surprise Inheritance',
    text: 'A distant relative you never met left you money.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.gain(api.player.id, 150, 'inheritance');
      return `A distant relative left ${api.player.name} ${money(150)}.`;
    },
  },
  {
    id: 'viral',
    title: 'Gone Viral',
    text: 'Your travel vlog blew up overnight.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.gain(api.player.id, 100, 'viral video');
      return `${api.player.name}'s travel vlog went viral. Ad money: ${money(100)}.`;
    },
  },
  {
    id: 'consulting',
    title: 'Consulting Gig',
    text: 'A company abroad needs your expertise.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.gain(api.player.id, 120, 'consulting gig');
      return `${api.player.name} lands a consulting gig abroad and earns ${money(120)}.`;
    },
  },
  {
    id: 'lottery',
    title: 'Lottery Winner',
    text: 'Your numbers came up.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.gain(api.player.id, 200, 'lottery');
      return `${api.player.name} wins the national lottery: ${money(200)}!`;
    },
  },
  {
    id: 'remoteJob',
    title: 'Remote Job Payday',
    text: 'Your remote job pays a bonus for every country you work from.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const countries = propertiesOf(api.state, api.player.id).filter((i) => tileDef(i).type === 'country').length;
      const amount = Math.min(300, countries * 50);
      if (amount === 0) return `${api.player.name} owns no countries, so there's no remote-work bonus. Ouch.`;
      api.gain(api.player.id, amount, 'remote job');
      return `${api.player.name} collects ${money(50)} for each of their ${countries} countries: ${money(amount)}.`;
    },
  },
  {
    id: 'taxAudit',
    title: 'Tax Audit',
    text: 'The tax office wants a closer look at your books.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const amount = Math.max(50, Math.floor(api.player.cash / 10));
      api.charge(api.player.id, amount, 'bank', 'tax audit', true);
      return `Tax audit! ${api.player.name} pays 10% of their cash (min ${money(50)}): ${money(amount)}.`;
    },
  },
  {
    id: 'scammed',
    title: 'Scammed Online',
    text: "That 'too good to be true' deal was exactly that.",
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.charge(api.player.id, 100, 'bank', 'online scam', true);
      return `${api.player.name} fell for an online scam and loses ${money(100)}.`;
    },
  },
  {
    id: 'hospital',
    title: 'Hospital Bill',
    text: 'Street food is a gamble.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.charge(api.player.id, 80, 'bank', 'hospital bill', true);
      return `Food poisoning abroad. ${api.player.name} pays a ${money(80)} hospital bill.`;
    },
  },
  {
    id: 'repairs',
    title: 'Building Inspection',
    text: 'Inspectors check every building you own.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      let houses = 0;
      let hotels = 0;
      api.state.tiles.forEach((t) => {
        if (t.owner !== api.player.id) return;
        if (t.level === 5) hotels++;
        else houses += t.level;
      });
      const amount = houses * 25 + hotels * 100;
      if (amount === 0) return `Inspectors find nothing to fine ${api.player.name} for. No buildings, no problems.`;
      api.charge(api.player.id, amount, 'bank', 'building inspection', true);
      return `Inspection: ${money(25)} per house and ${money(100)} per hotel. ${api.player.name} pays ${money(amount)}.`;
    },
  },
  {
    id: 'lawsuit',
    title: 'Lawsuit Lost',
    text: 'The biggest landlord took you to court.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const counts = activeIds(api.state)
        .filter((id) => id !== api.player.id)
        .map((id) => ({ id, n: propertiesOf(api.state, id).length }))
        .sort((a, b) => b.n - a.n);
      const top = counts[0];
      if (!top || top.n === 0) {
        api.charge(api.player.id, 100, 'bank', 'court fees', true);
        return `${api.player.name} loses a lawsuit and pays ${money(100)} in court fees.`;
      }
      const name = api.state.players.find((p) => p.id === top.id)?.name ?? 'the landlord';
      api.charge(api.player.id, 100, top.id, 'lawsuit');
      return `${api.player.name} loses a lawsuit to the biggest landlord, ${name}, and pays them ${money(100)}.`;
    },
  },
  {
    id: 'birthday',
    title: 'Happy Birthday!',
    text: 'Everyone chips in for your birthday.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const others = activeIds(api.state).filter((id) => id !== api.player.id);
      for (const id of others) api.charge(id, 25, api.player.id, 'birthday gift');
      return `It's ${api.player.name}'s birthday! Every player gives them ${money(25)}.`;
    },
  },
  {
    id: 'party',
    title: 'You Threw a Party',
    text: 'Drinks are on you.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const others = activeIds(api.state).filter((id) => id !== api.player.id);
      for (const id of others) api.charge(api.player.id, 25, id, 'party');
      return `${api.player.name} threw a party and pays every player ${money(25)}.`;
    },
  },
  {
    id: 'coffee',
    title: 'Tourist Trap',
    text: 'Overpriced coffee everywhere.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.charge(api.player.id, 40, 'bank', 'tourist trap', true);
      return `${api.player.name} paid ${money(40)} for one coffee. Tourist trap.`;
    },
  },
  {
    id: 'flightUpgrade',
    title: 'Free Flight Upgrade',
    text: 'The airline bumped you to first class.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      const pos = api.player.position;
      let target = AIRPORT_TILES[0] ?? 5;
      for (let step = 1; step <= BOARD_SIZE; step++) {
        const i = (pos + step) % BOARD_SIZE;
        if (AIRPORT_TILES.includes(i)) {
          target = i;
          break;
        }
      }
      const name = tileDef(target).name;
      api.moveTo(target, true);
      return `${api.player.name} gets a free upgrade and advances to ${name}.`;
    },
  },
  {
    id: 'homesick',
    title: 'Homesick',
    text: 'Time to go home for a bit.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.moveTo(0, true);
      return `${api.player.name} gets homesick and advances to Start.`;
    },
  },
  {
    id: 'missedTrain',
    title: 'Missed Connection',
    text: 'Your train left without you.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.moveBy(-3);
      return `${api.player.name} missed their connection and goes back 3 tiles.`;
    },
  },
  {
    id: 'smuggling',
    title: 'Smuggling Suspicion',
    text: 'Customs did not like what they found.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.sendToDetained();
      return `Customs suspects ${api.player.name} of smuggling. Straight to Detained.`;
    },
  },
  {
    id: 'contact',
    title: 'Black Market Contact',
    text: 'A shady friend owes you a favour.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      if (api.giveCard(api.player.id)) return `A black market contact slips ${api.player.name} a free ability card.`;
      api.gain(api.player.id, 50, 'black market contact');
      return `${api.player.name}'s hand is full, so the contact pays ${money(50)} instead.`;
    },
  },
  {
    id: 'pickpocketed',
    title: 'Pickpocketed',
    text: 'Crowded metro, light fingers.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      if (api.removeRandomCard(api.player.id)) return `${api.player.name} was pickpocketed on the metro and loses a random ability card.`;
      api.charge(api.player.id, 50, 'bank', 'pickpocketed', true);
      return `${api.player.name} had no cards to steal, so the pickpocket took ${money(50)}.`;
    },
  },
  {
    id: 'jetLag',
    title: 'Jet Lag',
    text: 'You can barely keep your eyes open.',
    category: 'personal',
    weight: 1,
    apply: (api) => {
      api.player.rollMods.nudge -= 1;
      return `${api.player.name} is jet-lagged: their next move is 1 tile shorter.`;
    },
  },

  // ---------------------------------------------------------------- choice
  {
    id: 'customsBribe',
    title: 'Customs Check',
    text: 'Customs found something odd in your bag. The officer looks open to... persuasion.',
    category: 'choice',
    weight: 1,
    options: [
      {
        label: `Pay a ${money(150)} bribe`,
        apply: (api) => {
          api.charge(api.player.id, 150, 'bank', 'customs bribe');
          return `${api.player.name} pays the officer ${money(150)} and walks on.`;
        },
      },
      {
        label: 'Accept detention',
        apply: (api) => {
          api.sendToDetained();
          return `${api.player.name} refuses to pay and is Detained.`;
        },
      },
    ],
  },
  {
    id: 'startupPitch',
    title: 'Startup Pitch',
    text: 'A friend pitches their startup over dinner.',
    category: 'choice',
    weight: 1,
    options: [
      {
        label: `Invest ${money(150)} (50%: get ${money(400)} back)`,
        available: (api) => availableCash(api.state, api.player.id) >= 150,
        apply: (api) => {
          api.charge(api.player.id, 150, 'bank', 'startup investment');
          if (api.random() < 0.5) {
            api.gain(api.player.id, 400, 'startup exit');
            return `The startup gets acquired! ${api.player.name} turns ${money(150)} into ${money(400)}.`;
          }
          return `The startup flops. ${api.player.name} loses ${money(150)}.`;
        },
      },
      { label: 'Pass', apply: (api) => `${api.player.name} politely passes on the pitch.` },
    ],
  },
  {
    id: 'cryptoMoon',
    title: 'Crypto Mooned',
    text: 'Your forgotten crypto wallet is suddenly worth something.',
    category: 'choice',
    weight: 1,
    options: [
      {
        label: `Hold (50%: +${money(400)}, 50%: nothing)`,
        apply: (api) => {
          if (api.random() < 0.5) {
            api.gain(api.player.id, 400, 'crypto');
            return `Diamond hands! ${api.player.name} holds and cashes out ${money(400)}.`;
          }
          return `The coin crashes to zero. ${api.player.name} gets nothing.`;
        },
      },
      {
        label: `Cash out now: +${money(150)}`,
        apply: (api) => {
          api.gain(api.player.id, 150, 'crypto');
          return `${api.player.name} cashes out ${money(150)}.`;
        },
      },
    ],
  },
  {
    id: 'charityGala',
    title: 'Charity Gala',
    text: 'You are invited to a fancy charity gala. Big donors get perks.',
    category: 'choice',
    weight: 1,
    options: [
      {
        label: `Donate ${money(100)} for a free ability card`,
        available: (api) => availableCash(api.state, api.player.id) >= 100 && api.player.cards.length < MAX_CARDS,
        apply: (api) => {
          api.charge(api.player.id, 100, 'bank', 'charity donation');
          api.giveCard(api.player.id);
          return `${api.player.name} donates ${money(100)} and receives an ability card.`;
        },
      },
      { label: 'Decline politely', apply: (api) => `${api.player.name} skips the gala.` },
    ],
  },
  {
    id: 'realEstateTip',
    title: 'Real Estate Tip',
    text: 'A broker whispers about an undervalued property ahead of you.',
    category: 'choice',
    weight: 1,
    canDraw: (state, drawer) => nextUnownedAhead(state, drawer.position) !== null,
    options: [
      {
        label: 'Buy the next unowned property ahead at 30% off',
        available: (api) => {
          const target = nextUnownedAhead(api.state, api.player.position);
          if (target === null) return false;
          const price = Math.floor(((tileDef(target).price ?? 0) * 7) / 10);
          return availableCash(api.state, api.player.id) >= price;
        },
        apply: (api) => {
          const target = nextUnownedAhead(api.state, api.player.position);
          if (target === null) return 'The deal fell through.';
          const price = Math.floor(((tileDef(target).price ?? 0) * 7) / 10);
          api.buyProperty(target, price);
          return `${api.player.name} buys ${tileDef(target).name} for ${money(price)} (30% off).`;
        },
      },
      { label: 'Ignore the tip', apply: (api) => `${api.player.name} ignores the broker.` },
    ],
  },
  {
    id: 'streetRace',
    title: 'Street Race',
    text: 'A stranger challenges you to a street race for money.',
    category: 'choice',
    weight: 1,
    options: [
      {
        label: `Race (50%: win ${money(200)}, 50%: pay ${money(100)})`,
        available: (api) => availableCash(api.state, api.player.id) >= 100,
        apply: (api) => {
          if (api.random() < 0.5) {
            api.gain(api.player.id, 200, 'street race');
            return `${api.player.name} wins the race and ${money(200)}!`;
          }
          api.charge(api.player.id, 100, 'bank', 'street race');
          return `${api.player.name} loses the race and pays ${money(100)}.`;
        },
      },
      { label: 'Walk away', apply: (api) => `${api.player.name} walks away from the race.` },
    ],
  },

  // ---------------------------------------------------------------- global
  {
    id: 'marketCrash',
    title: 'Global Market Crash',
    text: 'Markets are in free fall worldwide.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'rentMult', label: 'Market crash: rents halved', scope: { kind: 'all' }, mult: 0.5, expiresRound: api.state.round + 2 });
      api.stockMultiply(0.7);
      return 'Global market crash! All rents are halved for 2 rounds and the stock drops 30%.';
    },
  },
  {
    id: 'tourismBoom',
    title: 'Tourism Boom',
    text: 'Tourists are flooding into one region.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const region = api.pick(REGION_IDS);
      api.addEffect({ kind: 'rentMult', label: `Tourism boom: ${regionName(region)} x2`, scope: { kind: 'region', region }, mult: 2, expiresRound: api.state.round + 2 });
      return `Tourism boom in ${regionName(region)}! Rents there are doubled for 2 rounds.`;
    },
  },
  {
    id: 'festival',
    title: 'Festival Season',
    text: 'Festivals are drawing crowds.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const region = api.pick(REGION_IDS);
      api.addEffect({ kind: 'rentMult', label: `Festival season: ${regionName(region)} +50%`, scope: { kind: 'region', region }, mult: 1.5, expiresRound: api.state.round + 2 });
      return `Festival season in ${regionName(region)}! Rents there are up 50% for 2 rounds.`;
    },
  },
  {
    id: 'tradeWar',
    title: 'Trade War',
    text: 'Two regions slap tariffs on each other.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const a = api.pick(REGION_IDS);
      const b = api.pick(REGION_IDS.filter((r) => r !== a));
      for (const region of [a, b]) {
        api.addEffect({ kind: 'rentMult', label: `Trade war: ${regionName(region)} halved`, scope: { kind: 'region', region }, mult: 0.5, expiresRound: api.state.round + 2 });
      }
      return `Trade war between ${regionName(a)} and ${regionName(b)}! Rents in both are halved for 2 rounds.`;
    },
  },
  {
    id: 'earthquake',
    title: 'Earthquake',
    text: 'The ground shakes.',
    category: 'global',
    weight: 1,
    canDraw: (state) => builtCountries(state).length > 0,
    apply: (api) => {
      const target = api.pick(builtCountries(api.state));
      const name = tileDef(target).name;
      api.destroyBuilding(target, `earthquake in ${name}`);
      return `Earthquake in ${name}! One building there is at risk of collapsing.`;
    },
  },
  {
    id: 'olympics',
    title: 'Olympics Host',
    text: 'The world is coming to town.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const target = api.pick(COUNTRY_TILES);
      const name = tileDef(target).name;
      api.addEffect({ kind: 'rentMult', label: `Olympics: ${name} x3`, scope: { kind: 'tile', tile: target }, mult: 3, expiresRound: api.state.round + 2 });
      return `${name} hosts the Olympics! Its rent is tripled for 2 rounds.`;
    },
  },
  {
    id: 'oilBoom',
    title: 'Oil Boom',
    text: 'Energy prices skyrocket.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'rentMult', label: 'Oil boom: energy x2', scope: { kind: 'tileType', tileType: 'energy' }, mult: 2, expiresRound: api.state.round + 3 });
      return 'Oil boom! Energy company rents are doubled for 3 rounds.';
    },
  },
  {
    id: 'pandemic',
    title: 'Flights Grounded',
    text: 'A new virus shuts down air travel.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'rentMult', label: 'Flights grounded: airports earn $0', scope: { kind: 'tileType', tileType: 'airport' }, mult: 0, expiresRound: api.state.round + 2 });
      return 'Flights grounded worldwide! Airports collect no rent for 2 rounds.';
    },
  },
  {
    id: 'techBubble',
    title: 'Tech Bubble',
    text: 'Everyone is buying tech stocks.',
    category: 'global',
    weight: 1,
    canDraw: (state) => state.stock.crashRound === null,
    apply: (api) => {
      api.stockMultiply(1.4);
      api.scheduleStockCrash(3);
      return 'Tech bubble! The stock jumps 40%... but analysts warn of a crash in 3 rounds.';
    },
  },
  {
    id: 'stimulus',
    title: 'Stimulus Checks',
    text: 'The government sends everyone money.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      for (const id of activeIds(api.state)) api.gain(id, 100, 'stimulus');
      return `Stimulus checks! Every player receives ${money(100)}.`;
    },
  },
  {
    id: 'inflation',
    title: 'Inflation Spike',
    text: 'Prices are going up.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'buildCostMult', label: 'Inflation: building costs +50%', mult: 1.5, expiresRound: api.state.round + 3 });
      return 'Inflation spike! Building costs are up 50% for 3 rounds.';
    },
  },
  {
    id: 'subsidy',
    title: 'Housing Subsidy',
    text: 'The government wants more homes built.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'buildCostMult', label: 'Housing subsidy: building costs halved', mult: 0.5, expiresRound: api.state.round + 2 });
      return 'Housing subsidy! Building costs are halved for 2 rounds.';
    },
  },
  {
    id: 'recession',
    title: 'Global Recession',
    text: 'Wages are frozen worldwide.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'salaryMult', label: 'Recession: salary halved', mult: 0.5, expiresRound: api.state.round + 2 });
      return 'Global recession! The Start salary is halved for 2 rounds.';
    },
  },
  {
    id: 'economicBoom',
    title: 'Economic Boom',
    text: 'Business is booming.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'salaryMult', label: 'Boom: salary +50%', mult: 1.5, expiresRound: api.state.round + 2 });
      return 'Economic boom! The Start salary is up 50% for 2 rounds.';
    },
  },
  {
    id: 'election',
    title: 'Election Year',
    text: 'Politicians promise no new taxes.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      api.addEffect({ kind: 'taxWaive', label: 'Election year: no taxes', expiresRound: api.state.round + 2 });
      return 'Election year! All tax tiles are waived for 2 rounds.';
    },
  },
  {
    id: 'interestHike',
    title: 'Interest Rate Hike',
    text: 'Banks raise their rates.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const charged: string[] = [];
      for (const id of activeIds(api.state)) {
        const mortgaged = api.state.tiles.filter((t) => t.owner === id && t.mortgaged).length;
        if (mortgaged > 0) {
          api.charge(id, mortgaged * 20, 'bank', 'interest rate hike');
          charged.push(id);
        }
      }
      if (charged.length === 0) return 'Interest rate hike! Luckily, nobody has a mortgage.';
      return `Interest rate hike! Every player pays ${money(20)} per mortgaged property.`;
    },
  },
  {
    id: 'wealthTax',
    title: 'Wealth Tax',
    text: 'The richest are asked to share.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const ranked = activeIds(api.state)
        .map((id) => ({ id, worth: netWorth(api.state, id) }))
        .sort((a, b) => b.worth - a.worth);
      const rich = ranked[0];
      const poor = ranked[ranked.length - 1];
      if (!rich || !poor || rich.id === poor.id) return 'Wealth tax! But everyone is equally broke, so nothing happens.';
      const richPlayer = api.state.players.find((p) => p.id === rich.id);
      const poorPlayer = api.state.players.find((p) => p.id === poor.id);
      if (!richPlayer || !poorPlayer) return 'Wealth tax! Nothing happens.';
      const amount = Math.floor(richPlayer.cash / 10);
      if (amount <= 0) return `Wealth tax! ${richPlayer.name} has no cash to give.`;
      api.charge(rich.id, amount, poor.id, 'wealth tax');
      return `Wealth tax! The richest player, ${richPlayer.name}, gives 10% of their cash (${money(amount)}) to ${poorPlayer.name}.`;
    },
  },
  {
    id: 'dividend',
    title: 'Stock Dividend',
    text: 'The World Index pays out.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      const holders = api.state.players.filter((p) => p.status === 'active' && p.shares > 0);
      for (const p of holders) api.gain(p.id, p.shares * 10, 'dividend');
      if (holders.length === 0) return 'Stock dividend of $10 per share... but nobody owns any shares.';
      return `Stock dividend! Shareholders receive ${money(10)} per share.`;
    },
  },
  {
    id: 'devaluation',
    title: 'Currency Devaluation',
    text: 'The global currency loses value overnight.',
    category: 'global',
    weight: 1,
    apply: (api) => {
      for (const id of activeIds(api.state)) {
        const p = api.state.players.find((x) => x.id === id);
        if (!p) continue;
        const loss = Math.floor(p.cash / 10);
        if (loss > 0) api.charge(id, loss, 'bank', 'currency devaluation');
      }
      return 'Currency devaluation! Every player loses 10% of their cash.';
    },
  },
];

export const EVENTS_BY_ID: Record<string, WorldEvent> = Object.fromEntries(EVENTS.map((e) => [e.id, e]));

export function getEvent(id: string): WorldEvent {
  const e = EVENTS_BY_ID[id];
  if (!e) throw new Error(`Unknown event ${id}`);
  return e;
}

// Sanity checks at module load, so a bad edit fails fast in tests.
for (const e of EVENTS) {
  if (e.category === 'choice' && (!e.options || e.options.length < 2)) throw new Error(`Choice event ${e.id} needs options`);
  if (e.category !== 'choice' && !e.apply) throw new Error(`Event ${e.id} needs apply()`);
}
