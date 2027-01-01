# Security audit. VestSwap

[Русский](AUDIT.md) · [PDF](AUDIT.en.pdf)

A market where Gonka miners sell rewards that have not unlocked yet. 28 December 2026. Checked by AI agents Claude, DeepSeek and GLM.

- **Source:** https://github.com/DmitriyVoronov00/vestswap-contracts, commit `3e902a6`
- **Market:** `gonka19s9v30868s5hxjcuquwzmvjaftvcl43m4fx8v3hjgm3u6v4wg8hsuhrwnj`
- **Code on mainnet:** market 129, reward vaults 128
- **Network:** Gonka v0.2.17 and the v0.2.18 branch
- **After the report:** The author released three markets. 28 December: v3.0.0, commit `1ec6986`, code 130, address `gonka1ny6fqcraaaxfvr9stef4z4wyl6el96dew4n6g29n3fpzzkzr0gaskm97na`. v4.0.0: commit `51e064f`, code 131, address `gonka1ntmyzs6ehtz0fytcx5lc2qxgkcn3yvdec5cs6maza2j2dzzsn86sw6r8zv`. Both protect buyers from a change of terms just before a purchase if the site sends the new fields; v4 also stops buyers from overpaying because of a wrong term. 30 December: v4.1.0, commit `2edcbe1`, code 132, address `gonka1ur79p50u4tkx90lnrzsgx9z8c2jja3wslq2s3zxvlevvclgs4yxqnsztq4`. It also removes almost all of the miner's loss from late rewards. The earlier markets work as before. For details, see the addenda at the start of section 1

No human auditor took part, and neither did the contract author. Terms are explained in section 5.

## 1. Summary

**Addendum, 29 December 2026.** This report covers commit `3e902a6`, market v2. On 28 December the author released two more: v3.0.0 (commit `1ec6986`, code 130) and v4.0.0 (commit `51e064f`, code 131). Both close VS-01 and VS-02, but only if the site sends two new fields: a minimum rate, `min_rate_ppm`, and a minimum amount, `min_nominal`. The author's site and ours do. In v4, the term is fixed when the sale opens, and late rewards stay off sale: VS-03 is closed and VS-06 partly closed. The miner's loss from a late reward remains (VS-07, VS-08), in v4 right from the opening: that reward cannot be sold through the slot, and what is left of the earlier one sells below the correct price. The other findings still apply, except for part of VS-26 in v4. Markets v2 and v3 work as before. Tests on the mainnet bytecode confirm the fixes; we did not repeat the whole audit (section 12).

**Addendum, 1 January 2027.** On 30 December the author released market v4.1.0 (commit `2edcbe1`, code 132). It has every fix from section 8 except the one for VS-04:

- after a late reward, the unsold part still sells at almost the correct price: the miner loses less than 1% of the price at a 10% discount (VS-07);
- a second purchase does not change the delivery address (VS-12);
- the market rejects GNK attached to anything but a purchase, and unknown fields (VS-17, VS-18);
- a `claim` with nothing to pay no longer reverts the other actions signed with it (VS-19);
- if someone else's vesting account has been handed over to a vault, buyers can claim what has already unlocked (VS-22);
- the market's records include the slot number (VS-26).

The README has been corrected and warns about almost everything that remains. The other findings stand as on v4; VS-06, VS-07, VS-17, VS-19, VS-22 and VS-26 are only partly closed. Markets v2, v3 and v4 work as before. We tested the fixes on the mainnet bytecode, running the same actions on v4 and v4.1; the network around it was our own model. Market v4.1 has not had a full audit (section 12).

| Severity | Findings |
|---|---:|
| critical | 0 |
| high | 0 |
| medium | 2 |
| low | 20 |
| informational | 5 |
| **total** | **27** |

**No one was able to steal other people's funds or get paid twice:** not an outsider, not a miner, not a buyer, not the contract author. Buyers receive everything they bought: the shortfall over the full term is billionths of a GNK. The author can lock someone else's reward forever in one case only: when the miner has assigned the recipient separately from creating the slot (VS-11).

You can use the market through a site that buys on market v4.1 (or v4), sends both limits and takes the term from the network. Our site, Vesting Market, does this: https://github.com/rdp4by/vest-market.

- **The main issues in the code are VS-01 and VS-02.** The price limit protects what you pay, not what you get. Before someone else's purchase, the miner can change the slot, and the buyer gets less for the same money. The buyer can lose the discount, but no more: everything else, except the fee, always comes back.
- **Rewards from different epochs in one vault: VS-03, VS-06, VS-07.** The buyer overpays, or the miner gets less than they should. The network knows the correct term.
- **In most other cases, people lose through their own mistakes:** they open the sale late, enter the wrong address or type an extra digit.

### What to do first

| Who | What | Findings |
|---|---|---|
| Author | the main issues are fixed: VS-01 and VS-02 in v3.0.0, VS-03 in v4.0.0, VS-07 and VS-18 in v4.1.0. What remains is a full audit of v4.1.0 | section 8 |
| Buyers and sites | buy on market v4.1 (or v4 or v3) through a site that sends both limits, the rate and the amount; on market v2, compare what you got with what was promised. Take the term from the network | VS-01, VS-02, VS-03 |
| Miners | create the slot and assign the recipient in one transaction, and open the sale on the day the reward arrives, once the vault holds the full amount | VS-04, VS-07, VS-08, VS-09 |
| Our site | market v4.1 and both limits are connected. Still to do: test with real wallets that the signature keeps its time limit | VS-01, VS-02 |

## 2. What we checked

| What | Size | Source |
|---|---|---|
| Market, `market/src` | 7 files, 1,204 lines | commit `3e902a6` |
| Vault, `vault/src/lib.rs` | 79 lines | same commit |
| Promises in README, SECURITY and CONTRIBUTING | 52: 33 true, 11 true with a caveat, 4 false, 4 not kept | same commit |
| The author's tests | 42 | same commit |
| Market bytecode | 360,665 bytes | mainnet, code 129 |
| Vault bytecode | 176,603 bytes | mainnet, code 128 |
| Gonka network software | v0.2.17 (`f808d831f`) and the v0.2.18 branch (`389060fb7`) | the network's open source code |
| Our site, Vesting Market | the "Our site" lines in section 7 | the `site` folder of https://github.com/rdp4by/vest-market |

The official build of this commit produced the same two files, byte for byte: mainnet runs exactly this code. Neither the market nor the vaults have an admin.

What this report does not cover:

- the code of the author's site and bot: it is not public, so we looked only at the pages and requests (VS-27)
- the rules and governance votes of the Gonka network itself: they are the same for all contracts, and the market has no influence on them

## 3. How we checked

1. **Compared the code.** We built the commit the official way and compared it with the bytecode on mainnet.
2. **Ran the market inside the real network software.** Not a model, but Gonka itself with its fees, blocks and unlock schedule. We went through all 180 unlocks.
3. **Calculated twice.** We wrote two implementations from scratch using the README, independently of each other, and compared their answers, payouts and balances with the market's.
4. **Tried combinations.** Every ordering of up to five calls with a short term (3–5 epochs), random market histories over the full term, random calls, and proofs that hold for any numbers (with the Z3 solver).
5. **Broke things on purpose.** A check is worth something only if it fails on broken code.
6. **Re-checked.** A second round reproduced the conclusions of other agents with its own tests.
7. **Asked two other models.** First blind; then we gave them a draft of this report to review. We checked every remark with a test or against the code.

A finding went into the report only if a test showed it. We only read from the live network: there were no transactions, signatures or wallets.

## 4. Who checked what

| | Claude | DeepSeek | GLM |
|---|---|---|---|
| Model | Opus 5.6 | V4.1 Flash 1214; four answers came from its variant with refusals removed (Abliterated) | 5.3 Flash |
| How it worked | 20 agents: searched, wrote tests, re-checked each other and both models | five blind tasks and a review of the draft report; only read the code | the same |
| Tests | 478 of its own | ran none | ran none |
| Time | ≈48 hours of agent work, ≈5,300 commands | 89 minutes | 49 minutes |
| Cost | covered by a subscription | $1.45 | $0.29 |
| Found (of 27) | 27 | 8, plus 3 in part | 7, plus 4 in part |
| Blind remarks | — | 89: 59 right, 17 partly right, 6 wrong | 73: 45 right, 17 partly right, 7 wrong |

"Blind" means without our notes and findings. The brief named seven weaknesses known before the audit, so the models would not spend time on them. Every DeepSeek and GLM remark was then checked with a test or against the code. The other remarks, 7 from DeepSeek and 4 from GLM, repeated the brief or went beyond its scope.

Neither of the two models noticed these six findings: VS-01, VS-02, VS-11, VS-15, VS-18, VS-27.

### Conclusion: Claude

**What it checked.** The first round covered ten areas: two agents worked on network integration, one on each of the others. In the second round, other agents reproduced the conclusions with their own tests and tried to disprove them: they wrote another 143 tests and made 75 corrections. The main conclusion held. Two more agents checked the answers from DeepSeek and GLM: 15 tests. One more test covers two fixes released together.

