# Backtest results

Run on 20 November 2026 with `python -m squadsense.backtest` (from `jobs/`). Past-season data comes from the community dataset at https://github.com/vaastav/Fantasy-Premier-League, which takes it from the official FPL API. Credit to Vaastav Anand.

## How it works

For every gameweek from GW4 on, the model only sees matches played before that week. It predicts each starter's points, and we compare with what he really scored. A "starter" here means he played 60+ minutes in a single match that week. Whether a player plays at all isn't tested, because old injury news isn't in the data.

| Measure | Meaning |
| --- | --- |
| top20 | Average real points of the model's 20 highest-xP starters each week |
| captain | Average real points of the model's top pick each week |
| slope | How much 1 point of predicted difference turned into real difference (1.0 is ideal) |
| mae | Average gap between predicted and real points |
| bias | Average predicted minus real, per position |

For scale, the average starter scores about 3.2 points. On the past seasons, luck alone can shift top20 by about 0.1 and captain by about 0.4.

## Before (model v1)

```
season    top20 captain slope   mae  bias (GK DEF MID FWD)   starts
2022-23    4.64    7.26  0.87  2.27  -0.11 -0.25 -0.29 -0.56  6334
2023-24    5.35    7.20  1.09  2.35  +0.32 +0.10 -0.05 -0.20  6769
2024-25    5.08    6.89  0.96  2.27  +0.14 -0.02 +0.05 -0.30  6976
all        5.03    7.12  0.97  2.30  +0.12 -0.05 -0.09 -0.35  20079
2026-27    4.81    6.43  0.71  2.35  -0.21 -0.32 +0.04 -0.58  1435
```

## After (model v2)

```
season    top20 captain slope   mae  bias (GK DEF MID FWD)   starts
2022-23    4.67    6.85  0.84  2.30  -0.10 -0.22 -0.20 -0.40  6334
2023-24    5.46    6.97  1.05  2.38  +0.33 +0.15 +0.09 -0.02  6769
2024-25    5.16    7.00  0.93  2.30  +0.15 +0.03 +0.18 -0.14  6976
all        5.10    6.94  0.93  2.33  +0.13 -0.01 +0.03 -0.18  20079
2026-27    4.84    6.43  0.70  2.38  -0.20 -0.27 +0.17 -0.40  1435
```

## What changed and why

Two corrections, both measured directly from the data rather than picked by a search:

- `ASSIST_FACTOR = 1.4`. FPL gave 1.41 assists per xA in 2023-24, 1.38 in 2024-25 and 1.39 in 2026-27 so far. 2022-23 was 2.12, the xA provider's first FPL season, so it was left out.
- Forward bonus prior from 0.4 to 0.6. Forwards averaged 0.50 to 0.72 bonus per start in every season, while other positions matched their old values.

Together they roughly halve the forward under-rating and nudge top20 up on both the past seasons and this one. The captain number fell on the past seasons but stayed the same this season; at one pick a week, that's within luck.

## What didn't change

A coordinate search over the prior strength, recency half-life, recent-points weight and per-position bonus found settings that raised top20 on the past seasons to 5.18, but they made this season worse (top20 4.61, captain 5.86). Every single change moved top20 by less than the 0.1 noise level, so the search was fitting luck. Those weights keep their original values.

The main finding: over 20,079 past starts the slope was 0.97, so the narrow spread of xP values is what real FPL points look like. It isn't a bug.

## Known limits

- The 1-5 club ratings in the old files are end-of-season values, so the starting guess for each club carries a little hindsight in early weeks. It fades as clubs play games and doesn't affect the 2026-27 check.
- This season's check covers GW4-10 only (1,435 starts), and it's the first season with defensive contribution points. Defenders are still under-rated by about 0.3 this season; rerun the backtest in a few weeks before changing anything for that.
- Clement's own past seasons can't be replayed: the FPL API only keeps season totals for past seasons, not weekly picks.

## Past-season starting point (21 November 2026)

Each player now starts from his position's typical numbers moved towards his own per-90 numbers from last season (FPL's `history_past`), using up to 900 minutes of last season against 450 minutes of the position average. Players with fewer than 270 minutes last season start from the position average, as before. Only this season can test it, since the downloaded past seasons don't include the season before each one.

```
setting (PAST_MINUTES_CAP)   top20  captain  slope   mae
0 (off, the old model)        4.84     6.43   0.70  2.38
450                           5.01     7.43   0.68  2.37
900 (kept)                    5.02     7.43   0.67  2.37
1800                          5.02     7.43   0.66  2.38
3400                          4.99     6.71   0.65  2.38
```

The captain pick gained a point a week and top20 rose by 0.18, larger than the 0.1 noise level, and every cap from 450 to 1800 gave about the same result. This is still only GW4-10 (1,435 starts), so recheck it in a few weeks.

## Chip timing (21 November 2026)

`python -m squadsense.chip_backtest` checks when to play Triple Captain and Bench Boost. Real squads from past seasons aren't available, so for each half of each downloaded season the model picks a squad at the start of the half and keeps it. Each method then plays each chip once, and the table shows the real points the chip added. "average week" is what a random week would earn; "hindsight" is the best week, which nothing can beat.

