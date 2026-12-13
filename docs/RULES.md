# BrokeDown — Game Rules

This is the complete rulebook. The game engine in `shared/src` implements exactly
these rules, and the tests in `shared/test` check them.

## Goal

Buy countries, build on them, and collect rent. When the round limit is reached,
the player with the highest **net worth** wins. In an unlimited game, the last
player who isn't bankrupt wins.

**Net worth** = cash + stock value + the price of every property you own
(minus the mortgage if mortgaged) + what you paid for your buildings.

## Setup

- 2–6 players. Turn order is random.
- Starting cash: $1,500 by default (host can pick $1,000–$3,000).
- Every player starts with one random ability card.
- Host settings: starting cash, round limit (15 / 20 / 30 / unlimited),
  auctions on/off, turn timer (off / 30 / 60 / 90 seconds), and bots.

## The board (40 tiles)

| Tiles | What happens |
|---|---|
| **Start** | Collect a $200 salary each time you pass or land on it, plus an ability card if you hold fewer than 3. |
| **22 countries** in 8 regions | Buy them, build on them, collect rent. |
| **4 airports** | Rent $25 / $50 / $100 / $200 for owning 1 / 2 / 3 / 4. |
| **2 energy companies** (Solar Farm, Oil Rig) | Rent = dice total × 5 (own one) or × 12 (own both). |
| **Income Tax** ($150), **Luxury Tax** ($100) | Pay the bank. |
| **3 World News tiles** | Draw a random world event (see below). |
| **Black Market** | Buy an ability card from 3 random offers. |
| **Casino** | Optional bet of $10–$300: *safe bet* (60% chance, pays 1.5×), *coin flip* (50%, 2×) or *long shot* (20%, 5×). You can walk away. |
| **Stock Exchange** | Buy or sell shares of the World Index. |
| **Detained** | Just visiting, unless you were sent there. |
| **World Summit** | A safe tile. Nothing happens. |
| **Deported** | Go straight to Detained. |

### Layout

Start is the top-left corner and play moves clockwise. Detained is top-right,
World Summit bottom-right and Deported bottom-left.

### Regions and prices

Regions are listed in board order, starting from Start. Prices follow each
country's wealth, not its place on the board, so cheap and expensive regions
alternate around the loop.

| Region | Countries (price) | Building cost |
|---|---|---|
| South Asia | Nepal ($60), India ($70) | $50 |
| Southeast Asia | Indonesia ($180), Thailand ($190), Vietnam ($210) | $100 |
| East Asia | South Korea ($260), Japan ($270), China ($290) | $150 |
| Nordics | Denmark ($300), Sweden ($310), Norway ($330) | $200 |
| Mediterranean | Greece ($220), Spain ($230), Italy ($250) | $150 |
| East Africa | Ethiopia ($100), Tanzania ($110), Kenya ($120) | $50 |
| Andes | Peru ($140), Colombia ($150), Chile ($170) | $100 |
| North America | Canada ($360), USA ($400) | $200 |

Rent on a country with no buildings is 12% of its price, **doubled** if you own the
whole region. Buildings raise it steeply: up to 4 houses, then a hotel (the USA
with a hotel charges $2,910). The
numbers were tuned with thousands of simulated games, so a 20-round game regularly
has debt crises and some bankruptcies, and an unlimited game ends in roughly
40–60 rounds.

## A turn

1. Before rolling you may play an ability card, build, mortgage, trade, etc.
2. **Roll two dice** and move. **Doubles** let you roll again after your move.
   **Three doubles in a row** sends you to Detained.
3. Resolve the tile you land on.
4. Manage your properties, then **end your turn**.

You can propose trades and leases at any time, but you can build, mortgage, sell,
auction, or end a lease only on your own turn (or at any time while you are in debt).

## Buying and auctions

- Landing on an unowned property: buy it at its price, or pass.
- If you pass and auctions are on, it goes to an **auction** open to every player
  (including you). Bids start at $10 and go up by at least $10. The auction runs
  10 seconds; a bid in the last 5 seconds extends it to 5 seconds after that bid.