| Area | What it looked for | Tests | Re-checked |
|---|---|---:|---|
| Money | getting paid twice, too much or for nothing; locking other people's funds | 44 | yes |
| Access rights and addresses | acting for someone else, substituting an address or a contract | 29 | addresses only |
| Calculations and term | errors in price, term and rounding; a second implementation from the README alone | 28 | yes |
| Network integration | gas, blocks, reward arrival, a network upgrade on the fly | 50 | yes |
| Off-the-shelf tools | random calls, code analysis, deliberate errors, the author's tests | 42 | yes |
| Attack list | 207 known kinds of attacks on other contracts: 121 closed, 17 do not apply here, 18 are up to the site, 51 possible. "Possible" means that the market allows it, and the site, the buyer or the miner has to guard against it; a single weakness appears in several rows of the list at once | 44 | partly |
| People | user mistakes, the README's promises, the author's site | 13 | yes |
| Known weaknesses | repeating what was found before the audit: 16 earlier tests on two network versions | 2 | this is itself a repeat |
| Fresh look: money | the same, without reading other agents' reports | 31 | no |
| Fresh look: call order | the same, without reading other agents' reports | 36 | no |

**What it found.** All 27 findings in this report. Only Claude noticed the main weakness, VS-01: you do not see it by reading the code, only by running a purchase from start to finish in a test.

**What it advises.** For the author, section 8; for buyers and miners, section 9.

**Conclusion.** The contract counts money correctly and enforces its access rules. One thing is missing: a buyer cannot tell the market how much reward they expect for their money. This is where the fixes should start, and in v3.0.0 the author did exactly that.

### Conclusion: DeepSeek

| Task | What it covered | Answer |
|---|---|---|
| Theft and locking | the path of GNK into the vault and back, call order, an address taken in advance, a copycat market | nothing can be stolen; there is one serious issue: someone else's vesting account (VS-22) |
| README promises | every statement in five sections | almost everything holds; four places are wrong (VS-04, VS-06, VS-10, VS-20) |
| Calculations and term | rounding, subtraction, prices at the extremes, the last 120 blocks of an epoch | the calculations are correct, but the term can be longer than the real one (VS-06) |
| Network integration | reward arrival, refusals by the network, an excluded miner | excluding a miner does not harm buyers |
| Checklist for a site | 26 rules: what to check and what to warn about before signing | almost all correct; two items are inaccurate, the main one is about VS-01 |

**What it found.** 8 of the 27 findings, plus 3 in part. The most valuable:

- even plain coins shift the term of a slot with two rewards (VS-06)
- the README's incident advice does not work for the epoch in progress (VS-10)
- a formula for the VS-07 fix, more accurate than ours

**Where it was wrong.** 6 of its 89 remarks are wrong. It advises relying on the price limit, which does not protect what you get (VS-01, VS-02). It says the term can be at most one epoch shorter than the real one (VS-03): in a test, the market showed 1 epoch with 142 unlocks left. Two of its answers on plain coins contradict each other.

**What it advises the author**

- do not quote a price when nothing is left in the slot (VS-26)
- count coins as received only if the vault can spend them (VS-22)
- correct what the README says about late opening (VS-04), incidents (VS-10), coins and an untouched slot (VS-06), and the number of transfers (VS-20)
- add to the README that a share cannot be transferred (VS-14) and that GNK cannot be recovered from the market address (VS-17)

**Review of the draft.** The draft had 35 cards; eight of them, about the rules of the network itself, are not in this report. DeepSeek found 22 correct and nine inaccurate; four cannot be checked from the contract code. After its remarks:

- we re-measured VS-03 and VS-06: the numbers had been calculated for a 9% discount but marked as 10%
- we corrected who loses and when in VS-06, VS-08 and VS-19
- we built and tested its formula for VS-07
- section 8 now says what the fixes for VS-03, VS-04 and VS-17 do not cover

**The v4 market.** Later it read all the code of the new release: another 18 minutes and $0.30. The money adds up, there are enough coins for the last person to be paid, and the purchase limits are checked before any money moves. It calls the term an honest upper limit: true, except for a slot opened in the last 120 blocks of an epoch (VS-23). Five of its six remarks are correct, all of them minor: two are about coins and rewards that arrive after opening (the author describes this in the README), three are about the wording of the README. One is wrong: it took a phrase about a tiny reward to mean redirecting someone else's. It did not name the miner's loss from a late reward (VS-07).

**The v4.1 market.** Two independent runs of the model read the new code: 20 minutes and $0.34. The term, the price and the money add up. In substance both found the same thing: withdrawing the unsold part waits until the vault's whole balance unlocks, not just what is owed to buyers (VS-22).

**Conclusion.** Nobody can steal from others or get more than they should, and the calculations are correct. It considers one weakness serious: someone else's vesting account at the vault address (VS-22), which section 5 rates as low. The rest is inaccuracies in the README and user mistakes where the contract meets the network.

### Conclusion: GLM

| Task | What it covered | Answer |
|---|---|---|
| Theft and locking | arrival of plain and locked coins, call order, taking over a vault address, a fake market | nothing can be stolen; someone else's vesting account stops payouts for a long time (VS-22) |
| README promises | 39 lines of the README | the code does almost everything promised there |
| Calculations and term | the term after a second reward, rounding, subtraction, prices at the extremes | the calculations are correct, except for the term: near the end, the remainder of a slot with two rewards sells above the fair price (VS-03) |
| Network integration | reward arrival, refusals by the network, an excluded miner | buyers do not lose money, and excluding a miner does not harm them |
| Checklist for a site | 28 items: what to check and show before signing | the most expensive mistakes are a reward without a slot, a copycat market and someone else's delivery address (VS-09, VS-21, VS-12) |

**What it found.** 7 of the 27 findings, plus 4 in part. The most valuable:

- near the end of the term, a slot with two rewards sells above the fair price (VS-03): DeepSeek did not see this
- on the real market, a third-party site can add its own interface fee of up to 2.9% (VS-21)
- the README's incident advice is wrong (VS-10)

**Where it was wrong.** 7 of its 73 remarks are wrong. It wrote that with a price limit you cannot overpay (VS-01), that a plain transfer can open a sale, and that a rejected purchase costs 0.05 GNK: the real cost is 0.36. It overstated the overpayment in VS-03 by a factor of up to four.

**What it advises the author**

- calculate the term for each reward arrival separately, not as an average (VS-03)
- pay only from the vault's spendable balance (VS-22)
- answer with an error for a finished slot, not with a price of 0 (VS-26)
- add to the README that in an incident only the rewards of epochs that have not started yet can be pointed back (VS-10), and add the vault code to the list of things to check (VS-21)

**Review of the draft.** Of the 35 cards, GLM found 29 correct and one half-correct; five cannot be checked from the contract code. It found no new weaknesses. After its remarks:

- we corrected the code line numbers and the numbers in VS-02 and VS-24
- we raised the severity of VS-22 from informational to low
- we built and tested a different fix for VS-12: the earlier one did not close the weakness

**The v4 market.** Later it read all the code of the new release: another 6 minutes and $0.03. The money adds up, the purchase limits are checked before any money moves, and it found no broken README promises. On the term it said the same as DeepSeek and missed the same exception. Its two remarks are correct and negligible: rounding crumbs, less than 0.0002 GNK over the whole life of a slot, and coins of another kind stay in the vault. It writes that the miner loses nothing, and that is a mistake: after a late reward the unsold part sells below the correct price (VS-07).

**The v4.1 market.** It read the new code while comparing our site and this report with it. It named no weaknesses in the market.

**Conclusion.** Nobody can steal from others, and the calculations are correct. It named two weak spots: the term of a slot with two rewards (VS-03) and someone else's vesting account (VS-22).

## 5. Severity and terms

| Severity | What it means |
|---|---|
| critical | other people's money can be stolen or locked forever, and no rare condition is needed |
| high | the same, but only under a rare condition |
| medium | other people's money is delayed, or the price is noticeably distorted |
| low | whoever made the mistake loses, even if the loss is permanent (for example, VS-09, VS-11, VS-17); only the fee is lost; the price is distorted or money is delayed, but only by an almost impossible coincidence |
| informational | hardly affects money, but worth knowing |

Assumptions:

- The vesting term is 180 epochs, and the network runs honestly and without interruptions.
- Live rewards have a 10% discount (rate 1104); the market's cap is 50%, more precisely 50.27% (rate 5555).

Terms:

- **Bytecode**: the contract's program as the network stores it. **Admin**: an address that is allowed to replace it.
- **Gas**: a measure of the work the network charges a fee for. One million units cost 1 GNK.
- **Unlock**: the part of a reward that the network releases once per epoch, about every 23 hours ("portion" on our site). There are 180 in total.
- **Node**: a miner's server.
- **Vesting GNK**: GNK that the network has not released yet; it arrives in unlocks. **Locked coins**: coins in someone else's vesting account that cannot be spent before a set date (VS-22).
- **Rate**: the discount per epoch of waiting, in parts per million (ppm). Rate 1104 gives 10% over the full term.
- **Slot**: a place on the market for the reward of one epoch. **Vault**: the slot's own contract, which receives the reward. Our site calls the slot and its vault together a "vault".
- **Reward recipient**: the address to which the network will send an epoch's reward. The miner assigns it in advance, before the epoch starts; to sell a reward, the miner assigns the vault as the recipient. **Delivery address**: the address that receives the unlocks a buyer has bought; at first, this is the buyer's own wallet.
- **Distribution**: the `distribute` action, which sends unlocks to the buyers' delivery addresses. Anyone can trigger it. **Claim**: the `claim` action ("Collect" on our site), which pays a buyer what has accrued.

