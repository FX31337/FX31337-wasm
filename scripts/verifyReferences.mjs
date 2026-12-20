import { PATTERNS_1, PATTERNS_2, PATTERNS_3, PATTERNS_4, PATTERNS_5 } from './verifyPatterns.generated.mjs';

/**
 * Independent reference implementations used by `verifyBarsPrompts.mjs`.
 *
 * Every function here is written from the MetaTrader algorithm definition for
 * the matching indicator, *not* from `scripts/indicatorReferences.mjs`. That
 * file generated the expected headers in the first place, so reusing it would
 * make the verification circular.
 *
 * A reference receives the bars read from `*.bars-input.csv` (prices already
 * rounded to float32, which is how the framework stores them) and the parsed
 * `Parameters used in this test:` line, and returns an array indexed by bar
 * (oldest first). Each item is either `null` (the indicator has no value for
 * that bar yet) or an array with one entry per output line.
 */

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Applied price of a bar, as MetaTrader defines it. */
const APPLIED_PRICE = {
  PRICE_CLOSE: bar => bar.close,
  PRICE_OPEN: bar => bar.open,
  PRICE_HIGH: bar => bar.high,
  PRICE_LOW: bar => bar.low,
  PRICE_MEDIAN: bar => (bar.high + bar.low) / 2,
  PRICE_TYPICAL: bar => (bar.high + bar.low + bar.close) / 3,
  PRICE_WEIGHTED: bar => (bar.high + bar.low + bar.close + bar.close) / 4,
};

/** Series of the applied price of every bar. */
function priceSeries(bars, appliedPrice) {
  const pick = APPLIED_PRICE[appliedPrice];

  if (!pick) {
    throw new Error(`unknown applied price ${appliedPrice}`);
  }

  return bars.map(pick);
}

/** Volume series for `VOLUME_TICK` / `VOLUME_REAL`. */
function volumeSeries(bars, appliedVolume) {
  return bars.map(bar => (appliedVolume === 'VOLUME_REAL' ? bar.volume : bar.tickVolume));
}

/**
 * Delays a series by `shift` bars.
 *
 * This is what the indicator's `shift` parameter does: the value reported for
 * bar `i` is the value calculated for bar `i - shift`, so the newest `shift`
 * bars have no value.
 */
function shiftSeries(series, shift) {
  if (!shift) {
    return series;
  }

  return series.map((_, i) => (i - shift >= 0 ? series[i - shift] : null));
}

/** Simple moving average; `null` while the window is incomplete. */
function smaSeries(values, period) {
  const out = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    let ok = true;

    for (let j = 0; j < period; j++) {
      const value = values[i - j];

      if (value === null || value === undefined) {
        ok = false;
        break;
      }

      sum += value;
    }

    out[i] = ok ? sum / period : null;
  }

  return out;
}

/**
 * Exponential moving average seeded with the very first value.
 *
 * This is how MetaTrader seeds its EMA-based indicators: the first bar's EMA is
 * the price itself, and every later bar applies the smoothing factor.
 */
function emaSeries(values, period) {
  const out = new Array(values.length).fill(null);
  const smooth = 2 / (period + 1);

  if (values.length === 0) {
    return out;
  }

  out[0] = values[0];

  for (let i = 1; i < values.length; i++) {
    out[i] = values[i] * smooth + out[i - 1] * (1 - smooth);
  }

  return out;
}

/**
 * Exponential moving average with a `begin` offset, mirroring MetaTrader's
 * `ExponentialMAOnBuffer()`.
 *
 * The buffer is zero before `begin`, seeded with `values[begin]` at `begin`, and
 * smoothed from there on. Indicators that stack EMAs (DEMA, TEMA, TRIX) pass a
 * growing `begin`, which is why their early bars are dominated by the zero
 * prefix of the inner buffers.
 */
function emaFrom(values, period, begin) {
  const out = new Array(values.length).fill(0);
  const smooth = 2 / (period + 1);

  if (begin >= values.length) {
    return out;
  }

  out[begin] = values[begin];

  for (let i = begin + 1; i < values.length; i++) {
    out[i] = values[i] * smooth + out[i - 1] * (1 - smooth);
  }

  return out;
}

/**
 * Exponential moving average seeded with zero.
 *
 * MetaTrader's dynamic buffers start zero-filled, so an indicator that feeds the
 * previous buffer value into `ExponentialMA()` starts from `0` rather than from
 * the first price. Mass Index does exactly that.
 */
function emaFromZero(values, period) {
  const out = new Array(values.length).fill(0);
  const smooth = 2 / (period + 1);

  for (let i = 1; i < values.length; i++) {
    out[i] = values[i] * smooth + out[i - 1] * (1 - smooth);
  }

  return out;
}

/** Smoothed moving average seeded with the SMA of the first window. */
function smmaSeries(values, period) {
  const out = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    if (i === period - 1) {
      let sum = 0;

      for (let j = 0; j < period; j++) {
        sum += values[i - j];
      }

      out[i] = sum / period;
    } else {
      out[i] = (out[i - 1] * (period - 1) + values[i]) / period;
    }
  }

  return out;
}

/** Linearly weighted moving average. */
function lwmaSeries(values, period) {
  const out = new Array(values.length).fill(null);
  const weightSum = (period * (period + 1)) / 2;

  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += (period - j) * values[i - j];
    }

    out[i] = sum / weightSum;
  }

  return out;
}

/** Moving average of the requested method. */
function maSeries(values, period, method) {
  switch (method) {
    case 'MODE_EMA':
      return emaSeries(values, period);
    case 'MODE_SMMA':
      return smmaSeries(values, period);
    case 'MODE_LWMA':
      return lwmaSeries(values, period);
    case 'MODE_SMA':
    default:
      return smaSeries(values, period);
  }
}

/** Highest value of `values` over the `period` bars ending at `index`. */
function highest(values, period, index) {
  let best = -Infinity;

  for (let j = 0; j < period; j++) {
    const value = values[index - j];

    if (value === null || value === undefined) {
      return null;
    }

    if (value > best) {
      best = value;
    }
  }

  return best;
}

/** Lowest value of `values` over the `period` bars ending at `index`. */
function lowest(values, period, index) {
  let best = Infinity;

  for (let j = 0; j < period; j++) {
    const value = values[index - j];

    if (value === null || value === undefined) {
      return null;
    }

    if (value < best) {
      best = value;
    }
  }

  return best;
}

/** Wraps a single-mode series into the per-bar array shape. */
function single(series) {
  return series.map(value => (value === null || value === undefined ? null : [value]));
}

/** Population standard deviation of the `period` values ending at `index`. */
function stdDevAt(values, period, index) {
  let sum = 0;

  for (let j = 0; j < period; j++) {
    const value = values[index - j];

    if (value === null || value === undefined) {
      return null;
    }

    sum += value;
  }

  const mean = sum / period;
  let variance = 0;

  for (let j = 0; j < period; j++) {
    const diff = values[index - j] - mean;
    variance += diff * diff;
  }

  return Math.sqrt(variance / period);
}

/* ------------------------------------------------------------------ */
/* Oscillators                                                         */
/* ------------------------------------------------------------------ */

/** Relative Strength Index (Wilder smoothing). */
function rsi(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(bars.length).fill(null);

  if (prices.length <= period) {
    return single(out);
  }

  let gain = 0;
  let loss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = prices[i] - prices[i - 1];

    if (diff > 0) {
      gain += diff;
    } else {
      loss -= diff;
    }
  }

  let avgGain = gain / period;
  let avgLoss = loss / period;

  const value = () => (avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));

  out[period] = value();

  for (let i = period + 1; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
    out[i] = value();
  }

  return single(shiftSeries(out, params.shift));
}

/** Moving Average Convergence/Divergence. */
function macd(bars, params) {
  const prices = priceSeries(bars, params['applied price']);
  const fast = emaSeries(prices, params['fast EMA']);
  const slow = emaSeries(prices, params['slow EMA']);
  const main = prices.map((_, i) => fast[i] - slow[i]);
  const signal = emaSeries(main, params.signal);

  return shiftSeries(
    main.map((value, i) => [value, signal[i]]),
    params.shift,
  );
}

/** Stochastic oscillator (%K and %D). */
function stochastic(bars, params) {
  const kPeriod = params['%K period'];
  const dPeriod = params['%D period'];
  const slowing = params.slowing;
  const closeClose = params['price field'] === 'STO_CLOSECLOSE';
  const raw = new Array(bars.length).fill(null);

  for (let i = kPeriod - 1; i < bars.length; i++) {
    let high = -Infinity;
    let low = Infinity;

    for (let j = 0; j < kPeriod; j++) {
      const bar = bars[i - j];
      const h = closeClose ? bar.close : bar.high;
      const l = closeClose ? bar.close : bar.low;

      if (h > high) {
        high = h;
      }

      if (l < low) {
        low = l;
      }
    }

    raw[i] = high === low ? 0 : ((bars[i].close - low) / (high - low)) * 100;
  }

  const k = smaSeries(raw, slowing);
  const d = smaSeries(k, dPeriod);

  return shiftSeries(
    k.map((value, i) => [value, d[i]]),
    params.shift,
  );
}