- **Auctioning your own property**: on your turn (or while in debt) you can put a
  property you own up for auction.
  - The minimum price is at least the property's original price. You can set it higher.
  - For a mortgaged property, the minimum is the price minus the mortgage, because
    the buyer takes over the mortgage.
  - You can't bid on your own auction. If nobody meets the minimum, nothing is sold.
  - One auction per player per turn.

## Building

- You need to own **every country in a region**, with no mortgages in it.
- **Build evenly**: a property can't get a building until every other property
  in its region has as many.
- Up to 4 houses, then a hotel (level 5).
- **Demolishing** refunds **60%** of the building cost, and must also be even
  (remove from the tallest property first).
- You can't build on, or demolish on, a property you have leased out.

## Raising cash

| Option | What you get |
|---|---|
| Demolish a building | 60% of its building cost |
| Mortgage | 50% of the price. Lifting it costs 55%. A mortgaged property collects no rent. |
| Sell to the bank | 60% of the price (minus the mortgage if mortgaged). The property becomes unowned again. |
| Auction it | Whatever players will pay, at least the original price. |
| Trade it | Whatever a player agrees to. |
| Lease it out | A fixed payment every round (see Leasing). |
| Sell shares | The current stock price (allowed any time you are in debt). |

You must demolish the buildings in a region before you can mortgage, sell,
auction or trade any property in it.

## Debt and bankruptcy

- If you owe more cash than you have, you are **in debt**. The game pauses until
  you raise the money. The debt is paid automatically as soon as you have enough cash.
- While in debt you can raise cash in any of the ways above, even when it's not
  your turn, and other players can still bid on your auctions and answer your trades.
- If you can't raise enough, you **declare bankruptcy**:
  - Your buildings and shares are sold to the bank first.
  - If you owed a player, they get all your cash and properties (mortgages stay).
  - If you owed the bank, your properties become unowned again.
  - Your ability cards are discarded.
- **You come back as a ghost** (see below).

## Leasing

Rent out a property to another player for a fixed amount per round.

- **Offer:** the property, the rent per round, the length (3–10 rounds), and an
  optional **buy price**.
- **Minimum rent:** 10% of the property's price per round.
- **With a buy price:** total lease payments + the buy price must add up to at
  least the property's price (so a lease can't be a disguised cheap sale).
- **Buy prices and buildings:** a buy price can take a country out of its region,
  so the region must have **no buildings** when you offer it, and **nobody can
  build in that region** until the lease (or the offer) is over. A lease without a
  buy price doesn't have this limit.
- **While leased:**
  - The **tenant collects the rent** whenever someone lands on it. That includes
    the owner, who pays the tenant.
  - Region bonuses and buildings still count.
  - The tenant pays the owner the fixed rent at the start of each of their turns.
  - Nobody can build, demolish, mortgage, sell, auction or trade the property.
- **When it ends:** after the last payment, the property returns to the owner. If
  there is a buy price, the tenant first chooses whether to buy it.
- **Ending early:** the owner or tenant can end it on their turn by paying the
  other side 2× the per-round rent.
- **If the tenant can't pay** a lease payment, the lease ends and the payment
  becomes a debt.
- **Bankruptcy:** if the owner goes bankrupt to a player, that player takes over
  the lease. If the tenant goes bankrupt, the lease ends.

## Trading

- Offer any mix of properties and cash to one player. Up to 3 open offers at a time.
- Properties with buildings in their region, leased properties and properties
  being auctioned can't be traded.
- Offers that become impossible (for example, the property was sold) disappear
  automatically.

## Ability cards

Hold up to **3**. Play at most **one card per turn**, and that includes reactions.
Get cards by passing Start (if you hold fewer than 3), from the Black Market, and
from some events.