## 6. Summary of findings

● found on its own, ◐ noticed in part or not seen as a weakness, ○ known from the brief, blank: not mentioned.

| No. | Severity | Finding | Claude | DeepSeek | GLM |
|---|---|---|:-:|:-:|:-:|
| VS-01 | medium | The price limit protects what you pay, not what you get | ● |  |  |
| VS-03 | medium | Rewards from different epochs in one vault: the term shown is shorter than the real one | ● |  | ● |
| VS-02 | low | An unlock arrives, the discount is cut, and the total stays the same | ● |  |  |
| VS-04 | low | Opening the sale late costs the miner money | ● | ○ | ○ |
| VS-05 | low | The discount applies from the first second of the sale, and what is sold cannot be taken back | ● | ● | ● |
| VS-06 | low | Rewards from different epochs in one vault: the term shown is longer than the real one | ● | ● | ◐ |
| VS-07 | low | A reward that arrives after the first sale lowers the price of the unsold part | ● |  | ◐ |
| VS-08 | low | The sale is opened while the vault holds only someone else's dust | ● | ○ | ○ |
| VS-09 | low | The reward recipient is assigned, but there is no slot | ● | ○ | ○ |
| VS-10 | low | The README's advice for an incident is wrong | ● | ● | ● |
| VS-11 | low | The author can stop the creation of new slots | ● |  |  |
| VS-12 | low | There is one delivery address for all purchases in a slot | ● | ● | ● |
| VS-13 | low | The market accepts addresses from which money cannot be recovered | ● | ◐ | ◐ |
| VS-14 | low | A share "sold" by changing the delivery address can be taken back | ● | ◐ |  |
| VS-15 | low | A distribution can get ahead of an address change | ● |  |  |
| VS-16 | low | A remainder below 1 GNK does not arrive by itself | ● | ○ | ○ |
| VS-17 | low | GNK attached to anything but a purchase stays in the market forever | ● | ● |  |
| VS-18 | low | The market silently accepts unknown fields and typos | ● |  |  |
| VS-19 | low | One rejected action reverts everything signed with it | ● |  | ◐ |
| VS-20 | low | A distribution to 100 buyers does not fit in one transaction | ● | ○ | ○ |
| VS-21 | low | Copycat markets and forged trade records | ● | ● | ● |
| VS-22 | low | Someone else's vesting account handed over to a vault | ● | ○ | ○ |
| VS-23 | informational | The last 120 blocks of an epoch: an extra epoch in the term | ● | ● | ● |
| VS-24 | informational | Payment for the node's work goes to the buyers first | ● | ○ | ○ |
| VS-25 | informational | Trading volume can be inflated | ● | ◐ |  |
| VS-26 | informational | Market records that will mislead a bot | ● | ● | ● |
| VS-27 | informational | The author's site shows the annual return with compound interest and before network fees | ● |  |  |

## 7. Findings and recommendations

The numbers come from tests on the mainnet bytecode. Line numbers refer to commit `3e902a6`: the findings describe market v2. If something was done in v3, v4 or v4.1, the "For the contract author" line says so. "Closed" on the "Our site" line means that this cannot happen on our site.

### VS-01. The price limit protects what you pay, not what you get

- **Severity:** medium
- **Who loses:** the buyer (the whole discount, but no more)
- **Found by:** Claude
- **Where:** `market/src/contract.rs:449`: only `total` is compared; nothing limits the amount bought (`nominal`, line 447). `sync` (line 117) changes that amount, and `set_rate` (line 352) changes the price
- **What happens:** A buyer can set how much they are willing to pay, but not how much reward they want to receive. Before someone else's purchase, the miner can pass their own GNK through the vault and lower the discount: the same money now buys less. The market accepts such a purchase. This requires that at least 0.1% of the slot has already been sold. The miner can buy that share too, with a second wallet, so the first buyer is not protected either.
- **Numbers:** At a 10% discount, the buyer loses up to 10% of the amount bought; at 50%, up to 50%. On the first live reward, that is 5.04 GNK out of 50.43. Everything else, except the fee, always comes back.
- **For the contract author:** Done in v3.0.0, also in v4.0.0 and v4.1.0: `Buy` has two optional fields, `min_rate_ppm` ("minimum rate") and `min_nominal` ("minimum amount"). Tested on the mainnet bytecode of v3, v4 and v4.1: they reject such a purchase, and an honest one goes through. Calls without these fields work as before, but they have no protection, in v4 and v4.1 even in a slot with no sales yet. Market v2 cannot be upgraded.
- **For users:** On markets v3, v4 and v4.1, buy through a site that sends both new fields to the market. On market v2, after a purchase, compare what you got with what was promised. On a site without this check, buy a large amount in parts and check after each one. If you were cheated, do not buy from that miner again.
- **Our site:** Closed. The site buys only on market v4.1 and sends both limits with every purchase, including the terminal command: the rate must not be lower than shown, and the amount must be at least 99% of what is shown. It will not sign a purchase without them.

### VS-02. An unlock arrives, the discount is cut, and the total stays the same

- **Severity:** low
- **Who loses:** the buyer (part of the discount)
- **Found by:** Claude
- **Where:** `market/src/contract.rs:449`, `352`
- **What happens:** The same weakness, but here the miner needs only one action: lowering the discount. The unlock itself reduces the reward in the slot when it arrives between the signature and the block. The total stays the same, and the price limit does not notice this. If the discount is not lowered, nothing is lost, so this takes a rare coincidence.
- **Numbers:** At a 10% discount, the loss is 0.55% of the amount bought at the start of the term and peaks at 2.37% when 42 unlocks are left. At 50%, it peaks at 5.28% when 18 are left.
- **For the contract author:** Done in v3.0.0, also in v4.0.0 and v4.1.0: the same `min_rate_ppm` field as in VS-01. Market v2 cannot be upgraded.
- **For users:** On markets v3, v4 and v4.1, buy through a site that sends the new fields. On market v2, do not sign a purchase in the last minutes before an unlock.
- **Our site:** Closed. A signature is valid for about 5 minutes and never past the next unlock. If the wallet drops the time limit and an unlock arrives before the block, the buyer pays only for what is left, and if the difference is more than 1%, the market refuses.

### VS-03. Rewards from different epochs in one vault: the term shown is shorter than the real one

- **Severity:** medium
- **Who loses:** the buyer
- **Found by:** Claude, GLM
- **Where:** `market/src/contract.rs:169` (`extend_term`) and `207` (`remaining_epochs`)
- **What happens:** The market keeps one shared term for the whole slot. If a miner sends rewards from different epochs to one vault, the market calculates an average term. The closer to the end, the further it drifts from the real one: unlocks are still coming, but by the market's count only one epoch is left. A late buyer pays almost the full price for a long wait. The sites do not allow this: they give every epoch its own vault. By hand, it is easy to do: of the 8 miners who assigned a recipient, 6 entered one address for 28–40 epochs at once (27 December 2026; so far these addresses are ordinary wallets).
- **Numbers:** At discounts of 10% and 50%: with two rewards of 600 GNK, 100 epochs apart, and a purchase another 80 epochs later, the buyer overpays by 1.8% and 12%. With one address for 40 epochs in a row, 500 GNK each, by 1% and 8.3%, which is 161 and 809 GNK. The worst case comes at the end, after small rewards: a remainder of 50 GNK sells for 4.6 and 23 GNK above the fair price, a remainder of 794 GNK for 62 and 313 above it. These numbers are for a market that is called every epoch; if it is called every 30 epochs, the first example gives 0.8% and 5%.
- **For the contract author:** Done in v4.0.0: the term is fixed when the sale opens, and a reward that arrives later is credited to the miner; it can no longer be sold through this slot. Tested on the mainnet bytecode: the buyer did not overpay in any of 3,940 cases. The fix for VS-07 came out later, in v4.1.0, so on market v4 the loss has shifted to the miner. Markets v2 and v3 cannot be upgraded.
- **For users:** Check the term on a site that takes the schedule from the network: ours does, and the author's does on markets v2 and v3. On those markets, do not trust the `remaining_epochs` field.
- **Our site:** Closed. The term, the date of the last unlock and the return are calculated from the network's schedule; until the schedule is available, you cannot buy.

### VS-04. Opening the sale late costs the miner money