/** Larry Williams' Percent Range. */
function wpr(bars, params) {
  const period = params.period;
  const out = new Array(bars.length).fill(null);

  for (let i = period - 1; i < bars.length; i++) {
    let high = -Infinity;
    let low = Infinity;

    for (let j = 0; j < period; j++) {
      const bar = bars[i - j];

      if (bar.high > high) {
        high = bar.high;
      }

      if (bar.low < low) {
        low = bar.low;
      }
    }

    out[i] = high === low ? 0 : ((high - bars[i].close) / (high - low)) * -100;
  }

  return single(shiftSeries(out, params.shift));
}

/** Commodity Channel Index. */
function cci(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(bars.length).fill(null);

  for (let i = period - 1; i < prices.length; i++) {
    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += prices[i - j];
    }

    const mean = sum / period;
    let deviation = 0;

    for (let j = 0; j < period; j++) {
      deviation += Math.abs(prices[i - j] - mean);
    }

    deviation /= period;

    out[i] = deviation === 0 ? 0 : (prices[i] - mean) / (0.015 * deviation);
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Momentum: the ratio of the current price to the price `period` bars ago, in
 * percent (MetaTrader's definition - not a plain difference).
 */
function momentum(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(prices.length).fill(null);

  for (let i = period; i < prices.length; i++) {
    const base = prices[i - period];

    out[i] = base === 0 ? 0 : (prices[i] / base) * 100;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Rate of Change, in percent.
 *
 * MetaTrader divides by the *current* price, not by the price `period` bars
 * back, which is why the sign is inverted compared with the textbook formula.
 */
function rateOfChange(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(prices.length).fill(null);

  for (let i = period; i < prices.length; i++) {
    out[i] = prices[i] === 0 ? 0 : ((prices[i] - prices[i - period]) / prices[i]) * 100;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Volume Rate of Change, in percent.
 *
 * The lookback is `period - 1` bars (MetaTrader's `ExtPeriodVROC - 1`), and a
 * zero base carries the previous value forward.
 */
function vroc(bars, params) {
  const period = params.period;
  const volumes = volumeSeries(bars, params['applied volume']);
  const out = new Array(volumes.length).fill(0);

  for (let i = period - 1; i < volumes.length; i++) {
    const base = volumes[i - (period - 1)];

    out[i] = base === 0 ? out[i - 1] : (100 * (volumes[i] - base)) / base;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Detrended Price Oscillator.
 *
 * The moving average uses `period / 2 + 1` bars, but the framework still
 * requires `period` bars of history before it reports anything.
 */
function detrendedPrice(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const maPeriod = Math.floor(period / 2) + 1;
  const average = smaSeries(prices, maPeriod);
  const out = prices.map((value, i) => (average[i] === null ? null : value - average[i]));

  for (let i = 0; i < Math.min(period - 1, out.length); i++) {
    out[i] = null;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Double Exponential Moving Average.
 *
 * The inner EMA starts at bar `period - 1`, so the second EMA is zero before
 * that and the early bars reduce to `2 * EMA`.
 */
function dema(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const first = emaFrom(prices, period, 0);
  const second = emaFrom(first, period, period - 1);
  const out = prices.map((_, i) => 2 * first[i] - second[i]);

  return single(shiftSeries(out, params.shift));
}

/**
 * Triple Exponential Moving Average.
 *
 * Each stacked EMA starts one period later than the previous one, exactly like
 * MetaTrader's `iTEMA`.
 */
function tema(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const first = emaFrom(prices, period, 0);
  const second = emaFrom(first, period, period - 1);
  const third = emaFrom(second, period, 2 * period - 2);
  const out = prices.map((_, i) => 3 * first[i] - 3 * second[i] + third[i]);

  return single(shiftSeries(out, params.shift));
}

/**
 * TRIX: rate of change of a triple-smoothed EMA.
 *
 * The framework reports a plain ratio (no ×100) and starts at
 * `3 * (period - 1)`, where the third EMA first has a value.
 */
function trix(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const first = emaFrom(prices, period, 0);
  const second = emaFrom(first, period, period - 1);
  const third = emaFrom(second, period, 2 * period - 2);
  const out = new Array(prices.length).fill(null);
  const firstIndex = 3 * (period - 1);

  for (let i = firstIndex; i < prices.length; i++) {
    out[i] = third[i - 1] === 0 ? 0 : (third[i] - third[i - 1]) / third[i - 1];
  }

  return single(shiftSeries(out, params.shift));
}

/** Standard deviation of the applied price. */
function stdDev(bars, params) {
  const period = params['MA period'];
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(prices.length).fill(null);

  for (let i = period - 1; i < prices.length; i++) {
    out[i] = stdDevAt(prices, period, i);
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Chaikin Oscillator.
 *
 * The framework writes the oscillator for every bar, but the slow moving average
 * is still zero-filled while it warms up, so the early bars report the fast
 * average alone instead of being empty.
 */
function cho(bars, params) {
  const ad = adSeries(bars);
  const fast = maSeries(ad, params['fast MA'], params.method);
  const slow = maSeries(ad, params['slow MA'], params.method);
  const out = ad.map((_, i) => (fast[i] === null ? null : fast[i] - (slow[i] === null ? 0 : slow[i])));

  return single(shiftSeries(out, params.shift));
}

/**
 * Chaikin Volatility.
 *
 * The smoothed range is an EMA (or SMA) of the high-low range, and the first
 * value lands on bar `smooth period + CHV period - 2`.
 */
function chv(bars, params) {
  const smoothPeriod = params['smooth period'];
  const chvPeriod = params['CHV period'];
  const method = params['smooth method'] === 'CHV_SMOOTH_METHOD_SMA' ? 'MODE_SMA' : 'MODE_EMA';
  const range = bars.map(bar => bar.high - bar.low);
  const smoothed = maSeries(range, smoothPeriod, method);
  const out = new Array(bars.length).fill(null);
  const firstIndex = smoothPeriod + chvPeriod - 2;

  for (let i = firstIndex; i < bars.length; i++) {
    const base = smoothed[i - chvPeriod];

    out[i] = base === null || base === 0 ? 0 : (100 * (smoothed[i] - base)) / base;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Market Facilitation Index (Bill Williams).
 *
 * Two output lines: the index itself and its histogram colour
 * (0 = green, 1 = squat, 2 = fake, 3 = fade).
 */
function bwMFI(bars, params) {
  const volumes = volumeSeries(bars, params['applied volume']);
  const index = bars.map((bar, i) => {
    const range = bar.high - bar.low;

    return volumes[i] === 0 ? 0 : range / volumes[i];
  });
  const colour = index.map((value, i) => {
    if (i === 0) {
      return 0;
    }

    const mfiUp = value > index[i - 1];
    const volumeUp = volumes[i] > volumes[i - 1];

    return mfiUp ? (volumeUp ? 0 : 2) : volumeUp ? 3 : 1;
  });

  return shiftSeries(
    index.map((value, i) => [value, colour[i]]),
    params.shift,
  );
}

/** DeMarker. */
function deMarker(bars, params) {
  const period = params.period;
  const out = new Array(bars.length).fill(null);

  for (let i = period; i < bars.length; i++) {
    let deMax = 0;
    let deMin = 0;

    for (let j = 0; j < period; j++) {
      const current = bars[i - j];
      const previous = bars[i - j - 1];

      deMax += Math.max(current.high - previous.high, 0);
      deMin += Math.max(previous.low - current.low, 0);
    }

    const total = deMax + deMin;

    out[i] = total === 0 ? 0 : deMax / total;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Relative Vigor Index.
 *
 * The main line is a `period`-bar sum of the weighted close-open over the
 * weighted high-low; the signal line is the `(1, 2, 2, 1) / 6` weighted average
 * of the previous four main values, so it starts four bars later.
 */
function rvi(bars, params) {
  const period = params.period;
  const n = bars.length;
  const main = new Array(n).fill(null);
  const signal = new Array(n).fill(null);

  for (let i = period + 2; i < n; i++) {
    let numerator = 0;
    let denominator = 0;

    for (let j = 0; j < period; j++) {
      const k = i - j;

      numerator +=
        bars[k].close - bars[k].open +
        2 * (bars[k - 1].close - bars[k - 1].open) +
        2 * (bars[k - 2].close - bars[k - 2].open) +
        (bars[k - 3].close - bars[k - 3].open);
      denominator +=
        bars[k].high - bars[k].low +
        2 * (bars[k - 1].high - bars[k - 1].low) +
        2 * (bars[k - 2].high - bars[k - 2].low) +
        (bars[k - 3].high - bars[k - 3].low);
    }

    main[i] = denominator === 0 ? 0 : numerator / denominator;

    if (i >= period + 6) {
      signal[i] = (main[i - 1] + 2 * main[i - 2] + 2 * main[i - 3] + main[i - 4]) / 6;
    }
  }

  return shiftSeries(
    main.map((value, i) => (value === null ? null : [value, signal[i]])),
    params.shift,
  );
}

/**
 * Awesome Oscillator.
 *
 * SMA(5) - SMA(34) of the median price; the first value lands on bar 33.
 */
function ao(bars, params) {
  const median = bars.map(bar => (bar.high + bar.low) / 2);
  const fast = smaSeries(median, 5);
  const slow = smaSeries(median, 34);
  const line = median.map((_, i) => (fast[i] === null || slow[i] === null ? null : fast[i] - slow[i]));
  const colour = new Array(bars.length).fill(null);

  for (let i = 1; i < bars.length; i++) {
    if (line[i] === null) {
      continue;
    }

    // The previous AO value is zero while the buffer is still warming up, so
    // the first real value already has a colour.
    const previous = line[i - 1] === null ? 0 : line[i - 1];

    colour[i] = line[i] > previous ? 0 : 1;
  }

  return shiftSeries(
    line.map((value, i) => (value === null ? null : [value, colour[i]])),
    params.shift,
  );
}

/**
 * Accelerator Oscillator.
 *
 * AO minus its SMA(5); the first value lands on bar 37.
 */
function ac(bars, params) {
  const median = bars.map(bar => (bar.high + bar.low) / 2);
  const fast = smaSeries(median, 5);
  const slow = smaSeries(median, 34);
  const aoLine = median.map((_, i) => (fast[i] === null || slow[i] === null ? null : fast[i] - slow[i]));
  const aoSma = smaSeries(aoLine, 5);
  const out = aoLine.map((value, i) => (value === null || aoSma[i] === null ? null : value - aoSma[i]));

  return single(shiftSeries(out, params.shift));
}

/**
 * Average True Range (Wilder smoothing).
 *
 * The first true range is the plain high-low range of the first bar (there is
 * no previous close), and the seed is the simple average of the first `period`
 * true ranges, so the first value lands on bar `period - 1`.
 */
function atr(bars, params) {
  const period = params.period;
  const out = new Array(bars.length).fill(null);
  const trueRange = new Array(bars.length).fill(null);

  if (bars.length === 0) {
    return single(out);
  }

  trueRange[0] = bars[0].high - bars[0].low;

  for (let i = 1; i < bars.length; i++) {
    const previousClose = bars[i - 1].close;

    trueRange[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - previousClose),
      Math.abs(bars[i].low - previousClose),
    );
  }

  if (bars.length < period) {
    return single(shiftSeries(out, params.shift));
  }

  let sum = 0;

  for (let i = 0; i < period; i++) {
    sum += trueRange[i];
  }

  let value = sum / period;
  out[period - 1] = value;

  for (let i = period; i < bars.length; i++) {
    value = (value * (period - 1) + trueRange[i]) / period;
    out[i] = value;
  }

  return single(shiftSeries(out, params.shift));
}

/** Directional movement shared by ADX and ADXW. */
function directionalMovement(bars, period) {
  const n = bars.length;
  const plusDm = new Array(n).fill(0);
  const minusDm = new Array(n).fill(0);
  const trueRange = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;

    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    trueRange[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close),
    );
  }

  const plusDi = new Array(n).fill(null);
  const minusDi = new Array(n).fill(null);
  const dx = new Array(n).fill(null);

  if (n <= period) {
    return { plusDi, minusDi, dx };
  }

  let plusSum = 0;
  let minusSum = 0;
  let rangeSum = 0;

  for (let i = 1; i <= period; i++) {
    plusSum += plusDm[i];
    minusSum += minusDm[i];
    rangeSum += trueRange[i];
  }

  const record = index => {
    const plus = rangeSum === 0 ? 0 : (plusSum / rangeSum) * 100;
    const minus = rangeSum === 0 ? 0 : (minusSum / rangeSum) * 100;

    plusDi[index] = plus;
    minusDi[index] = minus;

    const total = plus + minus;

    dx[index] = total === 0 ? 0 : (Math.abs(plus - minus) / total) * 100;
  };

  record(period);

  for (let i = period + 1; i < n; i++) {
    plusSum = plusSum - plusSum / period + plusDm[i];
    minusSum = minusSum - minusSum / period + minusDm[i];
    rangeSum = rangeSum - rangeSum / period + trueRange[i];
    record(i);
  }

  return { plusDi, minusDi, dx };
}

/** Average Directional Movement Index. */
function adx(bars, params) {
  const period = params.period;
  const { plusDi, minusDi, dx } = directionalMovement(bars, period);
  const out = new Array(bars.length).fill(null);
  const firstDx = period;

  if (bars.length <= firstDx + period) {
    return shiftSeries(
      plusDi.map((value, i) => [null, value, minusDi[i]]),
      params.shift,
    );
  }

  let sum = 0;

  for (let i = firstDx; i < firstDx + period; i++) {
    sum += dx[i];
  }

  let value = sum / period;
  out[firstDx + period - 1] = value;

  for (let i = firstDx + period; i < bars.length; i++) {
    value = (value * (period - 1) + dx[i]) / period;
    out[i] = value;
  }

  return shiftSeries(
    out.map((value, i) => [value, plusDi[i], minusDi[i]]),
    params.shift,
  );
}

/**
 * Wilder's ADX (the ADXW variant).
 *
 * Unlike `Indi_ADX`, this implementation seeds every Wilder buffer with zero and
 * divides by the period on the first bar, so the smoothed sums ramp up from zero
 * instead of starting from a simple average. That is why the first values are
 * much smaller than the classic ADX.
 */
function adxw(bars, params) {
  const period = params.period;
  const n = bars.length;
  const out = new Array(n).fill(null);

  if (n < period) {
    return single(out);
  }

  const plusDm = new Array(n).fill(0);
  const minusDm = new Array(n).fill(0);
  const trueRange = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    let up = bars[i].high - bars[i - 1].high;
    let down = bars[i - 1].low - bars[i].low;

    if (up < 0) {
      up = 0;
    }

    if (down < 0) {
      down = 0;
    }

    if (up === down) {
      up = 0;
      down = 0;
    } else if (up < down) {
      up = 0;
    } else {
      down = 0;
    }

    plusDm[i] = up;
    minusDm[i] = down;
    trueRange[i] = Math.max(
      Math.abs(bars[i].high - bars[i].low),
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close),
    );
  }

  const atr = new Array(n).fill(0);
  const plusSum = new Array(n).fill(0);
  const minusSum = new Array(n).fill(0);
  const plusDi = new Array(n).fill(0);
  const minusDi = new Array(n).fill(0);
  const dx = new Array(n).fill(0);
  const adxLine = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    if (i >= period) {
      atr[i] = (atr[i - 1] * (period - 1) + trueRange[i]) / period;
      plusSum[i] = (plusSum[i - 1] * (period - 1) + plusDm[i]) / period;
      minusSum[i] = (minusSum[i - 1] * (period - 1) + minusDm[i]) / period;
    }

    if (atr[i] !== 0) {
      plusDi[i] = (100 * plusSum[i]) / atr[i];
      minusDi[i] = (100 * minusSum[i]) / atr[i];
    }

    const total = plusDi[i] + minusDi[i];

    dx[i] = total === 0 ? 0 : 100 * Math.abs((plusDi[i] - minusDi[i]) / total);

    if (i >= period - 1) {
      adxLine[i] = (adxLine[i - 1] * (period - 1) + dx[i]) / period;
    }
  }

  for (let i = 0; i < n; i++) {
    out[i] = [adxLine[i], plusDi[i], minusDi[i]];
  }

  return shiftSeries(out, params.shift);
}

/** Money Flow Index. */
function mfi(bars, params) {
  const period = params.period;
  const volumes = volumeSeries(bars, params['applied volume']);
  const typical = bars.map(bar => (bar.high + bar.low + bar.close) / 3);
  const out = new Array(bars.length).fill(null);

  for (let i = period; i < bars.length; i++) {
    let positive = 0;
    let negative = 0;

    for (let j = 0; j < period; j++) {
      const index = i - j;
      const flow = typical[index] * volumes[index];

      if (typical[index] > typical[index - 1]) {
        positive += flow;
      } else if (typical[index] < typical[index - 1]) {
        negative += flow;
      }
    }

    out[i] = negative === 0 ? 100 : 100 - 100 / (1 + positive / negative);
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Ultimate Oscillator.
 *
 * Each term divides the simple average of the buying pressure by the Wilder ATR
 * of the same period (not by a plain sum of true ranges).
 *
 * Two framework quirks are reproduced here because they change the values:
 * the preliminary loop fills the buying pressure only up to `slow - 1`, so
 * `bp[slow]` stays `0`, and the main loop starts at `slow + 1`.
 */
function ultimateOscillator(bars, params) {
  const fast = params.fast;
  const middle = params.middle;
  const slow = params.slow;
  const buyingPressure = new Array(bars.length).fill(0);

  for (let i = 1; i < Math.min(slow, bars.length); i++) {
    buyingPressure[i] = bars[i].close - Math.min(bars[i].low, bars[i - 1].close);
  }

  const atrOf = period => atr(bars, { period, shift: 0 }).map(entry => (entry === null ? null : entry[0]));

  const fastAtr = atrOf(fast);
  const middleAtr = atrOf(middle);
  const slowAtr = atrOf(slow);
  const divider = params['fast k'] + params['middle k'] + params['slow k'];
  const out = new Array(bars.length).fill(null);

  for (let i = 0; i < Math.min(slow + 1, bars.length); i++) {
    out[i] = 0;
  }

  for (let i = slow + 1; i < bars.length; i++) {
    buyingPressure[i] = bars[i].close - Math.min(bars[i].low, bars[i - 1].close);

    if (fastAtr[i] && middleAtr[i] && slowAtr[i]) {
      const raw =
        (params['fast k'] * smaSeries(buyingPressure, fast)[i]) / fastAtr[i] +
        (params['middle k'] * smaSeries(buyingPressure, middle)[i]) / middleAtr[i] +
        (params['slow k'] * smaSeries(buyingPressure, slow)[i]) / slowAtr[i];

      out[i] = (raw / divider) * 100;
    } else {
      out[i] = out[i - 1];
    }
  }

  return single(shiftSeries(out, params.shift));
}

/* ------------------------------------------------------------------ */
/* Trend                                                               */
/* ------------------------------------------------------------------ */

/**
 * Parabolic SAR.
 *
 * The candidate value is clamped to the previous two bars' lows (in an uptrend)
 * or highs (in a downtrend), which is what keeps the stop below/above the price
 * action.
 */
function sar(bars, params) {
  const step = params.step;
  const maximum = params.maximum;
  const out = new Array(bars.length).fill(null);

  if (bars.length < 2) {
    return single(out);
  }

  let rising = bars[1].close >= bars[0].close;
  let extreme = rising ? bars[0].high : bars[0].low;
  let value = rising ? bars[0].low : bars[0].high;
  let acceleration = step;

  out[0] = value;

  for (let i = 1; i < bars.length; i++) {
    let candidate = value + acceleration * (extreme - value);

    if (rising) {
      candidate = Math.min(candidate, bars[i - 1].low);

      if (i > 1) {
        candidate = Math.min(candidate, bars[i - 2].low);
      }

      if (bars[i].low < candidate) {
        rising = false;
        candidate = extreme;
        extreme = bars[i].low;
        acceleration = step;
      } else if (bars[i].high > extreme) {
        extreme = bars[i].high;
        acceleration = Math.min(acceleration + step, maximum);
      }
    } else {
      candidate = Math.max(candidate, bars[i - 1].high);

      if (i > 1) {
        candidate = Math.max(candidate, bars[i - 2].high);
      }

      if (bars[i].high > candidate) {
        rising = true;
        candidate = extreme;
        extreme = bars[i].high;
        acceleration = step;
      } else if (bars[i].low < extreme) {
        extreme = bars[i].low;
        acceleration = Math.min(acceleration + step, maximum);
      }
    }

    value = candidate;
    out[i] = value;
  }

  return single(shiftSeries(out, params.shift));
}

/** Alligator (three shifted smoothed moving averages). */
function alligator(bars, params) {
  const prices = priceSeries(bars, params['applied price']);
  const method = params.method;
  const parse = text => {
    const [period, shift] = String(text).split('/').map(Number);

    return { period, shift };
  };

  const jaw = parse(params.jaw);
  const teeth = parse(params.teeth);
  const lips = parse(params.lips);

  const line = spec => shiftSeries(maSeries(prices, spec.period, method), spec.shift);

  const jawLine = line(jaw);
  const teethLine = line(teeth);
  const lipsLine = line(lips);

  return shiftSeries(
    prices.map((_, i) => [jawLine[i], teethLine[i], lipsLine[i]]),
    params.shift,
  );
}

/** Bollinger Bands. */
function bands(bars, params) {
  const period = params.period;
  const deviation = params.deviation;
  const prices = priceSeries(bars, params['applied price']);
  const base = smaSeries(prices, period);
  const out = prices.map((_, i) => {
    if (base[i] === null) {
      return null;
    }

    const sd = stdDevAt(prices, period, i);

    return [base[i], base[i] + deviation * sd, base[i] - deviation * sd];
  });

  return shiftSeries(out, params.shift);
}

/**
 * Envelopes.
 *
 * `deviation` is a fraction of the moving average (0.05 = 5%), not a
 * percentage. The framework needs one bar more than the MA itself, so the first
 * value lands on bar `period`.
 */
function envelopes(bars, params) {
  const period = params['MA period'];
  const deviation = params.deviation;
  const prices = priceSeries(bars, params['applied price']);
  const base = maSeries(prices, period, params.method);
  const out = prices.map((_, i) =>
    base[i] === null ? null : [base[i] * (1 + deviation), base[i] * (1 - deviation)],
  );

  for (let i = 0; i < Math.min(period, out.length); i++) {
    out[i] = null;
  }

  return shiftSeries(out, params.shift);
}

/** Price Channel (Donchian). */
function priceChannel(bars, params) {
  const period = params.period;
  const highs = bars.map(bar => bar.high);
  const lows = bars.map(bar => bar.low);
  const out = new Array(bars.length).fill(null);

  for (let i = period - 1; i < bars.length; i++) {
    const upper = highest(highs, period, i);
    const lower = lowest(lows, period, i);

    out[i] = [upper, lower, (upper + lower) / 2];
  }

  return shiftSeries(out, params.shift);
}

/**
 * Fractal Adaptive Moving Average.
 *
 * The fractal dimension compares two adjacent `period`-bar ranges with the
 * `2 * period`-bar range that spans both. The buffer is seeded with the raw
 * price for the first `2 * period - 1` bars, so the first smoothed value lands
 * on bar `2 * period - 1`.
 */
function frAMA(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const n = prices.length;
  const out = new Array(n).fill(null);
  const firstIndex = 2 * period - 1;

  if (n <= firstIndex) {
    return single(shiftSeries(out, params.shift));
  }

  for (let i = 0; i <= firstIndex; i++) {
    out[i] = prices[i];
  }

  const highs = bars.map(bar => bar.high);
  const lows = bars.map(bar => bar.low);
  const log2 = Math.log(2);

  for (let i = firstIndex; i < n; i++) {
    const hi1 = highest(highs, period, i);
    const lo1 = lowest(lows, period, i);
    const hi2 = highest(highs, period, i - period);
    const lo2 = lowest(lows, period, i - period);
    const hi3 = highest(highs, 2 * period, i);
    const lo3 = lowest(lows, 2 * period, i);

    const n1 = (hi1 - lo1) / period;
    const n2 = (hi2 - lo2) / period;
    const n3 = (hi3 - lo3) / (2 * period);
    const dimension = n1 > 0 && n2 > 0 && n3 > 0 ? (Math.log(n1 + n2) - Math.log(n3)) / log2 : 0;
    const alpha = Math.exp(-4.6 * (dimension - 1));

    out[i] = alpha * prices[i] + (1 - alpha) * out[i - 1];
  }

  return single(shiftSeries(out, params.shift));
}

/** Kaufman's Adaptive Moving Average. */
function ama(bars, params) {
  const period = params.period;
  const fast = params['fast period'];
  const slow = params['slow period'];
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(prices.length).fill(null);
  const fastSmooth = 2 / (fast + 1);
  const slowSmooth = 2 / (slow + 1);

  if (prices.length <= period) {
    return single(shiftSeries(out, params.shift));
  }

  let previous = prices[period - 1];
  out[period - 1] = previous;

  for (let i = period; i < prices.length; i++) {
    let noise = 0;

    for (let j = 0; j < period; j++) {
      noise += Math.abs(prices[i - j] - prices[i - j - 1]);
    }

    const change = Math.abs(prices[i] - prices[i - period]);
    const efficiency = noise === 0 ? 0 : change / noise;
    const smooth = Math.pow(efficiency * (fastSmooth - slowSmooth) + slowSmooth, 2);

    previous = previous + smooth * (prices[i] - previous);
    out[i] = previous;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Variable Index Dynamic Average.
 *
 * The buffer is seeded with the raw price for the first
 * `MA period + CMO period - 1` bars, so the first real value lands on that bar.
 */
function vidya(bars, params) {
  const cmoPeriod = params['CMO period'];
  const maPeriod = params['MA period'];
  const prices = priceSeries(bars, params['applied price']);
  const out = new Array(prices.length).fill(null);
  const smooth = 2 / (maPeriod + 1);
  const firstIndex = maPeriod + cmoPeriod - 1;

  if (prices.length <= firstIndex) {
    return single(shiftSeries(out, params.shift));
  }

  for (let i = 0; i < firstIndex; i++) {
    out[i] = prices[i];
  }

  for (let i = firstIndex; i < prices.length; i++) {
    let gains = 0;
    let losses = 0;

    for (let j = 0; j < cmoPeriod; j++) {
      const diff = prices[i - j] - prices[i - j - 1];

      if (diff > 0) {
        gains += diff;
      } else {
        losses -= diff;
      }
    }

    const total = gains + losses;
    const cmo = total === 0 ? 0 : Math.abs((gains - losses) / total);

    out[i] = prices[i] * smooth * cmo + out[i - 1] * (1 - smooth * cmo);
  }

  return single(shiftSeries(out, params.shift));
}

/** Ichimoku Kinko Hyo. */
function ichimoku(bars, params) {
  const tenkan = params['Tenkan-sen'];
  const kijun = params['Kijun-sen'];
  const senkouB = params['Senkou Span B'];
  const highs = bars.map(bar => bar.high);
  const lows = bars.map(bar => bar.low);
  const n = bars.length;

  const midpoint = (period, index) => {
    if (index - period + 1 < 0) {
      return null;
    }

    const high = highest(highs, period, index);
    const low = lowest(lows, period, index);

    return high === null || low === null ? null : (high + low) / 2;
  };

  const tenkanLine = new Array(n).fill(null);
  const kijunLine = new Array(n).fill(null);
  const senkouA = new Array(n).fill(null);
  const senkouBLine = new Array(n).fill(null);
  const chikou = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    tenkanLine[i] = midpoint(tenkan, i);
    kijunLine[i] = midpoint(kijun, i);
    senkouBLine[i] = midpoint(senkouB, i);

    if (tenkanLine[i] !== null && kijunLine[i] !== null) {
      senkouA[i] = (tenkanLine[i] + kijunLine[i]) / 2;
    }

    // The Chikou span is the close plotted `kijun` bars back, so the value
    // reported for bar `i` is the close of bar `i - kijun`.
    if (i - kijun >= 0) {
      chikou[i] = bars[i - kijun].close;
    }
  }

  // Senkou spans are plotted `kijun` bars ahead, so the value reported for bar
  // `i` is the one calculated `kijun` bars earlier.
  const senkouAShifted = shiftSeries(senkouA, kijun);
  const senkouBShifted = shiftSeries(senkouBLine, kijun);

  return shiftSeries(
    bars.map((_, i) => [tenkanLine[i], kijunLine[i], senkouAShifted[i], senkouBShifted[i], chikou[i]]),
    params.shift,
  );
}

/* ------------------------------------------------------------------ */
/* Volumes                                                             */
/* ------------------------------------------------------------------ */

/** Accumulation/Distribution. */
function adSeries(bars) {
  const out = new Array(bars.length).fill(0);
  let running = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const range = bar.high - bar.low;
    const multiplier = range === 0 ? 0 : ((bar.close - bar.low) - (bar.high - bar.close)) / range;

    running += multiplier * bar.tickVolume;
    out[i] = running;
  }

  return out;
}

/**
 * Accumulation/Distribution line.
 *
 * The framework exposes three identical output lines for this indicator, so all
 * three carry the same value.
 */
function ad(bars, params) {
  const series = adSeries(bars);

  return shiftSeries(
    series.map(value => [value, value, value]),
    params.shift,
  );
}

/** On Balance Volume. */
function obv(bars, params) {
  const volumes = volumeSeries(bars, params['applied volume']);
  const out = new Array(bars.length).fill(0);
  let running = 0;

  for (let i = 1; i < bars.length; i++) {
    if (bars[i].close > bars[i - 1].close) {
      running += volumes[i];
    } else if (bars[i].close < bars[i - 1].close) {
      running -= volumes[i];
    }

    out[i] = running;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Williams' Accumulation/Distribution.
 *
 * When the close is unchanged the previous value is carried forward; otherwise
 * the close is compared against the true high/low of the bar.
 */
function williamsAD(bars, params) {
  const out = new Array(bars.length).fill(0);
  let running = 0;

  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i];
    const previousClose = bars[i - 1].close;
    const trueHigh = Math.max(bar.high, previousClose);
    const trueLow = Math.min(bar.low, previousClose);

    if (Math.abs(bar.close - previousClose) > 1e-5) {
      running += bar.close > previousClose ? bar.close - trueLow : bar.close - trueHigh;
    }
    out[i] = running;
  }

  return single(shiftSeries(out, params.shift));
}

/** Price Volume Trend. */
function priceVolumeTrend(bars, params) {
  const volumes = volumeSeries(bars, params['applied volume']);
  const out = new Array(bars.length).fill(0);
  let running = 0;

  for (let i = 1; i < bars.length; i++) {
    const previousClose = bars[i - 1].close;

    if (previousClose !== 0) {
      running += volumes[i] * ((bars[i].close - previousClose) / previousClose);
    }

    out[i] = running;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Volumes: the bar volume plus its direction.
 *
 * The framework's colour line is `0` when the volume rose and `1` when it did
 * not (MetaTrader's `ExtColorsBuffer`), which is the opposite of the usual
 * "1 = rising" convention.
 */
function volumes(bars, params) {
  const values = volumeSeries(bars, params['applied volume']);
  const out = values.map((value, i) => {
    if (i === 0) {
      return [value, 0];
    }

    return [value, values[i] > values[i - 1] ? 0 : 1];
  });

  return shiftSeries(out, params.shift);
}

/**
 * Force Index.
 *
 * The framework requires `period` bars before it reports anything, so the first
 * value lands on bar `period - 1`.
 */
function force(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const volumes = volumeSeries(bars, params['applied volume']);
  const raw = prices.map((value, i) => (i === 0 ? 0 : (value - prices[i - 1]) * volumes[i]));
  const smoothed = maSeries(raw, period, params.method);

  for (let i = 0; i < Math.min(period - 1, smoothed.length); i++) {
    smoothed[i] = null;
  }

  return single(shiftSeries(smoothed, params.shift));
}

/**
 * Bears Power.
 *
 * `low - EMA(price)`; the framework requires `period` bars of history, so the
 * first value lands on bar `period - 1`.
 */
function bearsPower(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const average = emaSeries(prices, period);
  const out = bars.map((bar, i) => bar.low - average[i]);

  for (let i = 0; i < Math.min(period - 1, out.length); i++) {
    out[i] = null;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Bulls Power.
 *
 * `high - EMA(price)`; the framework requires `period` bars of history, so the
 * first value lands on bar `period - 1`.
 */
function bullsPower(bars, params) {
  const period = params.period;
  const prices = priceSeries(bars, params['applied price']);
  const average = emaSeries(prices, period);
  const out = bars.map((bar, i) => bar.high - average[i]);

  for (let i = 0; i < Math.min(period - 1, out.length); i++) {
    out[i] = null;
  }

  return single(shiftSeries(out, params.shift));
}

/** OsMA: the MACD histogram. */
function osMA(bars, params) {
  const prices = priceSeries(bars, params['applied price']);
  const fast = emaSeries(prices, params['fast EMA']);
  const slow = emaSeries(prices, params['slow EMA']);
  const main = prices.map((_, i) => fast[i] - slow[i]);
  const signal = emaSeries(main, params.signal);
  const out = main.map((value, i) => value - signal[i]);

  return single(shiftSeries(out, params.shift));
}

/**
 * Mass Index.
 *
 * Both EMAs are seeded from zero (MetaTrader's dynamic buffers start
 * zero-filled), and the sum window starts at
 * `sum period + EMA period + second EMA period - 3`.
 */
function massIndex(bars, params) {
  const emaPeriod = params['EMA period'];
  const secondPeriod = params['second EMA period'];
  const sumPeriod = params['sum period'];
  const range = bars.map(bar => bar.high - bar.low);
  const first = emaFromZero(range, emaPeriod);
  const second = emaFromZero(first, secondPeriod);
  const ratio = first.map((value, i) => (second[i] === 0 ? 0 : value / second[i]));
  const out = new Array(bars.length).fill(null);
  const firstIndex = sumPeriod + emaPeriod + secondPeriod - 3;

  for (let i = firstIndex; i < bars.length; i++) {
    let sum = 0;

    for (let j = 0; j < sumPeriod; j++) {
      sum += ratio[i - j];
    }

    out[i] = sum;
  }

  return single(shiftSeries(out, params.shift));
}

/**
 * Accumulative Swing Index.
 *
 * `MPC` is the maximum price change in points; the framework scales it by the
 * symbol's point size, so the divisor is `MPC * POINT`.
 */
function asi(bars, params) {
  const mpc = params.MPC;
  const point = 1e-5;
  const tpoints = mpc * point;
  const out = new Array(bars.length).fill(0);
  let running = 0;

  for (let i = 1; i < bars.length; i++) {
    const current = bars[i];
    const previous = bars[i - 1];
    const previousClose = previous.close;
    const previousOpen = previous.open;
    const trueRange = Math.max(current.high, previousClose) - Math.min(current.low, previousClose);

    let er = 0;

    if (!(previousClose >= current.low && previousClose <= current.high)) {
      if (previousClose > current.high) {
        er = Math.abs(current.high - previousClose);
      }

      if (previousClose < current.low) {
        er = Math.abs(current.low - previousClose);
      }
    }

    const k = Math.max(Math.abs(current.high - previousClose), Math.abs(current.low - previousClose));
    const sh = Math.abs(previousClose - previousOpen);
    const r = trueRange - 0.5 * er + 0.25 * sh;

    if (r !== 0 && tpoints !== 0) {
      running +=
        (50 *
          (current.close - previousClose + 0.5 * (current.close - current.open) + 0.25 * (previousClose - previousOpen)) *
          (k / tpoints)) /
        r;
    }

    out[i] = running;
  }

  return single(shiftSeries(out, params.shift));
}

/* ------------------------------------------------------------------ */
/* Bill Williams                                                       */
/* ------------------------------------------------------------------ */

/**
 * Fractals.
 *
 * A bar is an up fractal when its high beats the two bars before and after it
 * and is at least the high two bars back (the framework uses `>=` for the older
 * neighbour and `>` for the newer ones). The newest two bars can never be
 * confirmed, so they stay zero.
 */
function fractals(bars, params) {
  const n = bars.length;
  const upper = new Array(n).fill(0);
  const lower = new Array(n).fill(0);

  for (let i = 2; i < n - 2; i++) {
    const bar = bars[i];

    if (
      bar.high > bars[i - 1].high &&
      bar.high > bars[i + 1].high &&
      bar.high > bars[i + 2].high &&
      bar.high >= bars[i - 2].high
    ) {
      upper[i] = bar.high;
    }

    if (
      bar.low < bars[i - 1].low &&
      bar.low < bars[i + 1].low &&
      bar.low < bars[i + 2].low &&
      bar.low <= bars[i - 2].low
    ) {
      lower[i] = bar.low;
    }
  }

  return shiftSeries(
    upper.map((value, i) => [value, lower[i]]),
    params.shift,
  );
}

/**
 * Gator Oscillator.
 *
 * Four output lines: the upper histogram `|jaw - teeth|`, its colour, the lower
 * histogram `-|teeth - lips|` and its colour. The colour compares the histogram
 * with the value one bar earlier; a line that has not started yet counts as `0`,
 * which is why the first valid bar is coloured.
 */
function gator(bars, params) {
  const prices = priceSeries(bars, params['applied price']);
  const method = params.method;
  const parse = text => {
    const [period, shift] = String(text).split('/').map(Number);

    return { period, shift };
  };

  const jaw = parse(params.jaw);
  const teeth = parse(params.teeth);
  const lips = parse(params.lips);

  const line = spec => shiftSeries(maSeries(prices, spec.period, method), spec.shift);

  const jawLine = line(jaw);
  const teethLine = line(teeth);
  const lipsLine = line(lips);

  const at = (series, i) => (series[i] === null || series[i] === undefined ? 0 : series[i]);

  const upper = prices.map((_, i) => Math.abs(at(jawLine, i) - at(teethLine, i)));
  const lower = prices.map((_, i) => -Math.abs(at(teethLine, i) - at(lipsLine, i)));

  // The upper colour compares the positive histogram with the previous one; the
  // lower colour compares the negative histogram with the previous one, so the
  // comparison is done on the signed values.
  const upperColour = i => {
    const previous = Math.abs(at(jawLine, i - 1) - at(teethLine, i - 1));

    return upper[i] > previous ? 0 : 1;
  };

  const lowerColour = i => {
    const previous = -Math.abs(at(teethLine, i - 1) - at(lipsLine, i - 1));

    return lower[i] > previous ? 0 : 1;
  };

  const out = prices.map((_, i) => {
    const started = jawLine[i] !== null && teethLine[i] !== null && lipsLine[i] !== null;

    if (!started) {
      return null;
    }

    return [upper[i], upperColour(i), lower[i], lowerColour(i)];
  });

  return shiftSeries(out, params.shift);
}

/** Market Facilitation Index colour (BWZT). */
function bwzt(bars, params) {
  const n = bars.length;
  const limit = 100;
  const median = bars.map(bar => (bar.high + bar.low) / 2);
  const aoFast = smaSeries(median, 5);
  const aoSlow = smaSeries(median, 34);
  const aoLine = median.map((_, i) => (aoFast[i] === null || aoSlow[i] === null ? null : aoFast[i] - aoSlow[i]));
  const aoSma = smaSeries(aoLine, 5);
  const acLine = aoLine.map((value, i) => (value === null || aoSma[i] === null ? null : value - aoSma[i]));
  const out = new Array(n).fill(null);

  for (let i = limit; i < n; i++) {
    const aoRising = aoLine[i] !== null && aoLine[i - 1] !== null && aoLine[i] > aoLine[i - 1];
    const aoFalling = aoLine[i] !== null && aoLine[i - 1] !== null && aoLine[i] < aoLine[i - 1];
    const acRising = acLine[i] !== null && acLine[i - 1] !== null && acLine[i] > acLine[i - 1];
    const acFalling = acLine[i] !== null && acLine[i - 1] !== null && acLine[i] < acLine[i - 1];

    let colour = 2;

    if (aoRising && acRising) {
      colour = 0;
    } else if (aoFalling && acFalling) {
      colour = 1;
    }

    out[i] = [bars[i].open, bars[i].high, bars[i].low, bars[i].close, colour];
  }

  return shiftSeries(out, params.shift);
}

/**
 * ZigZag.
 *
 * A faithful port of the framework's `Indi_ZigZag::Calculate()`: the high/low
 * maps are filled first (each bar keeps its extreme only when it is the extreme
 * of the last `depth` bars and within `deviation` points of it), then the final
 * pass walks the maps and emits the alternating peaks and bottoms.
 *
 * The three output lines are the ZigZag line, the high map and the low map.
 */
function zigzag(bars, params) {
  const depth = params.depth;
  const deviation = params.deviation;
  const backstep = params.backstep;
  const point = 1e-5;
  const n = bars.length;
  const zigzagBuffer = new Array(n).fill(0);
  const highMap = new Array(n).fill(0);
  const lowMap = new Array(n).fill(0);

  if (n < depth) {
    return bars.map(() => [0, 0, 0]);
  }

  const lowestIndex = (values, period, index) => {
    let best = values[index];
    let bestIndex = index;

    for (let i = index - 1; i > index - period && i >= 0; i--) {
      if (values[i] < best) {
        best = values[i];
        bestIndex = i;
      }
    }

    return bestIndex;
  };

  const highestIndex = (values, period, index) => {
    let best = values[index];
    let bestIndex = index;

    for (let i = index - 1; i > index - period && i >= 0; i--) {
      if (values[i] > best) {
        best = values[i];
        bestIndex = i;
      }
    }

    return bestIndex;
  };

  const highs = bars.map(bar => bar.high);
  const lows = bars.map(bar => bar.low);
  const start = depth;
  let lastLow = 0;
  let lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    let value = lows[lowestIndex(lows, depth, shift)];

    if (value === lastLow) {
      value = 0;
    } else {
      lastLow = value;

      if (lows[shift] - value > deviation * point) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          if (lowMap[shift - back] !== 0 && lowMap[shift - back] > value) {
            lowMap[shift - back] = 0;
          }
        }
      }
    }

    lowMap[shift] = lows[shift] === value ? value : 0;

    value = highs[highestIndex(highs, depth, shift)];

    if (value === lastHigh) {
      value = 0;
    } else {
      lastHigh = value;

      if (value - highs[shift] > deviation * point) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          if (highMap[shift - back] !== 0 && highMap[shift - back] < value) {
            highMap[shift - back] = 0;
          }
        }
      }
    }

    highMap[shift] = highs[shift] === value ? value : 0;
  }

  // Final selection of the extreme points.
  const EXTREMUM = 0;
  const PEAK = 1;
  const BOTTOM = -1;
  let search = EXTREMUM;
  let lastHighPos = 0;
  let lastLowPos = 0;

  lastLow = 0;
  lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    if (search === EXTREMUM) {
      if (lastLow === 0 && lastHigh === 0) {
        if (highMap[shift] !== 0) {
          lastHigh = highs[shift];
          lastHighPos = shift;
          search = BOTTOM;
          zigzagBuffer[shift] = lastHigh;
        }

        if (lowMap[shift] !== 0) {
          lastLow = lows[shift];
          lastLowPos = shift;
          search = PEAK;
          zigzagBuffer[shift] = lastLow;
        }
      }
    } else if (search === PEAK) {
      if (lowMap[shift] !== 0 && lowMap[shift] < lastLow && highMap[shift] === 0) {
        zigzagBuffer[lastLowPos] = 0;
        lastLowPos = shift;
        lastLow = lowMap[shift];
        zigzagBuffer[shift] = lastLow;
      }

      if (highMap[shift] !== 0 && lowMap[shift] === 0) {
        lastHigh = highMap[shift];
        lastHighPos = shift;
        zigzagBuffer[shift] = lastHigh;
        search = BOTTOM;
      }
    } else if (search === BOTTOM) {
      if (highMap[shift] !== 0 && highMap[shift] > lastHigh && lowMap[shift] === 0) {
        zigzagBuffer[lastHighPos] = 0;
        lastHighPos = shift;
        lastHigh = highMap[shift];
        zigzagBuffer[shift] = lastHigh;
      }

      if (lowMap[shift] !== 0 && highMap[shift] === 0) {
        lastLow = lowMap[shift];
        lastLowPos = shift;
        zigzagBuffer[shift] = lastLow;
        search = PEAK;
      }
    }
  }

  return shiftSeries(
    bars.map((_, i) => [zigzagBuffer[i], highMap[i], lowMap[i]]),
    params.shift,
  );
}

/**
 * ZigZag colour.
 *
 * The same extremum search as `Indi_ZigZag`, but the final pass writes the peak
 * and bottom into separate buffers plus a colour line (0 = peak, 1 = bottom).
 * Unlike `Indi_ZigZag` it starts at `depth - 1`.
 */
function zigZagColor(bars, params) {
  const depth = params.depth;
  const deviation = params.deviation;
  const backstep = params.backstep;
  const point = 1e-5;
  const n = bars.length;
  const peak = new Array(n).fill(0);
  const bottom = new Array(n).fill(0);
  const colour = new Array(n).fill(0);
  const highMap = new Array(n).fill(0);
  const lowMap = new Array(n).fill(0);

  if (n < depth) {
    return bars.map(() => [0, 0, 0]);
  }

  const lowestIndex = (values, period, index) => {
    let best = values[index];
    let bestIndex = index;

    for (let i = index - 1; i > index - period && i >= 0; i--) {
      if (values[i] < best) {
        best = values[i];
        bestIndex = i;
      }
    }

    return bestIndex;
  };

  const highestIndex = (values, period, index) => {
    let best = values[index];
    let bestIndex = index;

    for (let i = index - 1; i > index - period && i >= 0; i--) {
      if (values[i] > best) {
        best = values[i];
        bestIndex = i;
      }
    }

    return bestIndex;
  };

  const highs = bars.map(bar => bar.high);
  const lows = bars.map(bar => bar.low);
  const start = depth - 1;
  let lastLow = 0;
  let lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    let value = lows[lowestIndex(lows, depth, shift)];

    if (value === lastLow) {
      value = 0;
    } else {
      lastLow = value;

      if (lows[shift] - value > deviation * point) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          if (lowMap[shift - back] !== 0 && lowMap[shift - back] > value) {
            lowMap[shift - back] = 0;
          }
        }
      }
    }

    lowMap[shift] = lows[shift] === value ? value : 0;

    value = highs[highestIndex(highs, depth, shift)];

    if (value === lastHigh) {
      value = 0;
    } else {
      lastHigh = value;

      if (value - highs[shift] > deviation * point) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          if (highMap[shift - back] !== 0 && highMap[shift - back] < value) {
            highMap[shift - back] = 0;
          }
        }
      }
    }

    highMap[shift] = highs[shift] === value ? value : 0;
  }

  const EXTREMUM = 0;
  const PEAK = 1;
  const BOTTOM = -1;
  let search = EXTREMUM;
  let lastHighPos = 0;
  let lastLowPos = 0;

  lastLow = 0;
  lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    peak[shift] = 0;
    bottom[shift] = 0;
    colour[shift] = 0;

    if (search === EXTREMUM) {
      if (lastLow === 0 && lastHigh === 0) {
        if (highMap[shift] !== 0) {
          lastHigh = highs[shift];
          lastHighPos = shift;
          search = BOTTOM;
          peak[shift] = lastHigh;
          colour[shift] = 0;
        }

        if (lowMap[shift] !== 0) {
          lastLow = lows[shift];
          lastLowPos = shift;
          search = PEAK;
          bottom[shift] = lastLow;
          colour[shift] = 1;
        }
      }
    } else if (search === PEAK) {
      if (lowMap[shift] !== 0 && lowMap[shift] < lastLow && highMap[shift] === 0) {
        bottom[lastLowPos] = 0;
        lastLowPos = shift;
        lastLow = lowMap[shift];
        bottom[shift] = lastLow;
        colour[shift] = 1;
      }

      if (highMap[shift] !== 0 && lowMap[shift] === 0) {
        lastHigh = highMap[shift];
        lastHighPos = shift;
        peak[shift] = lastHigh;
        colour[shift] = 0;
        search = BOTTOM;
      }
    } else if (search === BOTTOM) {
      if (highMap[shift] !== 0 && highMap[shift] > lastHigh && lowMap[shift] === 0) {
        peak[lastHighPos] = 0;
        lastHighPos = shift;
        lastHigh = highMap[shift];
        peak[shift] = lastHigh;
        colour[shift] = 0;
      }

      if (lowMap[shift] !== 0 && highMap[shift] === 0) {
        lastLow = lowMap[shift];
        lastLowPos = shift;
        bottom[shift] = lastLow;
        colour[shift] = 1;
        search = PEAK;
      }
    }
  }

  return shiftSeries(
    bars.map((_, i) => [peak[i], bottom[i], colour[i]]),
    params.shift,
  );
}

/* ------------------------------------------------------------------ */
/* Price                                                               */
/* ------------------------------------------------------------------ */

/** Applied price of the bar. */
function appliedPrice(bars, params) {
  return single(shiftSeries(priceSeries(bars, params['applied price']), params.shift));
}

/** OHLC of the bar (close, open, high, low - in that order). */
function ohlc(bars, params) {
  return shiftSeries(
    bars.map(bar => [bar.close, bar.open, bar.high, bar.low]),
    params.shift,
  );
}

/**
 * Heiken Ashi candles.
 *
 * The first bar is copied straight from the source candle (the framework seeds
 * its buffers with the raw OHLC), and every later bar uses the Heiken Ashi
 * recursion.
 */
function heikenAshi(bars, params) {
  const n = bars.length;
  const open = new Array(n).fill(null);
  const high = new Array(n).fill(null);
  const low = new Array(n).fill(null);
  const close = new Array(n).fill(null);

  if (n === 0) {
    return [];
  }

  open[0] = bars[0].open;
  high[0] = bars[0].high;
  low[0] = bars[0].low;
  close[0] = bars[0].close;

  for (let i = 1; i < n; i++) {
    const haOpen = (open[i - 1] + close[i - 1]) / 2;
    const haClose = (bars[i].open + bars[i].high + bars[i].low + bars[i].close) / 4;

    open[i] = haOpen;
    close[i] = haClose;
    high[i] = Math.max(bars[i].high, haOpen, haClose);
    low[i] = Math.min(bars[i].low, haOpen, haClose);
  }

  return shiftSeries(
    bars.map((_, i) => [open[i], high[i], low[i], close[i]]),
    params.shift,
  );
}

/**
 * Pivot points.
 *
 * The levels for bar `i` are derived from that bar's own OHLC, which is what the
 * framework's `GetEntry()` does.
 */
function pivot(bars, params) {
  const method = params.method;
  const n = bars.length;
  const out = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    const bar = bars[i];
    const high = bar.high;
    const low = bar.low;
    const close = bar.close;
    const range = high - low;
    const pp = (high + low + close) / 3;

    let levels;

    switch (method) {
      case 'PP_FIBONACCI':
        levels = [
          pp,
          pp + 0.236 * range,
          pp + 0.382 * range,
          pp + 0.5 * range,
          pp + 0.618 * range,
          pp - 0.236 * range,
          pp - 0.382 * range,
          pp - 0.5 * range,
          pp - 0.618 * range,
        ];
        break;
      case 'PP_CAMARILLA':
        levels = [
          pp,
          close + (range * 1.1) / 12,
          close + (range * 1.1) / 6,
          close + (range * 1.1) / 4,
          close + (range * 1.1) / 2,
          close - (range * 1.1) / 12,
          close - (range * 1.1) / 6,
          close - (range * 1.1) / 4,
          close - (range * 1.1) / 2,
        ];
        break;
      case 'PP_WOODIE': {
        const woodie = (high + low + 2 * close) / 4;
        const r1 = 2 * woodie - low;
        const r2 = woodie + range;
        const s1 = 2 * woodie - high;
        const s2 = woodie - range;

        levels = [woodie, r1, r2, r1 + range, r2 + range, s1, s2, s1 - range, s2 - range];
        break;
      }
      case 'PP_CLASSIC':
      default:
        levels = [
          pp,
          2 * pp - low,
          pp + range,
          pp + range * 2,
          pp + range * 3,
          2 * pp - high,
          pp - range,
          pp - range * 2,
          pp - range * 3,
        ];
        break;
    }

    out[i] = levels;
  }

  return shiftSeries(out, params.shift);
}

/**
 * Moving average (all four methods).
 *
 * MetaTrader emits the first value at bar `period - 1` for every method, so the
 * EMA is not reported from bar 0 even though the recursion is defined there.
 */
function movingAverage(bars, params) {
  const prices = priceSeries(bars, params['applied price']);
  const series = maSeries(prices, params.period, params.method);

  for (let i = 0; i < Math.min(params.period - 1, series.length); i++) {
    series[i] = null;
  }

  return single(shiftSeries(series, params.shift));
}

/**
 * Demo indicator.
 *
 * `iDemo()` returns `0.1 + 0.1 * GetBarIndex()`, and `GetBarIndex()` is the
 * index of the *newest* bar, so every bar reports the same constant.
 */
function demo(bars, params) {
  const value = 0.1 + 0.1 * (bars.length - 1);

  return single(shiftSeries(bars.map(() => value), params.shift));
}

/** Price feeder: replays the bar closes. */
function priceFeeder(bars, params) {
  return single(shiftSeries(bars.map(bar => bar.close), params.shift));
}

/** Universal: forwards one mode of the candle, delayed by `source shift`. */
function universal(bars, params) {
  const mode = params['source mode'];
  const sourceShift = params['source shift'];
  const pick = [bar => bar.open, bar => bar.high, bar => bar.low, bar => bar.close][mode];

  if (!pick) {
    throw new Error(`unknown source mode ${mode}`);
  }

  const source = bars.map(pick);

  return single(shiftSeries(shiftSeries(source, sourceShift), params.shift));
}

/**
 * Relative strength: the close-to-close change and its negation.
 *
 * The framework computes `close[i] - close[i + 1]` on its oldest-first buffers,
 * so the value reported for a bar needs the bar *after* it. The newest bar's
 * buffer is never written (it stays zero-filled), and the oldest bar is rejected
 * by the `rel_shift + 2` bar guard.
 */
function relativeStrength(bars, params) {
  const out = new Array(bars.length).fill(null);

  for (let i = 1; i + 1 < bars.length; i++) {
    const diff = bars[i].close - bars[i + 1].close;

    out[i] = [diff, -diff];
  }

  if (bars.length > 1) {
    out[bars.length - 1] = [0, 0];
  }

  return shiftSeries(out, params.shift);
}

/* ------------------------------------------------------------------ */
/* Candlestick patterns                                                */
/* ------------------------------------------------------------------ */

/**
 * Wraps a bar in the accessor surface the generated pattern rules expect.
 *
 * The rules are a literal translation of `BarOHLC`'s helpers, so this object
 * has to reproduce them exactly - including the `100 / range * wick` ordering,
 * which is not the same as `wick / range * 100` in floating point.
 */
function patternBar(bar) {
  const range = bar.high - bar.low;
  const minOC = Math.min(bar.open, bar.close);
  const maxOC = Math.max(bar.open, bar.close);
  const wickLower = minOC - bar.low;
  const wickUpper = bar.high - maxOC;

  return {
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    time: bar.timestamp,
    isBear: () => bar.open > bar.close,
    isBull: () => bar.open < bar.close,
    type: () => (bar.open < bar.close ? 1 : bar.open > bar.close ? -1 : 0),
    body: () => bar.close - bar.open,
    bodyAbs: () => Math.abs(bar.close - bar.open),
    bodyInPct: () => (range > 0 ? (100 / range) * Math.abs(bar.close - bar.open) : 0),
    changeInPct: () => (bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0),
    maxOC: () => maxOC,
    minOC: () => minOC,
    median: () => (bar.high + bar.low) / 2,
    typical: () => (bar.high + bar.low + bar.close) / 3,
    pivot: () => (bar.high + bar.low + bar.close) / 3,
    pivotDeMark: () => {
      if (bar.open === bar.close) {
        return (bar.high + bar.low + 2 * bar.close) / 4;
      }

      return bar.open > bar.close
        ? (bar.high + 2 * bar.low + bar.close) / 4
        : (2 * bar.high + bar.low + bar.close) / 4;
    },
    pivotWithOpen: open =>
      open === undefined
        ? (bar.open + bar.high + bar.low + bar.close) / 4
        : (open + bar.high + bar.low + bar.close) / 4,
    weighted: () => (bar.high + bar.low + bar.close + bar.close) / 4,
    range: () => range,
    wickLower: () => wickLower,
    wickUpper: () => wickUpper,
    wickLowerInPct: () => (range > 0 ? (100 / range) * wickLower : 0),
    wickUpperInPct: () => (range > 0 ? (100 / range) * wickUpper : 0),
    wickSum: () => wickLower + wickUpper,
  };
}

/**
 * Evaluates every rule of one pattern table and returns the bit mask.
 *
 * `check` resolves a nested rule of the same table; `check3` resolves a rule of
 * the 3-candle table, which the 4-candle rules reuse through a local
 * `PatternCandle3` object built from the same window.
 */
function patternMask(table, window) {
  const candles = window.map(patternBar);

  const evaluate = (rules, name, c) => {
    const rule = rules[name];

    if (!rule) {
      throw new Error(`unknown pattern ${name}`);
    }

    return rule.test(c, check, check3);
  };

  const check = (name, c) => evaluate(table, name, c);
  const check3 = (name, c) => evaluate(PATTERNS_3, name, c);

  let mask = 0;

  for (const [name, rule] of Object.entries(table)) {
    if (rule.test(candles, check, check3)) {
      mask |= 1 << rule.bit;
    }
  }

  return mask >>> 0;
}

/**
 * `Indi_Pattern`: five output lines, one per candle count.
 *
 * The framework reads a five-bar window for every bar, so the oldest five bars
 * cannot be evaluated and are exported as valid zeros.
 */
function pattern(bars, params) {
  const tables = [PATTERNS_1, PATTERNS_2, PATTERNS_3, PATTERNS_4, PATTERNS_5];
  const warmup = tables.length;

  const out = bars.map((_, i) => {
    if (i < warmup) {
      return tables.map(() => 0);
    }

    return tables.map((table, mode) => {
      // `c[0]` is the newest bar of the window.
      const window = [];

      for (let k = 0; k <= mode; k++) {
        window.push(bars[i - k]);
      }

      return patternMask(table, window);
    });
  });

  return shiftSeries(out, params.shift);
}

/**
 * `Indi_Candle`: the 1-candle pattern mask.
 *
 * `IsValidEntry()` rejects a negative mask, so a bar whose highest bit is set is
 * exported as invalid.
 */
function candle(bars, params) {
  const out = bars.map(bar => {
    const mask = patternMask(PATTERNS_1, [bar]);

    return mask > 0x7fffffff ? null : [mask];
  });

  return shiftSeries(out, params.shift);
}

/* ------------------------------------------------------------------ */
/* Validity                                                            */
/* ------------------------------------------------------------------ */

/**
 * How an indicator decides that a bar has a value.
 *
 * This mirrors the indicator's `IsValidEntry()`:
 *
 *   - `all`  - every output line must have a value (the entry is rejected when
 *              any line is still zero, e.g. `IsGt<double>(0)`).
 *   - `any`  - one line with a value is enough (e.g. `IsWithinRange(0, 101)`,
 *              which accepts the zero-filled warm-up of a slower line).
 */
const ALL = 'all';
const ANY = 'any';

/** `true` when the mode array holds a value for every line. */
const allPresent = values => values.every(value => value !== null && value !== undefined);

/** `true` when the mode array holds a value for at least one line. */
const anyPresent = values => values.some(value => value !== null && value !== undefined);

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * Maps an indicator class to its reference implementation.
 *
 * `validity` says how the framework decides whether a bar has a value; it
 * defaults to `ANY`, which is what a single-line indicator effectively does.
 */
export const REFERENCES = {
  Indi_RSI: rsi,
  Indi_MACD: macd,
  Indi_Stochastic: stochastic,
  Indi_WPR: wpr,
  Indi_CCI: cci,
  Indi_Momentum: momentum,
  Indi_RateOfChange: rateOfChange,
  Indi_VROC: vroc,
  Indi_DetrendedPrice: detrendedPrice,
  Indi_DEMA: dema,
  Indi_TEMA: tema,
  Indi_TRIX: trix,
  Indi_StdDev: stdDev,
  Indi_CHO: cho,
  Indi_CHV: chv,
  Indi_BWMFI: bwMFI,
  Indi_DeMarker: deMarker,
  Indi_RVI: { compute: rvi, validity: ALL },
  Indi_AO: ao,
  Indi_AC: ac,
  Indi_ATR: atr,
  Indi_ADX: adx,
  Indi_ADXW: adxw,
  Indi_MFI: mfi,
  Indi_UltimateOscillator: ultimateOscillator,
  Indi_SAR: sar,
  Indi_Alligator: { compute: alligator, validity: ALL },
  Indi_Bands: { compute: bands, validity: ALL },
  Indi_Envelopes: { compute: envelopes, validity: ALL },
  Indi_PriceChannel: priceChannel,
  Indi_FractalAdaptiveMA: frAMA,
  Indi_AMA: ama,
  Indi_VIDYA: vidya,
  Indi_Ichimoku: { compute: ichimoku, validity: ALL },
  Indi_AD: ad,
  Indi_OBV: obv,
  Indi_WilliamsAD: williamsAD,
  Indi_PriceVolumeTrend: priceVolumeTrend,
  Indi_Volumes: volumes,
  Indi_Force: force,
  Indi_BearsPower: bearsPower,
  Indi_BullsPower: bullsPower,
  Indi_OsMA: osMA,
  Indi_MassIndex: massIndex,
  Indi_ASI: asi,
  Indi_Fractals: fractals,
  Indi_Gator: { compute: gator, validity: ALL },
  Indi_BWZT: { compute: bwzt, validity: ALL },
  Indi_ZigZag: zigzag,
  Indi_ZigZagColor: zigZagColor,
  Indi_AppliedPrice: appliedPrice,
  Indi_Price: appliedPrice,
  Indi_OHLC: ohlc,
  Indi_HeikenAshi: { compute: heikenAshi, validity: ALL },
  Indi_Pivot: pivot,
  Indi_MA: movingAverage,
  Indi_Demo: demo,
  Indi_PriceFeeder: priceFeeder,
  Indi_Universal: universal,
  Indi_RS: relativeStrength,
  Indi_Pattern: { compute: pattern, bitwise: true },
  Indi_Candle: { compute: candle, bitwise: true },
};

/**
 * Resolves a registry entry to `{ compute, validity }`.
 *
 * Entries may be a bare function (the common case) or an object that also
 * declares how the framework validates a bar.
 */
export function resolveReference(indicator) {
  const entry = REFERENCES[indicator];

  if (!entry) {
    return null;
  }

  if (typeof entry === 'function') {
    return { compute: entry, validity: ANY, bitwise: false, allPresent, anyPresent };
  }

  return {
    compute: entry.compute,
    validity: entry.validity || ANY,
    bitwise: Boolean(entry.bitwise),
    allPresent,
    anyPresent,
  };
}