| Card | When | Effect |
|---|---|---|
| Teleport | Your turn, before rolling | Move to any tile instead of rolling (no salary for passing Start). |
| Double Rent | Your turn | One property you collect rent on earns double until your next turn. |
| Sabotage | Your turn | Destroy one building on an opponent's property (no refund). |
| Lucky Dice | Your turn, before rolling | Roll twice and choose which result to use. |
| Lawyer | Your turn, while detained | Walk out free. |
| Pickpocket | Your turn | Steal a random card from another player. |
| Bargain | When deciding to buy | Buy the property at half price. |
| Shield | Reaction | Cancel one rent payment you owe. |
| Insurance | Reaction | Stop one of your buildings from being destroyed. |
| Tax Haven | Reaction | Skip one tax or fee you owe the bank. |

Reaction cards are offered to you automatically when their trigger happens. You
have 12 seconds to decide.

## Ghosts

Going bankrupt doesn't end your game. You become a **ghost** and can act once
every 2 rounds, starting the round after you went bankrupt.

- **Haunt** a property: its rent is halved for one round.
- **Nudge** a player: their next move is 1 tile longer or shorter.
- **Curse** a player: their next roll is re-rolled.

A ghost can't target the same player twice in a row, so ghosts can't single-handedly
decide who wins.

## Detained

- You get there by landing on Deported, three doubles in a row, or some events.
- On your turn:
  - pay a $50 fine, or play a Lawyer card, and then roll normally; or
  - roll for doubles. Doubles free you and you move, with no extra roll.
- After 3 failed attempts you pay the $50 fine and move by your roll.
- You still collect rent while detained.

## World News events

There are 45 different events, drawn from a shuffled deck when you land on a World
News tile. They come in three kinds:

- **Personal:** inheritance, lottery, tax audit, getting scammed, lawsuit, birthday
  gifts, free flight upgrade, jet lag, and more.
- **Choice:** you pick one of two options, for example paying a customs bribe
  or being detained, investing in a friend's startup, or a street race.
- **Global:** market crash (rents halved), tourism boom or festival (a region's
  rent goes up), trade war, earthquake (a building collapses), Olympics (one
  country's rent ×3), oil boom, flights grounded, tech bubble (stock up, then a
  crash), stimulus checks, inflation, housing subsidy, recession, boom, election
  year (no taxes), interest rate hike, wealth tax, dividends, and currency
  devaluation.

Timed global effects are shown on the board while active.

## Stock market

There is one stock, the World Index, starting at $100. Its price moves randomly
each round (between −8% and +9%), and some events move it too. It is limited to
$20–$500. Buy or sell at the Stock Exchange tile, or sell at any time while in
debt. Shares count toward net worth.

## Match length

- **15 / 20 / 30 rounds:** the game ends after the last round, and the highest net
  worth wins (ties go to the player with more cash). The last 3 rounds are marked
  as **Final Rounds**.
- **Unlimited:** play until only one player is left.

## Timers and leaving

- **Turn timer** (optional): when it runs out, the game makes a safe move for
  the player:
  - roll, end the turn, or pass on purchases;
  - decline reactions and choose the safe option on events;
  - if in debt, sell assets until the debt is paid, or go bankrupt if that isn't enough.
- **Disconnected players** are never kicked: they can rejoin with the same link at
  any time. While they're away:
  - their first decision waits **60 seconds** for them to come back;
  - the other players can vote to wait **90 seconds more** (a majority of the
    connected humans must agree, so one vote is enough with two players), at most
    **twice** per disconnect;
  - after that the game makes the same safe moves for them, with a 20-second
    timer, so one dropped connection can't freeze the game.
  Reconnecting resets all of this.
- **Leaving mid-game** counts as bankruptcy to the bank.
- **Vote-kick:** any player still at the table can start a vote to remove another
  human player mid-game. It passes with a majority of the connected humans (not
  counting the target), and needs **at least 2 votes** unless the target is
  disconnected. A vote lasts 60 seconds; after a failed vote, nobody can start
  another against that player for 3 minutes. Only one vote runs at a time, and bots
  can't be kicked. A kicked player is treated as having left: their properties go
  back to the bank and they can't rejoin.