```
Triple Captain: real points the chip added
half                  planner best week only   first double  straight away   average week      hindsight
2022-23 4-19             17.0            6.0           17.0           17.0            8.2           23.0
2022-23 20-38            10.0           16.0            8.0            8.0            8.7           17.0
2023-24 4-19             10.0           10.0           10.0           20.0            5.1           20.0
2023-24 20-38             7.0            7.0            7.0            7.0            5.0           13.0
2024-25 4-19             13.0            9.0           13.0           13.0            9.9           21.0
2024-25 20-38            20.0           20.0           29.0            7.0            8.6           29.0
average                  12.8           11.3           14.0           12.0            7.6           20.5

Bench Boost: real points the chip added
half                  planner best week only   first double  straight away   average week      hindsight
2022-23 4-19             24.0           16.0           24.0           24.0            9.2           24.0
2022-23 20-38            18.0           16.0           18.0           18.0            7.8           18.0
2023-24 4-19              7.0            3.0           20.0            7.0            6.6           20.0
2023-24 20-38             3.0           16.0           16.0            3.0            9.3           22.0
2024-25 4-19             12.0            3.0           23.0           23.0            9.0           23.0
2024-25 20-38            23.0            2.0            5.0            6.0            5.7           23.0
average                  14.5            9.3           17.7           13.5            7.9           21.7
```

What it showed:

- The first version only played a chip in the single best forecast week ("best week only"). It waited too long: comparing one sure number this week with the highest of many rough forecasts for later weeks almost always makes a later week look better.
- Playing when this week is worth at least 90% of the best week left (`PLAY_SHARE` in `chips.py`) did better for both chips: Triple Captain 11.3 to 12.8, Bench Boost 9.3 to 14.5. 0.7 and 0.8 gave similar totals; 0.9 was kept as the smallest change.
- Both beat a random week, but neither beat "first double gameweek" (14.0 and 17.7). The Chips page says so, and a known double deserves extra weight.
- Six half-seasons is a small sample, and the kept squad is a stand-in for a real one, which changes every week. Treat these as direction, not precision.

## Double gameweeks in chip timing (25 November 2026)

