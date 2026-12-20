/**
 * Generates the `<indicator>.test.cpp` scenario files for the indicators that
 * were missing tests.
 *
 * Every generated test follows the same shape as the hand-written ones
 * (`Indi_RSI.test.cpp`, `Indi_MassIndex.test.cpp`): it includes the per-scenario
 * expected headers, builds the parameter array, describes the scenarios and
 * calls `IndiTestScenarios()`.
 *
 * Usage:
 *   node scripts/generateIndicatorTests.mjs
 */
import { writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const LICENSE = `//+------------------------------------------------------------------+
//|                                                EA31337 framework |
//|                                 Copyright 2016-2026, EA31337 Ltd |
//|                                        https://ea31337.github.io |
//+------------------------------------------------------------------+

/*
 *  This file is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU General Public License as published by
 *  the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU General Public License for more details.
 *
 *  You should have received a copy of the GNU General Public License
 *  along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
`;

/**
 * Indicator test descriptions.
 *
 * `dir` is the directory under `src/classes/Indicators/` the test lives in
 * (empty for `Indicators/tests/`). `params` holds the constructor arguments of
 * the four scenarios, `specs` the matching scenario descriptions.
 */
const TESTS = [
  {
    name: 'Indi_CCI',
    dir: '',
    header: '../Indi_CCI.mqh',
    mtName: 'Commodity Channel Index (CCI)',
    mtFunction: 'iCCI',
    modes: '0 = CCI line',
    tolerance: 0.000001,
    paramsType: 'IndiCCIParams',
    params: ['IndiCCIParams(14, PRICE_OPEN, 0)', 'IndiCCIParams(20, PRICE_CLOSE, 2)',
             'IndiCCIParams(7, PRICE_MEDIAN, 7)', 'IndiCCIParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, applied price = PRICE_OPEN, shift = 0', 13],
      ['period = 20, applied price = PRICE_CLOSE, shift = 2', 21],
      ['period = 7, applied price = PRICE_MEDIAN, shift = 7', 13],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_Momentum',
    dir: '',
    header: '../Indi_Momentum.mqh',
    mtName: 'Momentum',
    mtFunction: 'iMomentum',
    modes: '0 = momentum',
    tolerance: 0.000001,
    paramsType: 'IndiMomentumParams',
    params: ['IndiMomentumParams(12, PRICE_OPEN, 0)', 'IndiMomentumParams(5, PRICE_CLOSE, 2)',
             'IndiMomentumParams(21, PRICE_MEDIAN, 7)', 'IndiMomentumParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 12, applied price = PRICE_OPEN, shift = 0', 12],
      ['period = 5, applied price = PRICE_CLOSE, shift = 2', 7],
      ['period = 21, applied price = PRICE_MEDIAN, shift = 7', 28],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 48],
    ],
  },
  {
    name: 'Indi_DEMA',
    dir: '',
    header: '../Indi_DEMA.mqh',
    mtName: 'Double Exponential Moving Average (DEMA)',
    mtFunction: 'iDEMA',
    modes: '0 = DEMA line',
    tolerance: 0.000001,
    paramsType: 'IndiDEMAParams',
    params: ['IndiDEMAParams(14, 0, PRICE_CLOSE, 0)', 'IndiDEMAParams(7, 0, PRICE_OPEN, 2)',
             'IndiDEMAParams(21, 0, PRICE_MEDIAN, 7)', 'IndiDEMAParams(34, 0, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, MA shift = 0, applied price = PRICE_CLOSE, shift = 0', 26],
      ['period = 7, MA shift = 0, applied price = PRICE_OPEN, shift = 2', 14],
      ['period = 21, MA shift = 0, applied price = PRICE_MEDIAN, shift = 7', 47],
      ['period = 34, MA shift = 0, applied price = PRICE_TYPICAL, shift = 14', 80],
    ],
  },
  {
    name: 'Indi_TEMA',
    dir: '',
    header: '../Indi_TEMA.mqh',
    mtName: 'Triple Exponential Moving Average (TEMA)',
    mtFunction: 'iTEMA',
    modes: '0 = TEMA line',
    tolerance: 0.000001,
    paramsType: 'IndiTEMAParams',
    params: ['IndiTEMAParams(14, 0, PRICE_CLOSE, 0)', 'IndiTEMAParams(7, 0, PRICE_OPEN, 2)',
             'IndiTEMAParams(21, 0, PRICE_MEDIAN, 7)', 'IndiTEMAParams(34, 0, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, TEMA shift = 0, applied price = PRICE_CLOSE, shift = 0', 39],
      ['period = 7, TEMA shift = 0, applied price = PRICE_OPEN, shift = 2', 20],
      ['period = 21, TEMA shift = 0, applied price = PRICE_MEDIAN, shift = 7', 67],
      ['period = 34, TEMA shift = 0, applied price = PRICE_TYPICAL, shift = 14', 113],
    ],
  },
  {
    name: 'Indi_TRIX',
    dir: '',
    header: '../Indi_TRIX.mqh',
    mtName: 'Triple Exponential Average (TRIX)',
    mtFunction: 'iTRIX',
    modes: '0 = TRIX line',
    tolerance: 0.000001,
    paramsType: 'IndiTRIXParams',
    params: ['IndiTRIXParams(14, PRICE_CLOSE, 0)', 'IndiTRIXParams(7, PRICE_OPEN, 2)',
             'IndiTRIXParams(21, PRICE_MEDIAN, 7)', 'IndiTRIXParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, applied price = PRICE_CLOSE, shift = 0', 39],
      ['period = 7, applied price = PRICE_OPEN, shift = 2', 20],
      ['period = 21, applied price = PRICE_MEDIAN, shift = 7', 67],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 113],
    ],
  },
  {
    name: 'Indi_StdDev',
    dir: '',
    header: '../Indi_StdDev.mqh',
    mtName: 'Standard Deviation',
    mtFunction: 'iStdDev',
    modes: '0 = standard deviation',
    tolerance: 0.000001,
    paramsType: 'IndiStdDevParams',
    params: ['IndiStdDevParams(13, 0, MODE_SMA, PRICE_OPEN, 0)', 'IndiStdDevParams(7, 0, MODE_SMA, PRICE_CLOSE, 2)',
             'IndiStdDevParams(21, 0, MODE_SMA, PRICE_MEDIAN, 7)', 'IndiStdDevParams(34, 0, MODE_SMA, PRICE_TYPICAL, 14)'],
    specs: [
      ['MA period = 13, MA shift = 0, method = MODE_SMA, applied price = PRICE_OPEN, shift = 0', 12],
      ['MA period = 7, MA shift = 0, method = MODE_SMA, applied price = PRICE_CLOSE, shift = 2', 8],
      ['MA period = 21, MA shift = 0, method = MODE_SMA, applied price = PRICE_MEDIAN, shift = 7', 27],
      ['MA period = 34, MA shift = 0, method = MODE_SMA, applied price = PRICE_TYPICAL, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_HeikenAshi',
    dir: '',
    header: '../Indi_HeikenAshi.mqh',
    mtName: 'Heiken Ashi',
    mtFunction: 'iHeikenAshi',
    modes: '0 = open, 1 = high, 2 = low, 3 = close',
    tolerance: 0.000001,
    paramsType: 'IndiHeikenAshiParams',
    params: ['IndiHeikenAshiParams(0)', 'IndiHeikenAshiParams(2)', 'IndiHeikenAshiParams(7)',
             'IndiHeikenAshiParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_CHO',
    dir: '',
    header: '../Indi_CHO.mqh',
    mtName: 'Chaikin Oscillator',
    mtFunction: 'iCHO',
    modes: '0 = Chaikin oscillator',
    tolerance: 0.000001,
    paramsType: 'IndiCHOParams',
    params: ['IndiCHOParams(3, 10, MODE_EMA, VOLUME_TICK, 0)', 'IndiCHOParams(5, 20, MODE_SMA, VOLUME_TICK, 2)',
             'IndiCHOParams(3, 10, MODE_SMMA, VOLUME_TICK, 7)', 'IndiCHOParams(5, 20, MODE_LWMA, VOLUME_TICK, 14)'],
    specs: [
      ['fast MA = 3, slow MA = 10, method = MODE_EMA, volume = VOLUME_TICK, shift = 0', 9],
      ['fast MA = 5, slow MA = 20, method = MODE_SMA, volume = VOLUME_TICK, shift = 2', 21],
      ['fast MA = 3, slow MA = 10, method = MODE_SMMA, volume = VOLUME_TICK, shift = 7', 16],
      ['fast MA = 5, slow MA = 20, method = MODE_LWMA, volume = VOLUME_TICK, shift = 14', 33],
    ],
  },
  {
    name: 'Indi_VIDYA',
    dir: '',
    header: '../Indi_VIDYA.mqh',
    mtName: 'Variable Index Dynamic Average (VIDYA)',
    mtFunction: 'iVIDyA',
    modes: '0 = VIDYA line',
    tolerance: 0.000001,
    paramsType: 'IndiVIDYAParams',
    params: ['IndiVIDYAParams(9, 14, 0, PRICE_CLOSE, 0)', 'IndiVIDYAParams(5, 7, 0, PRICE_OPEN, 2)',
             'IndiVIDYAParams(14, 21, 0, PRICE_MEDIAN, 7)', 'IndiVIDYAParams(21, 34, 0, PRICE_TYPICAL, 14)'],
    specs: [
      ['CMO period = 9, MA period = 14, VIDYA shift = 0, applied price = PRICE_CLOSE, shift = 0', 22],
      ['CMO period = 5, MA period = 7, VIDYA shift = 0, applied price = PRICE_OPEN, shift = 2', 13],
      ['CMO period = 14, MA period = 21, VIDYA shift = 0, applied price = PRICE_MEDIAN, shift = 7', 41],
      ['CMO period = 21, MA period = 34, VIDYA shift = 0, applied price = PRICE_TYPICAL, shift = 14', 68],
    ],
  },
  {
    name: 'Indi_ADXW',
    dir: '',
    header: '../Indi_ADXW.mqh',
    mtName: 'Average Directional Movement Index Wilder (ADXW)',
    mtFunction: 'iADXWilder',
    modes: '0 = ADX, 1 = +DI, 2 = -DI',
    tolerance: 0.000001,
    paramsType: 'IndiADXWParams',
    params: ['IndiADXWParams(14, PRICE_TYPICAL, 0)', 'IndiADXWParams(7, PRICE_TYPICAL, 2)',
             'IndiADXWParams(21, PRICE_TYPICAL, 7)', 'IndiADXWParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, applied price = PRICE_TYPICAL, shift = 0', 14],
      ['period = 7, applied price = PRICE_TYPICAL, shift = 2', 9],
      ['period = 21, applied price = PRICE_TYPICAL, shift = 7', 28],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 48],
    ],
  },
  {
    name: 'Indi_AD',
    dir: '',
    header: '../Indi_AD.mqh',
    mtName: 'Accumulation/Distribution (A/D)',
    mtFunction: 'iAD',
    modes: '0 = A/D line',
    tolerance: 0.000001,
    paramsType: 'IndiADParams',
    params: ['IndiADParams(0)', 'IndiADParams(2)', 'IndiADParams(7)', 'IndiADParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_OBV',
    dir: '',
    header: '../Indi_OBV.mqh',
    mtName: 'On Balance Volume (OBV)',
    mtFunction: 'iOBV',
    modes: '0 = OBV line',
    tolerance: 0.000001,
    paramsType: 'IndiOBVParams',
    params: ['IndiOBVParams(VOLUME_TICK, 0)', 'IndiOBVParams(VOLUME_TICK, 2)',
             'IndiOBVParams(VOLUME_TICK, 7)', 'IndiOBVParams(VOLUME_TICK, 14)'],
    specs: [
      ['applied volume = VOLUME_TICK, shift = 0', 1],
      ['applied volume = VOLUME_TICK, shift = 2', 3],
      ['applied volume = VOLUME_TICK, shift = 7', 8],
      ['applied volume = VOLUME_TICK, shift = 14', 15],
    ],
  },
  {
    name: 'Indi_Force',
    dir: '',
    header: '../Indi_Force.mqh',
    mtName: 'Force Index',
    mtFunction: 'iForce',
    modes: '0 = Force line',
    tolerance: 0.000001,
    paramsType: 'IndiForceParams',
    params: ['IndiForceParams(13, MODE_SMA, PRICE_CLOSE, 0)', 'IndiForceParams(7, MODE_EMA, PRICE_OPEN, 2)',
             'IndiForceParams(21, MODE_SMMA, PRICE_MEDIAN, 7)',
             'IndiForceParams(34, MODE_LWMA, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 13, method = MODE_SMA, applied price = PRICE_CLOSE, shift = 0', 12],
      ['period = 7, method = MODE_EMA, applied price = PRICE_OPEN, shift = 2', 8],
      ['period = 21, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 7', 27],
      ['period = 34, method = MODE_LWMA, applied price = PRICE_TYPICAL, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_BWMFI',
    dir: '',
    header: '../Indi_BWMFI.mqh',
    mtName: 'Market Facilitation Index (BW MFI)',
    mtFunction: 'iBWMFI',
    modes: '0 = BW MFI',
    tolerance: 0.000001,
    paramsType: 'IndiBWIndiMFIParams',
    params: ['IndiBWIndiMFIParams(0)', 'IndiBWIndiMFIParams(2)', 'IndiBWIndiMFIParams(7)', 'IndiBWIndiMFIParams(14)'],
    specs: [
      ['applied volume = VOLUME_TICK, shift = 0', 1],
      ['applied volume = VOLUME_TICK, shift = 2', 3],
      ['applied volume = VOLUME_TICK, shift = 7', 8],
      ['applied volume = VOLUME_TICK, shift = 14', 15],
    ],
  },
  {
    name: 'Indi_BearsPower',
    dir: '',
    header: '../Indi_BearsPower.mqh',
    mtName: 'Bears Power',
    mtFunction: 'iBearsPower',
    modes: '0 = Bears Power',
    tolerance: 0.000001,
    paramsType: 'IndiBearsPowerParams',
    params: ['IndiBearsPowerParams(13, PRICE_CLOSE, 0)', 'IndiBearsPowerParams(7, PRICE_OPEN, 2)',
             'IndiBearsPowerParams(21, PRICE_MEDIAN, 7)', 'IndiBearsPowerParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 13, applied price = PRICE_CLOSE, shift = 0', 12],
      ['period = 7, applied price = PRICE_OPEN, shift = 2', 8],
      ['period = 21, applied price = PRICE_MEDIAN, shift = 7', 27],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_BullsPower',
    dir: '',
    header: '../Indi_BullsPower.mqh',
    mtName: 'Bulls Power',
    mtFunction: 'iBullsPower',
    modes: '0 = Bulls Power',
    tolerance: 0.000001,
    paramsType: 'IndiBullsPowerParams',
    params: ['IndiBullsPowerParams(13, PRICE_CLOSE, 0)', 'IndiBullsPowerParams(7, PRICE_OPEN, 2)',
             'IndiBullsPowerParams(21, PRICE_MEDIAN, 7)', 'IndiBullsPowerParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 13, applied price = PRICE_CLOSE, shift = 0', 12],
      ['period = 7, applied price = PRICE_OPEN, shift = 2', 8],
      ['period = 21, applied price = PRICE_MEDIAN, shift = 7', 27],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_DeMarker',
    dir: '',
    header: '../Indi_DeMarker.mqh',
    mtName: 'DeMarker',
    mtFunction: 'iDeMarker',
    modes: '0 = DeMarker',
    tolerance: 0.000001,
    paramsType: 'IndiDeMarkerParams',
    params: ['IndiDeMarkerParams(14, 0)', 'IndiDeMarkerParams(7, 2)', 'IndiDeMarkerParams(21, 7)',
             'IndiDeMarkerParams(34, 14)'],
    specs: [
      ['period = 14, shift = 0', 14],
      ['period = 7, shift = 2', 9],
      ['period = 21, shift = 7', 28],
      ['period = 34, shift = 14', 48],
    ],
  },
  {
    name: 'Indi_OsMA',
    dir: '',
    header: '../Indi_OsMA.mqh',
    mtName: 'Moving Average of Oscillator (OsMA)',
    mtFunction: 'iOsMA',
    modes: '0 = OsMA',
    tolerance: 0.000001,
    paramsType: 'IndiOsMAParams',
    params: ['IndiOsMAParams(12, 26, 9, PRICE_CLOSE, 0)', 'IndiOsMAParams(5, 35, 5, PRICE_OPEN, 2)',
             'IndiOsMAParams(21, 55, 13, PRICE_MEDIAN, 7)', 'IndiOsMAParams(34, 89, 21, PRICE_TYPICAL, 14)'],
    specs: [
      ['fast EMA = 12, slow EMA = 26, signal = 9, applied price = PRICE_CLOSE, shift = 0', 0],
      ['fast EMA = 5, slow EMA = 35, signal = 5, applied price = PRICE_OPEN, shift = 2', 2],
      ['fast EMA = 21, slow EMA = 55, signal = 13, applied price = PRICE_MEDIAN, shift = 7', 7],
      ['fast EMA = 34, slow EMA = 89, signal = 21, applied price = PRICE_TYPICAL, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_RVI',
    dir: '',
    header: '../Indi_RVI.mqh',
    mtName: 'Relative Vigor Index (RVI)',
    mtFunction: 'iRVI',
    modes: '0 = RVI',
    tolerance: 0.000001,
    paramsType: 'IndiRVIParams',
    params: ['IndiRVIParams(10, 0)', 'IndiRVIParams(5, 2)', 'IndiRVIParams(21, 7)', 'IndiRVIParams(34, 14)'],
    specs: [
      ['period = 10, shift = 0', 16],
      ['period = 5, shift = 2', 13],
      ['period = 21, shift = 7', 34],
      ['period = 34, shift = 14', 54],
    ],
  },
  {
    name: 'Indi_ATR',
    dir: '',
    header: '../Indi_ATR.mqh',
    mtName: 'Average True Range (ATR)',
    mtFunction: 'iATR',
    modes: '0 = ATR line',
    tolerance: 0.000001,
    paramsType: 'IndiATRParams',
    params: ['IndiATRParams(14, 0)', 'IndiATRParams(7, 2)', 'IndiATRParams(21, 7)', 'IndiATRParams(34, 14)'],
    specs: [
      ['period = 14, shift = 0', 13],
      ['period = 7, shift = 2', 8],
      ['period = 21, shift = 7', 27],
      ['period = 34, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_ADX',
    dir: '',
    header: '../Indi_ADX.mqh',
    mtName: 'Average Directional Movement Index (ADX)',
    mtFunction: 'iADX',
    modes: '0 = ADX, 1 = +DI, 2 = -DI',
    tolerance: 0.000001,
    paramsType: 'IndiADXParams',
    params: ['IndiADXParams(14, PRICE_TYPICAL, 0)', 'IndiADXParams(7, PRICE_TYPICAL, 2)',
             'IndiADXParams(21, PRICE_TYPICAL, 7)', 'IndiADXParams(34, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, applied price = PRICE_TYPICAL, shift = 0', 27],
      ['period = 7, applied price = PRICE_TYPICAL, shift = 2', 15],
      ['period = 21, applied price = PRICE_TYPICAL, shift = 7', 48],
      ['period = 34, applied price = PRICE_TYPICAL, shift = 14', 81],
    ],
  },
  {
    name: 'Indi_MFI',
    dir: '',
    header: '../Indi_MFI.mqh',
    mtName: 'Money Flow Index (MFI)',
    mtFunction: 'iMFI',
    modes: '0 = MFI line',
    tolerance: 0.000001,
    paramsType: 'IndiMFIParams',
    params: ['IndiMFIParams(14, VOLUME_TICK, 0)', 'IndiMFIParams(7, VOLUME_TICK, 2)',
             'IndiMFIParams(21, VOLUME_TICK, 7)', 'IndiMFIParams(34, VOLUME_TICK, 14)'],
    specs: [
      ['period = 14, applied volume = VOLUME_TICK, shift = 0', 14],
      ['period = 7, applied volume = VOLUME_TICK, shift = 2', 9],
      ['period = 21, applied volume = VOLUME_TICK, shift = 7', 28],
      ['period = 34, applied volume = VOLUME_TICK, shift = 14', 48],
    ],
  },
  {
    name: 'Indi_AO',
    dir: '',
    header: '../Indi_AO.mqh',
    mtName: 'Awesome Oscillator (AO)',
    mtFunction: 'iAO',
    modes: '0 = AO line',
    tolerance: 0.000001,
    paramsType: 'IndiAOParams',
    params: ['IndiAOParams(0)', 'IndiAOParams(2)', 'IndiAOParams(7)', 'IndiAOParams(14)'],
    specs: [
      ['no parameters, shift = 0', 33],
      ['no parameters, shift = 2', 35],
      ['no parameters, shift = 7', 40],
      ['no parameters, shift = 14', 47],
    ],
  },
  {
    name: 'Indi_AC',
    dir: '',
    header: '../Indi_AC.mqh',
    mtName: 'Accelerator Oscillator (AC)',
    mtFunction: 'iAC',
    modes: '0 = AC line',
    tolerance: 0.000001,
    paramsType: 'IndiACParams',
    params: ['IndiACParams(0)', 'IndiACParams(2)', 'IndiACParams(7)', 'IndiACParams(14)'],
    specs: [
      ['no parameters, shift = 0', 37],
      ['no parameters, shift = 2', 39],
      ['no parameters, shift = 7', 44],
      ['no parameters, shift = 14', 51],
    ],
  },
  {
    name: 'Indi_Fractals',
    dir: '',
    header: '../Indi_Fractals.mqh',
    mtName: 'Fractals',
    mtFunction: 'iFractals',
    modes: '0 = upper line, 1 = lower line',
    tolerance: 0.000001,
    paramsType: 'IndiFractalsParams',
    params: ['IndiFractalsParams(0)', 'IndiFractalsParams(2)', 'IndiFractalsParams(7)', 'IndiFractalsParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_Gator',
    dir: '',
    header: '../Indi_Gator.mqh',
    mtName: 'Gator Oscillator',
    mtFunction: 'iGator',
    modes: '0 = upper histogram, 1 = upper colour, 2 = lower histogram, 3 = lower colour',
    tolerance: 0.000001,
    paramsType: 'IndiGatorParams',
    params: ['IndiGatorParams(13, 8, 8, 5, 5, 3, MODE_SMMA, PRICE_MEDIAN, 0)',
             'IndiGatorParams(13, 8, 8, 5, 5, 3, MODE_SMMA, PRICE_MEDIAN, 2)',
             'IndiGatorParams(21, 8, 13, 5, 8, 3, MODE_SMMA, PRICE_MEDIAN, 7)',
             'IndiGatorParams(34, 8, 21, 5, 13, 3, MODE_SMMA, PRICE_MEDIAN, 14)'],
    specs: [
      ['jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 0', 20],
      ['jaw = 13/8, teeth = 8/5, lips = 5/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 2', 22],
      ['jaw = 21/8, teeth = 13/5, lips = 8/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 7', 35],
      ['jaw = 34/8, teeth = 21/5, lips = 13/3, method = MODE_SMMA, applied price = PRICE_MEDIAN, shift = 14', 55],
    ],
  },
  {
    name: 'Indi_Ichimoku',
    dir: '',
    header: '../Indi_Ichimoku.mqh',
    mtName: 'Ichimoku Kinko Hyo',
    mtFunction: 'iIchimoku',
    modes: '0 = Tenkan-sen, 1 = Kijun-sen, 2 = Senkou Span A, 3 = Senkou Span B, 4 = Chikou Span',
    tolerance: 0.000001,
    paramsType: 'IndiIchimokuParams',
    params: ['IndiIchimokuParams(9, 26, 52, 0)', 'IndiIchimokuParams(5, 13, 26, 0)',
             'IndiIchimokuParams(7, 21, 42, 0)', 'IndiIchimokuParams(13, 34, 68, 0)'],
    specs: [
      ['Tenkan-sen = 9, Kijun-sen = 26, Senkou Span B = 52, shift = 0', 77],
      ['Tenkan-sen = 5, Kijun-sen = 13, Senkou Span B = 26, shift = 0', 38],
      ['Tenkan-sen = 7, Kijun-sen = 21, Senkou Span B = 42, shift = 0', 62],
      ['Tenkan-sen = 13, Kijun-sen = 34, Senkou Span B = 68, shift = 0', 101],
    ],
  },
  {
    name: 'Indi_FractalAdaptiveMA',
    dir: '',
    header: '../Indi_FractalAdaptiveMA.mqh',
    className: 'Indi_FrAMA',
    mtName: 'Fractal Adaptive Moving Average (FrAMA)',
    mtFunction: 'iFrAMA',
    modes: '0 = FrAMA line',
    tolerance: 0.000001,
    paramsType: 'IndiFrAIndiMAParams',
    params: ['IndiFrAIndiMAParams(14, 0, PRICE_CLOSE, 0)', 'IndiFrAIndiMAParams(7, 0, PRICE_OPEN, 2)',
             'IndiFrAIndiMAParams(21, 0, PRICE_MEDIAN, 7)', 'IndiFrAIndiMAParams(34, 0, PRICE_TYPICAL, 14)'],
    specs: [
      ['period = 14, FrAMA shift = 0, applied price = PRICE_CLOSE, shift = 0', 27],
      ['period = 7, FrAMA shift = 0, applied price = PRICE_OPEN, shift = 2', 15],
      ['period = 21, FrAMA shift = 0, applied price = PRICE_MEDIAN, shift = 7', 48],
      ['period = 34, FrAMA shift = 0, applied price = PRICE_TYPICAL, shift = 14', 81],
    ],
  },
  {
    name: 'Indi_UltimateOscillator',
    dir: '',
    header: '../Indi_UltimateOscillator.mqh',
    mtName: 'Ultimate Oscillator',
    mtFunction: 'iCustom (Ultimate_Oscillator)',
    modes: '0 = Ultimate Oscillator',
    tolerance: 0.000001,
    paramsType: 'IndiUltimateOscillatorParams',
    params: ['IndiUltimateOscillatorParams(7, 14, 28, 4, 2, 1, 0)', 'IndiUltimateOscillatorParams(5, 10, 20, 4, 2, 1, 2)',
             'IndiUltimateOscillatorParams(10, 20, 40, 3, 2, 1, 7)',
             'IndiUltimateOscillatorParams(14, 28, 56, 2, 2, 2, 14)'],
    specs: [
      ['fast = 7, middle = 14, slow = 28, fast k = 4, middle k = 2, slow k = 1, shift = 0', 28],
      ['fast = 5, middle = 10, slow = 20, fast k = 4, middle k = 2, slow k = 1, shift = 2', 22],
      ['fast = 10, middle = 20, slow = 40, fast k = 3, middle k = 2, slow k = 1, shift = 7', 47],
      ['fast = 14, middle = 28, slow = 56, fast k = 2, middle k = 2, slow k = 2, shift = 14', 70],
    ],
  },
  {
    name: 'Indi_ZigZagColor',
    dir: '',
    header: '../Indi_ZigZagColor.mqh',
    mtName: 'ZigZag Color',
    mtFunction: 'iCustom (ZigZagColor)',
    modes: '0 = peak, 1 = bottom, 2 = colour',
    tolerance: 0.000001,
    paramsType: 'IndiZigZagColorParams',
    params: ['IndiZigZagColorParams(12, 5, 3, 0)', 'IndiZigZagColorParams(5, 3, 2, 2)',
             'IndiZigZagColorParams(21, 8, 5, 7)', 'IndiZigZagColorParams(34, 12, 8, 14)'],
    specs: [
      ['depth = 12, deviation = 5, backstep = 3, shift = 0', 0],
      ['depth = 5, deviation = 3, backstep = 2, shift = 2', 2],
      ['depth = 21, deviation = 8, backstep = 5, shift = 7', 7],
      ['depth = 34, deviation = 12, backstep = 8, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_BWZT',
    dir: '',
    header: '../Indi_BWZT.mqh',
    mtName: 'Bill Williams Zone Trade (BW-ZoneTrade)',
    mtFunction: 'iCustom (BW-ZoneTrade)',
    modes: '0 = open, 1 = high, 2 = low, 3 = close, 4 = colour',
    tolerance: 0.000001,
    paramsType: 'IndiBWZTParams',
    params: ['IndiBWZTParams(0)', 'IndiBWZTParams(2)', 'IndiBWZTParams(7)', 'IndiBWZTParams(14)'],
    specs: [
      ['no parameters, shift = 0', 100],
      ['no parameters, shift = 2', 102],
      ['no parameters, shift = 7', 107],
      ['no parameters, shift = 14', 114],
    ],
  },
  {
    name: 'Indi_RS',
    dir: '',
    header: '../Indi_RS.mqh',
    mtName: 'Relative Strength (RS)',
    mtFunction: 'iCustom (RS)',
    modes: '0 = close change, 1 = negated close change',
    tolerance: 0.000001,
    paramsType: 'IndiRSParams',
    params: ['IndiRSParams(VOLUME_TICK, 0)', 'IndiRSParams(VOLUME_TICK, 2)', 'IndiRSParams(VOLUME_TICK, 7)',
             'IndiRSParams(VOLUME_TICK, 14)'],
    specs: [
      ['applied volume = VOLUME_TICK, shift = 0', 1],
      ['applied volume = VOLUME_TICK, shift = 2', 3],
      ['applied volume = VOLUME_TICK, shift = 7', 8],
      ['applied volume = VOLUME_TICK, shift = 14', 15],
    ],
  },
  {
    name: 'Indi_Demo',
    dir: '',
    header: '../Indi_Demo.mqh',
    mtName: 'Demo indicator (framework-only)',
    mtFunction: 'n/a',
    modes: '0 = demo value',
    tolerance: 0.000001,
    paramsType: 'IndiDemoParams',
    params: ['IndiDemoParams(0)', 'IndiDemoParams(2)', 'IndiDemoParams(7)', 'IndiDemoParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_OHLC',
    dir: 'OHLC',
    header: '../Indi_OHLC.mqh',
    mtName: 'OHLC (framework-only)',
    mtFunction: 'n/a',
    modes: '0 = close, 1 = open, 2 = high, 3 = low',
    tolerance: 0.000001,
    paramsType: 'IndiOHLCParams',
    params: ['IndiOHLCParams(0)', 'IndiOHLCParams(2)', 'IndiOHLCParams(7)', 'IndiOHLCParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    name: 'Indi_Universal',
    dir: 'Special',
    header: '../Indi_Universal.h',
    mtName: 'Universal (framework-only)',
    mtFunction: 'n/a',
    modes: '0 = forwarded source value',
    tolerance: 0.000001,
    paramsType: 'IndiUniversalParams',
    params: ['IndiUniversalParams(0, 0, 0)', 'IndiUniversalParams(1, 2, 2)', 'IndiUniversalParams(2, 5, 7)',
             'IndiUniversalParams(3, 10, 14)'],
    specs: [
      ['source mode = 0 (open), source shift = 0, shift = 0', 0],
      ['source mode = 1 (high), source shift = 2, shift = 2', 4],
      ['source mode = 2 (low), source shift = 5, shift = 7', 12],
      ['source mode = 3 (close), source shift = 10, shift = 14', 24],
    ],
  },
  {
    // The expected headers are generated by `scripts/generatePatternExpected.mjs`
    // from a baseline dump, because the detector has no MetaTrader counterpart.
    name: 'Indi_Candle',
    dir: 'Bitwise',
    header: '../Indi_Candle.mqh',
    mtName: 'Candle pattern detector (framework-only)',
    mtFunction: 'n/a',
    modes: '0 = bit mask of the 1-candle patterns',
    tolerance: 0.5,
    paramsType: 'CandleParams',
    params: ['CandleParams(0)', 'CandleParams(2)', 'CandleParams(7)', 'CandleParams(14)'],
    specs: [
      ['no parameters, shift = 0', 0],
      ['no parameters, shift = 2', 2],
      ['no parameters, shift = 7', 7],
      ['no parameters, shift = 14', 14],
    ],
  },
  {
    // The expected headers are generated by `scripts/generatePatternExpected.mjs`
    // from a baseline dump, because the detector has no MetaTrader counterpart.
    name: 'Indi_Pattern',
    dir: 'Bitwise',
    header: '../Indi_Pattern.mqh',
    mtName: 'Pattern detector (framework-only)',
    mtFunction: 'n/a',
    modes: '0..4 = bit masks of the 1..5-candle patterns',
    tolerance: 0.5,
    paramsType: 'IndiPatternParams',
    params: ['IndiPatternParams(0)', 'IndiPatternParams(2)', 'IndiPatternParams(7)', 'IndiPatternParams(14)'],
    specs: [
      ['no parameters, shift = 0', 5],
      ['no parameters, shift = 2', 7],
      ['no parameters, shift = 7', 12],
      ['no parameters, shift = 14', 19],
    ],
  },
];

/** Builds the test source for one indicator. */
function buildTest(test) {
  const arrayPrefix = test.name.replace(/^Indi_/, 'indi_').toLowerCase();
  const includes = [1, 2, 3, 4]
    .map(n => `#include "${test.name}.test.scenario-${n}.expected.h"`)
    .join('\n');
  // Tests grouped in `Indicators/<group>/tests/` are one directory deeper than
  // the ones in `Indicators/tests/`.
  const runnerPath = test.dir ? '../../../Indicator/tests/classes/IndicatorTestRunner.h'
                              : '../../Indicator/tests/classes/IndicatorTestRunner.h';
  const scenarioList = test.specs.map(([params], i) => ` *   ${i + 1}. ${params}`).join('\n');
  const specEntries = test.specs
    .map(([params, warmup], i) => {
      const array = `${arrayPrefix}_scenario_${i + 1}_expected_results`;
      return `      IndiTestScenarioSpec(${array}, ${array}_count, ${warmup},\n` +
             `                           "${params}", ${i + 1}),`;
    })
    .join('\n');
  const toleranceMacro = `${test.name.toUpperCase()}_TEST_TOLERANCE`;
  const relToleranceMacro = `${test.name.toUpperCase()}_TEST_REL_TOLERANCE`;
  const testFunction = `Test${test.name.replace(/^Indi_/, '')}`;
  // The class name usually matches the test name, but a few indicators are
  // implemented under a different class name (e.g. Indi_FrAMA).
  const className = test.className || test.name;

  return `${LICENSE}
/**
 * @file
 * Test functionality of ${test.name} indicator class.
 *
 * The test feeds the tick data from \`Indicators.test.input-ticks.csv\` into a
 * tick provider, lets the candle (time-frame) indicator build M1 bars out of it
 * and then compares the values calculated by the indicator against the values
 * in the per-scenario expected headers.
 *
 * Four scenarios are run, each with a different parameter set:
 *
${scenarioList}
 *
 * The indicator exposes ${test.modes.split(',').length} value(s) per bar.
 *
 * Besides comparing the output with the expected results, every scenario
 * exports the OHLC bars it ran on and the values it calculated to
 * \`${test.name}.test.scenario-<n>.bars-input.csv\` and
 * \`${test.name}.test.scenario-<n>.bars-output.csv\`, together with a
 * verification prompt in \`${test.name}.test.scenario-<n>.bars-prompt.md\`. The
 * files can be cross-checked against MetaTrader to confirm the expected results.
 */

// Includes.
#include "${test.header}"
${includes}

#include "${runnerPath}"

// Maximum allowed difference between the calculated and the expected value.
//
// The expected values are calculated in double precision over the same float32
// prices the framework uses, so the difference stays far below this tolerance.
#define ${toleranceMacro} ${test.tolerance}

// Maximum allowed difference relative to the expected value. Indicators work on
// very different scales (prices around 1.13, oscillators around 50, MACD around
// 1e-5), so a relative tolerance is used as well.
#define ${relToleranceMacro} 0.000001

/**
 * Runs the ${test.name} indicator over the test ticks for every scenario and
 * compares each output with its expected results.
 *
 * @return
 *   Number of failed comparisons (0 means the test passed).
 */
int ${testFunction}() {
  // Parameters of the four scenarios. The shift is part of the parameters, so
  // every scenario also verifies that the indicator delays its output by the
  // requested number of bars.
  ${test.paramsType} _params[] = {
${test.params.map(p => `      ${p},`).join('\n')}
  };

  // Expected results and warm-up of every scenario.
  IndiTestScenarioSpec _specs[] = {
${specEntries}
  };

  // Metadata shared by the scenarios. The per-scenario parameters, warm-up and
  // file suffix are filled in by IndiTestScenarios().
  IndiTestExportInfo _export("${test.name}", "${test.mtName}", "${test.mtFunction}", "", "${test.modes}", 0);

  return IndiTestScenarios<${className}>(_params, _specs, 4, ${toleranceMacro}, "${test.name}",
                                         ${relToleranceMacro}, _export${test.idstype ? `, ${test.idstype}` : ''});
}

int main(int argc, char **argv) {
  int _failures = ${testFunction}();

  return _failures == 0 ? 0 : 1;
}
`;
}

for (const test of TESTS) {
  const path = join(root, 'src', 'classes', 'Indicators', test.dir, 'tests', `${test.name}.test.cpp`);
  writeFileSync(path, buildTest(test));
  console.log(`Wrote ${path}`);
}
