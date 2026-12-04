/**
 * Reference implementations of the MetaTrader indicators covered by the C++
 * test scenarios.
 *
 * Every function here mirrors the algorithm MetaTrader uses for the matching
 * indicator, so the generated expected results describe what MetaTrader would
 * produce for the test bars. The framework keeps candle prices as float32, so
 * the bars passed in must already be float32-rounded (see `toFloat32()`); with
 * that the framework's output matches these references to ~1e-10.
 *
 * Each `compute()` returns an array indexed by bar (oldest first), where every
 * item is an array of the indicator's modes. `null` marks a mode that has no
 * value yet (warm-up), which the header writer turns into a zero.
 */

/** Smallest price change for the test symbol (EURUSD has 5 digits). */
export const POINT = 1e-5;

/** Rounds a value to float32, which is how the framework stores candle prices. */
export const toFloat32 = value => Math.fround(value);

/**
 * Delays a series by `shift` bars.
 *
 * This is what the indicator's `shift` parameter does: the value reported for
 * bar `i` is the value the indicator calculated for bar `i - shift`, so the
 * newest `shift` bars have no value. `series` may hold `null` (no value yet) or
 * an array of modes; both are moved as-is.
 */
export function shiftSeries(series, shift) {
  if (!shift) {
    return series;
  }

  return series.map((_, i) => (i - shift >= 0 ? series[i - shift] : null));
}

/* Moving averages. */

/** Simple moving average of the last `period` values. */
function sma(values, period, index) {
  if (index < period - 1) {
    return null;
  }

  let sum = 0;

  for (let j = 0; j < period; j++) {
    sum += values[index - j];
  }

  return sum / period;
}

/**
 * Exponential moving average seeded with the very first value.
 *
 * This is what `Indi_MA::CalculateEMA()` does, and it is also how MetaTrader
 * seeds its EMA-based indicators.
 */
function ema(values, period) {
  const result = new Array(values.length).fill(null);
  const smooth = 2 / (period + 1);

  result[0] = values[0];

  for (let i = 1; i < values.length; i++) {
    result[i] = values[i] * smooth + result[i - 1] * (1 - smooth);
  }

  return result;
}

/**
 * Exponential moving average seeded with zero.
 *
 * `Indi_MA::ExponentialMA()` is called with the previous buffer value, which is
 * zero on the first bar (MetaTrader's dynamic arrays start zero-filled).
 */
function emaFromZero(values, period) {
  const result = new Array(values.length).fill(0);
  const smooth = 2 / (period + 1);

  for (let i = 1; i < values.length; i++) {
    result[i] = values[i] * smooth + result[i - 1] * (1 - smooth);
  }

  return result;
}

/** Smoothed moving average seeded with the SMA of the first window. */
function smma(values, period) {
  const result = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    if (i === period - 1) {
      let sum = 0;

      for (let j = 0; j < period; j++) {
        sum += values[i - j];
      }

      result[i] = sum / period;
    } else {
      result[i] = (result[i - 1] * (period - 1) + values[i]) / period;
    }
  }

  return result;
}

/** Linearly weighted moving average. */
function lwma(values, period) {
  const result = new Array(values.length).fill(null);
  const weightSum = (period * (period + 1)) / 2;

  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += (period - j) * values[i - j];
    }

    result[i] = sum / weightSum;
  }

  return result;
}

/** Returns the moving average series for the given method. */
function movingAverage(values, period, method) {
  switch (method) {
    case 'MODE_SMA':
      return values.map((_, i) => sma(values, period, i));
    case 'MODE_EMA':
      return ema(values, period);
    case 'MODE_SMMA':
      return smma(values, period);
    case 'MODE_LWMA':
      return lwma(values, period);
    default:
      throw new Error(`Unsupported MA method: ${method}`);
  }
}

/* Helpers. */

/** Index of the highest value in the window ending at `start`. */
function highestIndex(values, depth, start) {
  let index = start;

  for (let i = start - 1; i > start - depth && i >= 0; i--) {
    if (values[i] > values[index]) {
      index = i;
    }
  }

  return index;
}

/** Index of the lowest value in the window ending at `start`. */
function lowestIndex(values, depth, start) {
  let index = start;

  for (let i = start - 1; i > start - depth && i >= 0; i--) {
    if (values[i] < values[index]) {
      index = i;
    }
  }

  return index;
}

/** Applied price of a bar. */
function appliedPrice(bar, price) {
  switch (price) {
    case 'PRICE_OPEN':
      return bar.o;
    case 'PRICE_HIGH':
      return bar.h;
    case 'PRICE_LOW':
      return bar.l;
    case 'PRICE_CLOSE':
      return bar.c;
    case 'PRICE_MEDIAN':
      return (bar.h + bar.l) / 2;
    case 'PRICE_TYPICAL':
      return (bar.h + bar.l + bar.c) / 3;
    case 'PRICE_WEIGHTED':
      return (bar.h + bar.l + 2 * bar.c) / 4;
    default:
      throw new Error(`Unsupported applied price: ${price}`);
  }
}

/** Returns the given applied price for every bar. */
function priceSeries(bars, price) {
  return bars.map(bar => appliedPrice(bar, price));
}

/* Indicator implementations. */

/** Wilder's smoothed RSI, as used by MetaTrader's iRSI(). */
function rsi(bars, period, price) {
  const values = priceSeries(bars, price);
  const result = new Array(values.length).fill(null);

  if (values.length < period + 1) {
    return result;
  }

  let gain = 0;
  let loss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];

    if (diff > 0) {
      gain += diff;
    } else {
      loss -= diff;
    }
  }

  let avgGain = gain / period;
  let avgLoss = loss / period;

  const toRsi = () => (avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss));

  result[period] = toRsi();

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];

    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;

    result[i] = toRsi();
  }

  return result;
}

/** MACD main and signal lines. */
function macd(bars, fastPeriod, slowPeriod, signalPeriod, price) {
  const values = priceSeries(bars, price);
  const fast = ema(values, fastPeriod);
  const slow = ema(values, slowPeriod);
  const main = values.map((_, i) => fast[i] - slow[i]);
  const signal = ema(main, signalPeriod);

  return bars.map((_, i) => [main[i], signal[i]]);
}

/** Stochastic oscillator %K and %D lines. */
function stochastic(bars, kPeriod, dPeriod, slowing, method, priceField) {
  const raw = bars.map((bar, i) => {
    if (i < kPeriod - 1) {
      return null;
    }

    let highest = -Infinity;
    let lowest = Infinity;

    for (let j = i - kPeriod + 1; j <= i; j++) {
      const high = priceField === 'STO_LOWHIGH' ? bars[j].h : bars[j].c;
      const low = priceField === 'STO_LOWHIGH' ? bars[j].l : bars[j].c;

      highest = Math.max(highest, high);
      lowest = Math.min(lowest, low);
    }

    return highest === lowest ? 0 : (100 * (bar.c - lowest)) / (highest - lowest);
  });

  // Indi_MA::Calculate() is called with begin = kperiod - 1 for %K and
  // begin = kperiod - 1 + slowing - 1 for %D, so the lines start later.
  const rawFilled = raw.map(value => (value === null ? 0 : value));
  const mainBegin = kPeriod - 1;
  const mainSeries = movingAverage(rawFilled, slowing, method);
  const main = mainSeries.map((value, i) => (i < mainBegin + slowing - 1 ? null : value));
  const mainFilled = main.map(value => (value === null ? 0 : value));
  const signalBegin = mainBegin + slowing - 1;
  const signalSeries = movingAverage(mainFilled, dPeriod, method);
  const signal = signalSeries.map((value, i) => (i < signalBegin + dPeriod - 1 ? null : value));

  return bars.map((_, i) => [main[i], signal[i]]);
}

/** Larry Williams' Percent Range. */
function wpr(bars, period) {
  return bars.map((bar, i) => {
    if (i < period - 1) {
      return [null];
    }

    let highest = -Infinity;
    let lowest = Infinity;

    for (let j = i - period + 1; j <= i; j++) {
      highest = Math.max(highest, bars[j].h);
      lowest = Math.min(lowest, bars[j].l);
    }

    const range = highest - lowest;

    return [range === 0 ? 0 : (-100 * (highest - bar.c)) / range];
  });
}

/** Alligator jaw, teeth and lips lines. */
function alligator(bars, params) {
  const values = priceSeries(bars, params.appliedPrice);
  const jaw = movingAverage(values, params.jawPeriod, params.method);
  const teeth = movingAverage(values, params.teethPeriod, params.method);
  const lips = movingAverage(values, params.lipsPeriod, params.method);
  const at = (series, i, shift) => (i - shift < 0 ? null : series[i - shift]);

  return bars.map((_, i) => [at(jaw, i, params.jawShift), at(teeth, i, params.teethShift), at(lips, i, params.lipsShift)]);
}

/** Bollinger Bands base, upper and lower lines. */
function bands(bars, period, deviation, price) {
  const values = priceSeries(bars, price);

  return bars.map((_, i) => {
    if (i < period - 1) {
      return [null, null, null];
    }

    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += values[i - j];
    }

    const middle = sum / period;
    let variance = 0;

    for (let j = 0; j < period; j++) {
      variance += (values[i - j] - middle) ** 2;
    }

    const stdDev = Math.sqrt(variance / period);

    return [middle, middle + deviation * stdDev, middle - deviation * stdDev];
  });
}

/** Envelopes upper and lower lines. */
function envelopes(bars, period, method, price, deviation) {
  const values = priceSeries(bars, price);
  const ma = movingAverage(values, period, method);

  return bars.map((_, i) => {
    // The framework requires one bar more than the MA period.
    if (i < period || ma[i] === null) {
      return [null, null];
    }

    return [ma[i] * (1 + deviation), ma[i] * (1 - deviation)];
  });
}

