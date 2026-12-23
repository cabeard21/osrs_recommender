# PvP Tribrid

Use **PvP Tribrid** in the Gear optimizer to find a tank set and the attack switches you can carry together. This is a generic player matchup. For Castle Wars or Soul Wars, apply the activity's restrictions manually. For example, lock the cape slot empty across all roles to keep ordinary capes out of the search. Reserve inventory space for runes, consumables and activity items.

## Setting up a search

1. In **Combat configurations**, keep Tank and enable at least one regular attack with positive output weight. Expand a set to edit prayers, locks and its contribution to the result. Relative regular attack weights determine average DPS and accuracy. Each set uses the same attack against every opponent. Open **Magic** to choose spells and **Special attack** to set energy, the KO threshold and opener.
2. Under **Opponents**, edit equipment or enter the five signed defence bonuses directly. Stat prayers and overhead protection are independent. To model a player protecting against melee half the time, duplicate the target, give each copy equal weight and set one copy to Protect from Melee. Percentages show the share of your scenario assigned to each opponent.
3. Choose **Equipment access**, a purchase budget and any global locks or exclusions. Under **Switches & supplies**, set the action limit each way, supply reservation, potions and search mode.
4. Under **Optimize for**, try weights of 30 each for regular DPS and minimum ranged/magic defence, and 20 each for freeze and KO. A selected objective with zero weight still adds a tradeoff dimension. Include a defence objective to prioritize protection. With Freeze chance selected, use an Ancient spell for regular casts or a powered attack where the activity allows it. Check spellbook access, ammunition and charges before playing.
5. Select **Run optimization** in the top bar. **Saved setups** stores one setup per account in this browser. Saving again replaces it.

## Comparing results

- **Swap efficiency** shows the best score found for each action limit. Select another limit to explore it without a new search. The summary compares actual maximum actions with the selected limit and peak gear slots with available capacity.
- **Equipment & switches** opens first. Compare all sets or select an attack to compare against Tank. **Changed slots only** hides identical slots. Select the switch counts to jump to the ordered steps in both directions.
- **Export mobile bank tag** gives you one code for the selected setup. Choose **Copy code** and import it once in OSRS Mobile. Tank gear appears on the left and switches for all enabled attack sets appear on the right. Shared items appear once. The tag includes gear hidden by the comparison filters.
- **Matchups** shows weighted averages and individual opponents. The HP slider previews KO chance at a different threshold. It leaves the submitted threshold and score unchanged.
- **Tradeoffs** lets you reweight the discovered setups, pin a comparison and choose another setup on the chart or in the table. **View selected equipment** returns to that setup. **Restore run weights** clears local weight changes. To influence a new search, edit the weights under **Optimize for** and reoptimize.

Edits, cancelled searches and failed attempts leave the previous result available. **Restore run settings** restores its inputs. If account observations have changed, run again to use the newer snapshot. **Download ChatGPT handoff** exports the submitted scenario with its result and includes a separate draft when settings differ. Before the first run it exports the current scenario.

The tank supplies all defensive rolls by default. For a tank share of 80%, each defence group's value is 80% of its tank value plus 20% of its weighted attack-set value. Group minimum or mean is calculated inside each loadout. The prayer bonus objective uses the same shares. These shares express preferences, without inferring exposure from weapon speed.

Every attack requires tank → attack and attack → tank. A cap of four allows up to four equip clicks in **each** direction. The optimizer keeps existing gear on unless you equip a replacement or an item automatically displaces it. For example, a two-handed weapon removes the shield automatically, and restoring the original weapon and shield costs two clicks. A forced empty slot that requires a manual unequip in either direction makes the switch infeasible, even at unrestricted swaps.

All sets share purchases, gear and an inventory. The planner checks transient space. Spell selection, attacking, prayers and activating a spec are outside the equipment click count. No tick-perfect input is assumed.

## Reading the numbers

The engine scores each opponent separately, then averages by normalized weight. Five physical loadouts can be optimized together. The search is bounded. The Pareto sets contain nondominated results among the complete solutions evaluated at each switch limit. Unrestricted removes only the action limit. Equal objective vectors prefer smaller maximum action counts, then fewer total actions and lower purchase cost.

The aggregate score is 100 times the weighted average of each selected value divided by its best discovered unrestricted value. Zero-reference dimensions drop out of that average. The references are shared across switch limits and specific to the run. Raw DPS remains separate. A setting of zero weight adds no preference, but a selected objective remains a dimension of dominance.