- **Severity:** low
- **Who loses:** the miner
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:335`: `end_epoch = current + vesting_epochs`
- **What happens:** The term is counted from the opening, not from the arrival of the reward. If the miner opens late, the market applies the discount for all 180 epochs, although some of the unlocks have already arrived. The README states the direction of this error the other way round: both DeepSeek and GLM noticed this.
- **Numbers:** At a 10% discount, opening 10 epochs late costs 0.61% of the price, 30 epochs 1.81%, 90 epochs 5.23%. At 50%, it costs 5.3%, 14% and 33%.
- **For the contract author:** Count the end of the term from the reward's epoch: `slot.epoch + 1 + vesting_epochs`. One line, tested; correct as long as the vault holds one reward. Needs a new market. Neither v4.0.0 nor v4.1.0 has this, and on purpose: with a second reward in the vault, VS-03 would be back, the author writes in `THREAT_MODEL.md`. The v4.1.0 README states the loss and advises opening on the day the reward arrives.
- **For users:** Open the sale on the day the reward arrives. If you are late, lower the rate: new rate = rate × (unlocks left + 1) / (term shown by the market + 1). If the reward does not sell, repeat in a month or two.
- **Our site:** Lowers the rate by itself, in the same transaction as the opening, but only once. If you open 30 epochs late, then another 60 epochs later the error is again about 0.6%.

### VS-05. The discount applies from the first second of the sale, and what is sold cannot be taken back

- **Severity:** low
- **Who loses:** the miner
- **Found by:** Claude, DeepSeek, GLM
- **Where:** `market/src/contract.rs:293` (`for_sale: true` at creation), `352`
- **What happens:** The discount is set in advance, when the slot is created, and takes effect as soon as the sale opens. One wrong digit gives the reward away at half price.
- **Numbers:** A rate of 2208 instead of 1104, that is 20% instead of 10%, costs 9.99% of the reward; 5555 instead of 552 costs 45%. Before the opening, a correction costs 0.19 GNK.
- **For the contract author:** The code does not need to change. The v4.1.0 README has a warning.
- **For users:** Check the discount once more before opening.
- **Our site:** Shows the discount and how much GNK the miner will get, and asks for confirmation if the discount is above 20%. It will not stop a "20 instead of 10" mistake: you have to check the numbers yourself.

### VS-06. Rewards from different epochs in one vault: the term shown is longer than the real one

- **Severity:** low
- **Who loses:** the miner
- **Found by:** Claude, DeepSeek
- **Partly noticed by:** GLM
- **Where:** `market/src/contract.rs:169` (`extend_term`)
- **What happens:** The reverse of VS-03. If a new reward arrives and nobody calls the market for a long time, the market treats that reward as if it had just arrived. The same happens if several rewards arrive before the opening. The term comes out longer, and the discount larger than it should be. Plain coins sent to the vault address also shift the term, although the README promises that they do not. With one reward, this happens only if the previous call to the market came in the last 120 blocks of an epoch. There is no profit in doing this on purpose: whatever is sent goes to the miner.
- **Numbers:** At discounts of 10% and 50%: two rewards of 600 GNK, 100 epochs apart, and then another 80 epochs without calls cost 4.7% and 31% of the price. With 10 rewards in a row before the opening, the loss is 0.3% and 2.4%; with 40, it is 1.1% and 9.4%. With 40 rewards in a row and then 140 epochs without calls, it is 8.5% and 46%.
- **For the contract author:** Partly done, by the same fix in v4.0.0 as in VS-03: after the opening, neither rewards nor coins make the term longer. In v4.1.0 they only shorten it, and the price takes that into account (VS-07). The fix does not help rewards that arrived before the opening.
- **For users:** One vault, one reward. On markets v2 and v3, if a second one has already arrived in an open slot, trigger a distribution in the same epoch: anyone can do this.
- **Our site:** Closed. Every epoch goes to its own vault.

### VS-07. A reward that arrives after the first sale lowers the price of the unsold part

- **Severity:** low
- **Who loses:** the miner
- **Found by:** Claude
- **Partly noticed by:** GLM
- **Where:** `market/src/contract.rs:137` (`extra`), `150`
- **What happens:** After the first sale, a new reward belongs to the miner, but the market first counts its unlocks against the earlier reward. The earlier reward runs down faster than the market assumes, and the remainder sells below the correct price.
- **Numbers:** At a 10% discount, one more reward of the same size costs 5.2% of the price, nine cost 8.8%. At 50%, they cost 33% and 46%.
- **For the contract author:** Done in v4.1.0: in the `remaining_epochs` function, the term is multiplied by `tracked` / (`tracked` + `extra` × term / 180) and rounded up. DeepSeek suggested the same formula. Tested on the mainnet bytecode: instead of 5.2%, the miner loses less than 1%, and the buyer does not overpay. v4.0.0 does not have this, and there a late reward lowers the price from the moment the sale opens, even before the first sale.
- **For users:** Do not send rewards to a slot that is already open.
- **Our site:** Closed. Every epoch goes to its own vault.

### VS-08. The sale is opened while the vault holds only someone else's dust

- **Severity:** low
- **Who loses:** the miner (the chance to sell this reward)
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:331`: any amount above zero is enough to open the sale
- **What happens:** Any miner can send a small reward of their own to someone else's vault. If the vault's owner opens the sale before their own reward arrives, and someone buys at least 0.1%, the large reward can no longer be sold through this slot.
- **Numbers:** A purchase for 0.1 GNK is enough. A reward of 60,000 GNK then reaches the miner in ordinary unlocks.
- **For the contract author:** The contract cannot tell the miner's own reward from someone else's. The README already has a warning. In v4.0.0 and v4.1.0, no purchase is needed: opening too early is enough.
- **For users:** Open the sale only when the amount in the vault matches the reward credited to you.
- **Our site:** Closed. The site compares the amount in the vault with the amount credited by the network and does not open the sale on a smaller one without a warning.

### VS-09. The reward recipient is assigned, but there is no slot

- **Severity:** low
- **Who loses:** the miner (the whole reward for the epoch, forever)
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:253`, `263`: the vault is created separately from assigning the recipient, and only before the epoch starts
- **What happens:** Creating a slot and assigning the recipient are two separate actions. If the miner does not create the slot before the epoch changes, or gets the address wrong, the reward goes to a place it cannot be recovered from.
- **Numbers:** The whole reward is lost. If both actions were in one transaction and it came too late, only the fee is lost.
- **For the contract author:** Done in the v4.1.0 README: both actions in one transaction only.
- **For users:** Do both actions in one transaction and check with the `routed` query. If the recipient is assigned but there is no slot, you can still create the slot, or point the reward back to yourself, until the epoch starts.
- **Our site:** Closed. Always one transaction; the site calculates the vault address itself and checks it against the market.

### VS-10. The README's advice for an incident is wrong

- **Severity:** low
- **Who loses:** the miner (time: while the list includes the epoch in progress, the network will not point any of the rewards back to them)
- **Found by:** Claude, DeepSeek, GLM
- **Where:** the author's README, section "Incident playbook"
- **What happens:** The README advises: if a bug is found in the market, point the rewards of epochs that have not ended yet back to yourself. The network allows this only for epochs that have not started yet. If the list contains even one epoch already in progress, the whole transaction is reverted.
- **Numbers:** In the test, epoch 4 was in progress, and the rewards of epochs 2–6 were routed to vaults. The network rejected the whole list "4, 5, 6 back to me", so epochs 5 and 6 stayed with the market too. The list "5, 6" went through. The reward of epoch 4 arrived in the vault: the miner had not opened the sale and withdrew the unlock, 0.51 GNK, themselves.
- **For the contract author:** Done in the v4.1.0 README: only the rewards of epochs that have not started yet can be pointed back.
- **For users:** You can point back to yourself only the rewards of epochs that have not started yet.
- **Our site:** Closed. "Disconnect the market" touches only future epochs.

### VS-11. The author can stop the creation of new slots

- **Severity:** low
- **Who loses:** the miner (the fee; with two separate transactions, the whole reward)
- **Found by:** Claude
- **Where:** `market/src/contract.rs:279`: vaults are created from code 128, and whoever uploaded that code has the right to forbid this
- **What happens:** Whoever uploaded the vault code has the right to forbid creating new contracts from it. What is already sold or open works as before. This is dangerous only if the miner has already assigned the recipient but has not created the slot yet.
- **Numbers:** The fee is lost. If the recipient is assigned in a separate transaction, the whole reward is lost forever: 10,000 GNK in the test.
- **For the contract author:** Done in v4.1.0: the README now says that whoever uploaded the vault code can stop new slots.
- **For users:** Create the slot and assign the recipient in one transaction.
- **Our site:** Closed. Always one transaction. Before signing, the site says that the market is not accepting new rewards, so the fee is not lost.

### VS-12. There is one delivery address for all purchases in a slot

- **Severity:** low
- **Who loses:** the buyer
- **Found by:** Claude, DeepSeek, GLM
- **Where:** `market/src/contract.rs:480`, `558`
- **What happens:** The delivery address belongs to the buyer's whole share in the slot, not to a single purchase. A purchase "for a friend" also sends the friend everything from the earlier shares, including what has already accrued. An ordinary second purchase does the opposite: it goes to the address recorded before.
- **Numbers:** A buyer who held 45% bought 10% for a friend: the friend got 48.9 GNK, not 7.7.
- **For the contract author:** Done in v4.1.0: a purchase with a different address is rejected if the buyer already has shares in this slot; `SetDelivery` is there for changing the address. Tested on the mainnet bytecode. The purchase event now includes the address too. Markets up to and including v4.0.0 cannot be upgraded.
- **For users:** Send a gift as a separate transfer, not through the delivery address.
- **Our site:** Closed. The site never enters other people's addresses, shows the recorded one before signing and can switch it back to yours.

### VS-13. The market accepts addresses from which money cannot be recovered

- **Severity:** low
- **Who loses:** the buyer
- **Found by:** Claude
- **Partly noticed by:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:212`: of all well-formed addresses, only the market itself and this slot's vault are rejected
- **What happens:** You can enter someone else's vault, a system account of the network or an address that has no owner. The unlocks go there and cannot be recovered.
- **Numbers:** Of 37 addresses that belong to others or are unusable, 20 took the unlocks for good, 6 are blocked by the network (the money waits in the vault) and 11 were rejected by the market. Once you change the address, the next unlocks come to you again.
- **For the contract author:** A full list cannot be kept in the contract. The v4.1.0 README has a warning.
- **For users:** Enter only your own wallet. An exchange address will not work: unlocks are delivered without a memo.
- **Our site:** Closed. The site will not sign any delivery address other than your own.