The chip timing table above showed "first double" beating the planner for both chips. So `strategy.py` got `DOUBLE_WEIGHT`: when the rest of the half after the five-week plan has a known double for your squad (anyone in the squad plays twice for Bench Boost, that week's captain for Triple Captain), that first double week counts `DOUBLE_WEIGHT` times in the chip's keep value. Playing the chip earlier then needs a clearly better week. Wildcard and Free Hit don't change, and with no known double nothing changes at all.

Past fixture files already hold every double from the start of the season, but in real life a double is only announced some weeks ahead. So the backtests treat a double as known only from `DOUBLE_NOTICE_WEEKS` (6) weeks before it. The live app leaves this off, since a double is only in FPL's fixture list once it has been announced.

`python -m squadsense.chip_backtest --double-weights 1.0,1.2,1.4,1.6` adds a "double xW" column per weight: the planner with the first known double after the five-week plan counted W times. The planner column differs from the table above because the model has changed since 21 November (for example availability by match).

```
Triple Captain: real points the chip added
half                  planner   first double    double x1.0    double x1.2    double x1.4    double x1.6
2022-23 4-19              9.0            9.0            9.0            9.0            9.0            9.0
2022-23 20-38            10.0            8.0           10.0           11.0           11.0           11.0
2023-24 4-19             10.0           10.0           10.0           10.0           10.0           10.0
2023-24 20-38             7.0            7.0            7.0            7.0            7.0            7.0
2024-25 4-19             13.0           13.0           13.0           13.0           13.0           13.0
2024-25 20-38            20.0           29.0           20.0           20.0           20.0           20.0
average                  11.5           12.7           11.5           11.7           11.7           11.7

Bench Boost: real points the chip added
half                  planner   first double    double x1.0    double x1.2    double x1.4    double x1.6
2022-23 4-19             24.0           24.0           24.0           24.0           24.0           24.0
2022-23 20-38            18.0           18.0           18.0           18.0           18.0           18.0
2023-24 4-19              8.0           20.0            8.0            8.0            8.0            8.0
2023-24 20-38             3.0           16.0            3.0           22.0           22.0           22.0
2024-25 4-19             12.0           23.0           12.0           12.0           12.0           12.0
2024-25 20-38            10.0            5.0           10.0           10.0           10.0           10.0
average                  12.5           17.7           12.5           15.7           15.7           15.7
```

1.2, 1.4 and 1.6 gave the same weeks, so 1.2 (the smallest change) went on to the full replay. `python -m squadsense.plan_backtest --managers strategy --double-weight W` replays each half with the full strategy, transfers and all:

```
Real points per half, after hits
half             weight 1.0   weight 1.2
2022-23 4-19            970          970
2022-23 20-38          1307         1272
2023-24 4-19            930          930
2023-24 20-38          1332         1273
2024-25 4-19            979          979
2024-25 20-38          1132         1138
average              1108.3       1093.7
```

What it showed:

- In the chip-only test the weight helped Bench Boost in one half (3 to 22 points) and Triple Captain by 1 point in another. Every other half was unchanged.
- In the full replay the weight cost 14.6 real points per half. It changed only the three second halves, where doubles sit far enough ahead to matter. In 2022-23 Bench Boost moved to GW29 (GW20 without the weight) and hits rose to 32 (20 without). In 2023-24 hits rose to 44 (40 without) and the score fell 59 points. The weight changes the keep values the transfer solver plans against, so it moves transfers as well as chips, and here those moves cost more than the better chip weeks earned.
- So `DOUBLE_WEIGHT` stays at 1.0, and live behavior is unchanged. The setting and the `--double-weight` option stay so this can be retested once more seasons are downloaded. Six halves is a small sample, and three of them didn't move at all.

## Ideas from GitHub (21 November 2026)

Each idea below was tested on the three downloaded seasons (2022-23 to 2024-25, "past") and on 2026-27 GW4-10 ("now"). Numbers are top20 and captain real points, as above.

### Scoring by real points ("buckets", from OpenFPL)

Predicted minus real points, split by what the player really scored:

```
            blank (0-2)  return (3-5)  big (6-9)  haul (10+)
past           +1.89        0.00         -3.26       -8.24
now            +2.23        +0.27        -3.15       -7.63
```

Like every points model, ours is drawn towards the middle: it can't know in advance which starter hauls, so hauls are under-predicted and blanks over-predicted. This is expected (the slope of 0.96 on past seasons says the spread is right on average), and it's the reason the captain haul chance exists. These numbers are the baseline future changes should be checked against.

### Goals conceded, rounded down per two goals

FPL takes one point per two goals conceded, rounded down; the model used goals/2. Counting it properly:

```
                  past top20  past captain  past DEF bias   now top20  now captain  now DEF bias
goals / 2            5.10         6.94          -0.01          5.02        7.43         -0.24
rounded down         5.07         7.12          +0.19          5.11        7.43         -0.04
```

Kept: it's FPL's actual rule, and it fixes most of this season's defender under-rating.

### Bookmaker odds (football-data.co.uk)

Expected goals from the average 1X2 and over/under 2.5 odds, blended with ours:

```
odds share   past top20  past captain   now top20  now captain
0               5.07         7.12          5.11        7.43
0.25            5.07         7.32          5.09        7.43
0.5             5.10         7.39          5.10        6.86
0.75            5.07         7.41          5.14        6.86
```

Kept at 0.5 (`MARKET_WEIGHT`). The past seasons are the bigger sample (about 100 weeks against 7), and there the captain pick rose by 0.27 points a week. This season's drop is one week's captain changing. Odds are only published for the next round, so they only affect the coming gameweek.

### Elo starting guesses

Our own Elo ratings (ClubElo's API was down) in place of FPL's 1-5 rating as each club's starting guess:

```
Elo scale     past top20  past captain   now top20  now captain
off (1-5)        5.07         7.12          5.11        7.43
0.001            5.04         7.01          5.00        6.71
0.0015           5.08         7.13          5.00        6.86
0.0025           5.10         7.17          5.21        6.86
```

Not used: no clear gain, and the captain pick got worse this season. The 1-5 rating already carries most of what Elo knows, and own xG takes over after a few games anyway.

### A second model (gradient boosting, from OpenFPL)

`python -m squadsense.challenger`: rolling 1, 3, 5, 10 and 38-appearance averages and our fixture expected goals, fitted by scikit-learn's gradient boosting. Each season is predicted by a model trained on the other seasons.

```
              top20  captain  slope   mae
2022-23        4.59    6.35   0.86   2.27
2023-24        5.14    9.17   0.98   2.38
2024-25        5.18    6.17   0.88   2.30
past average   4.97    7.23            
2026-27        5.04    4.86   0.75   2.31
```

Not used. Its average error is a little lower than ours, but it ranks players worse (top20 4.97 against 5.07 on past seasons, 5.04 against 5.11 now), and ranking is what picks transfers and captains.

### Predicting further ahead

The transfer plan looks five weeks out, so predictions made two and three weeks early were scored too:

```
weeks ahead   past top20  past captain   now top20  now captain
1                5.07         7.12          5.11        7.43
2                5.11         7.00          5.04        6.33
3                5.02         6.34          5.01        5.20
```

The top20 holds up well; the single captain pick gets less reliable further out, as you'd expect.

## The five-week plan and chip strategy (21 November 2026)

`python -m squadsense.plan_backtest` replays each half of the three downloaded seasons week by week. Four managers start from the same model-picked squad, decide each week with only earlier matches, and score the real points of the lineup the model would pick, with automatic subs and the vice-captain stepping in. Hits are taken off.

```
half            strategy      plan    single      hold
2022-23 4-19         931       918       890       892
2022-23 20-38       1279      1237      1138      1163
2023-24 4-19         964       935       857       730
2023-24 20-38       1289      1308      1171       987
2024-25 4-19         964      1005       940       948
2024-25 20-38       1138      1077      1100      1147
average           1094.2    1080.0    1016.0     977.8
```

strategy is the app's full strategy (transfers and chips), plan is the five-week transfer plan with no chips, single is the best single transfer each week, hold never transfers.

What it shows:

- Planning transfers five weeks ahead clearly beats one move at a time: 64 more real points per half on average (about 3.4 a gameweek), and 102 more than never transferring. It won 4 of 6 halves against single transfers.
- The chip strategy adds much less than expected: 14 points per half over the plan without chips, for four chips, and it lost 2 of the 6 halves. In every half it played all four chips within about the first eight weeks. The 90% "play now" rule came from testing one chip at a time and seems to make the plan spend chips too early when all four are decided together.
- Hits are sometimes overused: 52 and 56 points of hits in two halves. In 2024-25 GW20-38 holding beat every manager.
- Six halves with one stand-in squad is a small sample, so treat the chip and hit findings as a reason to retest, not as settled. The next things worth testing with this backtest are a stricter chip rule (a margin for every chip, not just the Wildcard) and a larger hit penalty. Each full run takes about an hour.

### Retest: chip margins and a larger hit penalty (22 November 2026)

The same backtest, with each season run in its own process. Five managers:

- strategy: the live rules (only the Wildcard has a margin, 5 points)
- margins: every chip must beat saving it by 3 points, the Wildcard by 5 (`TIGHTER_MARGINS`)
- margins+hits: margins, and every hit counts as 6 points when planning, not 4 (`EXTRA_HIT_PENALTY` 2)
- plan and plan+hits: the five-week plan with no chips, without and with the extra hit cost

```
half                strategy       margins  margins+hits          plan     plan+hits
2022-23 4-19             931           948           964           918           913
2022-23 20-38           1279          1315          1210          1237          1190
2023-24 4-19             930           932           871           935           894
2023-24 20-38           1289          1259          1257          1308          1299
2024-25 4-19             964           942          1048          1005           986
2024-25 20-38           1138          1096          1093          1077          1124
average               1088.5        1082.0        1073.8        1080.0        1067.7
```

What it shows:

- Neither change helps. Margins on every chip did what they were meant to (chips moved later, often into the second half of each half-season), but scored 6.5 points per half less than the live rules and beat them in only 2 of 6 halves.
- The extra hit cost cut hits sharply (for the plan, from 148 points of hits in total to 68), yet scored less in both versions: 12 points per half less for the plan, 8 less with margins. The hits it skipped were, on average, worth taking.
- The live strategy still beats the plan without chips, by 8.5 points per half here (14 in the first run).
- The same manager can score differently between runs: the live strategy got 930 in 2023-24 GW4-19 here and 964 in the first run, because the solver stops at a time limit and three seasons ran at once. Differences under about 30 points per half are noise.

So the live settings stay as they were: `strategy.CHIP_MARGINS` is the Wildcard's 5 points only and `transfer_solver.HIT_PENALTY` is 0. Both are now settings, and `plan_backtest.py` takes `--managers` and `--season`, so other values can be tried later.

## Captain haul and blank chances (22 November 2026)

`python -m squadsense.captain_calibration` checks the "chance of 10+ points" and "chance of 2 or fewer" figures from `captaincy.py`. For every week of 2022-23, 2023-24, 2024-25 and this season so far, it takes the model's top 5 captain options (from what was known before the week, like `backtest.py`), works out both chances with 2,000 simulated matches each, and compares them with each player's real points. A player who didn't play counts as 0 points, since that's a real outcome of the pick. 560 options in all.

The Brier score is the average squared gap between a chance and what happened (1 or 0); lower is better. "Flat guess" is the score of giving every option the overall rate.

```
                      happened   Brier   flat guess
Haul (10+ points)        22.1%  0.1768       0.1724
Blank (2 or fewer)       36.4%  0.2130       0.2316

Haul chance given   options   hauled      Blank chance given   options   blanked
   0%-10%     81      13.6%                  0%-10%      92       7.6%
  10%-20%    142      14.1%                 10%-20%      33      21.2%
  20%-30%    173      25.4%                 20%-30%     118      34.7%
  30%-40%     79      24.1%                 30%-40%     133      39.1%
  40%-50%     33      24.2%                 40%-50%     118      51.7%
  50%-60%     27      51.9%                 50%-60%      34      52.9%
  60%-70%     15      33.3%                 60%-70%      16      56.2%
  70%-80%      6      33.3%                 70%-80%      13      53.8%
  80%-90%      4      25.0%                 80%-90%       3      66.7%
```

What it shows:

- The haul chance doesn't beat a flat guess (0.1768 against 0.1724). It is too spread out: options given over 60% hauled about 30% of the time, and options given under 10% hauled 13.6% of the time. Between 10% and 30% it's about right, which is where most captain options sit.
- The blank chance is useful (0.2130 against 0.2316) but a little low: options given 20-30% blanked 35% of the time, and 0-10% blanked 7.6%.
- Likely causes, not yet tested: the rough bonus guess in `bonus_for`, and treating goals and assists as independent of each other and of minutes.

### Correcting the chances from history (24 November 2026)

The simulation's chances are now corrected with Platt scaling: shown chance = 1 / (1 + e^-(a + b x logit(raw chance))), with (a, b) fitted on the same 560 options by `python -m squadsense.captain_calibration`. To check it isn't fitted to luck, each season was scored on numbers fitted on the other seasons only (Brier, lower is better):

```
Haul (10+)     calls    raw   corrected   flat      Blank (2 or fewer)   raw   corrected   flat
2022-23          170  0.1851    0.1863   0.1947                        0.1948    0.1936   0.2246
2023-24          175  0.1773    0.1605   0.1553                        0.2121    0.2091   0.2304
2024-25          175  0.1875    0.1844   0.1901                        0.2178    0.2146   0.2336
2026-27           40  0.0926    0.0928   0.0942                        0.2735    0.2573   0.2636
All (weighted)   560  0.1768    0.1710   0.1738                        0.2130    0.2089   0.2316
```

- The corrected haul chance beats the flat guess in 3 of 4 seasons and overall, by a small margin. Its lowest chances are now about 5% and its highest about 45%. Each band matches what happened to within a few points (30-40% is the exception: 52 options, 46% hauled).
- The corrected blank chance beats both the raw chance and the flat guess in every season.
- Live numbers: `HAUL_CALIBRATION = (-0.808, 0.358)` and `BLANK_CALIBRATION = (-0.014, 0.576)` in `captaincy.py`. b below 1 means the raw chances were too spread out. Refit after more of this season is played (`--reuse` rescores the saved calls without simulating).
- The haul chance is a weak signal: read it as "steadier" or "more boom-or-bust", not a promise. The causes in the simulation (bonus guess, linked goals and minutes) are still untested.

## December 2026 model changes (model v4, 5 December 2026)

These came from the research into other FPL models (FPL Review, OpenFPL, AIrsenal, FPL-Core-Insights and others). Each change was scored with the backtest before it went in. Past seasons are 2022-23, 2023-24 and 2024-25; "2026-27" is GW4-10 of this season, which is all the local copy has. Noise is about 0.1 on top20 and 0.4 on captain, so single small moves mean little; read the changes together.

### What went in, and what stayed off

| Change | Setting | Live? | Why |
| --- | --- | --- | --- |
| Stop counting a club's attack twice | `OWN_CLUB_WEIGHT` 0.5 | Yes | A player's per-90 xG and xA already carry his club's strength. Dividing a fixture's expected goals by the league average alone counted it twice. 1.0 over-corrected (slope 1.05, strong clubs' players under-rated); 0.5 was best of 0, 0.25, 0.5, 0.75 and 1 |
| Cards, own goals and penalties | `DISCIPLINE_PRIORS`, `DISCIPLINE_PRIOR_MINUTES` 2700 | Yes | About -0.15 to -0.2 points per appearance that xP left out. Lower MAE everywhere; captain within noise |
| Regular starters aren't certain | `FIT_PLAY_FACTOR` 0.95, `LATER_WEEK_PLAY_FACTOR` 0.95 | Yes | The old backtest set every starter's chance of 60 minutes to 100%, so minutes were never tested. A cap on the chance hurt the ranking; a flat factor didn't |
| Defensive contributions as a count | `DEFCON_MODEL` "count" | Yes | The chance a Poisson count of his tackles, blocks and recoveries reaches the target, instead of his past hit rate. This season's all-players top20 4.71 to 5.08 |
| Bonus tied to the fixture | `BONUS_FIXTURE_POWER` 0.5 | Yes | Bonus follows goals and clean sheets, so an easy fixture should lift it |
| Saves as FPL counts them | `SAVES_ROUNDED_DOWN`, `SAVES_FIXTURE_POWER` 1.0 | Yes | 1 point per 3 saves, rounded down, over a Poisson spread, and more saves against strong attacks. Keeper bias +0.27 to about 0 |
| FPL's own xP beside ours | `model_check.versus_fpl` | Tracking only | Can't be backtested (below), so it is measured going forward |
| Opponent-adjusted club ratings | `OPPONENT_ADJUSTED` False | Off | Fitted ratings (Dixon-Coles style) didn't beat the plain ratings by more than noise |
| Recency weights on club ratings | `RATING_HALF_LIFE_MATCHES` None | Off | Same: no gain beyond noise |
| Share of team goals | `ATTACK_SHARE_MODEL` False | Off | AIrsenal's idea, as a per-player club weight. Scored the same as the fixed 0.5 |

### Expected points: old model against model v4

One week ahead, starters only (the old test):

```
                      top20         captain        MAE           slope
Past seasons          5.11 → 5.14   7.39 → 7.64    2.35 → 2.28   0.94 → 0.99
2026-27 (GW4-10)      4.98 → 5.12   (noise)        2.39 → 2.33   0.66 → 0.79
```

One week ahead, every player who played in one of his last five matches, zeros included (`--all-players`, the new test):

```
                      top20         captain        MAE
Past seasons          5.05 → 5.08   8.26 → 8.43    1.83 → 1.74
2026-27 (GW4-10)      4.76 → 5.04   (noise)        1.88 → 1.80
```

Position bias in past seasons (all players) went from +0.37, +0.23, +0.15 and +0.08 (keepers, defenders, midfielders, forwards) to about 0 for each.

Three weeks ahead (`--horizon 3`, all players): past-season MAE 1.90 → 1.76, 2026-27 top20 4.21 → 4.31.

Every number that matters moved the right way, in both the past seasons and this one. The biggest single gains were the club-strength fix (slope) and the defensive contribution count (this season's ranking).

### FPL's own xP can't be backtested

The plan was to blend our xP with FPL's (`ep_next`). The vaastav seasons have an `xP` column, but it was saved after each week was played: it correlates 0.66 with that week's points, far above what any forecast manages. So it already knows the result and can't be used. Each sync now saves FPL's figure beside ours in `model_forecast/{gw}`, and the Review page's "How the model did" shows both misses and a half-and-half blend. Blend in the model only if the blend wins over six weeks or more.

### The five-week plan with model v4

`plan_backtest` over the six past halves (real points per half, average):

```
                          old model   model v4
plan (no chips)           1061.0      1050.5
strategy (with chips)     1098.0      1100.2
```

Both moves are inside the plan backtest's noise (about 30 points per half). The better xP didn't turn into more plan points here, but it didn't cost any either.

### FPL Review's solver settings

FPL Review's planner defaults: later weeks worth 0.85 each (ours: `planner.WEEKLY_DISCOUNT`), a banked free transfer at the end worth 1.75 points (ours: `transfer_solver.END_FREE_TRANSFER_VALUE` 1.0), and bench weights 0.30, 0.10 and 0.03 (tried as 0.12 overall). New managers in `plan_backtest` try each one, on model v4:

```
                    2022-23        2023-24        2024-25        average
                    1st    2nd     1st    2nd     1st    2nd
plan                923   1182     928   1282     936   1052     1050.5
plan+decay          908   1194     932   1341     948   1039     1060.3
plan+ftvalue        920   1195     904   1283    1035   1046     1063.8
plan+bench          923   1182     900   1279     967   1032     1047.2
plan+fplreview      920   1195     945   1338     999   1035     1072.0
strategy            940   1240     992   1335     977   1117     1100.2
strategy+fplreview  852   1195     945   1358    1005   1148     1083.8
```

- Without chips, FPL Review's settings together scored 21.5 points a half more than ours and won 4 of 6 halves. That is under the noise level but steady.
- With chips, which is what the site runs, they scored 16.3 points a half less and won 3 of 6. With them the solver also ran out of time in 14 weeks (none with ours) and fell back to the simple estimate, which is likely part of the loss.
- So the live settings stay: `planner.WEEKLY_DISCOUNT` and `transfer_solver.END_FREE_TRANSFER_VALUE` are unchanged. Rerun `plan_backtest --managers strategy,strategy+fplreview` if the solver gets more time or the chip strategy changes.

## The minutes predictor (model v5, 5 December 2026)

Until now a fit player's chance of 60+ minutes was his share of starts in his last five matches times 0.95 (`FIT_PLAY_FACTOR`). `minutes.py` replaces it with two logistic regressions fitted on the three past seasons (`python -m squadsense.minutes_fit`): one for 60+ minutes, one for a shorter appearance. They read his last 10 club matches: recency-weighted start and sub shares, whether he started or came on last time, how many matches in a row he has just missed, his usual minutes when starting, and his price. Days of rest between league matches were tried in the prototype and added nothing (European matches aren't in the free data).

### Minutes on their own

Every player in the all-players pool, each match from GW4. Brier is the average squared miss of the 60+ minute chance (0.25 is a coin flip); minutes miss is the average gap between expected and played minutes. Each past season is scored with weights fitted on the other two, so it never saw them:

```
                    Brier (flat → fitted)    minutes miss (flat → fitted)
2022-23             0.1751 → 0.1518          24.6 → 23.9
2023-24             0.1782 → 0.1475          25.2 → 24.1
2024-25             0.1766 → 0.1525          24.6 → 23.9
2026-27 (GW4-11)    0.1636 → 0.1349          22.8 → 21.9
```

The weights that went live are fitted on all three past seasons, which scored almost the same as the left-out fits, so the past-season numbers below are only a little flattered.

### Expected points (`--all-players`)

```
                         top20         captain       slope         MAE
Past, 1 week ahead       5.04 → 5.06   8.16 → 8.45   0.91 → 1.04   1.74 → 1.70
Past, 3 weeks ahead      4.76 → 4.83   6.48 → 7.24   0.87 → 0.95   1.76 → 1.75
2026-27, 1 week ahead    4.93 → 4.75   6.12 → 6.12   0.89 → 1.03   1.80 → 1.75
2026-27, 3 weeks ahead   4.31 → 4.26   4.67 → 4.67   0.81 → 0.86   1.80 → 1.80
```

This season's top20 fell by 0.18 one week ahead. Traced week by week, it comes from one to six borderline swaps a week between players whose xP differed by 0.1 to 0.5 (GW4 lost a 15-point haul to a 6; GW10 gained an 8 and a 10). Every other number this season moved the right way or stayed the same, and the season is only eight weeks of 2,907 player-weeks against 41,305 in the past seasons. Recheck after a few more gameweeks with `--set MINUTES_MODEL=flat`.

`LATER_WEEK_PLAY_FACTOR` 1.0 was tried with the fitted model: same ranking, worse MAE two and three weeks ahead (1.71 to 1.75 and 1.75 to 1.78), so it stays 0.95.

### The five-week plan

`plan_backtest --managers plan,strategy`, real points per half:

```
                    2022-23        2023-24        2024-25        average
                    1st    2nd     1st    2nd     1st    2nd
plan, flat          923   1182     928   1282     936   1052     1050.5
plan, fitted        968   1224     855   1269    1019   1081     1069.3
strategy, flat      940   1240     992   1335     977   1117     1100.2
strategy, fitted   1009   1351     899   1398    1006   1185     1141.3
```

With chips, which is what the site runs, the fitted minutes scored 41.1 points a half more and won 5 of 6 halves. That is above the plan backtest's noise of about 30 points. Without chips it gained 18.8 and won 4 of 6. The one big loss, 2023-24's first half, lost on both. So `MINUTES_MODEL` is "fitted".

## Our own price forecast (5 December 2026)

`python -m squadsense.price_backtest` (from `jobs/`, with the dev requirements) scores `price_forecast.py` against FPL's likelihood bands. Each night is scored with a chance curve fitted only on nights whose outcomes were settled by then, from the eighth night on, so every scored night is held out. FPL's band is turned into a chance from how often that band moved on the same earlier nights. The main number is the Brier score for rises within 2 nights.

No results yet. The forecast needs FPL's progress percent over time, and the sync only started saving it on 5 December 2026 (the price rows before then have prices and transfers only). The first scored night needs about 10 days of rows, and the switch-on rule (`PRICE_FORECAST_LIVE`) needs 21 scored nights, so the earliest verdict is around 5 January 2027. When it runs, it also prints the curve fitted on every night, to type into `price_forecast.CURVE` (the starting guess is slope 2.5, bias 0).

## Season roadmap keep values (5 December 2026)

The strategy's keep values used to value a chip saved for later in the half on today's squad, with no transfers. The season roadmap (`roadmap.py`) values those later weeks on the squad you're likely to have instead: today's squad moving one transfer a week toward a target squad for each five-week window, with a Bench Boost right after a Wildcard valued on the Wildcard's squad. `strategy.ROADMAP_KEEP_VALUES` switches the keep values over. `python -m squadsense.plan_backtest --managers strategy,strategy+roadmap`, on model v4 (before the minutes predictor):

```
                    2022-23        2023-24        2024-25        average
                    1st    2nd     1st    2nd     1st    2nd
strategy            941   1240     992   1347     961   1141     1103.7
strategy+roadmap    909   1279     954   1347     952   1144     1097.5
```

Chip weeks:

```
half              strategy                     strategy+roadmap
2022-23 1st       TC 4, BB 6, WC 8, FH 12      TC 4, BB 5, WC 9, FH 17
2022-23 2nd       BB 20, WC 21, TC 23, FH 25   BB 20, WC 22, TC 23, FH 25
2023-24 1st       BB 4, WC 6, FH 7, TC 9       BB 4, FH 7, WC 8, TC 9
2023-24 2nd       BB 20, WC 22, FH 25, TC 35   WC 22, TC 25, FH 29, BB 34
2024-25 1st       TC 4, BB 5, FH 6, WC 7       TC 4, WC 6, BB 8, FH 11
2024-25 2nd       WC 21, BB 22, TC 24, FH 25   BB 20, TC 25, WC 27, FH 34
```

- The roadmap scored 6.2 points a half less, won 2 halves, lost 3 and tied 1. That is well inside the noise level of about 30 points a half.
- It did what it was built to do in the second halves: a chip moved to GW34 in two of them (Bench Boost in 2023-24, Free Hit in 2024-25), and the second halves scored 14 points more on average. Every first half was worse, by 26 points on average.
- Both managers still play a chip in GW4 or GW5 of every first half. The keep values only ask whether this week beats 90% of a later week, and early weeks often do.
- The solver ran out of time and fell back to the simple estimate in two weeks across the six halves.
- So `ROADMAP_KEEP_VALUES` stays off. The Roadmap page still uses the roadmap, since it is the only view of the second half's chips. Worth rerunning once a few more seasons of data are downloaded, or if the keep-value rule itself changes.

## Unplayed matches and club start totals (6 December 2026)

Two changes to the playing chances, found while checking why the GW15 plan sold Gabriel, Konsa and Van Hecke.

**Unplayed matches.** Once a deadline passes, FPL lists that gameweek's matches in every player's history with 0 minutes, before they kick off. The model read them as missed matches. On 6 December, with Spurs v Arsenal still to play that evening, the minutes predictor gave Gabriel 51% to play 60+ minutes, Konsa 28% and Van Hecke 35%. Without the unplayed row they get 90%, 46% and 68%. The sync re-downloads a team's own players every run and most others only overnight, so a team's own players were the ones hit. `model.played_histories` now leaves out matches that haven't finished (FPL's `finished_provisional`). It's a bug fix, so it wasn't backtested; the downloaded seasons have no unplayed rows.

**Club start totals** (`model.CLUB_START_TOTALS`). The minutes predictor guesses each player on his own, so a club's chances of 60+ minutes don't have to add up to the players it fields. This setting scales them, position by position, to the club's average over its last 6 matches. `python -m squadsense.backtest --all-players --odds --set CLUB_START_TOTALS=True`, next week:

```
                          top20  captain   mae   minutes Brier
past seasons, off          5.07    8.41   1.70    0.1496
past seasons, on           5.01    7.99   1.68    0.1516
past seasons, up only      5.07    8.13   1.71    0.1499
this season, off           4.90    6.25   1.76    0.1349
this season, on            4.73    6.00   1.73    0.1355
this season, up only       4.75    6.25   1.76    0.1344
```

"Up only" scaled a club's chances up when they added up to too few, never down. Two and three weeks ahead gave the same picture. Both versions scored worse on top20 and the captain pick, and the minutes guess didn't improve, so the setting stays off and the five-week plan backtest wasn't run. The likely reason: at a club that rotates, scaling everyone up doesn't say which players will play, and the predictor's own chances were already right on average (bias by position stayed within 0.1 with it off).

## Four settings from an outside review (6 December 2026)

A review of the model by Google Gemini suggested four changes. Each was built behind a setting and scored with the usual backtests.

**Minutes when starting** (`model.MINUTES_SPLIT`). Every starter was given 85 minutes of attacking output, so a winger taken off at 68 minutes was overrated. With the setting on, each player uses his own recency-weighted minutes when he starts and when he comes on (pulled towards 85 and 25 by `USUAL_MINUTES_PRIOR_MATCHES` 3), and his defensive contribution chance uses his starting minutes too. `backtest --odds [--all-players] --set MINUTES_SPLIT=True`:

```
                               top20  captain   mae
past seasons, all players, off  5.07    8.41   1.70
past seasons, all players, on   5.08    8.20   1.70
this season, all players, off   4.90    6.25   1.76
this season, all players, on    4.82    6.12   1.75
past seasons, starters, off     5.14    7.64   2.28
past seasons, starters, on      5.12    7.64   2.28
this season, starters, off      5.12    6.25   2.33
this season, starters, on       5.21    6.25   2.33
```

The captain pick got worse in both all-players runs and nothing else moved beyond noise, so it stays off. A prior of 6 matches scored the same.

**Set-piece takers** (`model.SET_PIECE_ROLES`). FPL's first-choice penalty taker starts from 0.09 more xG per 90, the first corner taker from 0.03 more xA and the first direct free kick taker from 0.02 more xG (`SET_PIECE_BONUSES`). The extra goes into his starting point, so it fades as his own matches pile up. The past seasons don't have the orders, so only this season can be scored, and only with today's orders, which looks a little ahead:

```
                               top20  captain   mae
this season, all players, off   4.90    6.25   1.76
this season, all players, on    4.95    6.12   1.76
this season, starters, off      5.12    6.25   2.33
this season, starters, on       5.27    6.25   2.33
```

Top20 rose and the captain pick fell. It stays off. The sync now saves the orders before each gameweek (raw `set_pieces/{gw}`, from `model.set_piece_record`), so it can be scored with the orders each week really had once a few weeks are saved.

**Chip margin near expiry** (`strategy.CHIP_MARGIN_DECAY_WEEKS`). The Wildcard had to beat saving it by 5 points in every week, so a Wildcard worth 3.5 would expire unused after GW19. Now a chip's margin falls in a straight line over the last 4 weeks before it expires and is 0 in its last week (`strategy.chip_margin`; the solver gets the dropped part back through `margin_refunds`). `plan_backtest` couldn't score it: every simulated half played all four chips by GW12, so the margin never applied. Saving a chip in its last week is worth nothing, so Clement switched it on. `STRATEGY_VERSION` 15.

**Bench cover and saved transfers** (`strategy.AUTOSUB_COVER`, `transfer_solver.END_FREE_TRANSFER_VALUE`). With bench cover, starting a player is worth his chance of not playing times the xP of your squad's best outfield substitute that week (the backup keeper for a keeper). The saved-transfer test raised the value of each transfer banked at the end of the plan from 1.0 to FPL Review's 1.75. `plan_backtest --season <season> --managers strategy,strategy+cover,strategy+ftvalue,strategy+cover+ftvalue`, real points per half after hits, two runs:

```
                    2022-23        2023-24        2024-25        average
                    1st    2nd     1st    2nd     1st    2nd
run 1
strategy            942   1351     881   1288     986   1192     1106.7
strategy+cover      982   1291     901   1376    1050   1159     1126.5
strategy+ftvalue    976   1324     955   1339    1018   1152     1127.3
run 2
strategy            938   1351     881   1288     986   1192     1106.0
strategy+cover      982   1291     901   1404    1050   1190     1136.3
strategy+ftvalue    955   1324     955   1339    1018   1152     1123.8
strategy+cover+ftvalue
                    970   1319     944   1297    1027   1161     1119.7
```

- Bench cover won 4 of 6 halves in both runs, by 25 points a half on average. The saved-transfer value also won 4 of 6, by 19.
- Both together scored less than bench cover alone, and the halves swing by up to 116 points either way, so both gains sit inside the noise. Half-to-half, the standard error of a 6-half average is about 25 points.
- The runs mostly repeat exactly. Where they differ (2022-23, and bench cover in 2023-24's second half), the solver hit its time limit with three seasons running at once.
- Both stay off for now, the same bar the FPL Review settings were held to on 5 December.

## The team's projected range (11 December 2026)

The Dashboard shows a range under the projected points: the 10th to 90th percentile of the plan's eleven for the coming week (`team_range.py`). It plays the week 2,000 times with captaincy.py's match simulation, teammates sharing one scoreline per run, and lays the simulation's spread around the model's own total. `python -m squadsense.team_range_backtest` picks the model's best eleven and captain each past week, from what was known before it, and counts how many real scores fell outside:

```
                                 weeks  below  inside  above
Simulation as it is (1.0)          104  12.5%   70.2%  17.3%
2022-23, width 1.12 (others)        34   8.8%   73.5%  17.6%
2023-24, width 1.14 (others)        35   2.9%   82.9%  14.3%
2024-25, width 1.12 (others)        35   8.6%   80.0%  11.4%
Every season, width 1.12           104   6.7%   80.8%  12.5%
```

- The simulation on its own is too narrow: 30% of weeks landed outside instead of 20%. Widening it by 1.12 (`SPREAD_SCALE`) puts 78.8% inside on average across the seasons left out of each fit, close to the 80% the range claims, so it is on.
- More weeks land above the range than below. That eleven scored 2.3 points a week more than its xP: it is the best eleven in the league with no budget, and its players' hauls run past the model's average. Splitting the width into a low and a high side would need more than 104 weeks to trust.
- Automatic subs are left out on both sides.

## What other managers do, as a nudge on xP (20 December 2026)

Clement asked for the top managers' choices to count for a small share of each decision, so the Planner can be followed without his own judgment. `crowd.py` turns two signals into a multiplier on every player's xP, for every week the model forecasts: 1 + `OWNERSHIP_WEIGHT` x ownership + `TRANSFER_WEIGHT` x transfers. Ownership is 2 x owned / most owned - 1 (the most-owned player is +1, an unowned one -1); live it reads the top 1,000's picks at the last deadline, since their new picks stay hidden until the next one passes. Transfers are this week's net transfers across FPL against the biggest mover's, from -1 to +1.

Past seasons have no top-1,000 picks, and backfilling them from today's top 1,000 would favor managers whose picks happened to work. So both backtests use overall ownership (`selected`) and net transfers (`transfers_balance`) from each week's history rows, which FPL sets at that week's deadline.

All players, past seasons (`--all-players --set OWNERSHIP_WEIGHT=...`), with this season up to GW13 in brackets:

```
                     top20          captain        mae
Live (off)           5.06 (4.75)    8.45 (6.12)    1.70 (1.75)
Ownership 1%         5.08 (4.78)    8.50 (6.12)    1.69 (1.75)
Ownership 2%         5.08 (4.88)    8.45 (6.12)    1.69 (1.74)
Ownership 5%         5.08 (4.86)    8.42 (6.00)    1.67 (1.73)
Ownership 10%        5.07 (4.85)    8.38 (6.00)    1.64 (1.70)
Ownership 20%        5.14 (5.02)    8.38 (6.00)    1.59 (1.66)
Transfers 2%         5.08 (4.75)    8.25 (6.12)    1.70 (1.75)
Transfers 10%        5.09 (4.72)    8.57 (6.25)    1.70 (1.75)
Transfers 20%        5.08 (4.78)    8.65 (6.25)    1.70 (1.75)
Both 2%              5.11 (4.88)    8.68 (6.75)    1.69 (1.74)
Both 5%              5.09 (4.79)    8.60 (6.00)    1.67 (1.73)
Both 10%             5.10 (4.85)    8.57 (6.00)    1.64 (1.70)
```

The five-week plan (`plan_backtest --managers strategy,strategy+own0.02,strategy+crowd0.02,strategy+own0.05,strategy+crowd0.1`), real points per half after hits:

```
half            strategy  own 2%  both 2%  own 5%  both 10%
2022-23 4-19         982     952      916     974      1000
2022-23 20-38       1348    1337     1349    1310      1383
2023-24 4-19         923     873      930     888       897
2023-24 20-38       1381    1314     1307    1360      1307
2024-25 4-19        1008    1028     1001    1054      1019
2024-25 20-38       1084    1162     1164    1140      1156
average           1121.0  1111.0   1111.2  1121.0    1127.0
```

- Ownership lowers the average miss only because most players are owned less than the top player, so their xP falls; that is the optimism question left for later, not a better pick. The top 20 and the captain barely move.
- Transfers on their own change almost nothing: few players move enough to shift a pick.
- The best plan result, both at 10%, is 6 points a half ahead, winning 4 of 6 halves, against a standard error of about 25. Every nudged manager gained 56 to 80 points in 2024-25's second half and lost 21 to 74 in 2023-24's, so the halves decide more than the weight does.
- Both weights stay 0. The top 1,000's ownership may carry more than overall ownership, so `python -m squadsense.crowd_check` scores it at 1% to 10% on every saved week with final points, from GW16 (top_managers/15). Switch it on only if it beats the live model over about eight weeks.