/** Pivot point and its four support and resistance levels. */
function pivot(bars, method = 'PP_CLASSIC') {
  return bars.map(bar => {
    const range = bar.h - bar.l;
    const pp = (bar.h + bar.l + bar.c) / 3;

    switch (method) {
      case 'PP_CLASSIC':
        return [
          pp,
          2 * pp - bar.l,
          pp + range,
          pp + 2 * range,
          pp + 3 * range,
          2 * pp - bar.h,
          pp - range,
          pp - 2 * range,
          pp - 3 * range,
        ];
      case 'PP_FIBONACCI':
        return [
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
      case 'PP_CAMARILLA':
        return [
          pp,
          bar.c + (range * 1.1) / 12,
          bar.c + (range * 1.1) / 6,
          bar.c + (range * 1.1) / 4,
          bar.c + (range * 1.1) / 2,
          bar.c - (range * 1.1) / 12,
          bar.c - (range * 1.1) / 6,
          bar.c - (range * 1.1) / 4,
          bar.c - (range * 1.1) / 2,
        ];
      case 'PP_WOODIE': {
        // Woodie's pivot gives more weight to the close price.
        const wp = (bar.h + bar.l + 2 * bar.c) / 4;
        const r1 = 2 * wp - bar.l;
        const s1 = 2 * wp - bar.h;

        return [wp, r1, wp + range, r1 + range, wp + 2 * range, s1, wp - range, s1 - range, wp - 2 * range];
      }
      default:
        throw new Error(`Unsupported pivot method: ${method}`);
    }
  });
}

/** Parabolic SAR. */
function sar(bars, step, maxStep) {
  const n = bars.length;
  const result = new Array(n).fill(null);
  const extreme = new Array(n).fill(0);
  const acceleration = new Array(n).fill(0);
  const trend = new Array(n).fill(0);

  if (n < 2) {
    return result.map(() => [null]);
  }

  const initialUptrend = bars[1].c >= bars[0].c;

  result[0] = initialUptrend ? bars[0].l : bars[0].h;
  extreme[0] = initialUptrend ? bars[0].h : bars[0].l;
  acceleration[0] = step;
  trend[0] = initialUptrend ? 1 : 0;

  for (let i = 1; i < n; i++) {
    let uptrend = trend[i - 1] !== 0;
    let value = result[i - 1] + acceleration[i - 1] * (extreme[i - 1] - result[i - 1]);
    let ep = extreme[i - 1];
    let af = acceleration[i - 1];

    if (uptrend) {
      value = Math.min(value, bars[i - 1].l);

      if (i > 1) {
        value = Math.min(value, bars[i - 2].l);
      }

      if (bars[i].l < value) {
        uptrend = false;
        value = ep;
        ep = bars[i].l;
        af = step;
      } else if (bars[i].h > ep) {
        ep = bars[i].h;
        af = Math.min(af + step, maxStep);
      }
    } else {
      value = Math.max(value, bars[i - 1].h);

      if (i > 1) {
        value = Math.max(value, bars[i - 2].h);
      }

      if (bars[i].h > value) {
        uptrend = true;
        value = ep;
        ep = bars[i].h;
        af = step;
      } else if (bars[i].l < ep) {
        ep = bars[i].l;
        af = Math.min(af + step, maxStep);
      }
    }

    result[i] = value;
    extreme[i] = ep;
    acceleration[i] = af;
    trend[i] = uptrend ? 1 : 0;
  }

  return result.map(value => [value]);
}

/** Accumulative Swing Index. */
function asi(bars, mpc) {
  const n = bars.length;
  const result = new Array(n).fill(0);
  const tpoints = Math.abs(mpc) > 1e-7 ? mpc * POINT : mpc * 10 ** -5;

  for (let i = 1; i < n; i++) {
    const prevClose = bars[i - 1].c;
    const prevOpen = bars[i - 1].o;
    const close = bars[i].c;
    const high = bars[i].h;
    const low = bars[i].l;
    const open = bars[i].o;
    const tr = Math.max(high, prevClose) - Math.min(low, prevClose);
    let er = 0;

    if (!(prevClose >= low && prevClose <= high)) {
      if (prevClose > high) {
        er = Math.abs(high - prevClose);
      }

      if (prevClose < low) {
        er = Math.abs(low - prevClose);
      }
    }

    const k = Math.max(Math.abs(high - prevClose), Math.abs(low - prevClose));
    const sh = Math.abs(prevClose - prevOpen);
    const r = tr - 0.5 * er + 0.25 * sh;
    const si =
        r === 0 || tpoints === 0
            ? 0
            : (50 * (close - prevClose + 0.5 * (close - open) + 0.25 * (prevClose - prevOpen)) * (k / tpoints)) / r;

    result[i] = result[i - 1] + si;
  }

  return result.map(value => [value]);
}

/** Chaikin's Volatility. */
function chv(bars, smoothPeriod, chvPeriod, method) {
  const hl = bars.map(bar => bar.h - bar.l);
  const smoothed = movingAverage(hl, smoothPeriod, method);

  return bars.map((_, i) => {
    if (i < smoothPeriod + chvPeriod - 2) {
      return [null];
    }

    const current = smoothed[i];
    const previous = smoothed[i - chvPeriod];

    if (current === null || previous === null) {
      return [null];
    }

    return previous === 0 ? [0] : [(100 * (current - previous)) / previous];
  });
}

/** Detrended Price Oscillator. */
function detrendedPrice(bars, period, price) {
  const values = priceSeries(bars, price);
  const maPeriod = Math.floor(period / 2) + 1;
  const ma = values.map((_, i) => sma(values, maPeriod, i));

  return bars.map((_, i) => (ma[i] === null ? [null] : [values[i] - ma[i]]));
}

/** Mass Index. */
function massIndex(bars, period, secondPeriod, sumPeriod) {
  const hl = bars.map(bar => bar.h - bar.l);
  const first = emaFromZero(hl, period);
  const second = emaFromZero(first, secondPeriod);
  const firstValid = sumPeriod + period + secondPeriod - 3;

  return bars.map((_, i) => {
    if (i < firstValid) {
      return [null];
    }

    let sum = 0;

    for (let j = 0; j < sumPeriod; j++) {
      if (second[i - j] !== 0) {
        sum += first[i - j] / second[i - j];
      }
    }

    return [sum];
  });
}

/** Price Channel highest, lowest and middle lines. */
function priceChannel(bars, period) {
  return bars.map((_, i) => {
    if (i < period - 1) {
      return [null, null, null];
    }

    let highest = -Infinity;
    let lowest = Infinity;

    for (let j = i - period + 1; j <= i; j++) {
      highest = Math.max(highest, bars[j].h);
      lowest = Math.min(lowest, bars[j].l);
    }

    return [highest, lowest, (highest + lowest) / 2];
  });
}

/** Price Volume Trend. */
function priceVolumeTrend(bars, volume) {
  const result = new Array(bars.length).fill(0);

  for (let i = 1; i < bars.length; i++) {
    const previous = bars[i - 1].c;

    result[i] = previous !== 0 ? ((bars[i].c - previous) / previous) * volume[i] + result[i - 1] : result[i - 1];
  }

  return result.map(value => [value]);
}

/** Rate of Change. */
function rateOfChange(bars, period, price) {
  const values = priceSeries(bars, price);

  return bars.map((_, i) => {
    if (i < period) {
      return [null];
    }

    return values[i] === 0 ? [0] : [((values[i] - values[i - period]) / values[i]) * 100];
  });
}

/** Volume Rate of Change. */
function vroc(bars, period, volume) {
  return bars.map((_, i) => {
    if (i < period - 1) {
      return [null];
    }

    const previous = volume[i - (period - 1)];

    return previous === 0 ? [null] : [((volume[i] - previous) / previous) * 100];
  });
}

/** Volumes and their colour (0 when growing, 1 otherwise). */
function volumes(bars, volume) {
  return bars.map((_, i) => [volume[i], i === 0 ? 0 : volume[i] > volume[i - 1] ? 0 : 1]);
}

/** Williams' Accumulation/Distribution. */
function williamsAD(bars) {
  const result = new Array(bars.length).fill(0);

  for (let i = 1; i < bars.length; i++) {
    const trh = Math.max(bars[i].h, bars[i - 1].c);
    const trl = Math.min(bars[i].l, bars[i - 1].c);

    if (Math.abs(bars[i].c - bars[i - 1].c) < POINT) {
      result[i] = result[i - 1];
    } else {
      result[i] = bars[i].c > bars[i - 1].c ? result[i - 1] + bars[i].c - trl : result[i - 1] + bars[i].c - trh;
    }
  }

  return result.map(value => [value]);
}

/** ZigZag extremum line. */
function zigzag(bars, depth, deviation, backstep) {
  const n = bars.length;
  const result = new Array(n).fill(0);
  const highMap = new Array(n).fill(0);
  const lowMap = new Array(n).fill(0);
  const highs = bars.map(bar => bar.h);
  const lows = bars.map(bar => bar.l);
  const EXTREMUM = 0;
  const PEAK = 1;
  const BOTTOM = -1;
  let lastHigh = 0;
  let lastLow = 0;
  let lastHighPos = 0;
  let lastLowPos = 0;
  let search = EXTREMUM;
  const start = depth;

  for (let shift = start; shift < n; shift++) {
    let value = lows[lowestIndex(lows, depth, shift)];

    if (value === lastLow) {
      value = 0;
    } else {
      lastLow = value;

      if (lows[shift] - value > deviation * POINT) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          const previous = lowMap[shift - back];

          if (previous !== 0 && previous > value) {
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

      if (value - highs[shift] > deviation * POINT) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          const previous = highMap[shift - back];

          if (previous !== 0 && previous < value) {
            highMap[shift - back] = 0;
          }
        }
      }
    }

    highMap[shift] = highs[shift] === value ? value : 0;
  }

  // The framework resets the last extremes before the final selection pass
  // (on the first calculation `extreme_search` is still `Extremum`).
  lastLow = 0;
  lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    switch (search) {
      case EXTREMUM:
        if (lastLow === 0 && lastHigh === 0) {
          if (highMap[shift] !== 0) {
            lastHigh = highs[shift];
            lastHighPos = shift;
            search = BOTTOM;
            result[shift] = lastHigh;
          }

          if (lowMap[shift] !== 0) {
            lastLow = lows[shift];
            lastLowPos = shift;
            search = PEAK;
            result[shift] = lastLow;
          }
        }
        break;

      case PEAK:
        if (lowMap[shift] !== 0 && lowMap[shift] < lastLow && highMap[shift] === 0) {
          result[lastLowPos] = 0;
          lastLowPos = shift;
          lastLow = lowMap[shift];
          result[shift] = lastLow;
        }

        if (highMap[shift] !== 0 && lowMap[shift] === 0) {
          lastHigh = highMap[shift];
          lastHighPos = shift;
          result[shift] = lastHigh;
          search = BOTTOM;
        }
        break;

      case BOTTOM:
        if (highMap[shift] !== 0 && highMap[shift] > lastHigh && lowMap[shift] === 0) {
          result[lastHighPos] = 0;
          lastHighPos = shift;
          lastHigh = highMap[shift];
          result[shift] = lastHigh;
        }

        if (lowMap[shift] !== 0 && highMap[shift] === 0) {
          lastLow = lowMap[shift];
          lastLowPos = shift;
          result[shift] = lastLow;
          search = PEAK;
        }
        break;
    }
  }

  return result.map(value => [value]);
}

/**
 * Exponential moving average calculated the way `Indi_MA::ExponentialMAOnBuffer()`
 * does it: the first `begin` bars are zero, the value at `begin` is the source
 * value and every later bar is smoothed from the previous one.
 */
function emaOnBuffer(values, period, begin) {
  const result = new Array(values.length).fill(0);
  const smooth = 2 / (period + 1);

  if (begin >= values.length) {
    return result;
  }

  result[begin] = values[begin];

  for (let i = begin + 1; i < values.length; i++) {
    result[i] = values[i] * smooth + result[i - 1] * (1 - smooth);
  }

  return result;
}

/** Commodity Channel Index. */
function cci(bars, period, price) {
  const values = priceSeries(bars, price);

  return bars.map((_, i) => {
    if (i < period - 1) {
      return [null];
    }

    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += values[i - j];
    }

    const ma = sum / period;
    let deviation = 0;

    for (let j = 0; j < period; j++) {
      deviation += Math.abs(values[i - j] - ma);
    }

    const divisor = (deviation * 0.015) / period;

    return [divisor !== 0 ? (values[i] - ma) / divisor : 0];
  });
}

/** Momentum: the current price relative to the price `period` bars ago, in percent. */
function momentum(bars, period, price) {
  const values = priceSeries(bars, price);

  return bars.map((_, i) => {
    if (i < period) {
      return [null];
    }

    const previous = values[i - period];

    return [previous !== 0 ? (values[i] / previous) * 100 : 0];
  });
}

/** Double Exponential Moving Average. */
function dema(bars, period, price) {
  const values = priceSeries(bars, price);
  const first = emaOnBuffer(values, period, 0);
  const second = emaOnBuffer(first, period, period - 1);

  return bars.map((_, i) => [i < 2 * period - 2 ? null : 2 * first[i] - second[i]]);
}

/** Triple Exponential Moving Average. */
function tema(bars, period, price) {
  const values = priceSeries(bars, price);
  const first = emaOnBuffer(values, period, 0);
  const second = emaOnBuffer(first, period, period - 1);
  const third = emaOnBuffer(second, period, 2 * period - 2);

  return bars.map((_, i) => [i < 3 * period - 3 ? null : 3 * first[i] - 3 * second[i] + third[i]]);
}

/** Triple Exponential Average (TRIX): the rate of change of a triple EMA. */
function trix(bars, period, price) {
  const values = priceSeries(bars, price);
  const first = emaOnBuffer(values, period, 0);
  const second = emaOnBuffer(first, period, period - 1);
  const third = emaOnBuffer(second, period, 2 * period - 2);
  const start = 3 * (period - 1);

  return bars.map((_, i) => {
    if (i < start) {
      return [null];
    }

    return [third[i - 1] !== 0 ? (third[i] - third[i - 1]) / third[i - 1] : 0];
  });
}

/** Standard Deviation of the applied price around its simple moving average. */
function stdDev(bars, period, maShift, price) {
  const values = priceSeries(bars, price);

  return bars.map((_, i) => {
    if (i < period - 1 + maShift) {
      return [null];
    }

    let sum = 0;

    for (let j = 0; j < period; j++) {
      sum += values[i - maShift - j];
    }

    const ma = sum / period;
    let deviation = 0;

    for (let j = 0; j < period; j++) {
      deviation += (values[i - maShift - j] - ma) ** 2;
    }

    return [Math.sqrt(deviation / period)];
  });
}