### VS-14. A share "sold" by changing the delivery address can be taken back

- **Severity:** low
- **Who loses:** whoever bought the share second-hand
- **Found by:** Claude
- **Partly noticed by:** DeepSeek
- **Where:** `market/src/contract.rs:521`
- **What happens:** The market has no way to transfer a share to someone else. If a seller promised a share by changing the delivery address, they can switch the address back at any moment.
- **Numbers:** The second-hand buyer loses everything except the unlocks that have already arrived.
- **For the contract author:** A real share transfer means a new message and new checks. It does not exist yet; the v4.1.0 README says that a share cannot be transferred.
- **For users:** Do not buy shares second-hand.
- **Our site:** Does not offer such a sale.

### VS-15. A distribution can get ahead of an address change

- **Severity:** low
- **Who loses:** the buyer
- **Found by:** Claude
- **Where:** `market/src/contract.rs:571`: anyone can trigger a distribution
- **What happens:** A buyer decides to change the delivery address, but someone triggers a distribution first. Everything accrued goes to the old address.
- **Numbers:** A share of 41.8 GNK accrued 6.97 GNK over 30 epochs: it went to the old address.
- **For the contract author:** Nothing to change: this is by design.
- **For users:** Change the address first, then let the unlocks accrue. On markets up to and including v4.0.0, send the change on its own, without a claim under the same signature: if a distribution gets in first, both are reverted. On v4.1 the address changes either way.
- **Our site:** Affects only the "Switch back to my wallet" button: if a distribution gets in first, what has accrued goes to the earlier address. The site does not send such a transaction, and you have to press the button again.

### VS-16. A remainder below 1 GNK does not arrive by itself

- **Severity:** low
- **Who loses:** the buyer (the remainder, if they do not know about it); a contract that cannot call `claim` loses it forever
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:600`: a distribution skips amounts below `min_payout`
- **What happens:** A distribution delivers only amounts of 1 GNK or more. The last remainder and small shares wait until the buyer claims them.
- **Numbers:** Of a 5 GNK share, 0.89 will not arrive by itself. It can be claimed for a fee of 0.35 GNK. For a contract without `claim`, 0.5 of a 10 GNK share was left behind forever.
- **For the contract author:** Nothing to change: the threshold prevents pointless distributions.
- **For users:** Do not wait for unlocks to arrive by themselves: nobody is obliged to trigger a distribution. At the end of the term, press Claim once.
- **Our site:** The "Collect" button takes only amounts above the claim fee, about 0.35 GNK: a smaller remainder is cheaper to leave than to claim.

### VS-17. GNK attached to anything but a purchase stays in the market forever

- **Severity:** low
- **Who loses:** whoever sends GNK without a purchase
- **Found by:** Claude, DeepSeek
- **Where:** `market/src/contract.rs:84`: only `buy` checks `info.funds`
- **What happens:** Eight of the nine actions silently accept attached coins. The same goes for a plain transfer to the market address. There is no way to get the coins back.
- **Numbers:** In the test, 45 GNK got stuck.
- **For the contract author:** Done in v4.1.0: the market rejects coins attached to anything but a purchase. Tested on the mainnet bytecode. This does not stop a plain transfer to the market address, and the README says so.
- **For users:** Do not send GNK to the address of the market or of a vault.
- **Our site:** Closed. GNK is attached only to a purchase; the site will not sign anything else.

### VS-18. The market silently accepts unknown fields and typos

- **Severity:** low
- **Who loses:** whoever builds their own calls
- **Found by:** Claude
- **Where:** `market/src/msg.rs`: there is no `deny_unknown_fields`, and `cosmwasm-schema` 2.3 does not add it by itself
- **What happens:** The market does not flag unknown fields. A typo in a field name looks like a success. In v3 and v4, the same applies to the new fields: a typo in `min_rate_ppm` or `min_nominal` passes silently, and the purchase is left without protection.
- **Numbers:** A site with a typo in a field name did not receive its interface fee of 47.48 GNK.
- **For the contract author:** Done in v4.1.0: `#[serde(deny_unknown_fields)]` on `ExecuteMsg`, `QueryMsg` and `InterfaceFee`. Tested on the mainnet bytecode: a purchase with a typo in the name of a limit goes through on v4 and is rejected on v4.1. Markets up to and including v4.0.0 cannot be upgraded.
- **For users:** Build calls from `msg.rs`, not from memory.
- **Our site:** Closed. The names of all fields, both limits included, are checked against the bytecode of market v4.1. Before signing, the site checks the whole purchase.

### VS-19. One rejected action reverts everything signed with it

- **Severity:** low
- **Who loses:** anyone (the fee)
- **Found by:** Claude
- **Partly noticed by:** GLM
- **Where:** `market/src/contract.rs:551`: an error when there is nothing to pay reverts the whole transaction
- **What happens:** If the market rejects one of the actions, all of them are reverted, and the fee is charged for the whole batch. Most often this is a claim with nothing left to pay: someone else has already triggered a distribution.
- **Numbers:** The fee for 20 claims under one signature is 6.24 GNK.
- **For the contract author:** Done in v4.1.0: `claim` does not fail when there is nothing to pay; its fee is still charged. Tested on the mainnet bytecode. `withdraw_unsold` still fails, but there nobody can get ahead of the miner.
- **For users:** Split large batches.
- **Our site:** Almost fully closed. After signing, the site tests the whole call against the network once more and does not send it if it is rejected. Market v4.1 does not reject an empty `claim`, so the site also reads again what has accrued: if even one reward in the batch has nothing left to claim, the site does not send the transaction. That leaves the few seconds before the block; for the terminal command (for those who use the site by address, without a wallet) it is about 5 minutes.

### VS-20. A distribution to 100 buyers does not fit in one transaction

- **Severity:** low
- **Who loses:** whoever triggers the distribution (the fee)
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:39` (`MAX_LIMIT = 100`), the author's README
- **What happens:** The network's gas limit is 10 million per transaction, and a distribution to 100 buyers does not fit into it. The README says to measure this before launch. Gas use cannot be estimated before the unlock arrives: a trial run shows less. Such a distribution makes up to 100 transfers, not up to 200 as the README says.
- **Numbers:** 97–98 buyers fit, with no margin. If their addresses are new to the network, 85; if no delivery goes through, 80. Gas use is 1.6–7.6 times the estimate taken before the unlock.
- **For the contract author:** Done in the v4.1.0 README: no more than 80 buyers at a time, one transfer for each.
- **For users:** Bots should distribute to at most 80 buyers at a time, preferably 40, to keep a gas margin.
- **Our site:** Not affected: the site does not trigger distributions.

### VS-21. Copycat markets and forged trade records

- **Severity:** low
- **Who loses:** whoever trusted the wrong address (everything)
- **Found by:** Claude, DeepSeek, GLM
- **Where:** outside the contract: anyone can create an identical market
- **What happens:** A copy of the market with the same code, but with a different fee recipient or different vault code, looks the same. Trade records can also be forged from another contract, but the contract address in the record (`_contract_address`) cannot be forged: use it to tell real records from forged ones. And on the real market, a third-party site can add its own interface fee of up to 2.9%.
- **Numbers:** On a fake market, the buyer loses everything they paid. With a third-party site's interface fee, at a price of 100.05 GNK, the buyer paid 103.05 instead of 100.15.
- **For the contract author:** Done in the README (branch `main`, since commit `f373872`): the addresses and checksums of all markets are in one table, and the list of things to check includes the vault code and the admin.
- **For users:** Check the market address. The author now has four real markets. The address of v2 is `gonka19s9v…suhrwnj`, code 129, code checksum `af10eb72…7865`. The address of v3 is `gonka1ny6f…skm97na`, code 130, checksum `29492f3d…70fd`. The address of v4 is `gonka1ntmy…sw6r8zv`, code 131, checksum `15ca23cd…2ada`. The address of v4.1 is `gonka1ur79…nsztq4`, code 132, checksum `1a2f43bd…d4e0`. The full checksums are in section 13. `buy_guards` and `fixed_term` are self-declared: trust the checksum. When signing, look at `interface_fee`: this is the interface fee, which goes to the site.
- **Our site:** Closed. The address is built into the site; the code, the admin and the settings are checked. The site charges no interface fee.

### VS-22. Someone else's vesting account handed over to a vault

- **Severity:** low
- **Who loses:** the buyer and the miner (time)
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:118`: the market counts the vault's whole balance, but only unlocked coins can be spent (`vault/src/lib.rs:57`)
- **What happens:** The network lets people hand over their account to another address, together with GNK that is locked until a set date. If the account goes to a vault, the market treats this GNK as received and promises people their whole share at once. Payouts fail until that much has unlocked. Then the share arrives in full. For now, only six accounts on the network's list can be handed over, and the smallest holds 239,233 locked GNK.
- **Numbers:** The largest recent reward, 57,000 GNK, if sold in full, arrives all at once after 103 epochs. A buyer has to wait until August 2029 only if at least 204,000 GNK has been sold from the vault; if the account is handed over a year from now, at least 118,000; two years from now, at least 38,000. For the unsold part, the miner always waits until August 2029, but also gets everything in that account.
- **For the contract author:** Done in v4.1.0, but not fully: `claim` and `withdraw_unsold` accept an optional amount, so the buyer can take what has already unlocked. When the unsold part is withdrawn, the vault transfers everything else it holds to itself in the same payout, not only what was promised to buyers. So if even one share is sold, the miner waits until everything unlocks; setting aside the debt to buyers would be enough. Tested on the mainnet bytecode. Distribution works as before: if a payout is larger than what has unlocked, it switches that buyer's delivery off, and delivery does not resume by itself. In an open slot the sale stops too, however many shares have been sold. The README says so about distribution and the sale. Markets up to and including v4.0.0 cannot be upgraded.
- **For users:** Do not add your own GNK to the vault: it will go to the miner. On market v4.1, what has unlocked can be claimed in parts: `claim` with the `amount` field, no more than the vault's spendable balance. Whoever asks first is paid first; the others are paid later, but in full. On earlier markets, wait, then press Claim.
- **Our site:** First it claims from the other rewards. When only this one is left, it says that the share is safe, advises trying again after each unlock and asks you not to add GNK to the vault. It cannot claim in parts, as v4.1 allows.

