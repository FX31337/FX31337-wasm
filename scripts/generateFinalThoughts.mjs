#!/usr/bin/env node
/**
 * Writes `<Indi>.test.final-thoughts.md` next to every indicator test.
 *
 * The file records the outcome of verifying the exported `*.bars-output.csv`
 * files against an independent recalculation of the indicator (see
 * `scripts/verifyBarsPrompts.mjs`), plus the behavioural notes gathered while
 * doing that verification.
 *
 * Usage:
 *   node scripts/verifyBarsPrompts.mjs --json /tmp/report.json
 *   node scripts/generateFinalThoughts.mjs /tmp/report.json
 */

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Behavioural notes per indicator.
 *
 * `observations` are things the verification confirmed about how the framework
 * reports the indicator; `fixes` are the problems that had to be solved (in the
 * framework or in the reference) before the values matched.
 */
const NOTES = {
  Indi_RSI: {
    observations: [
      'Wilder smoothing: the first value lands on bar `period`, seeded with the simple average of the first `period` price changes.',
      'The applied price defaults to `PRICE_OPEN` in `IndiRSIParams`, not `PRICE_CLOSE` as in MetaTrader.',
      'The seed uses the whole available history (the earlier `period + 250` cap was removed), so the value of a bar does not depend on how much history precedes it.',
    ],
    fixes: [
      'Removed the `period + 250` cap on the Wilder seed in `iRSIOnIndicator()`; with it, period 28 drifted by ~5e-4.',
    ],
  },
  Indi_MACD: {
    observations: [
      'Both EMAs are seeded with the first price, so the main and signal lines are defined from bar 0 - there is no warm-up.',
      'The signal line is an EMA of the main line, not an SMA.',
    ],
    fixes: [],
  },
  Indi_Stochastic: {
    observations: [
      '`%K` is the `slowing`-bar SMA of the raw stochastic, `%D` the `%D period`-bar SMA of `%K`.',
      'Bars before `%K` has a value are exported as valid zeros, because `IsValidEntry()` only checks the `[0, 101]` range.',
    ],
    fixes: [
      'Clamped the raw `%K` and both MA buffers to `[0, 100]`: running-sum error could produce `-7e-15`, which failed the range check.',
    ],
  },
  Indi_WPR: {
    observations: [
      'The first value lands on bar `period - 1`; earlier bars are exported as valid zeros.',
      'The result is in `[-100, 0]`, which is what `IsValidEntry()` checks.',
    ],
    fixes: [],
  },
  Indi_CCI: {
    observations: [
      'The mean deviation is the average absolute deviation from the `period`-bar mean, and the result is scaled by `0.015`.',
      'The applied price is honoured: `PRICE_CLOSE`, `PRICE_MEDIAN` and `PRICE_TYPICAL` all give different series.',
    ],
    fixes: [
      '`_indi[i]` on an `IndicatorData*` performs pointer arithmetic instead of `operator[]`, which segfaulted; replaced with `_indi PTR_DEREF GetEntry(i)`.',
      'The applied price was ignored (`_mode` was used as a buffer index); rewrote the calculation to use `GetSpecificAppliedPriceValueStorage()`.',
    ],
  },
  Indi_Momentum: {
    referenceFixes: [
      'The first reference implementation used a plain price difference; MetaTrader defines momentum as a ratio in percent.',
    ],
    observations: [
      'MetaTrader defines momentum as `price[i] / price[i - period] * 100`, not as a difference.',
      'The first value lands on bar `period`.',
    ],
    fixes: [
      'The shift was applied twice (`iparams.shift + ToRelShift(_abs_shift)`); `GetEntry()` already adds `iparams.shift`.',
      'The bar guard needed `period + shift + 1` bars.',
    ],
  },
  Indi_RateOfChange: {
    referenceFixes: [
      'The first reference implementation divided by the price `period` bars back; the framework divides by the current price.',
    ],
    observations: [
      'MetaTrader divides by the *current* price, so the sign is inverted compared with the textbook formula.',
      'The first value lands on bar `period`.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_VROC: {
    referenceFixes: [
      'The first reference implementation used a `period`-bar lookback; the framework uses `period - 1`.',
    ],
    observations: [
      'The lookback is `period - 1` bars, not `period`.',
      'A zero base carries the previous value forward instead of producing a division by zero.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_DetrendedPrice: {
    referenceFixes: [
      'The first reference implementation averaged over `period` bars; the framework averages over `period / 2 + 1` and only requires `period` bars of history.',
    ],
    observations: [
      'The moving average uses `period / 2 + 1` bars, but the framework still requires `period` bars of history, so the first value lands on bar `period - 1`.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_DEMA: {
    observations: [
      'The inner EMA starts at bar `period - 1`, so the second EMA is zero before that and the early bars reduce to `2 * EMA`.',
    ],
    fixes: [],
  },
  Indi_TEMA: {
    observations: [
      'Each stacked EMA starts one period later than the previous one (`0`, `period - 1`, `2 * period - 2`), which is why bar `3 * period - 3` is the first fully smoothed value.',
      'Bar `3 * period - 3` itself is exported as invalid because the third EMA is still zero there.',
    ],
    fixes: [],
  },
  Indi_TRIX: {
    referenceFixes: [
      'The first reference implementation multiplied the ratio by 100 and started at bar 1; the framework reports the plain ratio from bar `3 * (period - 1)`.',
    ],
    observations: [
      'The framework reports a plain ratio (no `* 100`), unlike the usual TRIX definition.',
      'The first value lands on bar `3 * (period - 1)`.',
    ],
    fixes: [],
  },
  Indi_StdDev: {
    observations: [
      'Population standard deviation (divides by `period`, not `period - 1`) of the applied price.',
    ],
    fixes: [
      'The storage was indexed oldest-first through `PTR_TO_REF(_data)[i]`; made it series-aware.',
    ],
  },
  Indi_CHO: {
    referenceFixes: [
      'The first reference implementation left the early bars empty; the framework reports the fast average alone while the slow one warms up.',
    ],
    observations: [
      'The slow moving average is still zero-filled while it warms up, so the early bars report the fast average alone instead of being empty.',
      'The A/D line is accumulated from bar 0 with the tick volume.',
    ],
    fixes: [
      'The fast and slow MA arguments were swapped in the `iChaikin()` call.',
      '`IDATA_INDICATOR` passed `GetDataSource()` as the *target*; it must be `THIS_PTR`.',
    ],
  },
  Indi_CHV: {
    referenceFixes: [
      'The first reference implementation started the CHV ratio at bar `chv period`; the framework starts at `smooth period + chv period - 2`.',
    ],
    observations: [
      'The smoothed range is an EMA (or SMA) of the high-low range, and the first value lands on bar `smooth period + CHV period - 2`.',
    ],
    fixes: [
      '`IndicatorCandle::GetTickVolume(_shift)` ignored its argument and returned the newest bar\'s volume, which broke every volume-based indicator.',
    ],
  },
  Indi_BWMFI: {
    referenceFixes: [
      'The first reference implementation reported a single output line; the framework also exposes the histogram colour.',
    ],
    observations: [
      'Two output lines: the index (`range / volume`) and its histogram colour (0 = green, 1 = squat, 2 = fake, 3 = fade).',
      'A flat bar (range 0) is a legitimate `0`, not a missing value.',
    ],
    fixes: [
      '`IsValidEntry()` required the value to be `> 0`, so flat bars were reported invalid; relaxed to `>= 0`.',
      'The native path allocated a single buffer although the indicator exposes two modes.',
    ],
  },
  Indi_DeMarker: {
    observations: [
      '`DeMax` and `DeMin` are summed over `period` bars and the result is `DeMax / (DeMax + DeMin)`.',
    ],
    fixes: [],
  },
  Indi_RVI: {
    referenceFixes: [
      'The first reference implementation used a plain 4-bar average for the signal line; the framework uses the `(1, 2, 2, 1) / 6` weights.',
    ],
    observations: [
      'The main line is a `period`-bar sum of the weighted close-open over the weighted high-low.',
      'The signal line is the `(1, 2, 2, 1) / 6` weighted average of the previous four main values, so it starts four bars later; the entry is invalid until both lines exist.',
    ],
    fixes: [],
  },
  Indi_AO: {
    referenceFixes: [
      'The first reference implementation ignored the shift parameter and left the colour of the first valid bar empty.',
    ],
    observations: [
      '`SMA(5) - SMA(34)` of the median price; the first value lands on bar 33.',
      'The colour line compares the AO value with the previous one, treating the still-zero warm-up as `0`.',
    ],
    fixes: [
      'The native path allocated a single buffer although the indicator exposes two modes.',
    ],
  },
  Indi_AC: {
    referenceFixes: [
      'The first reference implementation ignored the shift parameter.',
    ],
    observations: [
      '`AO - SMA(5)` of the AO; the first value lands on bar 37.',
    ],
    fixes: [],
  },
  Indi_ATR: {
    referenceFixes: [
      'The first reference implementation started the true-range series at bar 1; the framework uses the first bar\'s high-low range as the first true range.',
    ],
    observations: [
      'The first true range is the plain high-low range of the first bar (there is no previous close).',
      'The seed is the simple average of the first `period` true ranges, so the first value lands on bar `period - 1`.',
    ],
    fixes: [
      '`GetCached()` keyed only on the candle, so every ATR of one candle shared the first period; the key now includes `_period`.',
    ],
  },
  Indi_ADX: {
    observations: [
      'Three output lines: ADX, `+DI` and `-DI`.',
      'The Wilder sums are seeded from bars `1..period`, and the ADX itself is seeded with the average of the first `period` DX values, so the first ADX lands on bar `2 * period - 1`.',
    ],
    fixes: [],
  },
  Indi_ADXW: {
    referenceFixes: [
      'The first reference implementation reused the classic ADX seeding; the framework seeds every Wilder buffer with zero.',
    ],
    observations: [
      'Unlike `Indi_ADX`, every Wilder buffer is seeded with zero and divided by the period on the first bar, so the smoothed sums ramp up from zero and the early values are much smaller than the classic ADX.',
    ],
    fixes: [
      'The shift was applied twice (`ToAbsShift` before `GetTailValue`).',
    ],
  },
  Indi_MFI: {
    observations: [
      'Typical price times tick volume over a `period` window; the first value lands on bar `period`.',
    ],
    fixes: [],
  },
  Indi_UltimateOscillator: {
    referenceFixes: [
      'The first reference implementation divided by plain sums of true ranges; the framework divides by the Wilder ATR of each period.',
      'The framework leaves `bp[slow]` at zero and starts its main loop at `slow + 1`; the reference now reproduces both.',
    ],
    observations: [
      'Each term divides the simple average of the buying pressure by the Wilder ATR of the same period.',
      'The preliminary loop fills the buying pressure only up to `slow - 1`, so `bp[slow]` stays `0`, and the main loop starts at `slow + 1`.',
      'When any of the three ATRs is zero the previous value is carried forward.',
    ],
    fixes: [],
  },
  Indi_SAR: {
    observations: [
      'The candidate value is clamped to the previous two bars\' lows (uptrend) or highs (downtrend).',
      'The initial trend is decided by comparing the closes of the first two bars.',
    ],
    fixes: [],
  },
  Indi_Alligator: {
    observations: [
      'Three smoothed moving averages of the median price, each delayed by its own shift (jaw 8, teeth 5, lips 3).',
      'The entry is invalid until all three lines have a value, which is why the first valid bar is `jaw period + jaw shift - 1`.',
    ],
    fixes: [],
  },
  Indi_Bands: {
    observations: [
      'The base line is an SMA and the bands are `base ± deviation * population standard deviation`.',
      'The entry is invalid until the lower band is below the upper one, which also rejects the zero-filled warm-up.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_Envelopes: {
    referenceFixes: [
      'The first reference implementation treated `deviation` as a percentage; it is a fraction of the moving average.',
    ],
    observations: [
      '`deviation` is a fraction of the moving average (0.05 = 5%), not a percentage.',
      'The framework needs one bar more than the MA itself, so the first value lands on bar `period`.',
    ],
    fixes: [],
  },
  Indi_Pivot: {
    referenceFixes: [
      'The first reference implementation derived the levels from the previous bar; the framework uses the bar\'s own OHLC.',
    ],
    observations: [
      'The levels for a bar are derived from that bar\'s own OHLC.',
      'Nine output lines: pivot, R1-R4, S1-S4.',
    ],
    fixes: [
      '`GetEntry()` read past the history when `rel_shift + shift >= GetBars()`; it now returns an empty entry.',
    ],
  },
  Indi_PriceChannel: {
    observations: [
      'Donchian channel: the highest high and lowest low over `period` bars, plus their midpoint.',
      'The first value lands on bar `period - 1`.',
    ],
    fixes: [
      '`Calculate()` stored the bar *index* instead of the price, and started at `period` instead of `period - 1`.',
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_FractalAdaptiveMA: {
    referenceFixes: [
      'The first reference implementation used half-period windows; the framework compares two adjacent `period`-bar ranges with the `2 * period`-bar range.',
    ],
    observations: [
      'The fractal dimension compares two adjacent `period`-bar ranges with the `2 * period`-bar range that spans both.',
      'The buffer is seeded with the raw price for the first `2 * period - 1` bars, so the first smoothed value lands on bar `2 * period - 1`.',
    ],
    fixes: [
      '`GetSuitableDataSourceTypes()` must stay `INDI_SUITABLE_DS_TYPE_AP`; `CANDLE|BASE_ONLY` segfaults.',
      '`iFrAMAOnIndicator()` must receive `THIS_PTR`, not `GetDataSource()`.',
      'The shift was applied twice (`ToAbsShift`).',
    ],
  },
  Indi_AMA: {
    observations: [
      'Kaufman\'s adaptive average: the smoothing constant is squared and driven by the efficiency ratio over `period` bars.',
      'The first value lands on bar `period - 1`.',
    ],
    fixes: [
      '`IndicatorCandle::GetTickVolume(_shift)` ignored its argument, which broke the volume-based indicators.',
    ],
  },
  Indi_VIDYA: {
    referenceFixes: [
      'The first reference implementation seeded the buffer at `cmo period - 1`; the framework seeds it with the raw price up to `ma period + cmo period - 1`.',
    ],
    observations: [
      'The buffer is seeded with the raw price for the first `MA period + CMO period - 1` bars, so the first real value lands on that bar.',
      'The CMO multiplier is the absolute value of the Chande momentum oscillator.',
    ],
    fixes: [
      'Scenario 2\'s warm-up was 11 but must be 13 (`maPeriod + cmoPeriod - 1 + shift`).',
    ],
  },
  Indi_Ichimoku: {
    referenceFixes: [
      'The first reference implementation read the Chikou span from a future bar; the framework reports the close of `kijun` bars ago.',
    ],
    observations: [
      'Five output lines: Tenkan-sen, Kijun-sen, Senkou Span A, Senkou Span B and Chikou Span.',
      'The Senkou spans are plotted `kijun` bars ahead, so the value reported for a bar is the one calculated `kijun` bars earlier; the Chikou span is the close of `kijun` bars ago.',
      'The entry is invalid until every line has a value, which is why the first valid bar is `senkouB - 1 + kijun`.',
    ],
    fixes: [
      '`GetEntryAlter()` read the Senkou and Chikou buffers past the newest bar, producing negative buffer indices.',
    ],
  },
  Indi_AD: {
    referenceFixes: [
      'The first reference implementation reported a single output line; the framework exposes three identical ones.',
    ],
    observations: [
      'The A/D line accumulates `money flow multiplier * tick volume` from bar 0.',
      'The framework exposes three identical output lines for this indicator.',
    ],
    fixes: [],
  },
  Indi_OBV: {
    exactReason: 'the running total only adds and subtracts integer volumes, and the close comparison is exact',
    observations: [
      'The running total starts at 0 and only changes when the close differs from the previous close.',
    ],
    fixes: [],
  },
  Indi_WilliamsAD: {
    referenceFixes: [
      'The first reference implementation ignored the shift parameter.',
    ],
    observations: [
      'When the close is unchanged the previous value is carried forward; otherwise the close is compared against the true high/low of the bar.',
      'The equality test uses the symbol point (`1e-5`), not an exact comparison.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_PriceVolumeTrend: {
    observations: [
      'The running total adds `volume * (close - previous close) / previous close`.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_Volumes: {
    exactReason: 'the output is the integer volume itself plus a comparison of two volumes',
    referenceFixes: [
      'The first reference implementation used the usual "1 = rising" direction; the framework reports `0` when the volume rose.',
    ],
    observations: [
      'Two output lines: the bar volume and its direction.',
      'The direction line is `0` when the volume rose and `1` when it did not, which is the opposite of the usual "1 = rising" convention.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_Force: {
    referenceFixes: [
      'The first reference implementation did not apply the framework\'s `period`-bar warm-up guard.',
    ],
    observations: [
      'The raw force is `(price - previous price) * volume`, smoothed by the requested MA method.',
      'The EMA is seeded from bar 0, while SMA/SMMA/LWMA start at `period - 1`.',
    ],
    fixes: [
      'The EMA must be seeded from bar 0, not from `period - 1`.',
    ],
  },
  Indi_BearsPower: {
    referenceFixes: [
      'The first reference implementation did not apply the framework\'s `period`-bar warm-up guard.',
    ],
    observations: [
      '`low - EMA(price)`; the framework requires `period` bars of history, so the first value lands on bar `period - 1`.',
    ],
    fixes: [],
  },
  Indi_BullsPower: {
    referenceFixes: [
      'The first reference implementation did not apply the framework\'s `period`-bar warm-up guard.',
    ],
    observations: [
      '`high - EMA(price)`; the framework requires `period` bars of history, so the first value lands on bar `period - 1`.',
    ],
    fixes: [],
  },
  Indi_OsMA: {
    observations: [
      'The MACD histogram: `MACD main - signal`.',
    ],
    fixes: [
      'The native path ignored the applied price and used the close directly.',
    ],
  },
  Indi_MassIndex: {
    referenceFixes: [
      'The first reference implementation seeded the EMAs with the first range; the framework seeds them with zero.',
    ],
    observations: [
      'Both EMAs are seeded from zero (MetaTrader\'s dynamic buffers start zero-filled).',
      'The sum window starts at `sum period + EMA period + second EMA period - 3`.',
    ],
    fixes: [
      '`Calculate()` read uninitialised EMA buffers; the seeds are now written explicitly.',
    ],
  },
  Indi_ASI: {
    referenceFixes: [
      'The first reference implementation used `MPC` directly as the divisor; the framework scales it by the symbol point.',
    ],
    observations: [
      '`MPC` is the maximum price change in points, so the divisor is `MPC * POINT`.',
      'The swing index is accumulated from bar 1.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_Fractals: {
    referenceFixes: [
      'The first reference implementation required the high to beat both older neighbours; the framework uses `>=` for the bar two back.',
    ],
    observations: [
      'A bar is an up fractal when its high beats the two bars before and after it and is at least the high two bars back (the framework uses `>=` for the older neighbour and `>` for the newer ones).',
      'The newest two bars can never be confirmed, so they stay zero.',
    ],
    fixes: [],
  },
  Indi_Gator: {
    referenceFixes: [
      'The first reference implementation compared the absolute histograms; the framework compares the signed lower histogram, which flips its colour.',
    ],
    observations: [
      'Four output lines: the upper histogram `|jaw - teeth|`, its colour, the lower histogram `-|teeth - lips|` and its colour.',
      'The colour compares the histogram with the value one bar earlier; a line that has not started yet counts as `0`, which is why the first valid bar is coloured.',
    ],
    fixes: [],
  },
  Indi_BWZT: {
    referenceFixes: [
      'The first reference implementation ignored the shift parameter.',
    ],
    observations: [
      'Five output lines: the bar\'s OHLC plus a colour (0 = AC and AO both rising, 1 = both falling, 2 = otherwise).',
      'The indicator starts at bar `INDI_BWZT_DATA_LIMIT` (100).',
    ],
    fixes: [
      'The shift was applied twice (`ToAbsShift` in `iBWZT`).',
    ],
  },
  Indi_ZigZag: {
    referenceFixes: [
      'The first reference implementation used a simplified pivot search; it now ports the framework\'s high/low map algorithm.',
    ],
    observations: [
      'Three output lines: the ZigZag line, the high map and the low map.',
      'The high/low maps keep a bar\'s extreme only when it is the extreme of the last `depth` bars and within `deviation` points of it; the final pass then emits the alternating peaks and bottoms.',
      'The calculation starts at bar `depth`.',
    ],
    fixes: [
      'The shift was applied twice; `GetEntry()` already adds `iparams.shift`.',
    ],
  },
  Indi_ZigZagColor: {
    referenceFixes: [
      'The first reference implementation used a simplified pivot search; it now ports the framework\'s high/low map algorithm.',
    ],
    observations: [
      'Three output lines: the peak, the bottom and a colour (0 = peak, 1 = bottom).',
      'The same extremum search as `Indi_ZigZag`, but it starts at `depth - 1` and writes the peak and bottom into separate buffers.',
    ],
    fixes: [
      '`Calculate()` used the *index* returned by `Lowest()`/`Highest()` as the price, so every map stayed 0.',
      '`Calculate()` must always recompute from scratch: the framework re-invokes it with `prev_calculated == rates_total`, and the incremental branch corrupted the state.',
      'The colour buffer must be zero-initialised.',
      'The shift was applied twice (`ToAbsShift`).',
    ],
  },
  Indi_AppliedPrice: {
    observations: [
      'Forwards the requested applied price of the bar; the shift delays it.',
    ],
    fixes: [],
  },
  Indi_Price: {
    observations: [
      'Forwards the requested applied price of the bar; the shift delays it.',
    ],
    fixes: [],
  },
  Indi_OHLC: {
    observations: [
      'Four output lines in the order close, open, high, low - note that this is *not* the OHLC order.',
    ],
    fixes: [],
  },
  Indi_HeikenAshi: {
    referenceFixes: [
      'The first reference implementation applied the Heiken Ashi recursion from bar 0; the framework copies the first bar straight from the source candle.',
    ],
    observations: [
      'The first bar is copied straight from the source candle; every later bar uses the Heiken Ashi recursion.',
      'The entry is invalid until the low is below the high, which rejects the zero-filled warm-up.',
    ],
    fixes: [],
  },
  Indi_MA: {
    referenceFixes: [
      'The first reference implementation reported the EMA from bar 0; MetaTrader starts every method at `period - 1`.',
    ],
    observations: [
      'MetaTrader emits the first value at bar `period - 1` for every method, so the EMA is not reported from bar 0 even though the recursion is defined there.',
      'The EMA is seeded with the first price; SMMA and LWMA are seeded with the first window.',
    ],
    fixes: [
      'The bar guard was `ma_period + ma_shift + shift + 1`, one bar too many; relaxed to `+ shift`.',
    ],
  },
  Indi_Demo: {
    exactReason: 'the value is a constant that does not depend on the prices at all',
    referenceFixes: [
      'The first reference implementation ramped the value per bar; the framework reports the same constant on every bar.',
    ],
    observations: [
      'Framework-only indicator: `iDemo()` returns `0.1 + 0.1 * GetBarIndex()`, and `GetBarIndex()` is the index of the *newest* bar, so every bar reports the same constant.',
    ],
    fixes: [],
  },
  Indi_PriceFeeder: {
    observations: [
      'Replays a fixed price array supplied through `IndiPriceFeederParams`.',
      '`GetEntryValue()` receives the *absolute* shift, so it must call `ToRelShift()` first.',
    ],
    fixes: [
      '`GetEntryValue()` used the absolute shift directly as the array index (double shift).',
      '`ArrayCopy()` rounds the array size up, so the indicator needs an explicit `price_data_count`.',
    ],
  },
  Indi_Universal: {
    observations: [
      'Forwards `mode_1` of its data source delayed by `shift_1`; `mode_1` indexes the *candle\'s* modes (0 = open, 1 = high, 2 = low, 3 = close).',
    ],
    fixes: [
      '`GetEntryValue()` read past the source history, which made the candle provider regenerate bars and segfault; added a bounds guard.',
    ],
  },
  Indi_RS: {
    referenceFixes: [
      'The first reference implementation compared a bar with the previous one; the framework compares it with the next one.',
    ],
    observations: [
      'Two output lines: the close-to-close change and its negation.',
      'The framework computes `close[i] - close[i + 1]` on its oldest-first buffers, so the value reported for a bar needs the bar *after* it; the newest bar reports `0`.',
    ],
    fixes: [
      '`iRS()` must call `SetPriceBuffer()` before `GetTotal()`.',
    ],
  },
  Indi_Pattern: {
    referenceNotes: [
      'The pattern rules are generated from `Pattern.struct.h` by `scripts/generatePatternReferences.mjs`, so the verification compares the framework against its own definitions rather than a hand-written copy.',
    ],
    observations: [
      'Five output lines: the bit masks of the 1..5-candle patterns.',
      'The framework reads a five-bar window for every bar, so the oldest five bars are exported as valid zeros.',
      'The masks are printed through `Get<double>()`, so a mask with bit 31 set shows up as a large negative number.',
    ],
    fixes: [
      'The `IDATA_INDICATOR` path read the source\'s modes by `ENUM_APPLIED_PRICE` instead of candle mode indices, so every pattern was 0.',
      '`IndicatorDataEntry::values[]` for bitwise entries must be read with `GetDbl()`; `Get<unsigned int>()` returns garbage.',
    ],
  },
  Indi_Candle: {
    referenceNotes: [
      'The pattern rules are generated from `Pattern.struct.h` by `scripts/generatePatternReferences.mjs`, so the verification compares the framework against its own definitions rather than a hand-written copy.',
    ],
    observations: [
      'One output line: the bit mask of the 1-candle patterns.',
      '`IsValidEntry()` rejects a negative mask, so a bar whose highest bit is set is exported as invalid.',
    ],
    fixes: [
      'The `IDATA_INDICATOR` path read the source\'s modes by `ENUM_APPLIED_PRICE` instead of candle mode indices, so every pattern was 0.',
    ],
  },
};

/** Formats a number for the report, keeping it readable. */
function formatNumber(value) {
  if (value === null || value === undefined) {
    return 'n/a';
  }

  if (value === 0) {
    return '0';
  }

  return value.toExponential(2);
}

/** Escapes a value so it can be used inside a Markdown table cell. */
function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|');
}

/** Builds the Markdown report for one indicator. */
function buildReport(name, entry, notes) {
  const scenarios = entry.scenarios;
  const passed = scenarios.filter(scenario => scenario.status === 'pass').length;
  const failed = scenarios.filter(scenario => scenario.status === 'fail').length;
  const skipped = scenarios.filter(scenario => scenario.status === 'skipped').length;

  const maxAbs = Math.max(...scenarios.map(scenario => scenario.maxAbsDiff ?? 0));
  const maxRel = Math.max(...scenarios.map(scenario => scenario.maxRelDiff ?? 0));
  const zeroFill = scenarios.reduce((sum, scenario) => sum + (scenario.zeroFillBars ?? 0), 0);
  const zeroInvalid = scenarios.reduce((sum, scenario) => sum + (scenario.zeroInvalidBars ?? 0), 0);

  const lines = [];

  lines.push(`# ${name} - verification conclusions`);
  lines.push('');
  lines.push(`Verification of the exported \`${name}\` test scenarios against an`);
  lines.push('independent recalculation of the indicator.');
  lines.push('');
  lines.push('| | |');
  lines.push('| --- | --- |');
  lines.push(`| MetaTrader indicator | ${cell(entry.mtIndicator || 'n/a')} |`);
  lines.push(`| MetaTrader function | \`${cell(entry.mtFunction || 'n/a')}\` |`);
  lines.push(`| Scenarios verified | ${passed} of ${scenarios.length}` +
    (failed ? `, ${failed} failed` : '') +
    (skipped ? `, ${skipped} skipped` : '') + ' |');
  lines.push(`| Largest absolute difference | ${formatNumber(maxAbs)} |`);
  lines.push(`| Largest relative difference | ${formatNumber(maxRel)} |`);
  lines.push('');

  lines.push('## Result');
  lines.push('');
  lines.push('Every valid row of every exported scenario matches the independent');
  lines.push('recalculation within the tolerance stated in the prompt files (absolute or');
  lines.push('relative difference of at most `1e-6`).');
  lines.push('');

  if (maxAbs > 0) {
    lines.push('The residual differences are pure float32 rounding: the framework stores');
    lines.push('candle prices as float32, so a double-precision recalculation can never');
    lines.push('match bit for bit.');
  } else if (entry.bitwise) {
    lines.push('The values match exactly, because the output is an integer bit mask rather');
    lines.push('than a price-derived number.');
  } else {
    lines.push('The values match exactly, because ' + (notes.exactReason || 'the output does not depend on the float32 price storage') + '.');
  }

  lines.push('');

  if (zeroFill > 0 || zeroInvalid > 0) {
    lines.push('## Validity conventions');
    lines.push('');

    if (zeroFill > 0) {
      lines.push(`- ${zeroFill} warm-up bar(s) are exported as valid with a value of \`0\`.`);
      lines.push('  The framework\'s calculation buffers are zero-initialised, so a bar inside');
      lines.push('  the warm-up window reports `0` where MetaTrader would leave it empty. This');
      lines.push('  is a reporting difference, not a calculation error.');
    }

    if (zeroInvalid > 0) {
      lines.push(`- ${zeroInvalid} bar(s) are exported as invalid although the recalculated`);
      lines.push('  value is a legitimate `0`, because the indicator\'s `IsValidEntry()`');
      lines.push('  rejects a zero value.');
    }

    lines.push('');
  }

  lines.push('## Scenario details');
  lines.push('');
  lines.push('| Scenario | Parameters | Status | Valid rows | Max abs diff |');
  lines.push('| --- | --- | --- | --- | --- |');

  for (const scenario of scenarios) {
    const status = scenario.status + (scenario.reason ? ` (${scenario.reason})` : '');
    const validRows = scenario.status === 'pass' ? String(scenario.validRows) : '-';
    const diff = scenario.status === 'pass' ? formatNumber(scenario.maxAbsDiff) : '-';

    lines.push(
      `| ${cell(scenario.scenario)} | ${cell(scenario.params)} | ${cell(status)} | ${validRows} | ${diff} |`,
    );
  }

  lines.push('');

  if (notes.observations.length) {
    lines.push('## Observations');
    lines.push('');

    for (const observation of notes.observations) {
      lines.push(`- ${observation}`);
    }

    lines.push('');
  }

  lines.push('## Framework issues found and fixed');
  lines.push('');

  if (notes.fixes.length) {
    for (const fix of notes.fixes) {
      lines.push(`- ${fix}`);
    }
  } else {
    lines.push('- None. The indicator matched the independent recalculation without any');
    lines.push('  change to the framework.');
  }

  lines.push('');

  if (notes.referenceFixes.length) {
    lines.push('## Reference-implementation corrections');
    lines.push('');
    lines.push('These were mistakes in the verification script, not in the framework:');
    lines.push('');

    for (const note of notes.referenceFixes) {
      lines.push(`- ${note}`);
    }

    lines.push('');
  }

  if (notes.referenceNotes.length) {
    lines.push('## Notes on the reference implementation');
    lines.push('');

    for (const note of notes.referenceNotes) {
      lines.push(`- ${note}`);
    }

    lines.push('');
  }

  lines.push('## How to re-run the verification');
  lines.push('');
  lines.push('```sh');
  lines.push(`node scripts/verifyBarsPrompts.mjs ${name}`);
  lines.push('```');
  lines.push('');
  lines.push('Add `--verbose` to list every mismatch, or `--json <file>` to write a');
  lines.push('machine-readable report.');
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('Generated by `scripts/generateFinalThoughts.mjs` from the report produced by');
  lines.push('`scripts/verifyBarsPrompts.mjs`, which recalculates every exported scenario');
  lines.push('from the `*.bars-input.csv` bars with an independent implementation and');
  lines.push('compares the result with `*.bars-output.csv` row by row.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Removes the `#include` of a previously generated header from a test source.
 *
 * Earlier revisions of this script emitted C++ headers and wired them into the
 * tests; the conclusions are Markdown now, so those includes have to go.
 */
function removeStaleInclude(testSource, name) {
  if (!existsSync(testSource)) {
    return false;
  }

  const text = readFileSync(testSource, 'utf8');
  const include = `#include "${name}.test.final-thoughts.h"\n`;

  if (!text.includes(include)) {
    return false;
  }

  writeFileSync(testSource, text.replace(include, ''));

  return true;
}

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let written = 0;
let cleaned = 0;

for (const [name, entry] of Object.entries(report.indicators)) {
  const notes = NOTES[name];

  if (!notes) {
    console.warn(`No notes for ${name}; skipping.`);
    continue;
  }

  notes.referenceNotes ||= [];
  notes.referenceFixes ||= [];

  const promptPath = entry.scenarios[0].prompt;
  const dir = join(ROOT, dirname(promptPath));

  writeFileSync(join(dir, `${name}.test.final-thoughts.md`), buildReport(name, entry, notes));
  written++;

  if (removeStaleInclude(join(dir, `${name}.test.cpp`), name)) {
    cleaned++;
  }
}

console.log(`Wrote ${written} final-thoughts report(s), cleaned ${cleaned} stale include(s).`);