/** Heikin Ashi open, high, low and close lines. */
function heikenAshi(bars) {
  const n = bars.length;
  const open = new Array(n);
  const high = new Array(n);
  const low = new Array(n);
  const close = new Array(n);

  if (n === 0) {
    return [];
  }

  open[0] = bars[0].o;
  high[0] = bars[0].h;
  low[0] = bars[0].l;
  close[0] = bars[0].c;

  for (let i = 1; i < n; i++) {
    const haOpen = (open[i - 1] + close[i - 1]) / 2;
    const haClose = (bars[i].o + bars[i].h + bars[i].l + bars[i].c) / 4;

    open[i] = haOpen;
    close[i] = haClose;
    high[i] = Math.max(bars[i].h, Math.max(haOpen, haClose));
    low[i] = Math.min(bars[i].l, Math.min(haOpen, haClose));
  }

  return bars.map((_, i) => [open[i], high[i], low[i], close[i]]);
}

/** Chaikin Oscillator: fast EMA minus slow EMA of the accumulation/distribution line. */
function cho(bars, fastPeriod, slowPeriod, method, volume) {
  const n = bars.length;
  const ad = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const range = bars[i].h - bars[i].l;
    const sum = bars[i].c - bars[i].l - (bars[i].h - bars[i].c);
    let value = 0;

    if (sum !== 0 && range !== 0) {
      value = (sum / range) * volume[i];
    }

    ad[i] = value + (i > 0 ? ad[i - 1] : 0);
  }

  const fast = movingAverage(ad, fastPeriod, method);
  const slow = movingAverage(ad, slowPeriod, method);

  return bars.map((_, i) => [i < slowPeriod - 1 ? null : fast[i] - slow[i]]);
}

/** Variable Index Dynamic Average. */
function vidya(bars, cmoPeriod, maPeriod, price) {
  const values = priceSeries(bars, price);
  const n = values.length;
  const result = new Array(n).fill(0);
  const start = maPeriod + cmoPeriod - 1;
  const factor = 2 / (1 + maPeriod);

  for (let i = 0; i < Math.min(start, n); i++) {
    result[i] = values[i];
  }

  for (let i = start; i < n; i++) {
    let up = 0;
    let down = 0;

    for (let j = 0; j < cmoPeriod; j++) {
      const diff = values[i - j] - values[i - j - 1];

      if (diff > 0) {
        up += diff;
      } else {
        down -= diff;
      }
    }

    const cmo = up + down !== 0 ? (up - down) / (up + down) : 0;
    const multiplier = Math.abs(cmo);

    result[i] = values[i] * factor * multiplier + result[i - 1] * (1 - factor * multiplier);
  }

  return bars.map((_, i) => [i < start ? null : result[i]]);
}

/** Wilder's ADX with the smoothed +DI and -DI lines. */
function adxw(bars, period) {
  const n = bars.length;
  const adx = new Array(n).fill(0);
  const pdi = new Array(n).fill(0);
  const ndi = new Array(n).fill(0);
  const pds = new Array(n).fill(0);
  const nds = new Array(n).fill(0);
  const pdb = new Array(n).fill(0);
  const nd = new Array(n).fill(0);
  const tr = new Array(n).fill(0);
  const atr = new Array(n).fill(0);
  const dx = new Array(n).fill(0);

  // Mirrors `Indi_ADXW::SmoothedMA()`: the first smoothed value is the raw
  // value divided by the period (the previous value is still zero).
  const smoothed = (position, previous, source) =>
      period > 0 && period <= position + 1 ? (previous * (period - 1) + source[position]) / period : 0;

  for (let i = 1; i < n; i++) {
    const high = bars[i].h;
    const low = bars[i].l;
    const prevHigh = bars[i - 1].h;
    const prevLow = bars[i - 1].l;
    const prevClose = bars[i - 1].c;

    let positive = high - prevHigh;
    let negative = prevLow - low;

    if (positive < 0) {
      positive = 0;
    }

    if (negative < 0) {
      negative = 0;
    }

    if (negative === positive) {
      negative = 0;
      positive = 0;
    } else if (positive < negative) {
      positive = 0;
    } else {
      negative = 0;
    }

    pdb[i] = positive;
    nd[i] = negative;
    tr[i] = Math.max(Math.max(Math.abs(high - low), Math.abs(high - prevClose)), Math.abs(low - prevClose));

    if (i < period) {
      atr[i] = 0;
      pdi[i] = 0;
      ndi[i] = 0;
    } else {
      atr[i] = smoothed(i, atr[i - 1], tr);
      pds[i] = smoothed(i, pds[i - 1], pdb);
      nds[i] = smoothed(i, nds[i - 1], nd);
    }

    if (atr[i] !== 0) {
      pdi[i] = (100 * pds[i]) / atr[i];
      ndi[i] = (100 * nds[i]) / atr[i];
    } else {
      pdi[i] = 0;
      ndi[i] = 0;
    }

    const sum = pdi[i] + ndi[i];

    dx[i] = sum !== 0 ? 100 * Math.abs((pdi[i] - ndi[i]) / sum) : 0;
    adx[i] = smoothed(i, adx[i - 1], dx);
  }

  return bars.map((_, i) => [adx[i], pdi[i], ndi[i]]);
}

/** Kaufman's Adaptive Moving Average. */
function ama(bars, period, fastPeriod, slowPeriod, price) {
  const values = priceSeries(bars, price);
  const n = values.length;
  const result = new Array(n).fill(0);
  const fastSC = 2 / (fastPeriod + 1);
  const slowSC = 2 / (slowPeriod + 1);
  const start = period;

  if (n <= start) {
    return result.map(() => [null]);
  }

  result[start - 1] = values[start - 1];

  for (let i = start; i < n; i++) {
    const signal = Math.abs(values[i] - values[i - period]);
    let noise = 0;

    for (let delta = 0; delta < period; delta++) {
      noise += Math.abs(values[i - delta] - values[i - delta - 1]);
    }

    const er = noise !== 0 ? signal / noise : 0;
    const ssc = er * (fastSC - slowSC) + slowSC;

    result[i] = ssc ** 2 * (values[i] - result[i - 1]) + result[i - 1];
  }

  return result.map((value, i) => [i < start - 1 ? null : value]);
}

/* Additional MetaTrader indicators. */

/** Average True Range (iATR), Wilder-smoothed. */
function atr(bars, period) {
  const n = bars.length;
  const tr = new Array(n).fill(0);
  const result = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    if (i === 0) {
      tr[i] = bars[i].h - bars[i].l;
    } else {
      tr[i] = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c),
                       Math.abs(bars[i].l - bars[i - 1].c));
    }
  }

  if (n < period) {
    return result.map(() => [null]);
  }

  // Seed: simple average of the first `period` true ranges.
  let sum = 0;

  for (let i = 0; i < period; i++) {
    sum += tr[i];
  }

  let value = sum / period;
  result[period - 1] = value;

  for (let i = period; i < n; i++) {
    value = (value * (period - 1) + tr[i]) / period;
    result[i] = value;
  }

  return result.map(v => [v]);
}

/** Average Directional Movement Index (iADX): ADX, +DI and -DI lines. */
function adx(bars, period) {
  const n = bars.length;
  const adxLine = new Array(n).fill(null);
  const plusDi = new Array(n).fill(null);
  const minusDi = new Array(n).fill(null);

  if (n < period * 2) {
    return bars.map(() => [null, null, null]);
  }

  const tr = new Array(n).fill(0);
  const plusDm = new Array(n).fill(0);
  const minusDm = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].h - bars[i - 1].h;
    const downMove = bars[i - 1].l - bars[i].l;

    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c),
                     Math.abs(bars[i].l - bars[i - 1].c));
  }

  // Wilder smoothing seeded with the sum of the first `period` values.
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;

  for (let i = 1; i <= period; i++) {
    trSum += tr[i];
    plusSum += plusDm[i];
    minusSum += minusDm[i];
  }

  const dx = new Array(n).fill(null);

  for (let i = period; i < n; i++) {
    if (i > period) {
      trSum = trSum - trSum / period + tr[i];
      plusSum = plusSum - plusSum / period + plusDm[i];
      minusSum = minusSum - minusSum / period + minusDm[i];
    }

    const pdi = trSum !== 0 ? (100 * plusSum) / trSum : 0;
    const ndi = trSum !== 0 ? (100 * minusSum) / trSum : 0;

    plusDi[i] = pdi;
    minusDi[i] = ndi;

    const sum = pdi + ndi;
    dx[i] = sum !== 0 ? (100 * Math.abs(pdi - ndi)) / sum : 0;
  }

  // ADX is the Wilder-smoothed DX, seeded with the average of the first
  // `period` DX values.
  const firstDx = period;
  const lastSeed = firstDx + period - 1;

  if (lastSeed >= n) {
    return bars.map((_, i) => [adxLine[i], plusDi[i], minusDi[i]]);
  }

  let dxSum = 0;

  for (let i = firstDx; i <= lastSeed; i++) {
    dxSum += dx[i];
  }

  let adxValue = dxSum / period;
  adxLine[lastSeed] = adxValue;

  for (let i = lastSeed + 1; i < n; i++) {
    adxValue = (adxValue * (period - 1) + dx[i]) / period;
    adxLine[i] = adxValue;
  }

  return bars.map((_, i) => [adxLine[i], plusDi[i], minusDi[i]]);
}

/** Money Flow Index (iMFI). */
function mfi(bars, period, volume) {
  const n = bars.length;
  const result = new Array(n).fill(null);

  if (n < period + 1) {
    return result.map(() => [null]);
  }

  const typical = bars.map(bar => (bar.h + bar.l + bar.c) / 3);

  for (let i = period; i < n; i++) {
    let positive = 0;
    let negative = 0;

    for (let j = 0; j < period; j++) {
      const k = i - j;
      const flow = typical[k] * volume[k];

      if (typical[k] > typical[k - 1]) {
        positive += flow;
      } else if (typical[k] < typical[k - 1]) {
        negative += flow;
      }
    }

    result[i] = positive + negative !== 0 ? (100 * positive) / (positive + negative) : 0;
  }

  return result.map(v => [v]);
}

/** Awesome Oscillator (iAO): SMA(5) - SMA(34) of the median price. */
function ao(bars) {
  const median = bars.map(bar => (bar.h + bar.l) / 2);
  const fast = median.map((_, i) => sma(median, 5, i));
  const slow = median.map((_, i) => sma(median, 34, i));

  return bars.map((_, i) => [fast[i] === null || slow[i] === null ? null : fast[i] - slow[i]]);
}

/** Accelerator Oscillator (iAC): AO - SMA(5) of AO. */
function ac(bars) {
  const aoSeries = ao(bars).map(values => values[0]);
  const aoFilled = aoSeries.map(value => (value === null ? 0 : value));
  const smoothed = aoFilled.map((_, i) => sma(aoFilled, 5, i));

  return bars.map((_, i) => {
    if (aoSeries[i] === null || smoothed[i] === null) {
      return [null];
    }

    return [aoSeries[i] - smoothed[i]];
  });
}

/** Accumulation/Distribution line (iAD). */
function ad(bars, volume) {
  const result = new Array(bars.length).fill(0);

  for (let i = 0; i < bars.length; i++) {
    const { h, l, c } = bars[i];
    const range = h - l;
    const mfm = range !== 0 ? ((c - l) - (h - c)) / range : 0;

    result[i] = (i > 0 ? result[i - 1] : 0) + mfm * volume[i];
  }

  return result.map(value => [value]);
}

/** On Balance Volume (iOBV). */
function obv(bars, volume) {
  const result = new Array(bars.length).fill(0);

  for (let i = 1; i < bars.length; i++) {
    const vol = volume[i];

    if (bars[i].c > bars[i - 1].c) {
      result[i] = result[i - 1] + vol;
    } else if (bars[i].c < bars[i - 1].c) {
      result[i] = result[i - 1] - vol;
    } else {
      result[i] = result[i - 1];
    }
  }

  return result.map(value => [value]);
}

/** Force Index (iForce). */
function force(bars, period, method, price, volume) {
  const values = priceSeries(bars, price);
  const raw = bars.map((bar, i) => (i === 0 ? 0 : (values[i] - values[i - 1]) * volume[i]));
  const ma = movingAverage(raw, period, method);

  return ma.map((value, i) => [i < period - 1 ? null : value]);
}

/**
 * Market Facilitation Index (iBWMFI).
 *
 * A flat bar has no range, so the index is zero; MetaTrader still reports such
 * a bar, so zero is a valid value.
 */