### VS-23. The last 120 blocks of an epoch: an extra epoch in the term

- **Severity:** informational
- **Who loses:** the miner (a fraction of a percent); in the rare opposite case, the buyer loses the same
- **Found by:** Claude, DeepSeek, GLM
- **Where:** `market/src/contract.rs:207`, `439`
- **What happens:** An unlock arrives 120 blocks before the epoch number changes. During these 11 minutes, the market counts one epoch more than there are unlocks left.
- **Numbers:** 0.06% of the price at a 10% discount, 0.56% at 50%.
- **For the contract author:** The code does not need to change. The v4.1.0 README also mentions the opposite case: if the reward arrives and the sale opens in these 11 minutes, the term is one epoch too short (section 8).
- **For users:** Nothing to do.
- **Our site:** During these 11 minutes, the site shows the price for a term one epoch shorter and sets it as the limit: if the epoch number changes, the purchase goes through; if it does not, the market returns the excess at once.

### VS-24. Payment for the node's work goes to the buyers first

- **Severity:** informational
- **Who loses:** nobody: the miner gets the same amount, but later
- **Found by:** Claude
- **Known from the brief:** DeepSeek, GLM
- **Where:** `market/src/contract.rs:149`
- **What happens:** Almost all of this payment reaches the vault at once, not split into unlocks; the rest comes in unlocks together with the reward. After the first sale, the market passes it to the buyers as an advance on their unlocks, and the miner gets it back by the end of the term.
- **Numbers:** On a live reward, 0.058 GNK. Across the whole network, 972.9 of the 992.1 GNK for epoch 501 arrived at once.
- **For the contract author:** No need to change anything: this follows from the README's general rule on late arrivals. In v4 and v4.1, this payment reduces what is on sale from the moment the sale opens, even before the first sale.
- **For users:** Nothing to do.
- **Our site:** Nothing to do.

### VS-25. Trading volume can be inflated

- **Severity:** informational
- **Who loses:** nobody
- **Found by:** Claude
- **Partly noticed by:** DeepSeek
- **Where:** `market/src/contract.rs:420`: buying from yourself is blocked, but a second wallet gets around this
- **What happens:** Volume on the market is not proof of demand: you can create it by buying from yourself.
- **Numbers:** 1,000 GNK of volume costs 1 GNK.
- **For the contract author:** Nothing to change.
- **For users:** Do not judge the market by its volume.
- **Our site:** Shows "All-time volume" and does not present it as miners' earnings.

### VS-26. Market records that will mislead a bot

- **Severity:** informational
- **Who loses:** nobody
- **Found by:** Claude, DeepSeek, GLM
- **Where:** `market/src/contract.rs:622` (`delivered`), `734` (`Routed`)
- **What happens:** The record of a distribution also counts what did not arrive. The answer "the reward is routed" turns into "no" after five epochs. For a finished reward, the market quotes a price of 0, but you cannot buy it. The `full_price` field is the price of the whole slot, not of what is left. Six of the nine actions do not record the slot number, so the history of discounts cannot be rebuilt from the records.
- **Numbers:** The record says 40 GNK, but 10 arrived.
- **For the contract author:** Done in v4.1.0: the record of a failed delivery includes the amount, and the others include the slot number. The error for a finished reward is done in v4.0.0; its wording is worth correcting: it still says that the reward has not arrived yet. Unchanged: the `routed` answer turns into "no" after five epochs; `delivered` still counts what did not arrive, but now that amount can be subtracted; `full_price` is the price of the whole slot, not of what is left.
- **For users:** Bots should check balances, not records.
- **Our site:** Closed. The site does not rely on these records: it asks the network for the recipient, finds payouts from the vault's outgoing transfers and does not offer a finished reward to buyers.

### VS-27. The author's site shows the annual return with compound interest and before network fees

- **Severity:** informational
- **Who loses:** nobody, but expectations are too high
- **Found by:** Claude
- **Where:** the author's site; its source code is not public, so we looked at the page
- **What happens:** The site calculates the annual return with compound interest and without deducting network fees. It says so itself.
- **Numbers:** For a purchase of 100 GNK: 50.9% on the screen; 20–29% without compound interest and after fees.
- **For the contract author:** Calculate without compound interest and after fees.
- **For users:** Compare offers by the amount that will arrive and by the term.
- **Our site:** Closed. The site calculates after all fees and without compound interest.

## 8. What the author should fix

### In the code

The author cannot upgrade the contract, so any fix means a new market. The fixes can be released together. Whatever was bought on the old market will arrive as usual. The author has released almost all of them: markets v3.0.0 and v4.0.0 on 28 December, and v4.1.0 on 30 December. Only the fix for VS-04 is missing.

| Finding | Fix | Lines | Gas | Tested |
|---|---|---:|---|---|
| VS-01, VS-02 | **done in v3.0.0, also in v4.0.0 and v4.1.0:** optional "minimum rate" and "minimum amount" fields in `Buy` | — | +0.00008 GNK | yes |
| VS-03, VS-06 | **done in v4.0.0:** rewards that arrive after the opening are credited to the miner and no longer make the term longer | — | usually lower, by up to 0.0016 GNK | yes |
| VS-07 | **done in v4.1.0:** the term in the price is multiplied by `tracked` / (`tracked` + `extra` × term / 180) and rounded up | — | not measured | yes |
| VS-22 | **done in v4.1.0:** an optional amount in `claim` and `withdraw_unsold`; when the unsold part is withdrawn, the vault sets aside everything else it holds in the same payout: what was promised to buyers and the rest of the miner's share | — | +0.023 GNK per withdrawal of the unsold part | yes, except distribution: the fix does not change it |
| VS-04 | **left out on purpose, the README warns about it:** count the end of the term from the reward's epoch; correct as long as the vault holds one reward, but with a second one, as the author writes, VS-03 would be back | 1 | +0.00004 GNK | yes |
| VS-12 | **done in v4.1.0:** a purchase with a different address is rejected if the buyer already has shares in the slot | — | +0.00006 GNK | yes |
| VS-17 | **done in v4.1.0:** GNK attached to anything but a purchase is rejected; this does not stop a plain transfer to the market address | — | 0 | yes |
| VS-18 | **done in v4.1.0:** `deny_unknown_fields` on `ExecuteMsg`, `QueryMsg` and `InterfaceFee` | — | +0.0001 GNK | yes |
| VS-19 | **done in v4.1.0:** `claim` does not fail when there is nothing to pay | — | not measured | yes |
| VS-26 | **done in v4.0.0:** `Quote` answers with an error when nothing is left in the slot | — | 0 | yes |
| VS-26 | **done in v4.1.0:** the amount in the record of a failed delivery, the slot number in the other records | — | up to +0.0001 GNK per call | yes |

