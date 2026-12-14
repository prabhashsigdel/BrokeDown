import { Bomb, Coins, Dices, Hand, type LucideIcon, Plane, Scale, Shield, Tag, TreePalm, Umbrella } from 'lucide-react';
import type { CardType } from '@brokedown/shared';

/** Colour and icon for each ability card, shared by the hand and the board flash. */
export const CARD_STYLE: Record<CardType, { color: string; icon: LucideIcon }> = {
  teleport: { color: '#38bdf8', icon: Plane },
  doubleRent: { color: '#fbbf24', icon: Coins },
  sabotage: { color: '#f43f5e', icon: Bomb },
  luckyDice: { color: '#22c55e', icon: Dices },
  lawyer: { color: '#94a3b8', icon: Scale },
  steal: { color: '#c084fc', icon: Hand },
  bargain: { color: '#2dd4bf', icon: Tag },
  shield: { color: '#60a5fa', icon: Shield },
  insurance: { color: '#a3e635', icon: Umbrella },
  taxHaven: { color: '#fb923c', icon: TreePalm },
};