function bwMFI(bars, volume) {
  return bars.map((bar, i) => {
    const range = bar.h - bar.l;
    const vol = volume[i];

    return [vol !== 0 ? range / vol : 0];
  });
}

/** Bears Power (iBearsPower). */
function bearsPower(bars, period, price) {
  const values = priceSeries(bars, price);
  const ma = movingAverage(values, period, 'MODE_EMA');

  return bars.map((bar, i) => [i < period - 1 ? null : bar.l - ma[i]]);
}

/** Bulls Power (iBullsPower). */
function bullsPower(bars, period, price) {
  const values = priceSeries(bars, price);
  const ma = movingAverage(values, period, 'MODE_EMA');

  return bars.map((bar, i) => [i < period - 1 ? null : bar.h - ma[i]]);
}

/** DeMarker (iDeMarker). */
function deMarker(bars, period) {
  const n = bars.length;
  const result = new Array(n).fill(null);

  for (let i = period; i < n; i++) {
    let deMax = 0;
    let deMin = 0;

    for (let j = 0; j < period; j++) {
      const high = bars[i - j].h;
      const prevHigh = bars[i - j - 1].h;
      const low = bars[i - j].l;
      const prevLow = bars[i - j - 1].l;

      if (high > prevHigh) deMax += high - prevHigh;
      if (low < prevLow) deMin += prevLow - low;
    }

    const sum = deMax + deMin;
    result[i] = sum !== 0 ? deMax / sum : 0;
  }

  return result.map(value => [value]);
}

/** Moving Average of Oscillator (iOsMA). */
function osMA(bars, fastPeriod, slowPeriod, signalPeriod, price) {
  const values = priceSeries(bars, price);
  const fast = ema(values, fastPeriod);
  const slow = ema(values, slowPeriod);
  const macd = values.map((_, i) => fast[i] - slow[i]);
  const signal = ema(macd, signalPeriod);

  return bars.map((_, i) => [macd[i] - signal[i]]);
}

/** Relative Vigor Index (iRVI). */
function rvi(bars, period) {
  const n = bars.length;
  const result = new Array(n).fill(null);

  for (let i = period + 2; i < n; i++) {
    let num = 0;
    let den = 0;

    for (let j = 0; j < period; j++) {
      const k = i - j;
      const closeOpen = (bars[k].c - bars[k].o) + 2 * (bars[k - 1].c - bars[k - 1].o) +
                        2 * (bars[k - 2].c - bars[k - 2].o) + (bars[k - 3].c - bars[k - 3].o);
      const highLow = (bars[k].h - bars[k].l) + 2 * (bars[k - 1].h - bars[k - 1].l) +
                      2 * (bars[k - 2].h - bars[k - 2].l) + (bars[k - 3].h - bars[k - 3].l);

      num += closeOpen;
      den += highLow;
    }

    result[i] = den !== 0 ? num / den : 0;
  }

  return result.map(value => [value]);
}

/**
 * Fractals upper and lower lines.
 *
 * A bar is an upper fractal when its high is higher than the highs of the two
 * bars before and the two bars after it (and not lower than the high two bars
 * back). The lower fractal is the mirror image for the lows. Bars without a
 * fractal get 0, which is what MetaTrader reports as well.
 */
function fractals(bars) {
  const n = bars.length;

  return bars.map((bar, i) => {
    let upper = 0;
    let lower = 0;

    if (i >= 2 && i <= n - 3) {
      if (bar.h > bars[i - 1].h && bar.h > bars[i + 1].h && bar.h > bars[i + 2].h && bar.h >= bars[i - 2].h) {
        upper = bar.h;
      }

      if (bar.l < bars[i - 1].l && bar.l < bars[i + 1].l && bar.l < bars[i + 2].l && bar.l <= bars[i - 2].l) {
        lower = bar.l;
      }
    }

    return [upper, lower];
  });
}

/**
 * Gator oscillator: the absolute distance between the Alligator jaw and teeth
 * (upper histogram) and between the teeth and lips (lower histogram, negated),
 * each with a colour buffer (0 = rising/green, 1 = falling/red).
 *
 * The framework reads the jaw/teeth/lips moving averages at the bar the line is
 * plotted on (i.e. `shift` bars back) and compares the histogram with the one
 * from the bar before that, so the colour is derived from the unshifted moving
 * averages. A moving average that has not been calculated yet counts as zero,
 * which is what MetaTrader's zero-filled buffers report.
 */
function gator(bars, params) {
  const values = priceSeries(bars, params.appliedPrice);
  const jaw = movingAverage(values, params.jawPeriod, params.method);
  const teeth = movingAverage(values, params.teethPeriod, params.method);
  const lips = movingAverage(values, params.lipsPeriod, params.method);
  const at = (series, i) => (i < 0 || series[i] === null ? 0 : series[i]);

  const upperAt = i => Math.abs(at(jaw, i - params.jawShift) - at(teeth, i - params.teethShift));
  const lowerAt = i => -Math.abs(at(teeth, i - params.teethShift) - at(lips, i - params.lipsShift));

  return bars.map((_, i) => {
    const upper = upperAt(i);
    const lower = lowerAt(i);
    const upperColor = upper > upperAt(i - 1) ? 0 : 1;
    const lowerColor = lower > lowerAt(i - 1) ? 0 : 1;

    return [upper, upperColor, lower, lowerColor];
  });
}

/**
 * Ichimoku Kinko Hyo: Tenkan-sen, Kijun-sen, Senkou Span A, Senkou Span B and
 * Chikou Span.
 *
 * The framework emulates MetaTrader's plot shift by reading the Senkou spans and
 * the Chikou span `kijun` bars back, so the value reported for bar `i` is the
 * one calculated for bar `i - kijun`.
 */
function ichimoku(bars, tenkan, kijun, senkouB) {
  const mid = (period, i) => {
    if (i < period - 1) {
      return null;
    }

    let highest = -Infinity;
    let lowest = Infinity;

    for (let j = i - period + 1; j <= i; j++) {
      highest = Math.max(highest, bars[j].h);
      lowest = Math.min(lowest, bars[j].l);
    }

    return (highest + lowest) / 2;
  };

  const tenkanSeries = bars.map((_, i) => mid(tenkan, i));
  const kijunSeries = bars.map((_, i) => mid(kijun, i));
  const senkouASeries = bars.map((_, i) =>
      tenkanSeries[i] === null || kijunSeries[i] === null ? null : (tenkanSeries[i] + kijunSeries[i]) / 2);
  const senkouBSeries = bars.map((_, i) => mid(senkouB, i));

  return bars.map((_, i) => [
    tenkanSeries[i],
    kijunSeries[i],
    i - kijun >= 0 ? senkouASeries[i - kijun] : null,
    i - kijun >= 0 ? senkouBSeries[i - kijun] : null,
    i - kijun >= 0 ? bars[i - kijun].c : null,
  ]);
}

/**
 * Fractal Adaptive Moving Average (FrAMA).
 *
 * The fractal dimension is derived from the high/low ranges of the last
 * `period` bars and of the `period` bars before them, and it drives the
 * smoothing factor. The first `2 * period - 1` bars are seeded with the applied
 * price, which is what the framework does.
 */
function frAMA(bars, period, price) {
  const values = priceSeries(bars, price);
  const n = bars.length;
  const result = new Array(n).fill(null);
  const log2 = Math.log(2);
  const start = 2 * period - 1;

  if (n <= start) {
    return result.map(() => [null]);
  }

  for (let i = 0; i <= start; i++) {
    result[i] = values[i];
  }

  for (let i = start; i < n; i++) {
    let hi1 = -Infinity;
    let lo1 = Infinity;
    let hi2 = -Infinity;
    let lo2 = Infinity;
    let hi3 = -Infinity;
    let lo3 = Infinity;

    for (let j = 0; j < period; j++) {
      hi1 = Math.max(hi1, bars[i - j].h);
      lo1 = Math.min(lo1, bars[i - j].l);
      hi2 = Math.max(hi2, bars[i - period - j].h);
      lo2 = Math.min(lo2, bars[i - period - j].l);
    }

    hi3 = Math.max(hi1, hi2);
    lo3 = Math.min(lo1, lo2);

    const n1 = (hi1 - lo1) / period;
    const n2 = (hi2 - lo2) / period;
    const n3 = (hi3 - lo3) / (2 * period);
    const d = (Math.log(n1 + n2) - Math.log(n3)) / log2;
    const alpha = Math.exp(-4.6 * (d - 1.0));

    result[i] = alpha * values[i] + (1 - alpha) * result[i - 1];
  }

  return result.map(value => [value]);
}

/**
 * Ultimate Oscillator.
 *
 * Buying pressure is the close minus the true low, averaged over the three
 * periods and divided by the matching ATR. The three ratios are weighted by
 * their `k` factors and scaled to 0..100.
 */
function ultimateOscillator(bars, fastPeriod, middlePeriod, slowPeriod, fastK, middleK, slowK) {
  const n = bars.length;
  const result = new Array(n).fill(null);
  const bp = new Array(n).fill(0);
  const tr = new Array(n).fill(0);
  const atrFast = atr(bars, fastPeriod).map(values => values[0]);
  const atrMiddle = atr(bars, middlePeriod).map(values => values[0]);
  const atrSlow = atr(bars, slowPeriod).map(values => values[0]);
  const divider = fastK + middleK + slowK;
  const maxPeriod = Math.max(fastPeriod, middlePeriod, slowPeriod);

  for (let i = 0; i < n; i++) {
    // The framework leaves the buying pressure of the very first bar at zero, and
    // the preliminary loop only fills the bars before the slow period, so the bar
    // at the slow period itself stays zero as well.
    const trueLow = i === 0 ? bars[0].l : Math.min(bars[i].l, bars[i - 1].c);
    bp[i] = i === 0 || i === slowPeriod ? 0 : bars[i].c - trueLow;
    tr[i] = i === 0 ? bars[0].h - bars[0].l
                    : Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c),
                               Math.abs(bars[i].l - bars[i - 1].c));
  }

  const sum = (values, period, i) => {
    let total = 0;

    for (let j = 0; j < period; j++) {
      total += values[i - j];
    }

    return total;
  };

  // The framework starts the main loop one bar after the slow period.
  for (let i = slowPeriod + 1; i < n; i++) {
    // While any of the ATRs has no value yet (or is zero), the framework keeps
    // the previous Ultimate Oscillator value.
    if (atrFast[i] === null || atrMiddle[i] === null || atrSlow[i] === null || atrFast[i] === 0 ||
        atrMiddle[i] === 0 || atrSlow[i] === 0) {
      result[i] = result[i - 1] ?? 0;
      continue;
    }

    const raw = fastK * (sum(bp, fastPeriod, i) / fastPeriod) / atrFast[i] +
                middleK * (sum(bp, middlePeriod, i) / middlePeriod) / atrMiddle[i] +
                slowK * (sum(bp, slowPeriod, i) / slowPeriod) / atrSlow[i];

    result[i] = (raw / divider) * 100;
  }

  return result.map(value => [value]);
}

/**
 * ZigZag Color: the ZigZag extremum line plus a colour buffer (0 = peak,
 * 1 = bottom). The framework exposes the peak, the bottom and the colour.
 */