**The fix for VS-03 and VS-06 came out in v4.0.0, but the one for VS-07 only in v4.1.0.** On market v4 the loss has therefore shifted to the miner, and it no longer takes a first sale: if one more reward of the same size arrives after the opening, what is left sells below the correct price, by up to 5.2% at a 10% discount and by up to 33% at 50%. On market v4.1 it is up to 0.6% and 3.3%, and with a late reward of any size, from 1/20 to 20 times the first, less than 1% and up to 5.2%. The buyer does not overpay. These fixes do not help rewards that arrived before the opening: only "one vault, one reward" protects against that.

"Tested" means that the fix passed the same tests that showed the weakness. What was done in v4.1.0 was also checked on that market's bytecode, and the gas in those rows comes from our own builds of the same fixes. Market v4.1.0 has not had a full audit: it needs one.

### In the README

This is free and does not need a new market.

The author has corrected all ten inaccuracies in the README of market v2: one in v3.0.0, four in v4.0.0 and five in v4.1.0. The last two rows of the table are inaccuracies that appeared later; these were also corrected in v4.1.0.

| Finding | What the README promises | What actually happens |
|---|---|---|
| VS-01 | "The price cannot rise unnoticed" | true, but the same money may buy less. **Corrected in v3.0.0** |
| VS-01, VS-06, VS-24 | "Sending coins to a vault breaks nothing. The term, the discount and the total owed to buyers do not change" | the coins reduce what is on sale and sometimes shift the term too; some of them go to the buyers first. **Corrected in v4.0.0** |
| VS-22 | "Late arrivals do not delay buyers", "payouts can only speed up", "Distribution cannot be blocked" | someone else's vesting account stops payouts to everyone in that slot. **Corrected in v4.1.0** |
| VS-11 | "nobody, including the authors, can freeze or move anyone's funds" | almost true: the author can stop the creation of new slots, and a reward that already has a recipient assigned but no slot yet can be lost forever. **Corrected in v4.1.0** |
| VS-10 | "For epochs that have not ended yet, the miner can point the reward back to their own address" | only for epochs that have not started yet. **Corrected in v4.1.0** |
| VS-04 | a late opening makes the term "slightly short" | it makes the term longer, by exactly the delay. **Corrected in v4.0.0** |
| VS-03, VS-06 | "a slot nobody touched for a long time is priced the same as one synced every epoch" | only if the vault holds one reward. **Corrected in v4.0.0** |
| VS-20 | measure a distribution to 100 buyers, which sends "up to 200 transfers" | measured: 97–98 fit, and it is better to write 80; there are up to 100 transfers. **Corrected in v4.1.0** |
| VS-21 | the code checksums are published in `artifacts/checksums.txt` | on 27 December 2026 there was no such file and there were no releases on GitHub; the checksums are in section 13. **Corrected in v4.1.0** |
| VS-26 | "`Quote` answers only for what `Buy` would accept" | for a finished reward it answers "price 0, total 0.1 GNK". **Corrected in v4.0.0:** now it answers with an error |
| VS-18 | "earlier markets reject the unknown fields" | **appeared in v3.0.0:** market v2 silently accepts such fields and does not enforce them. **Corrected in v4.1.0** |
| VS-23 | "The stated term is never shorter than the real wait" | **appeared in v4.0.0:** it is one epoch shorter if the reward arrives and the sale opens in the last 120 blocks of an epoch. This is 0.06% of the price at a 10% discount and 0.56% at 50%. **Corrected in v4.1.0** |

The v4.1.0 README has two new inaccuracies, both minor:

- the miner's loss from a late reward at a 50% discount is up to 5.2%, not "under 5%"; before v4.1, a late reward 20 times the size of the first took 9.5% at a 10% discount and 48.9% at 50%, not 5% and 33% (VS-07)
- from a vault that has been given someone else's vesting account, the miner can withdraw the unsold part only once the vault's whole balance has unlocked, not as soon as what is owed to buyers has (VS-22)

What the README did not say, but people need to know. In v4.1.0 it says all of this:

- create the slot and assign the recipient in one transaction only (VS-09)
- a new discount takes effect at once, and what is sold cannot be taken back (VS-05)
- there is one delivery address for all purchases in a slot, and a share cannot be transferred to someone else (VS-12, VS-14)
- the market also accepts an address from which unlocks cannot be recovered (VS-13)
- whoever uploaded the vault code can stop the creation of new slots (VS-11)
- when verifying a market, also check the vault code and the admin (VS-21)

## 9. Advice for users

### For buyers

- Before you sign, look at two lines in your wallet. The market address: v2 is `gonka19s9v…suhrwnj`, v3 is `gonka1ny6f…skm97na`, v4 is `gonka1ntmy…sw6r8zv`, v4.1 is `gonka1ur79…nsztq4`; a different address is a different market. `interface_fee` is the interface fee, which goes to the site: the market allows up to 2.9% (VS-21).
- Buy on market v4.1 (or v4 or v3) through a site that sends both limits: what you sign must contain `min_rate_ppm` and `min_nominal`. Without them there is no protection (VS-01, VS-02). The author's site (as of 1 January) and ours send them.
- Check the term and the date of the last unlock on a site that takes the schedule from the network: ours does, and the author's does on markets v2 and v3. On those markets, do not trust the `remaining_epochs` field (VS-03).
- After a purchase, compare what you got with what was promised (VS-01).
- On other sites, do not sign a purchase in the last 20 minutes of an epoch (VS-02).
- There is no point in buying less than 10 GNK, and near the end of the term even that is too little: the fees eat up the discount. Each claim costs about 0.35 GNK (VS-16), so the more you buy, the more often it pays to claim: with 10 GNK, once, at the end; with 100, every 36 epochs; with 1,000, every 10.
- Nobody is obliged to trigger a distribution: at the end of the term, press Claim yourself (VS-16).
- Keep your own address as the delivery address. Send a gift as a separate transfer (VS-12, VS-13).
- Do not buy shares second-hand (VS-14) and do not send GNK to the market address (VS-17): nobody can return them to you.
- If the buyer is a contract, it must be able to call `claim` and `set_delivery` (VS-16, VS-22).

### For miners

- Create the slot and assign the recipient in one transaction (VS-09).
- One reward, one vault (VS-03, VS-06, VS-07).
- Open the sale on the day the reward arrives, once the vault holds the full amount (VS-04, VS-08). On markets v4 and v4.1, nothing that arrives later can be sold through that slot, and what is left sells below the correct price: noticeably on v4, by less than 1% on v4.1 at a 10% discount (VS-07).
- Check the discount once more before opening: what is sold cannot be taken back (VS-05).
- Withdraw the unsold part yourself: distribution does not deliver it.
- You can leave the market on any day: the rewards of epochs that have not started yet will go to your wallet again ("Disconnect the market" on our site). The reward of the epoch in progress will still arrive in the vault: you can leave the sale unopened and withdraw the unlocks yourself (VS-10).

### For those who build a site or a bot

- Attach GNK only to a purchase (VS-17), and check field names against `msg.rs` letter by letter (VS-18).
- There are four real markets: v2 is `gonka19s9v…suhrwnj`, code 129; v3 is `gonka1ny6f…skm97na`, code 130; v4 is `gonka1ntmy…sw6r8zv`, code 131; v4.1 is `gonka1ur79…nsztq4`, code 132. The code checksums are in section 13: trust the `buy_guards` and `fixed_term` flags (purchase limits and a fixed term) only together with them (VS-21).
- On markets v3, v4 and v4.1, send both new fields: `min_rate_ppm` exactly as `rate_ppm` in the `Quote` answer, and `min_nominal` as `nominal` with a margin of one unlock. An exact value rejects an honest purchase after any unlock. The same happens after coins arrive in the vault: on v3 if the slot has buyers, on v4 and v4.1 in any slot (VS-01, VS-02). Take the size of an unlock from the vault's schedule: with late rewards it is larger.
- On market v4.1 (flags `fixed_recipient` and `partial_payouts`), do not send `recipient` with a repeat purchase: the market rejects a different address (VS-12). Send `amount` in `claim` and `withdraw_unsold` only if `partial_payouts` is there: earlier markets silently skip it and pay out everything (VS-18, VS-22). An empty `claim` goes through and costs the fee; the `amount` in the record says how much arrived (VS-19). After a late reward the price rises, and a purchase with the earlier `max_price` is rejected: ask for the price before every purchase (VS-07).
- Set `max_price` to exactly the `total` from the `Quote` answer, with no margin: with a limit of 200 GNK, a buyer was charged 178.18 instead of 162.23 (VS-02). In the last 120 blocks of an epoch, calculate the price for a term one epoch shorter: otherwise the market rejects the purchase once the epoch number changes, and the fee is lost (VS-23).
- On market v2, after signing, check the rate again; after the purchase, check the amount received (VS-01).
- Give the transaction a time limit (`timeout_height`): an expired one costs nothing.
- Look for a missing purchase both by its hash and by address and sequence number (`tx.acc_seq`), and ask the user to sign again only with the same sequence number (`sequence`). Otherwise the person buys twice: in a test, 328.55 GNK was spent instead of 164.27.
- Distribute to at most 80 buyers at a time, preferably 40, and estimate gas with a margin (VS-20).
- Take the term from the vault's schedule (VS-03), and amounts from balances, not from the market's records. Do not offer a finished reward: markets v2 and v3 quote a price of 0, and v4 and v4.1 return an error (VS-26).