For a damage distribution p, expected damage is the sum of damage times probability. Sustained DPS divides this by attack ticks times 0.6 seconds. Tank and spec have no sustained DPS contribution. KO uses the probability that an opener and one spec total at least the chosen HP threshold. It sums the opener probability at each damage d times the spec probability of at least HP minus d, including cases where the opener already suffices. The same opponent and overhead apply to both attacks. The threshold is a scenario input independent of listed opponent Hitpoints. The default averages over regular opener weights. A fixed opener is also available.

KO assumes one affordable activation, no eating, stat changes, defensive swaps or delayed damage. The two attacks need not land on the same tick. No retaliation, incoming DPS, energy regeneration, area damage, movement, freeze immunity timer or prayer drain is simulated.

## Combat references and assumptions

Manual casting uses five ticks with a Harmonised Nightmare staff and six with
Twinflame. Smoke staves and Twinflame boost elemental accuracy and damage by
10%. Twinflame's Bolt, Blast and Wave follow-up shares the first accuracy roll.
Protection applies separately to each hit. The full Ahrim set and Amulet of the
damned grant a 25% chance of 30% extra damage. Manual casts retain the selected
spell. See [staff effects and autocasting](GEAR_BROWSER_API.md#autocast-staves-and-wands).

- [Player Magic](https://oldschool.runescape.wiki/w/Magic) and [combat styles](https://oldschool.runescape.wiki/w/Combat_Options). Physical defence uses prayer-adjusted Defence plus stance and eight. Magic defence adds separately floored 70% Magic and 30% Defence after stat prayers, then stance and eight. Multiply by 64 plus the matching equipment defence. All ranged attacks use one ranged roll. Opponent equipment contributes static bonuses.
- [Combat roll implementation reference](https://github.com/weirdgloop/osrs-dps-calc/blob/main/src/lib/PlayerVsNPCCalc.ts). Manual magic accuracy uses prayer-adjusted Magic plus nine, powered Accurate adds two more. Physical attacks use the matching accuracy level plus eight and stance. [Successful hits](https://oldschool.runescape.wiki/w/Successful_hit) roll uniformly from zero through max hit with accurate zeros raised to one. The model applies [40% protection](https://oldschool.runescape.wiki/w/Protection_Prayers) to each matching hitsplat by flooring the remaining 60%.
- [Ice ancient sceptre](https://oldschool.runescape.wiki/w/Ice_ancient_sceptre) gives a 10% roll bonus against an eligible target. [Protect from Magic](https://oldschool.runescape.wiki/w/Protect_from_Magic) reduces damage without lowering freeze accuracy. Freeze is an eligible cast's hit probability. Independent eligible attempts at probability p take 1/p casts on average and yield 1 − (1 − p)² success within two tries.
- [Virtus robes](https://oldschool.runescape.wiki/w/Virtus_robes) add three percentage points per piece for Ancient spells above the catalog bonus. [Charged tomes](https://oldschool.runescape.wiki/w/Magic_damage) apply matching Fire, Water and Earth multipliers of 1.50, 1.20 and 1.10. Water also multiplies accuracy rolls by 1.20. Assume ordinary pages. [Blowpipes](https://oldschool.runescape.wiki/w/Attack_speed) take one extra tick in PvP. A charged toxic blowpipe assumes rune darts. Item access does not establish loaded supplies.
- [Powered staff availability](https://oldschool.runescape.wiki/w/Powered_staff) depends on the activity. Use the explicit powered choice for supported built-in attacks. Shadow and bone staff powered attacks, enchanted bolt procs, poison, healing and unreviewed conditional effects are outside these estimates.

| One activation | Energy | Damage and accuracy assumptions |
|---|---:|---|
| [Armadyl godsword](https://oldschool.runescape.wiki/w/Armadyl_godsword) | 50% | Double attack roll versus slash. Multiply ordinary maximum by 1.10 then 1.25, flooring each step. |
| [Voidwaker](https://oldschool.runescape.wiki/w/Voidwaker) | 50% | Guaranteed Magic hit from 50% through 150% of melee maximum, flooring endpoints. |
| [Dragon dagger](https://oldschool.runescape.wiki/w/Dragon_dagger) | 25% | Two independent hits. Each attack roll and maximum gain 15%. Compare selected attack type against slash defence. |
| [Granite maul](https://oldschool.runescape.wiki/w/Granite_maul) | 60%, ornate 50% | One instant ordinary crush hit. No second activation. |
| [Magic shortbow](https://oldschool.runescape.wiki/w/Magic_shortbow) | 55%, imbued 50% | Two rolls using the wiki's estimated 10/7 accuracy multiplier. Each maximum uses visible Ranged plus ten and ammunition strength only. |

For multi-hit specs, accuracy is per hit. Total damage probabilities include both hits and misses. The [attack type and special defence roll](https://oldschool.runescape.wiki/w/Attack_style) can differ. These estimates rely on published formulas and the stated rounding assumptions, without live game validation.
