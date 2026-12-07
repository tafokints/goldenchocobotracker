# Golden Chocobo (`/77`) — Population Report Gaps & Missing Records

> **Snapshot Date:** 2026-11-22  
> **Live Tracker Status:** `46 / 77` found · `15` graded (`5` CGC, `5` BGS, `4` PSA, `1` TAG) · `31` found-ungraded · `31` unfound  
> **Card:** *2025 Magic: The Gathering × Final Fantasy — Traveling Chocobo (Borderless Gold Serialized, `#0551f` / `#551f`)*

---

## 1. CGC Cards Population Report (Verified Live)

**Source:** `https://www.cgccards.com/population-report/tcg/magic-the-gathering/1/eighth-stage/1157/final-fantasy/33388/?page=13` (`0551f — Traveling Chocobo (2025) Gold - Serialized`)

| CGC Grade | Official CGC Pop | Tracked on Site | Tracked Serials | Missing / Gap |
| :--- | :---: | :---: | :--- | :--- |
| **Pristine 10** | **2** | — | *(not separated from Gem Mint 10)* | **4 CGC 10s missing** (6 total 10s in pop vs. 2 tracked) |
| **Gem Mint 10** | **4** | **2** | `#01`, `#63` | *(see above; also verify whether `#01` or `#63` is Pristine 10)* |
| **Mint+ 9.5** | **6** | **2** | `#04`, `#59` | **4 CGC 9.5s missing** |
| **Mint 9** | 0 | 0 | — | — |
| **NM/Mint+ 8.5** | **1** | **0** | — | **1 CGC 8.5 missing** |
| **NM/Mint 8** | **0** | **1** | `#38` (Cert `#6070452001`) | *Anomaly: `#38` sold at Goldin as CGC 8 on 2025-09-13, but current CGC 8 pop is `0` — likely cracked/regraded (possibly to the 8.5 or crossed to PSA/BGS) or listed under a separate CGC entry* |
| **Total CGC** | **13** | **5** | `#01`, `#04`, `#38`, `#59`, `#63` | **~8–9 CGC slabs missing** |

### CGC Action Items
- [ ] Identify the **4 missing CGC 10** serial numbers (and confirm which 2 are **Pristine 10** vs. **Gem Mint 10**).
- [ ] Identify the **4 missing CGC 9.5** serial numbers.
- [ ] Identify the **1 missing CGC 8.5** serial number (check if `#38` was regraded/re-holdered).
- [x] Optional schema enhancement: support distinguishing `CGC Pristine 10` vs. `CGC Gem Mint 10` (and `BGS Black Label 10` / `BGS Pristine 10` / `MBA Gold Diamond`) in the tracker UI.

---

## 2. PSA Population Report (Pending Manual Lookup — Login Required)

**Source:** `https://www.psacard.com/pop` *(gated behind `app.collectors.com/signin`)*

| PSA Grade | Official PSA Pop | Tracked on Site | Tracked Serials | Missing / Gap |
| :--- | :---: | :---: | :--- | :--- |
| **Gem Mint 10** | *TBD* | **1** | `#47` (Cert `#123870076`, MBA Gold Diamond) | *Fill in after PSA login* |
| **Mint 9** | *TBD* | **1** | `#24` | *Fill in after PSA login* |
| **NM-MT 8** | *TBD* | **2** | `#22`, `#71` | *Fill in after PSA login* |
| **7 & Below** | *TBD* | **0** | — | *Fill in after PSA login* |
| **Total PSA** | *TBD* | **4** | `#22`, `#24`, `#47`, `#71` | *TBD* |

### PSA Action Items
- [ ] Check PSA Pop Report while signed in and fill in the `Official PSA Pop` column above.
- [ ] Record any missing PSA serial numbers once counts are confirmed.

---

## 3. Beckett (BGS) Population Report (Pending Manual Lookup — Cloudflare Gate)

**Source:** `https://www.beckett.com/grading/pop-report` *(gated behind Cloudflare verification)*

| BGS Grade | Official BGS Pop | Tracked on Site | Tracked Serials | Missing / Gap |
| :--- | :---: | :---: | :--- | :--- |
| **Pristine 10 (Black/Gold)** | *TBD* | **0** | — | *Fill in after manual lookup* |
| **Gem Mint 9.5** | *TBD* | **4** | `#15`, `#19`, `#34`, `#36` | *Fill in after manual lookup* |
| **Mint 9** | *TBD* | **1** | `#45` | *Fill in after manual lookup* |
| **8.5 & Below** | *TBD* | **0** | — | *Fill in after manual lookup* |
| **Total BGS** | *TBD* | **5** | `#15`, `#19`, `#34`, `#36`, `#45` | *TBD* |

### BGS Action Items
- [ ] Check Beckett Pop Report in browser and fill in the `Official BGS Pop` column above.
- [ ] Record any missing BGS serial numbers once counts are confirmed.

---

## 4. TAG Grading

| TAG Grade | Official TAG Pop | Tracked on Site | Tracked Serials |
| :--- | :---: | :---: | :--- |
| **Mint 9** | *TBD* | **1** | `#18` |

---

## 5. Pending Sales / Unattributed Comps & Follow-Ups

- [x] **#71/77 (`PSA 8`)** — Closed in Goldin's 2026 Fall TCG Elite Auction (Lot #67) on **2026-11-29** for **\$378,200** (including buyer's premium).
- [ ] **Unattributed CGC 9.5 comp (\$76,860)** — Listed on Card Ladder (`\$63,000 × 1.22` Goldin buyer's premium); identify which serial number (`#04`, `#59`, or one of the 4 untracked CGC 9.5s) this belongs to.
- [ ] **Unattributed PSA 8 comp (\$41,100)** — Listed on Card Ladder; identify serial number and sale date.
- [ ] Confirm `#63/77` as **CGC Pristine 10** once the tracker schema distinguishes Pristine 10 vs. Gem Mint 10.
- [x] Clean up duplicate `(price, date)` `priceHistory` entries created by the Admin Dashboard's Update Price tab on `#22`, `#38`, `#45`, and `#47` (removed 4 duplicates via `scripts/dedupe-price-events.ts` and prevented duplicates on future writes).

---

## 6. Reference Lists (as of 2026-12-05)

### Found but Currently Ungraded (`32` cards — prime candidates for missing slabs)
`#02` *(need more proof)*, `#03`, `#06`, `#10`, `#11`, `#12`, `#14`, `#17`, `#23`, `#25`, `#27`, `#29`, `#33`, `#35`, `#39`, `#40`, `#41`, `#42`, `#43`, `#48`, `#50`, `#52`, `#53`, `#55`, `#56`, `#61`, `#62` *(need more proof)*, `#65`, `#66`, `#67`, `#69`, `#76`

### Currently Unfound (`30` cards)
`#05`, `#07`, `#08`, `#09`, `#13`, `#16`, `#20`, `#21`, `#26`, `#28`, `#30`, `#31`, `#32`, `#37`, `#44`, `#46`, `#49`, `#51`, `#54`, `#57`, `#58`, `#60`, `#64`, `#68`, `#70`, `#72`, `#73`, `#74`, `#75`, `#77`