## 10. What we tried without success

| Attempt | How we tested it |
|---|---|
| Get paid twice, take someone else's share, profit from repeated calls or their order | an exhaustive search of 4,248,822 states, 4,000 random market histories on a model and 40 inside each of two network versions |
| Find an error in price, term, rounding or balances | two implementations written from scratch using the README: 399,050 calls for one and 1,392 random histories for the other. They disagreed with the market only where the README is inaccurate or incomplete (section 8); with those corrections there are no discrepancies. 13 statements are proven for any numbers. Rounding takes less than a billionth of a GNK from a buyer per calculation: with a distribution every epoch, this added up to as much as 179 billionths over the full term |
| Break the accounting with random calls | 6,990,964 calls: not a single discrepancy; these runs had no locked GNK in the vault (VS-22) |
| The same with a crowd: honest buyers, a miner trying to game the market, and outsiders | 72 histories on each network version, 39,199 actions; everyone received what they bought |
| Search for a profitable trick: a set of actions against a purchase that is already signed | 31,420 sets: the search arrived at finding VS-01 on its own and never went beyond its limit |
| Act for someone else | 6 roles, 20 actions: all rejected |
| Reach other people's money with any network message | 188 kinds of messages, 21,085 random calls: buyers were never worse off; the attackers had no vesting account that the network allows to be handed over (VS-22) |
| Take the vault address before the miner does | 10 ways, 40 addresses at once: the slot is still created, with the same term and amount |
| Break a distribution with call depth or a lack of gas | 19,484 gas limits and 21 call depths: it either went through in full or was reverted in full |
| Run out of gas over the full term | nine markets, each with 195 epochs and 60 rewards; 17,206 calls in total: gas never ran out |
| Forge the network's answer to the contract, send the same signature a second time | 30 forged answers changed nothing, and the repeated signature was rejected |
| Sign one thing and have another executed | 40,000 different encodings of a call and 8 attempts to change the meaning of what was signed: only what was signed is executed |
| Break sales with a network upgrade | v0.2.17 → v0.2.18 on the fly: 578,935 comparisons, no differences |
| Deprive buyers of what they bought by having the miner excluded or punished | everything sold arrives in full and on time |

Apart from the findings, other attempts succeeded too, for example these. None of them makes it possible to steal from others:

- getting around the market fee: only the author loses, receiving 4.97 GNK instead of 9.10
- making a third-party site ask for a second signature when the purchase was included in a block under a different hash; the advice is in section 9
- placing a decoy: a tiny remainder with a huge discount comes first on a site; on our site, the annual return on the home page and the large figure on the buyer page are calculated without it, but in the "All offers" table a remainder of 2.5 GNK or more can come first

## 11. Checking the checks

| What we broke | Deliberate errors | Result |
|---|---:|---|
| the market and vault code, line by line | 504 | the author's tests catch 366; together with our 37 tests, all of them are caught |
| the market, the network software, the models and the site, in the other areas | more than 500 | all caught; 17 checks missed their error at first and were then made stricter |

### What the author's tests do not cover

In v2 the author had 42 tests on a simplified model of the network. Of the 138 errors they missed, 47 concern money and access rights. None of these errors is in the v2 code, but if a change introduced one, those tests would not catch it. They did not cover:

- the real network software: the unlock schedule, fees, the gas limit, the epoch number changing 120 blocks after an unlock
- two rewards from different epochs in one vault (VS-03, VS-06): the author added such tests in v4.0.0
- a purchase before which the miner changes the vault and the discount (VS-01): the author added such tests in v3.0.0
- vesting accounts (VS-22): the author added such a test in v4.1.0
- a network upgrade on the fly

In v4.0.0 the author already has 80 tests: 28 play out attacks from `THREAT_MODEL.md`, and three more run random histories. We ran them: all 80 pass, and they catch all three deliberate errors we put into the code. In v4.1.0 there are 88 tests: they all pass too, and they catch four new deliberate errors, put into the fixes for VS-07, VS-12, VS-17 and VS-22.

## 12. What we did not check

- **How often VS-01 happens in practice.** We sent nothing to mainnet, so we know the size of the loss, not its frequency.
- **Real wallets:** Keplr, GGWallet, Ledger. In the tests, our own wallet signed the same text.
- **Payouts on the live market.** By 28 December only the first unlock sold there had arrived. We went through the full term only in tests.
- **Who owns the six accounts from VS-22** and whether anyone plans to hand them over.
- **The whole attack list.** Of the 160 initial "closed" and "does not apply" answers, 52 were re-checked. In a random sample of 32, two turned out to be wrong. After the corrections, 18 answers became "up to the site" and four became "possible"; 138 are left: in section 4 these are the 121 and the 17.
- **v0.2.18** is a branch, not a release: it may change before it is released. The agents worked on its commit of 24 December (`38ce5af1e`); before the report, all tests were repeated on the commit of 27 December. Three tests about the network fee had to be corrected: since 26 December, a node on this branch adds the gas for deducting the fee to its estimate. The rest passed without changes.
- **Delivery to an exchange** that needs a memo, and to other networks.
- **Market v3 as a whole.** Checked: our build of commit `1ec6986` matched code 130 byte for byte; on that bytecode, inside the network software v0.2.17, the new fields work, and a purchase without them behaves as on v2; of 185 tests, 175 earlier ones and 10 new, 182 passed, one was skipped and two failed as expected: they expected the market not to know these fields; on the v0.2.18 branch, 16 main tests were repeated. Not checked: we did not repeat the other audit tests, the exhaustive searches or the deliberate errors on v3.
- **Market v4 as a whole.** Checked: our build of commit `51e064f` matched code 131 byte for byte; on that bytecode, inside the network software v0.2.17, a purchase with the new fields is rejected when the terms have changed, and an honest one goes through; late rewards did not make the buyer overpay in any of 3,940 cases; of 340 earlier tests, 281 passed, five were skipped and 54 failed: 39 expected the old rules, and for the other 15 the cause is not market v4; our four money models, rewritten for the new rules, agreed with the market; on the v0.2.18 branch, 16 main tests were repeated. Not checked: we did not repeat the other audit tests, the exhaustive searches, the attack list or the 504 deliberate errors on v4; of the fixes in section 8, we built only the one for VS-07 on v4; we did not try the new fields in real wallets or on mainnet: on 29 December neither v3 nor v4 had any slots.
- **Market v4.1 as a whole.** Checked: our build of commit `2edcbe1` matched code 132 byte for byte; the fixes for VS-07, VS-12, VS-17, VS-18, VS-19, VS-22 and VS-26 and both purchase limits (VS-01, VS-02) were tested on the bytecode of v4 and v4.1, but the network around it was our own model, the stand-in node from the site's tests; on the same model we compared 27,255 prices of the unsold part after a late reward with the unlock schedule (the result is in section 8) and ran 7,000 random actions: there, prices, payouts and errors agreed with our calculation; inside the network software v0.2.17 we went through one whole life of a slot, from creation to withdrawal, with rejections by the purchase limits and an empty `claim`. Not checked: we did not repeat the audit tests, the exhaustive searches, the attack list or the 504 deliberate errors on v4.1; we did not try it with v0.2.18; on 1 January it had no slots.

The re-check of "Access rights and addresses" is not finished: its conclusions are not included here, and the re-check of addresses covered part of the same ground.

## 13. How to check it yourself

**The code on mainnet is the author's published code.** In the folder with the author's code, run `scripts/build.sh`: this is the author's official build, and it needs Docker and Rust. Commit `3e902a6` gives market v2, `1ec6986` (tag `v3.0.0`) gives market v3, `51e064f` (tag `v4.0.0`) gives market v4, and `2edcbe1` (tag `v4.1.0`) gives market v4.1. We built all four; the vault code is the same for all of them. The checksums must match:

| File | sha256 |
|---|---|
| market v2, code 129 | `af10eb72ed787cc67870728ec13b4371a97364cae4ac9ecd4c05fbe590347865` |
| market v3, code 130 | `29492f3d614011895e1fac7a4a7f8a21a0de1823156a541cf079442b87cb70fd` |
| market v4, code 131 | `15ca23cd9f59090278d073de7f3ddc7a28c242834e730d74e18c184c50da2ada` |
| market v4.1, code 132 | `1a2f43bd87880b6710df24def20e96a951bae54097079611f6a2a42f24cad4e0` |
| vault, code 128 | `ed2628fac9d6ba77781a2afb9b81c38111bea1dee31b02ea021240bbf092ef7c` |

**The author's fix for VS-01 and VS-02.** The author's own tests show it:

```
git clone https://github.com/DmitriyVoronov00/vestswap-contracts && cd vestswap-contracts
git checkout 1ec6986
cargo test
```

All 49 tests pass, 7 of them new, about the new fields. In `market/src/contract.rs`, remove the `slot.rate_ppm < min_rate_ppm` check, and one test fails; remove the `nominal < min_nominal` check, and two fail. On commit `51e064f`, 80 tests pass in the same way, including those that show the fix for VS-03; on `2edcbe1`, 88.

The other tests are not here: most of them need both versions of the Gonka network software.
