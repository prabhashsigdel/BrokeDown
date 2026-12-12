import type { CardType } from './types.js';

export interface CardDef {
  type: CardType;
  name: string;
  description: string;
  /**
   * active: played by the holder during their own turn.
   * reaction: offered automatically when its trigger happens (can be on someone else's turn).
   */
  timing: 'active' | 'reaction';
  /** What the card needs as a target when played. */
  target: 'none' | 'tile' | 'ownTile' | 'opponentBuiltTile' | 'player';
  price: number;
  weight: number;
}

export const CARDS: Record<CardType, CardDef> = {
  teleport: {
    type: 'teleport',
    name: 'Teleport',
    description: 'Before rolling: fly straight to any tile instead of rolling. No salary for passing Start.',
    timing: 'active',
    target: 'tile',
    price: 120,
    weight: 3,
  },
  doubleRent: {
    type: 'doubleRent',
    name: 'Double Rent',
    description: 'Pick a property you collect rent on. Its rent is doubled until your next turn.',
    timing: 'active',
    target: 'ownTile',
    price: 100,
    weight: 3,
  },
  sabotage: {
    type: 'sabotage',
    name: 'Sabotage',
    description: "Destroy one building on an opponent's property. No refund for them.",
    timing: 'active',
    target: 'opponentBuiltTile',
    price: 120,
    weight: 2,
  },
  luckyDice: {
    type: 'luckyDice',
    name: 'Lucky Dice',
    description: 'Before rolling: roll twice and choose which result to use.',
    timing: 'active',
    target: 'none',
    price: 80,
    weight: 3,
  },
  lawyer: {
    type: 'lawyer',
    name: 'Lawyer',
    description: 'While detained, before rolling: walk out free.',
    timing: 'active',
    target: 'none',
    price: 60,
    weight: 2,
  },
  steal: {
    type: 'steal',
    name: 'Pickpocket',
    description: 'Steal a random ability card from another player.',
    timing: 'active',
    target: 'player',
    price: 80,
    weight: 2,
  },
  bargain: {
    type: 'bargain',
    name: 'Bargain',
    description: 'When deciding to buy an unowned property: buy it at half price.',
    timing: 'active',
    target: 'none',
    price: 120,
    weight: 2,
  },
  shield: {
    type: 'shield',
    name: 'Shield',
    description: 'Reaction: cancel one rent payment you owe.',
    timing: 'reaction',
    target: 'none',
    price: 100,
    weight: 3,
  },
  insurance: {
    type: 'insurance',
    name: 'Insurance',
    description: 'Reaction: stop one of your buildings from being destroyed.',
    timing: 'reaction',
    target: 'none',
    price: 80,
    weight: 2,
  },
  taxHaven: {
    type: 'taxHaven',
    name: 'Tax Haven',
    description: 'Reaction: skip one tax or fee you owe the bank.',
    timing: 'reaction',
    target: 'none',
    price: 60,
    weight: 2,
  },
};

export const CARD_TYPES = Object.keys(CARDS) as CardType[];