function zigZagColor(bars, depth, deviation, backstep) {
  const n = bars.length;
  const peak = new Array(n).fill(0);
  const bottom = new Array(n).fill(0);
  const color = new Array(n).fill(0);
  const highMap = new Array(n).fill(0);
  const lowMap = new Array(n).fill(0);
  const highs = bars.map(bar => bar.h);
  const lows = bars.map(bar => bar.l);
  const EXTREMUM = 0;
  const PEAK = 1;
  const BOTTOM = -1;
  let lastHigh = 0;
  let lastLow = 0;
  let lastHighPos = 0;
  let lastLowPos = 0;
  let search = EXTREMUM;
  // The framework starts the search at bar `depth - 1` (unlike ZigZag, which
  // starts at `depth`).
  const start = depth - 1;

  for (let shift = start; shift < n; shift++) {
    let value = lows[lowestIndex(lows, depth, shift)];

    if (value === lastLow) {
      value = 0;
    } else {
      lastLow = value;

      if (lows[shift] - value > deviation * POINT) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          const previous = lowMap[shift - back];

          if (previous !== 0 && previous > value) {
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

      if (value - highs[shift] > deviation * POINT) {
        value = 0;
      } else {
        for (let back = backstep; back >= 1 && shift >= back; back--) {
          const previous = highMap[shift - back];

          if (previous !== 0 && previous < value) {
            highMap[shift - back] = 0;
          }
        }
      }
    }

    highMap[shift] = highs[shift] === value ? value : 0;
  }

  lastLow = 0;
  lastHigh = 0;

  for (let shift = start; shift < n; shift++) {
    switch (search) {
      case EXTREMUM:
        if (lastLow === 0 && lastHigh === 0) {
          if (highMap[shift] !== 0) {
            lastHigh = highs[shift];
            lastHighPos = shift;
            search = BOTTOM;
            peak[shift] = lastHigh;
            color[shift] = 0;
          }

          if (lowMap[shift] !== 0) {
            lastLow = lows[shift];
            lastLowPos = shift;
            search = PEAK;
            bottom[shift] = lastLow;
            color[shift] = 1;
          }
        }
        break;

      case PEAK:
        if (lowMap[shift] !== 0 && lowMap[shift] < lastLow && highMap[shift] === 0) {
          bottom[lastLowPos] = 0;
          lastLowPos = shift;
          lastLow = lowMap[shift];
          bottom[shift] = lastLow;
          color[shift] = 1;
        }

        if (highMap[shift] !== 0 && lowMap[shift] === 0) {
          lastHigh = highMap[shift];
          lastHighPos = shift;
          peak[shift] = lastHigh;
          color[shift] = 0;
          search = BOTTOM;
        }
        break;

      case BOTTOM:
        if (highMap[shift] !== 0 && highMap[shift] > lastHigh && lowMap[shift] === 0) {
          peak[lastHighPos] = 0;
          lastHighPos = shift;
          lastHigh = highMap[shift];
          peak[shift] = lastHigh;
          color[shift] = 0;
        }

        if (lowMap[shift] !== 0 && highMap[shift] === 0) {
          lastLow = lowMap[shift];
          lastLowPos = shift;
          bottom[shift] = lastLow;
          color[shift] = 1;
          search = PEAK;
        }
        break;
    }
  }

  return bars.map((_, i) => [peak[i], bottom[i], color[i]]);
}

/**
 * Bill Williams' Zone Trade (BW-ZoneTrade).
 *
 * The indicator exposes the bar's OHLC plus a colour: 0 (green) when both the
 * Accelerator and the Awesome Oscillator are rising, 1 (red) when both are
 * falling and 2 (grey) otherwise. The framework starts calculating at bar
 * `DATA_LIMIT` (100).
 */
function bwzt(bars) {
  const DATA_LIMIT = 100;
  const aoSeries = ao(bars).map(values => values[0]);
  const acSeries = ac(bars).map(values => values[0]);

  return bars.map((bar, i) => {
    if (i < DATA_LIMIT) {
      return [null, null, null, null, null];
    }

    let color = 2;

    if (acSeries[i] > acSeries[i - 1] && aoSeries[i] > aoSeries[i - 1]) {
      color = 0;
    }

    if (acSeries[i] < acSeries[i - 1] && aoSeries[i] < aoSeries[i - 1]) {
      color = 1;
    }

    return [bar.o, bar.h, bar.l, bar.c, color];
  });
}

/**
 * Relative Strength (RS): the bar-to-bar close change.
 *
 * Mode 0 is `close[shift] - close[shift + 1]`, mode 1 is its negation.
 */
function relativeStrength(bars) {
  return bars.map((_, i) => {
    if (i + 1 >= bars.length) {
      return [null, null];
    }

    const diff = bars[i].c - bars[i + 1].c;

    return [diff, -diff];
  });
}

/**
 * Demo indicator.
 *
 * A synthetic indicator used for testing: it reports `0.1 + 0.1 * barIndex`
 * where `barIndex` is the *current* (newest) bar index, so every bar reports
 * the same value. It has no MetaTrader counterpart, so the expected results are
 * a regression baseline of the framework's own output.
 */
function demo(bars) {
  const value = 0.1 + 0.1 * (bars.length - 1);

  return bars.map(() => [value]);
}

/**
 * OHLC indicator.
 *
 * The framework exposes the bar's close, open, high and low (in that order).
 * It has no MetaTrader counterpart, so the expected results are a regression
 * baseline of the framework's own output.
 */
function ohlc(bars) {
  return bars.map(bar => [bar.c, bar.o, bar.h, bar.l]);
}

/**
 * Universal indicator.
 *
 * A pass-through wrapper which forwards the value of one mode of its data
 * source, delayed by `shift_1` bars. The test attaches it to the candle
 * indicator, so `mode` indexes the candle's modes (0 = open, 1 = high,
 * 2 = low, 3 = close).
 */
function universal(bars, mode, shift1) {
  const source = bars.map(bar => [bar.o, bar.h, bar.l, bar.c]);

  return bars.map((_, i) => {
    const j = i - shift1;

    return [j < 0 ? null : source[j][mode]];
  });
}

/**
 * Price feeder.
 *
 * A synthetic indicator which replays a fixed array of prices. The test feeds
 * it the bar closes, so the expected results are the closes in the same order.
 */
function priceFeeder(bars) {
  return bars.map(bar => [bar.c]);
}

/**
 * Indicator specifications used by the test-data generator.
 *
 * `warmup` is the index of the first bar with a meaningful value. Bars before
 * it are marked as invalid in the expected results (MetaTrader leaves them
 * empty) and are skipped by the comparison, because the framework may already
 * report zeroes for them.
 *
 * `tail` (optional) is the number of newest bars without a value. It is used by
 * indicators whose output is only defined once enough future bars exist.
 */export const INDICATOR_SPECS = [
  {
    name: 'Indi_RSI',
    dir: 'Oscillator',
    modes: 1,
    scenarios: [
      { params: 'period = 14, applied price = PRICE_OPEN, shift = 0', warmup: 14, shift: 0,
        compute: bars => rsi(bars, 14, 'PRICE_OPEN').map(value => [value]) },
      { params: 'period = 21, applied price = PRICE_CLOSE, shift = 3', warmup: 24, shift: 3,
        compute: bars => rsi(bars, 21, 'PRICE_CLOSE').map(value => [value]) },
      { params: 'period = 7, applied price = PRICE_MEDIAN, shift = 8', warmup: 15, shift: 8,
        compute: bars => rsi(bars, 7, 'PRICE_MEDIAN').map(value => [value]) },
      { params: 'period = 28, applied price = PRICE_TYPICAL, shift = 14', warmup: 42, shift: 14,
        compute: bars => rsi(bars, 28, 'PRICE_TYPICAL').map(value => [value]) },
    ],
  },
  {
    name: 'Indi_MACD',
    dir: 'Oscillator',
    modes: 2,
    scenarios: [
      { params: 'fast EMA = 12, slow EMA = 26, signal = 9, applied price = PRICE_CLOSE, shift = 0', warmup: 0,
        shift: 0, compute: bars => macd(bars, 12, 26, 9, 'PRICE_CLOSE') },
      { params: 'fast EMA = 5, slow EMA = 35, signal = 5, applied price = PRICE_CLOSE, shift = 2', warmup: 2,
        shift: 2, compute: bars => macd(bars, 5, 35, 5, 'PRICE_CLOSE') },
      { params: 'fast EMA = 8, slow EMA = 21, signal = 5, applied price = PRICE_OPEN, shift = 7', warmup: 7,
        shift: 7, compute: bars => macd(bars, 8, 21, 5, 'PRICE_OPEN') },
      { params: 'fast EMA = 19, slow EMA = 39, signal = 9, applied price = PRICE_MEDIAN, shift = 13', warmup: 13,
        shift: 13, compute: bars => macd(bars, 19, 39, 9, 'PRICE_MEDIAN') },
    ],
  },
  {
    name: 'Indi_Stochastic',
    dir: 'Oscillator',
    modes: 2,
    scenarios: [
      { params: '%K period = 5, %D period = 3, slowing = 3, method = MODE_SMA, price field = STO_LOWHIGH, shift = 0',
        warmup: 6, shift: 0, compute: bars => stochastic(bars, 5, 3, 3, 'MODE_SMA', 'STO_LOWHIGH') },
      { params: '%K period = 14, %D period = 3, slowing = 3, method = MODE_SMA, price field = STO_LOWHIGH, shift = 4',
        warmup: 19, shift: 4, compute: bars => stochastic(bars, 14, 3, 3, 'MODE_SMA', 'STO_LOWHIGH') },
      { params: '%K period = 9, %D period = 5, slowing = 2, method = MODE_SMA, price field = STO_CLOSECLOSE, shift = 9',
        warmup: 14, shift: 9, compute: bars => stochastic(bars, 9, 5, 2, 'MODE_SMA', 'STO_CLOSECLOSE') },
      { params: '%K period = 21, %D period = 7, slowing = 4, method = MODE_SMA, price field = STO_LOWHIGH, shift = 15',
        warmup: 36, shift: 15, compute: bars => stochastic(bars, 21, 7, 4, 'MODE_SMA', 'STO_LOWHIGH') },
    ],
  },
  {
    name: 'Indi_WPR',
    dir: 'Oscillator',
    modes: 1,
    scenarios: [
      { params: 'period = 14, shift = 0', warmup: 13, shift: 0, compute: bars => wpr(bars, 14) },
      { params: 'period = 7, shift = 3', warmup: 9, shift: 3, compute: bars => wpr(bars, 7) },
      { params: 'period = 28, shift = 8', warmup: 35, shift: 8, compute: bars => wpr(bars, 28) },
      { params: 'period = 21, shift = 14', warmup: 34, shift: 14, compute: bars => wpr(bars, 21) },
    ],
  },
  {
    name: 'Indi_AppliedPrice',
    dir: 'Price',
    modes: 1,
    scenarios: [
      { params: 'applied price = PRICE_OPEN, shift = 0', warmup: 0, shift: 0,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_OPEN')]) },
      { params: 'applied price = PRICE_CLOSE, shift = 2', warmup: 2, shift: 2,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_CLOSE')]) },
      { params: 'applied price = PRICE_HIGH, shift = 7', warmup: 7, shift: 7,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_HIGH')]) },
      { params: 'applied price = PRICE_LOW, shift = 14', warmup: 14, shift: 14,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_LOW')]) },
    ],
  },
  {
    name: 'Indi_Price',
    dir: 'Price',
    modes: 1,
    scenarios: [
      { params: 'applied price = PRICE_TYPICAL, shift = 0', warmup: 0, shift: 0,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_TYPICAL')]) },
      { params: 'applied price = PRICE_OPEN, shift = 2', warmup: 2, shift: 2,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_OPEN')]) },
      { params: 'applied price = PRICE_CLOSE, shift = 7', warmup: 7, shift: 7,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_CLOSE')]) },
      { params: 'applied price = PRICE_WEIGHTED, shift = 14', warmup: 14, shift: 14,
        compute: bars => bars.map(bar => [appliedPrice(bar, 'PRICE_WEIGHTED')]) },
    ],
  },
  {
    name: 'Indi_Alligator',
    dir: 'PriceMulti',
    modes: 3,
    scenarios: [
      { params: 'jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 0',
        warmup: 20, shift: 0, compute: bars => alligator(bars, {
          jawPeriod: 13, jawShift: 8, teethPeriod: 8, teethShift: 5, lipsPeriod: 5, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 3',
        warmup: 23, shift: 3, compute: bars => alligator(bars, {
          jawPeriod: 13, jawShift: 8, teethPeriod: 8, teethShift: 5, lipsPeriod: 5, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 21/8, teeth = 13/5, lips = 8/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 8',
        warmup: 36, shift: 8, compute: bars => alligator(bars, {
          jawPeriod: 21, jawShift: 8, teethPeriod: 13, teethShift: 5, lipsPeriod: 8, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 34/8, teeth = 21/5, lips = 13/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 14',
        warmup: 56, shift: 14, compute: bars => alligator(bars, {
          jawPeriod: 34, jawShift: 8, teethPeriod: 21, teethShift: 5, lipsPeriod: 13, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
    ],
  },
  {
    name: 'Indi_Bands',
    dir: 'PriceRange',
    modes: 3,
    scenarios: [
      { params: 'period = 20, deviation = 2.0, bands shift = 0, applied price = PRICE_OPEN, shift = 0',
        warmup: 19, shift: 0, compute: bars => bands(bars, 20, 2.0, 'PRICE_OPEN') },
      { params: 'period = 10, deviation = 1.5, bands shift = 0, applied price = PRICE_CLOSE, shift = 2',
        warmup: 11, shift: 2, compute: bars => bands(bars, 10, 1.5, 'PRICE_CLOSE') },
      { params: 'period = 30, deviation = 2.5, bands shift = 0, applied price = PRICE_MEDIAN, shift = 7',
        warmup: 36, shift: 7, compute: bars => bands(bars, 30, 2.5, 'PRICE_MEDIAN') },
      { params: 'period = 50, deviation = 3.0, bands shift = 0, applied price = PRICE_TYPICAL, shift = 14',
        warmup: 63, shift: 14, compute: bars => bands(bars, 50, 3.0, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_Envelopes',
    dir: 'PriceRange',
    modes: 2,
    scenarios: [
      { params: 'MA period = 13, MA shift = 0, method = MODE_SMA, applied price = PRICE_OPEN, deviation = 0.05, shift = 0',
        warmup: 13, shift: 0, compute: bars => envelopes(bars, 13, 'MODE_SMA', 'PRICE_OPEN', 0.05) },
      { params: 'MA period = 7, MA shift = 0, method = MODE_EMA, applied price = PRICE_CLOSE, deviation = 0.02, shift = 2',
        warmup: 9, shift: 2, compute: bars => envelopes(bars, 7, 'MODE_EMA', 'PRICE_CLOSE', 0.02) },
      { params: 'MA period = 21, MA shift = 0, method = MODE_SMMA, applied price = PRICE_MEDIAN, deviation = 0.1, shift = 7',
        warmup: 28, shift: 7, compute: bars => envelopes(bars, 21, 'MODE_SMMA', 'PRICE_MEDIAN', 0.1) },
      { params: 'MA period = 34, MA shift = 0, method = MODE_LWMA, applied price = PRICE_TYPICAL, deviation = 0.15, shift = 14',
        warmup: 48, shift: 14, compute: bars => envelopes(bars, 34, 'MODE_LWMA', 'PRICE_TYPICAL', 0.15) },
    ],
  },
  {
    name: 'Indi_Pivot',
    dir: 'PriceRange',
    modes: 9,
    scenarios: [
      { params: 'method = PP_CLASSIC, shift = 0', warmup: 0, shift: 0, compute: bars => pivot(bars, 'PP_CLASSIC') },
      { params: 'method = PP_FIBONACCI, shift = 2', warmup: 2, shift: 2, compute: bars => pivot(bars, 'PP_FIBONACCI') },
      { params: 'method = PP_CAMARILLA, shift = 7', warmup: 7, shift: 7, compute: bars => pivot(bars, 'PP_CAMARILLA') },
      { params: 'method = PP_WOODIE, shift = 14', warmup: 14, shift: 14, compute: bars => pivot(bars, 'PP_WOODIE') },
    ],
  },
  {
    name: 'Indi_SAR',
    dir: 'PriceRange',
    modes: 1,
    scenarios: [
      { params: 'step = 0.02, maximum = 0.2, shift = 0', warmup: 0, shift: 0, compute: bars => sar(bars, 0.02, 0.2) },
      { params: 'step = 0.01, maximum = 0.1, shift = 2', warmup: 2, shift: 2, compute: bars => sar(bars, 0.01, 0.1) },
      { params: 'step = 0.05, maximum = 0.5, shift = 7', warmup: 7, shift: 7, compute: bars => sar(bars, 0.05, 0.5) },
      { params: 'step = 0.03, maximum = 0.3, shift = 14', warmup: 14, shift: 14, compute: bars => sar(bars, 0.03, 0.3) },
    ],
  },
  {
    name: 'Indi_ASI',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'MPC = 300, shift = 0', warmup: 0, shift: 0, compute: bars => asi(bars, 300) },
      { params: 'MPC = 100, shift = 2', warmup: 2, shift: 2, compute: bars => asi(bars, 100) },
      { params: 'MPC = 500, shift = 7', warmup: 7, shift: 7, compute: bars => asi(bars, 500) },
      { params: 'MPC = 1000, shift = 14', warmup: 14, shift: 14, compute: bars => asi(bars, 1000) },
    ],
  },
  {
    name: 'Indi_CHV',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'smooth period = 10, CHV period = 10, smooth method = CHV_SMOOTH_METHOD_EMA, shift = 0',
        warmup: 18, shift: 0, compute: bars => chv(bars, 10, 10, 'MODE_EMA') },
      { params: 'smooth period = 5, CHV period = 5, smooth method = CHV_SMOOTH_METHOD_SMA, shift = 2',
        warmup: 8, shift: 2, compute: bars => chv(bars, 5, 5, 'MODE_SMA') },
      { params: 'smooth period = 14, CHV period = 7, smooth method = CHV_SMOOTH_METHOD_EMA, shift = 7',
        warmup: 19, shift: 7, compute: bars => chv(bars, 14, 7, 'MODE_EMA') },
      { params: 'smooth period = 21, CHV period = 14, smooth method = CHV_SMOOTH_METHOD_SMA, shift = 14',
        warmup: 33, shift: 14, compute: bars => chv(bars, 21, 14, 'MODE_SMA') },
    ],
  },
  {
    name: 'Indi_DetrendedPrice',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 12, applied price = PRICE_CLOSE, shift = 0', warmup: 11, shift: 0,
        compute: bars => detrendedPrice(bars, 12, 'PRICE_CLOSE') },
      { params: 'period = 6, applied price = PRICE_OPEN, shift = 2', warmup: 7, shift: 2,
        compute: bars => detrendedPrice(bars, 6, 'PRICE_OPEN') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 27, shift: 7,
        compute: bars => detrendedPrice(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 47, shift: 14,
        compute: bars => detrendedPrice(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_MassIndex',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'EMA period = 9, second EMA period = 9, sum period = 25, shift = 0', warmup: 40, shift: 0,
        compute: bars => massIndex(bars, 9, 9, 25) },
      { params: 'EMA period = 5, second EMA period = 5, sum period = 10, shift = 2', warmup: 17, shift: 2,
        compute: bars => massIndex(bars, 5, 5, 10) },
      { params: 'EMA period = 12, second EMA period = 12, sum period = 20, shift = 7', warmup: 41, shift: 7,
        compute: bars => massIndex(bars, 12, 12, 20) },
      { params: 'EMA period = 21, second EMA period = 21, sum period = 30, shift = 14', warmup: 69, shift: 14,
        compute: bars => massIndex(bars, 21, 21, 30) },
    ],
  },
  {
    name: 'Indi_PriceChannel',
    dir: '',
    modes: 3,
    scenarios: [
      { params: 'period = 22, shift = 0', warmup: 21, shift: 0, compute: bars => priceChannel(bars, 22) },
      { params: 'period = 10, shift = 2', warmup: 11, shift: 2, compute: bars => priceChannel(bars, 10) },
      { params: 'period = 34, shift = 7', warmup: 40, shift: 7, compute: bars => priceChannel(bars, 34) },
      { params: 'period = 50, shift = 14', warmup: 63, shift: 14, compute: bars => priceChannel(bars, 50) },
    ],
  },
  {
    name: 'Indi_PriceVolumeTrend',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'applied volume = VOLUME_TICK, shift = 0', warmup: 0, shift: 0,
        compute: (bars, volume) => priceVolumeTrend(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 2', warmup: 2, shift: 2,
        compute: (bars, volume) => priceVolumeTrend(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 7', warmup: 7, shift: 7,
        compute: (bars, volume) => priceVolumeTrend(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 14', warmup: 14, shift: 14,
        compute: (bars, volume) => priceVolumeTrend(bars, volume) },
    ],
  },
  {
    name: 'Indi_RateOfChange',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 12, applied price = PRICE_CLOSE, shift = 0', warmup: 12, shift: 0,
        compute: bars => rateOfChange(bars, 12, 'PRICE_CLOSE') },
      { params: 'period = 5, applied price = PRICE_OPEN, shift = 2', warmup: 7, shift: 2,
        compute: bars => rateOfChange(bars, 5, 'PRICE_OPEN') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 28, shift: 7,
        compute: bars => rateOfChange(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 48, shift: 14,
        compute: bars => rateOfChange(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_VROC',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 25, applied volume = VOLUME_TICK, shift = 0', warmup: 24, shift: 0,
        compute: (bars, volume) => vroc(bars, 25, volume) },
      { params: 'period = 10, applied volume = VOLUME_TICK, shift = 2', warmup: 11, shift: 2,
        compute: (bars, volume) => vroc(bars, 10, volume) },
      { params: 'period = 34, applied volume = VOLUME_TICK, shift = 7', warmup: 40, shift: 7,
        compute: (bars, volume) => vroc(bars, 34, volume) },
      { params: 'period = 50, applied volume = VOLUME_TICK, shift = 14', warmup: 63, shift: 14,
        compute: (bars, volume) => vroc(bars, 50, volume) },
    ],
  },
  {
    name: 'Indi_Volumes',
    dir: '',
    modes: 2,
    scenarios: [
      { params: 'applied volume = VOLUME_TICK, shift = 0', warmup: 0, shift: 0,
        compute: (bars, volume) => volumes(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 2', warmup: 2, shift: 2,
        compute: (bars, volume) => volumes(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 7', warmup: 7, shift: 7,
        compute: (bars, volume) => volumes(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 14', warmup: 14, shift: 14,
        compute: (bars, volume) => volumes(bars, volume) },
    ],
  },
  {
    name: 'Indi_WilliamsAD',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: bars => williamsAD(bars) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: bars => williamsAD(bars) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: bars => williamsAD(bars) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: bars => williamsAD(bars) },
    ],
  },
  {
    name: 'Indi_ZigZag',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'depth = 12, deviation = 5, backstep = 3, shift = 0', warmup: 0, shift: 0,
        compute: bars => zigzag(bars, 12, 5, 3) },
      { params: 'depth = 5, deviation = 3, backstep = 2, shift = 2', warmup: 2, shift: 2,
        compute: bars => zigzag(bars, 5, 3, 2) },
      { params: 'depth = 21, deviation = 8, backstep = 5, shift = 7', warmup: 7, shift: 7,
        compute: bars => zigzag(bars, 21, 8, 5) },
      { params: 'depth = 34, deviation = 12, backstep = 8, shift = 14', warmup: 14, shift: 14,
        compute: bars => zigzag(bars, 34, 12, 8) },
    ],
  },
  {
    name: 'Indi_AMA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 10, fast period = 2, slow period = 30, AMA shift = 0, applied price = PRICE_OPEN, shift = 0',
        warmup: 9, shift: 0, compute: bars => ama(bars, 10, 2, 30, 'PRICE_OPEN') },
      { params: 'period = 5, fast period = 2, slow period = 20, AMA shift = 0, applied price = PRICE_CLOSE, shift = 2',
        warmup: 4, shift: 2, compute: bars => ama(bars, 5, 2, 20, 'PRICE_CLOSE') },
      { params: 'period = 21, fast period = 3, slow period = 40, AMA shift = 0, applied price = PRICE_MEDIAN, shift = 7',
        warmup: 20, shift: 7, compute: bars => ama(bars, 21, 3, 40, 'PRICE_MEDIAN') },
      { params: 'period = 34, fast period = 4, slow period = 60, AMA shift = 0, applied price = PRICE_TYPICAL, shift = 14',
        warmup: 33, shift: 14, compute: bars => ama(bars, 34, 4, 60, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_CCI',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, applied price = PRICE_OPEN, shift = 0', warmup: 13, shift: 0,
        compute: bars => cci(bars, 14, 'PRICE_OPEN') },
      { params: 'period = 20, applied price = PRICE_CLOSE, shift = 2', warmup: 21, shift: 2,
        compute: bars => cci(bars, 20, 'PRICE_CLOSE') },
      { params: 'period = 7, applied price = PRICE_MEDIAN, shift = 7', warmup: 13, shift: 7,
        compute: bars => cci(bars, 7, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 47, shift: 14,
        compute: bars => cci(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_Momentum',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 12, applied price = PRICE_OPEN, shift = 0', warmup: 12, shift: 0,
        compute: bars => momentum(bars, 12, 'PRICE_OPEN') },
      { params: 'period = 5, applied price = PRICE_CLOSE, shift = 2', warmup: 7, shift: 2,
        compute: bars => momentum(bars, 5, 'PRICE_CLOSE') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 28, shift: 7,
        compute: bars => momentum(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 48, shift: 14,
        compute: bars => momentum(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_DEMA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, MA shift = 0, applied price = PRICE_CLOSE, shift = 0', warmup: 26, shift: 0,
        compute: bars => dema(bars, 14, 'PRICE_CLOSE') },
      { params: 'period = 7, MA shift = 0, applied price = PRICE_OPEN, shift = 2', warmup: 14, shift: 2,
        compute: bars => dema(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, MA shift = 0, applied price = PRICE_MEDIAN, shift = 7', warmup: 47, shift: 7,
        compute: bars => dema(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, MA shift = 0, applied price = PRICE_TYPICAL, shift = 14', warmup: 80, shift: 14,
        compute: bars => dema(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_TEMA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, TEMA shift = 0, applied price = PRICE_CLOSE, shift = 0', warmup: 39, shift: 0,
        compute: bars => tema(bars, 14, 'PRICE_CLOSE') },
      { params: 'period = 7, TEMA shift = 0, applied price = PRICE_OPEN, shift = 2', warmup: 20, shift: 2,
        compute: bars => tema(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, TEMA shift = 0, applied price = PRICE_MEDIAN, shift = 7', warmup: 67, shift: 7,
        compute: bars => tema(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, TEMA shift = 0, applied price = PRICE_TYPICAL, shift = 14', warmup: 113, shift: 14,
        compute: bars => tema(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_TRIX',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, applied price = PRICE_CLOSE, shift = 0', warmup: 39, shift: 0,
        compute: bars => trix(bars, 14, 'PRICE_CLOSE') },
      { params: 'period = 7, applied price = PRICE_OPEN, shift = 2', warmup: 20, shift: 2,
        compute: bars => trix(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 67, shift: 7,
        compute: bars => trix(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 113, shift: 14,
        compute: bars => trix(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_StdDev',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'MA period = 13, MA shift = 0, method = MODE_SMA, applied price = PRICE_OPEN, shift = 0',
        warmup: 12, shift: 0, compute: bars => stdDev(bars, 13, 0, 'PRICE_OPEN') },
      { params: 'MA period = 7, MA shift = 0, method = MODE_SMA, applied price = PRICE_CLOSE, shift = 2',
        warmup: 8, shift: 2, compute: bars => stdDev(bars, 7, 0, 'PRICE_CLOSE') },
      { params: 'MA period = 21, MA shift = 0, method = MODE_SMA, applied price = PRICE_MEDIAN, shift = 7',
        warmup: 27, shift: 7, compute: bars => stdDev(bars, 21, 0, 'PRICE_MEDIAN') },
      { params: 'MA period = 34, MA shift = 0, method = MODE_SMA, applied price = PRICE_TYPICAL, shift = 14',
        warmup: 47, shift: 14, compute: bars => stdDev(bars, 34, 0, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_HeikenAshi',
    dir: '',
    modes: 4,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: bars => heikenAshi(bars) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: bars => heikenAshi(bars) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: bars => heikenAshi(bars) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: bars => heikenAshi(bars) },
    ],
  },
  {
    name: 'Indi_CHO',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'fast MA = 3, slow MA = 10, method = MODE_EMA, volume = VOLUME_TICK, shift = 0',
        warmup: 9, shift: 0, compute: (bars, volume) => cho(bars, 3, 10, 'MODE_EMA', volume) },
      { params: 'fast MA = 5, slow MA = 20, method = MODE_SMA, volume = VOLUME_TICK, shift = 2',
        warmup: 21, shift: 2, compute: (bars, volume) => cho(bars, 5, 20, 'MODE_SMA', volume) },
      { params: 'fast MA = 3, slow MA = 10, method = MODE_SMMA, volume = VOLUME_TICK, shift = 7',
        warmup: 16, shift: 7, compute: (bars, volume) => cho(bars, 3, 10, 'MODE_SMMA', volume) },
      { params: 'fast MA = 5, slow MA = 20, method = MODE_LWMA, volume = VOLUME_TICK, shift = 14',
        warmup: 33, shift: 14, compute: (bars, volume) => cho(bars, 5, 20, 'MODE_LWMA', volume) },
    ],
  },
  {
    name: 'Indi_VIDYA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'CMO period = 9, MA period = 14, VIDYA shift = 0, applied price = PRICE_CLOSE, shift = 0',
        warmup: 22, shift: 0, compute: bars => vidya(bars, 9, 14, 'PRICE_CLOSE') },
      { params: 'CMO period = 5, MA period = 7, VIDYA shift = 0, applied price = PRICE_OPEN, shift = 2',
        warmup: 13, shift: 2, compute: bars => vidya(bars, 5, 7, 'PRICE_OPEN') },
      { params: 'CMO period = 14, MA period = 21, VIDYA shift = 0, applied price = PRICE_MEDIAN, shift = 7',
        warmup: 41, shift: 7, compute: bars => vidya(bars, 14, 21, 'PRICE_MEDIAN') },
      { params: 'CMO period = 21, MA period = 34, VIDYA shift = 0, applied price = PRICE_TYPICAL, shift = 14',
        warmup: 68, shift: 14, compute: bars => vidya(bars, 21, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_ADXW',
    dir: '',
    modes: 3,
    scenarios: [
      { params: 'period = 14, applied price = PRICE_TYPICAL, shift = 0', warmup: 14, shift: 0,
        compute: bars => adxw(bars, 14) },
      { params: 'period = 7, applied price = PRICE_TYPICAL, shift = 2', warmup: 9, shift: 2,
        compute: bars => adxw(bars, 7) },
      { params: 'period = 21, applied price = PRICE_TYPICAL, shift = 7', warmup: 28, shift: 7,
        compute: bars => adxw(bars, 21) },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 48, shift: 14,
        compute: bars => adxw(bars, 34) },
    ],
  },
  {
    name: 'Indi_AD',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: (bars, volume) => ad(bars, volume) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: (bars, volume) => ad(bars, volume) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: (bars, volume) => ad(bars, volume) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: (bars, volume) => ad(bars, volume) },
    ],
  },
  {
    name: 'Indi_OBV',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'applied volume = VOLUME_TICK, shift = 0', warmup: 0, shift: 0,
        compute: (bars, volume) => obv(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 2', warmup: 2, shift: 2,
        compute: (bars, volume) => obv(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 7', warmup: 7, shift: 7,
        compute: (bars, volume) => obv(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 14', warmup: 14, shift: 14,
        compute: (bars, volume) => obv(bars, volume) },
    ],
  },
  {
    name: 'Indi_Force',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 13, method = MODE_SMA, applied price = PRICE_CLOSE, shift = 0', warmup: 12, shift: 0,
        compute: (bars, volume) => force(bars, 13, 'MODE_SMA', 'PRICE_CLOSE', volume) },
      { params: 'period = 7, method = MODE_EMA, applied price = PRICE_OPEN, shift = 2', warmup: 8, shift: 2,
        compute: (bars, volume) => force(bars, 7, 'MODE_EMA', 'PRICE_OPEN', volume) },
      { params: 'period = 21, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 7', warmup: 27, shift: 7,
        compute: (bars, volume) => force(bars, 21, 'MODE_SMMA', 'PRICE_MEDIAN', volume) },
      { params: 'period = 34, method = MODE_LWMA, applied price = PRICE_TYPICAL, shift = 14', warmup: 47, shift: 14,
        compute: (bars, volume) => force(bars, 34, 'MODE_LWMA', 'PRICE_TYPICAL', volume) },
    ],
  },
  {
    name: 'Indi_BWMFI',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'applied volume = VOLUME_TICK, shift = 0', warmup: 0, shift: 0,
        compute: (bars, volume) => bwMFI(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 2', warmup: 2, shift: 2,
        compute: (bars, volume) => bwMFI(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 7', warmup: 7, shift: 7,
        compute: (bars, volume) => bwMFI(bars, volume) },
      { params: 'applied volume = VOLUME_TICK, shift = 14', warmup: 14, shift: 14,
        compute: (bars, volume) => bwMFI(bars, volume) },
    ],
  },
  {
    name: 'Indi_BearsPower',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 13, applied price = PRICE_CLOSE, shift = 0', warmup: 12, shift: 0,
        compute: bars => bearsPower(bars, 13, 'PRICE_CLOSE') },
      { params: 'period = 7, applied price = PRICE_OPEN, shift = 2', warmup: 8, shift: 2,
        compute: bars => bearsPower(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 27, shift: 7,
        compute: bars => bearsPower(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 47, shift: 14,
        compute: bars => bearsPower(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_BullsPower',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 13, applied price = PRICE_CLOSE, shift = 0', warmup: 12, shift: 0,
        compute: bars => bullsPower(bars, 13, 'PRICE_CLOSE') },
      { params: 'period = 7, applied price = PRICE_OPEN, shift = 2', warmup: 8, shift: 2,
        compute: bars => bullsPower(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, applied price = PRICE_MEDIAN, shift = 7', warmup: 27, shift: 7,
        compute: bars => bullsPower(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 47, shift: 14,
        compute: bars => bullsPower(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_DeMarker',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, shift = 0', warmup: 14, shift: 0, compute: bars => deMarker(bars, 14) },
      { params: 'period = 7, shift = 2', warmup: 9, shift: 2, compute: bars => deMarker(bars, 7) },
      { params: 'period = 21, shift = 7', warmup: 28, shift: 7, compute: bars => deMarker(bars, 21) },
      { params: 'period = 34, shift = 14', warmup: 48, shift: 14, compute: bars => deMarker(bars, 34) },
    ],
  },
  {
    name: 'Indi_OsMA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'fast EMA = 12, slow EMA = 26, signal = 9, applied price = PRICE_CLOSE, shift = 0', warmup: 0,
        shift: 0, compute: bars => osMA(bars, 12, 26, 9, 'PRICE_CLOSE') },
      { params: 'fast EMA = 5, slow EMA = 35, signal = 5, applied price = PRICE_OPEN, shift = 2', warmup: 2,
        shift: 2, compute: bars => osMA(bars, 5, 35, 5, 'PRICE_OPEN') },
      { params: 'fast EMA = 21, slow EMA = 55, signal = 13, applied price = PRICE_MEDIAN, shift = 7', warmup: 7,
        shift: 7, compute: bars => osMA(bars, 21, 55, 13, 'PRICE_MEDIAN') },
      { params: 'fast EMA = 34, slow EMA = 89, signal = 21, applied price = PRICE_TYPICAL, shift = 14', warmup: 14,
        shift: 14, compute: bars => osMA(bars, 34, 89, 21, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_RVI',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 10, shift = 0', warmup: 16, shift: 0, compute: bars => rvi(bars, 10) },
      { params: 'period = 5, shift = 2', warmup: 13, shift: 2, compute: bars => rvi(bars, 5) },
      { params: 'period = 21, shift = 7', warmup: 34, shift: 7, compute: bars => rvi(bars, 21) },
      { params: 'period = 34, shift = 14', warmup: 54, shift: 14, compute: bars => rvi(bars, 34) },
    ],
  },
  {
    name: 'Indi_ATR',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, shift = 0', warmup: 13, shift: 0, compute: bars => atr(bars, 14) },
      { params: 'period = 7, shift = 2', warmup: 8, shift: 2, compute: bars => atr(bars, 7) },
      { params: 'period = 21, shift = 7', warmup: 27, shift: 7, compute: bars => atr(bars, 21) },
      { params: 'period = 34, shift = 14', warmup: 47, shift: 14, compute: bars => atr(bars, 34) },
    ],
  },
  {
    name: 'Indi_ADX',
    dir: '',
    modes: 3,
    scenarios: [
      { params: 'period = 14, applied price = PRICE_TYPICAL, shift = 0', warmup: 27, shift: 0,
        compute: bars => adx(bars, 14) },
      { params: 'period = 7, applied price = PRICE_TYPICAL, shift = 2', warmup: 15, shift: 2,
        compute: bars => adx(bars, 7) },
      { params: 'period = 21, applied price = PRICE_TYPICAL, shift = 7', warmup: 48, shift: 7,
        compute: bars => adx(bars, 21) },
      { params: 'period = 34, applied price = PRICE_TYPICAL, shift = 14', warmup: 81, shift: 14,
        compute: bars => adx(bars, 34) },
    ],
  },
  {
    name: 'Indi_MFI',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, applied volume = VOLUME_TICK, shift = 0', warmup: 14, shift: 0,
        compute: (bars, volume) => mfi(bars, 14, volume) },
      { params: 'period = 7, applied volume = VOLUME_TICK, shift = 2', warmup: 9, shift: 2,
        compute: (bars, volume) => mfi(bars, 7, volume) },
      { params: 'period = 21, applied volume = VOLUME_TICK, shift = 7', warmup: 28, shift: 7,
        compute: (bars, volume) => mfi(bars, 21, volume) },
      { params: 'period = 34, applied volume = VOLUME_TICK, shift = 14', warmup: 48, shift: 14,
        compute: (bars, volume) => mfi(bars, 34, volume) },
    ],
  },
  {
    name: 'Indi_AO',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 33, shift: 0, compute: bars => ao(bars) },
      { params: 'no parameters, shift = 2', warmup: 35, shift: 2, compute: bars => ao(bars) },
      { params: 'no parameters, shift = 7', warmup: 40, shift: 7, compute: bars => ao(bars) },
      { params: 'no parameters, shift = 14', warmup: 47, shift: 14, compute: bars => ao(bars) },
    ],
  },
  {
    name: 'Indi_AC',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 37, shift: 0, compute: bars => ac(bars) },
      { params: 'no parameters, shift = 2', warmup: 39, shift: 2, compute: bars => ac(bars) },
      { params: 'no parameters, shift = 7', warmup: 44, shift: 7, compute: bars => ac(bars) },
      { params: 'no parameters, shift = 14', warmup: 51, shift: 14, compute: bars => ac(bars) },
    ],
  },
  {
    name: 'Indi_Fractals',
    dir: '',
    modes: 2,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: bars => fractals(bars) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: bars => fractals(bars) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: bars => fractals(bars) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: bars => fractals(bars) },
    ],
  },
  {
    name: 'Indi_Gator',
    dir: '',
    modes: 4,
    scenarios: [
      { params: 'jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 0',
        warmup: 20, shift: 0, compute: bars => gator(bars, {
          jawPeriod: 13, jawShift: 8, teethPeriod: 8, teethShift: 5, lipsPeriod: 5, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 2',
        warmup: 22, shift: 2, compute: bars => gator(bars, {
          jawPeriod: 13, jawShift: 8, teethPeriod: 8, teethShift: 5, lipsPeriod: 5, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 21/8, teeth = 13/5, lips = 8/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 7',
        warmup: 35, shift: 7, compute: bars => gator(bars, {
          jawPeriod: 21, jawShift: 8, teethPeriod: 13, teethShift: 5, lipsPeriod: 8, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
      { params: 'jaw = 34/8, teeth = 21/5, lips = 13/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 14',
        warmup: 55, shift: 14, compute: bars => gator(bars, {
          jawPeriod: 34, jawShift: 8, teethPeriod: 21, teethShift: 5, lipsPeriod: 13, lipsShift: 3,
          method: 'MODE_SMMA', appliedPrice: 'PRICE_MEDIAN' }) },
    ],
  },
  {
    name: 'Indi_Ichimoku',
    dir: '',
    modes: 5,
    scenarios: [
      // The indicator's `shift` is applied by the framework itself (Tenkan-sen and
      // Kijun-sen are read `shift` bars back, the Senkou spans and the Chikou span
      // `shift + kijun` bars back), so the scenarios vary the periods instead of
      // the shift to keep the reference series unshifted.
      { params: 'Tenkan-sen = 9, Kijun-sen = 26, Senkou Span B = 52, shift = 0', warmup: 77, shift: 0,
        compute: bars => ichimoku(bars, 9, 26, 52) },
      { params: 'Tenkan-sen = 5, Kijun-sen = 13, Senkou Span B = 26, shift = 0', warmup: 38, shift: 0,
        compute: bars => ichimoku(bars, 5, 13, 26) },
      { params: 'Tenkan-sen = 7, Kijun-sen = 21, Senkou Span B = 42, shift = 0', warmup: 62, shift: 0,
        compute: bars => ichimoku(bars, 7, 21, 42) },
      { params: 'Tenkan-sen = 13, Kijun-sen = 34, Senkou Span B = 68, shift = 0', warmup: 101, shift: 0,
        compute: bars => ichimoku(bars, 13, 34, 68) },
    ],
  },
  {
    name: 'Indi_FractalAdaptiveMA',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'period = 14, FrAMA shift = 0, applied price = PRICE_CLOSE, shift = 0', warmup: 27, shift: 0,
        compute: bars => frAMA(bars, 14, 'PRICE_CLOSE') },
      { params: 'period = 7, FrAMA shift = 0, applied price = PRICE_OPEN, shift = 2', warmup: 15, shift: 2,
        compute: bars => frAMA(bars, 7, 'PRICE_OPEN') },
      { params: 'period = 21, FrAMA shift = 0, applied price = PRICE_MEDIAN, shift = 7', warmup: 48, shift: 7,
        compute: bars => frAMA(bars, 21, 'PRICE_MEDIAN') },
      { params: 'period = 34, FrAMA shift = 0, applied price = PRICE_TYPICAL, shift = 14', warmup: 81, shift: 14,
        compute: bars => frAMA(bars, 34, 'PRICE_TYPICAL') },
    ],
  },
  {
    name: 'Indi_UltimateOscillator',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'fast = 7, middle = 14, slow = 28, fast k = 4, middle k = 2, slow k = 1, shift = 0', warmup: 28,
        shift: 0, compute: bars => ultimateOscillator(bars, 7, 14, 28, 4, 2, 1) },
      { params: 'fast = 5, middle = 10, slow = 20, fast k = 4, middle k = 2, slow k = 1, shift = 2', warmup: 22,
        shift: 2, compute: bars => ultimateOscillator(bars, 5, 10, 20, 4, 2, 1) },
      { params: 'fast = 10, middle = 20, slow = 40, fast k = 3, middle k = 2, slow k = 1, shift = 7', warmup: 47,
        shift: 7, compute: bars => ultimateOscillator(bars, 10, 20, 40, 3, 2, 1) },
      { params: 'fast = 14, middle = 28, slow = 56, fast k = 2, middle k = 2, slow k = 2, shift = 14', warmup: 70,
        shift: 14, compute: bars => ultimateOscillator(bars, 14, 28, 56, 2, 2, 2) },
    ],
  },
  {
    name: 'Indi_ZigZagColor',
    dir: '',
    modes: 3,
    scenarios: [
      { params: 'depth = 12, deviation = 5, backstep = 3, shift = 0', warmup: 0, shift: 0,
        compute: bars => zigZagColor(bars, 12, 5, 3) },
      { params: 'depth = 5, deviation = 3, backstep = 2, shift = 2', warmup: 2, shift: 2,
        compute: bars => zigZagColor(bars, 5, 3, 2) },
      { params: 'depth = 21, deviation = 8, backstep = 5, shift = 7', warmup: 7, shift: 7,
        compute: bars => zigZagColor(bars, 21, 8, 5) },
      { params: 'depth = 34, deviation = 12, backstep = 8, shift = 14', warmup: 14, shift: 14,
        compute: bars => zigZagColor(bars, 34, 12, 8) },
    ],
  },
  {
    name: 'Indi_BWZT',
    dir: '',
    modes: 5,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 100, shift: 0, compute: bars => bwzt(bars) },
      { params: 'no parameters, shift = 2', warmup: 102, shift: 2, compute: bars => bwzt(bars) },
      { params: 'no parameters, shift = 7', warmup: 107, shift: 7, compute: bars => bwzt(bars) },
      { params: 'no parameters, shift = 14', warmup: 114, shift: 14, compute: bars => bwzt(bars) },
    ],
  },
  {
    name: 'Indi_RS',
    dir: '',
    modes: 2,
    scenarios: [
      { params: 'applied volume = VOLUME_TICK, shift = 0', warmup: 1, shift: 0,
        compute: bars => relativeStrength(bars) },
      { params: 'applied volume = VOLUME_TICK, shift = 2', warmup: 3, shift: 2,
        compute: bars => relativeStrength(bars) },
      { params: 'applied volume = VOLUME_TICK, shift = 7', warmup: 8, shift: 7,
        compute: bars => relativeStrength(bars) },
      { params: 'applied volume = VOLUME_TICK, shift = 14', warmup: 15, shift: 14,
        compute: bars => relativeStrength(bars) },
    ],
  },
  {
    name: 'Indi_Demo',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: bars => demo(bars) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: bars => demo(bars) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: bars => demo(bars) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: bars => demo(bars) },
    ],
  },
  {
    name: 'Indi_OHLC',
    dir: 'OHLC',
    modes: 4,
    scenarios: [
      { params: 'no parameters, shift = 0', warmup: 0, shift: 0, compute: bars => ohlc(bars) },
      { params: 'no parameters, shift = 2', warmup: 2, shift: 2, compute: bars => ohlc(bars) },
      { params: 'no parameters, shift = 7', warmup: 7, shift: 7, compute: bars => ohlc(bars) },
      { params: 'no parameters, shift = 14', warmup: 14, shift: 14, compute: bars => ohlc(bars) },
    ],
  },
  {
    name: 'Indi_Universal',
    dir: 'Special',
    modes: 1,
    scenarios: [
      { params: 'source mode = 0 (open), source shift = 0, shift = 0', warmup: 0, shift: 0,
        compute: bars => universal(bars, 0, 0) },
      { params: 'source mode = 1 (high), source shift = 2, shift = 2', warmup: 4, shift: 2,
        compute: bars => universal(bars, 1, 2) },
      { params: 'source mode = 2 (low), source shift = 5, shift = 7', warmup: 12, shift: 7,
        compute: bars => universal(bars, 2, 5) },
      { params: 'source mode = 3 (close), source shift = 10, shift = 14', warmup: 24, shift: 14,
        compute: bars => universal(bars, 3, 10) },
    ],
  },
  {
    name: 'Indi_PriceFeeder',
    dir: '',
    modes: 1,
    scenarios: [
      { params: 'prices = bar closes, shift = 0', warmup: 0, shift: 0, compute: bars => priceFeeder(bars) },
      { params: 'prices = bar closes, shift = 2', warmup: 2, shift: 2, compute: bars => priceFeeder(bars) },
      { params: 'prices = bar closes, shift = 7', warmup: 7, shift: 7, compute: bars => priceFeeder(bars) },
      { params: 'prices = bar closes, shift = 14', warmup: 14, shift: 14, compute: bars => priceFeeder(bars) },
    ],
  },
];

/** MA methods covered by the Indi_MA scenario. */
export const MA_METHODS = ['MODE_SMA', 'MODE_EMA', 'MODE_SMMA', 'MODE_LWMA'];

/**
 * Indi_MA scenarios.
 *
 * Every scenario runs all four averaging methods, so the test covers each
 * method with four different parameter sets. `period` and `shift` are used by
 * the header writer to compute the warm-up.
 */
export const MA_SCENARIOS = [
  { period: 13, maShift: 0, appliedPrice: 'PRICE_OPEN', shift: 0,
    params: 'period = 13, ma_shift = 0, applied price = PRICE_OPEN, shift = 0' },
  { period: 7, maShift: 0, appliedPrice: 'PRICE_CLOSE', shift: 2,
    params: 'period = 7, ma_shift = 0, applied price = PRICE_CLOSE, shift = 2' },
  { period: 21, maShift: 0, appliedPrice: 'PRICE_MEDIAN', shift: 7,
    params: 'period = 21, ma_shift = 0, applied price = PRICE_MEDIAN, shift = 7' },
  { period: 34, maShift: 0, appliedPrice: 'PRICE_TYPICAL', shift: 14,
    params: 'period = 34, ma_shift = 0, applied price = PRICE_TYPICAL, shift = 14' },
];

/** Computes the MA series for every averaging method of the given scenario. */
export function computeMaSeries(bars, scenario = MA_SCENARIOS[0]) {
  const values = priceSeries(bars, scenario.appliedPrice);

  // The framework requires `period` bars before it emits the first value, so
  // the first `period - 1` bars are marked as invalid for every method (EMA is
  // seeded from the first price, but its warm-up is still reported as empty).
  return Object.fromEntries(MA_METHODS.map(method => [
    method,
    movingAverage(values, scenario.period, method).map((value, i) => [i < scenario.period - 1 ? null : value]),
  ]));
}
