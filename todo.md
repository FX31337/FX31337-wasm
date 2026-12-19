# Running Indicators

## Indi_TickProvider

In the C++/Emscripten version we need to use `Indi_TickProvider`-derived class as a top indicator for all indicators added to the **Tester** or **Platform** classes.

`Indi_TickProvider` allows us to feed it with historic ticks and simulate incoming ticks (we can just call `Tick()` on it until it returns false which indicates end of the history).

`Indi_TickProvider`, as being a listener for **Candle** indicators and **Candle** indicators being listeners for tested indicators will effectively send bars for tested indicators for each tick.

## Tester

**Tester** is a testing/live platform for indicators. Main purpose of it is to run specialized backtests for indicators and to display results in a user-friendly manner.

**Tester** class take care of executing `Tick()` on all indicators added for testing (except added **Candle** and **Tick** indicators). Those indicators then calls `Tick()` for indicators up the hierarchy which effectively calls `Tick()` on **Candle** indicator which then calls `Tick()` on the parent **Tick** indicator which signals new tick or not. If yes, `Platform::global_tick_index` is incremented.

## Platform's Global Tick Index

`Platform::global_tick_index` is incremented if any of the `Tick` indicators had new tick, so tested indicators could update it's value. E.g., **Candle** indicator could send new bar to all listeners (our tested indicators). Note that **MT** platform's **Tick** indicators (e.g., `Indi_TickMt`) are not supposed to be ran via **Tester** class as they are always signaling a new tick (their `Tick()` method is called in the `OnTick()` event and `Tick()` just does `MqlTick _tick_data; SymbolInfoTick(GetSymbol(), _tick_data);` to retrieve tick data).

## When to call Tester::RunTick/Tester::RunAllTicks()

In the backtest scenario we just run `Tester::RunAllTicks()` to perform whole test in a single run or `Tester::RunTick()` to simulate real-time testing (or just not to hang testing environment).

In the realtime scenario, where there are live **Tick** indicators, we wouldn't like to call `Tester::RunTick()` at the fixed interval just to ensure that ticks from all **Tick** indicators are processed. Thus way we need to:

### Feature requirement

`IndicatorData` must be able to signal new tick in asynchronic manner. Thus way we will use existing `IndicatorData::EmitEntry()` method which emits data to listeners. We will extend the `ENUM_INDI_EMITTED_ENTRY_TYPE` enumeration with `INDI_EMITTED_ENTRY_TYPE_LIVE_TICK` item, which will indicate that there is a new tick that happened during live run. We can't just emit `INDI_EMITTED_ENTRY_TYPE_TICK` as a normal tick, because tested indicators are not listeners for parent indicators (**Candle** indicators). We will create a special `Indi_TesterListener` indicator for **Tester** purposes which will register itself as a listener for all **Tick** indicators. `Indi_TesterListener` will override `IndicatorData::OnDataSourceEntry()` method which will call `Platform::RunTick()`.


# Indicator Buffer

## Feature requirement

In order to support Renko indicators and have ability to retrieve bars/collect ticks to form bars, we need to introduce 

...


# IndicatorTest (Tester)

Main class used for testing in C++/Emscripten environment.

## Chart Functionality Requirements

Note that `Tester` class is an Emscripten synonym to `IndicatorTest` class.

We need two ways of displaying data on the chart:
- As bars for time-frame-based indicators (standard ones) where each bar indicates e.g., 5min time-frame
- As markers/bricks for indicators that doesn't use time, but just the marker/brick size and color/other details. An example of such indicator is Renko.

### Chart Data

Firstly we need to determine the time distance we want to see on the chart and time of a single step - essentialy the time on the left boundary and right boundary of the bars/dots in the window and distance between bars/dots on the chart. The boundary is not the rectangle of the window, but a little thinner rectangle, so left and right borders are position in center of the bars. We can use `IndicatorTest::GetTimeByScrollAndZoom()` to determine mentioned values. The input is:
- Scroll value in seconds, where 0 is the oldest time in history, not the most recent time
- Zoom level, where increasing zoom means zooming in
Result of the call to `IndicatorTest::GetTimeByScrollAndZoom()` could be directly passed to `IndicatorTest::GetValues()` method in order to retrieve `TesterValues` object containing columns:
- Those containing time of origin (from TF-based indicators)
- Those without time like Renko indicator which we still need to display
`TesterValues` containes bar/marker information like: type of value, OHLC, time open, time close, volume, optional name of the bar/marker.

#### Required modification

`TesterValues` currently holds array of `TesterValuesColumn` structures for TF and non-TF indicators' values (each column holds an array of `TesterValuesColumnValue`). The problem is that values are not grouped by indicator then column, but by column and then indicator (each value has name of the indicator), which is not optimal.

The idea is for `TesterValues` to hold array of `TesterValuesColumn` per indicator, so `TesterValues` will hold an array of `TesterValuesColumns` which each holds ID/name of the indicator and array of `TesterValuesColumn` which will finally store the value for the column (time, OHLC and so on), so we don't need additional `TesterValuesColumnValues` structure.

```mermaid
graph TD

    TesterValues --> TesterValuesColumns@{shape: processes};

    TesterValuesColumns --> TesterValuesColumn;
```

```mermaid
classDiagram

    class TesterValuesColumn {
        double time
        double value0..7 // All buffers' values
        double open
        double high
        double low
        double close
        
    }
```

## Fetching Data From History



### Chart Display

We're able to display data in two ways:
- As columns, when time-step/time-frame of the indicator is fixed so we can easily show values or grouped values (when zoomed out) as columns of a fixed size and distance between them.
- As markers/bricks/any other form if indicator is not using time-frame (TF). An example of non-TF indicator is Renko.

As displaying columns is an easy task, non-TF indicators requires more attention. Values for non-TF indicators may be distributed across the timeline or even have no associated time.

Happily, we can relate Renko indicator's bricks with a time when they happened, so that's a good starting point to the process of displaying them on the chart.

#### Considerations

The question is: When do we want to start displaying Renko bricks on the chart and in which direction? Maybe both directions? From the position (in time) of mouse pointer?


### Indicator On Indicator Testing For Non-TF Base

#### Considerations

Scenario: We want to use Moving Average on the Renko indicator. RSI is TF-based, Renko not.

When calculating value for the MA, it just uses the last values of the Renko, however, after the value of MA is estabilished, Renko indicator may create new entry. The problem is that MA indicator will become desynchronized and it's last value no longer correspond to the average of Renko values.

We need a way to force indicator on the lower level in hierarchy to update its last value.

#### Zooming

Preferred way of zooming is to zoom in exactly into position of the cursor and zoom out the same way.


# IndiBufferCache

Purpose of the class is to cache calculated values of i*INDICATOR*OnArray() methods when they are consecutively called for the same indicator and parameters. Using such buffer we could just previously calculated value (`prev_calculated`) in the buffer with a value from `OnCalculate()` method. Such buffer holds a single or OHLC prices as *ValueStorage* buffers which `OnCalculate()` could work on as it was just a price buffer. An example of such buffering is `Indi_MA::iMAOnArray()` method which reuses price buffer and calls `Indi_MA::Calculate` to work on that buffer and update its last calculated value. Without such a buffer, each call to i*INDICATOR*OnArray() method would involve recalculation of the whole price history for some indicators, where e.g., only last 30 bars are needed.

`OnCalculate()` methods requires that buffer has set input prices, either single or OHLC, we can set it via `_cache PTR_DEREF SetPriceBuffer(...);`. It is required before we can call `OnCalculate()`. There are macros that prepares prices for `OnCalculate()` from the cache.

When `OnCalculate()` method requires output buffers then we add them via `_cache PTR_DEREF AddBuffer<NativeValueStorage<double>>();`. We can check if buffers weren't already added via `_cache PTR_DEREF HasBuffers()`.

In order to update index of the `prev_calculated` value for the buffer, we use `_cache PTR_DEREF SetPrevCalculated(shift)`, which is the result of the call to `OnCalculate()` method.

To retrieve last/prev calculated value we can use `_cache PTR_DEREF GetTailValue<double>(0, rel_shift);` where `rel_shift = 0` indicates last/prev calculated value which is the result of calculation of `OnCalculate()` method.



# Real-life usage

## Test scenario

```mermaid
graph TD;

    Tester["`Tester<br>**lib.Tester**`"];
    TesterRealtimeListenerIndicator["`TesterRealtimeListenerIndicator<br>**lib.indicators.RealtimeListener**`"];
    Indi_TickProvider["`Indi_TickProvider<br>**lib.indicators.TickProvider**`"];
    IndicatorTfDummy["`IndicatorTfDummy<br>**lib.indicators.Tf**`"];
    Indi_RSI["`Indi_RSI<br>**lib.indicators.RSI**`"];

    Tester <--> TesterRealtimeListenerIndicator;
    IndicatorData --> Indi_TickProvider --> IndicatorTfDummy --> Indi_RSI;
    IndicatorTfDummy --> |Listens to| Indi_TickProvider;
    TesterRealtimeListenerIndicator --> |Listens to| Indi_TickProvider;

    IndicatorRenko["`IndicatorRenko<br>**lib.indicators.Renko**`"]

    Indi_TickProvider --> IndicatorRenko --> |Uses| Indi_RSI
```


## Indicator testing in the C++

On the C++ side we will test the indicators via the Tester class, the same way we do that in the OpenTerminal/Emscripten environment.

Currently, all the tests are inside `tests` folders. The file names for indicator tests usually follow the pattern `<indicator_name>.test.cpp`, e.g., `Indi_RSI` indicator have accompanying test file `Indi_RSI.test.cpp`. We will only test indicators in the C++ environment, because we want to include input data for testing and expected result  via `#include` directives directly in the test files. We can't do that in the MT4/MT5 environment.

All `<indicator_name>.test.cpp` test files that also have `<indicator_name>.h` file which derrives from the base indicator class should also include `"<indicator_name>.test.expected.h"` file. E.g., `Indi_RSI` indicator which has `Indi_RSI.test.cpp` test file should include `Indi_RSI.test.expected.h` file. Such file will contain an array of `IndicatorDataEntry` objects representing the expected results for the indicator calculations.

In order to make the expected data arrays we need to use additional global function `MakeExpectedEntry` that constructs and returns an `IndicatorDataEntry` object filled with the expected values for a single bar. You can see an example test values in the `Indi_RSI.test.expected.h` file. However, the expected data is just an example and should be adapted according to the specific indicator and test scenario.

What to do:

- Join tick information from the `/home/mx/ea/fx/FX31337-wasm/tests/data/` .csv files (sorted by name) into timestamp and OHLC values and store that data inside an array in the `IndicatorTest.ticks.h` file for further use by various indicators' tests.
- Include the tick data from `IndicatorTest.ticks.h` file inside the indicator test files to construct the input for the Tick indicator attached to OHLC indicator the tested indicator is attached to. 
- After you create the expected results for the indicator, make a test scenario inside the corresponding `<indicator_name>.test.cpp` file, e.g., `Indi_RSI.test.cpp` for the `Indi_RSI` indicator. Ensure that the test scenario uses the test tick data as input to tick indicator and compares the indicator's output against the expected results defined in the `<indicator_name>.test.expected.h` file. You should use the same way of testing using Tester class as the project inside `/home/mx/ea/fx/FX31337-tester` (look at the `Runner` class). The idea is to create OHLC  indicator instance. Note that you need to generate the expected result file using real algorithm calculations for that given type of indicator. Expected result must be consistent with MetaTrader behavior.

After you create testing scenario, please configure the project to compile test files you configured using additional npm command: `npm run test`. Such comand should only compile and run the test files, without affecting the main project build.

Currently, please create expected result (list of values per bar) for `Indi_RSI` indicator. It is a MetaTrader RSI indicator. Use the indicator's default parameters. If indicator should not yet produce results then mark the corresponding entries as invalid (or just don't mark them as valid).

## Generic testing code for better code reuse

To facilitate code reuse and maintain consistency across different indicator tests, we can create generic testing functions and utilities. These functions can handle common tasks such as setting up the test environment, feeding tick data to the indicators, and comparing the actual results with the expected results.

We don't need to test the OHLC data consistency, so functions like `TestIndiRSIBars` are not needed. Please remove it.

We only need to check the indicator's output against the expected results. This involves verifying that each bar's calculated value matches the corresponding expected value defined in the `<indicator_name>.test.expected.h` file. There should by global `#define` for symbol and timeframe to ensure consistency across different test scenarios.

Additionally, consider creating helper functions to:
- Load tick data from `IndicatorTest.ticks.h`.
- Initialize the indicator with default or specified parameters.
- Feed the tick data to the indicator and collect the output.
- Compare the collected output with the expected results, marking any discrepancies.

These helper functions can be reused across different indicator tests, reducing code duplication and improving maintainability.

Please implement testing also for Indi_MA indicator which is a Metatrader Moving Average indicator. Make the testing code for RSI and MA indicator use as much shared generic code as possible, leveraging the helper functions for loading tick data, initializing indicators, feeding ticks, and comparing results.

Now do testing along with creating expected results for all indicators that have corresponding `.test.cpp` file. Note that you are workin on the indicators that are identical to MetaTrader indicators. Ensure that the generic testing code can handle different indicator types and their specific parameters while maintaining a consistent testing approach.

## Veryfing indicator outputs with external source of proof

Currently we compare the indicator's output against the expected results defined in the corresponding `.test.expected.h` files. The problem is that we are not sure if these expected results are correct or if they truly reflect the behavior of the MetaTrader indicators. To increase confidence in our tests, we should verify the indicator outputs against an external source of proof, such as the actual MetaTrader platform or a trusted reference implementation. In order to do so, we need to export the calculated data from the test `.cpp` files and write them to a format that can be compared with the external source, such as CSV. This will allow us to cross-check the results and ensure that our expected values are accurate and reliable. Let the `.csv` file for each test we stored in the same folder as test and the output file name match the test file name with a `.csv` extension, e.g., for an Indi_RSI indicator test, the output CSV file should be `Indi_RSI.test.bars-output.csv`. Let there also be a csv file containing OHLC values from the candle indicator, e.g., `Indi_RSI.test.bars-input.csv`.

Create a generic function that exports the indicator's output to a CSV file and the OHLC input bars to another CSV file. This function should take the indicator's results, the OHLC input bars, the output file paths for both CSV files, and any necessary metadata (such as timestamps and bar indices) and write them in a structured CSV format. This will enable easy comparison with the external source of proof and help verify the correctness of the expected results.

Let the function stores additional file named `<test_name>.test.bars-prompt.txt` containing the prompt for an AI agent which describes how the input and output files should be tested to confirm correctness of the indicator's results. In that file we need to include name of the indicator, name of the indicator as in MetaTrader, and any relevant details about the parameters and expected behavior of the indicator. All parameters used in the test should be clearly documented in this prompt file.

Example files generated by this function for `Indi_RSI` indicator will include:
- `Indi_RSI.test.bars-output.csv` - the indicator's output values per bar.
- `Indi_RSI.test.bars-input.csv` - the OHLC input bars used by the indicator.
- `Indi_RSI.test.bars-prompt.txt` - the prompt describing how to verify the correctness of the indicator's results against the input and output CSV files.

Modify all indicators that have corresponding `.test.cpp` files to use this generic function for exporting their output and input bars to CSV files, along with the prompt file. This will standardize the verification process and allow cross-checking against external sources of proof for all indicators.

## Additional missing indicator tests

Looks like we don't have tests for those indicators:
- Indi_OHLC
- Indi_PriceRange
- Indi_Universal
- Indi_AC
- Indi_AD
- Indi_ADX
- Indi_ADXW
- Indi_AO
- Indi_ATR
- Indi_BearsPower
- Indi_BullsPower
- Indi_BWMFI
- Indi_BWZT
- Indi_CCI
- Indi_CHO
- Indi_CHV
- Indi_DEMA
- Indi_DeMarker
- Indi_Demo
- Indi_Force
- Indi_FractalAdaptiveMA
- Indi_Fractals
- Indi_Gator
- Indi_HeikenAshi
- Indi_Ichimoku
- Indi_Killzones
- Indi_MassIndex
- Indi_MFI
- Indi_Momentum
- Indi_OBV
- Indi_OsMA
- Indi_Pattern
- Indi_Price
- Indi_PriceChannel
- Indi_PriceFeeder
- Indi_PriceVolumeTrend
- Indi_RateOfChange
- Indi_RS
- Indi_RVI
- Indi_StdDev
- Indi_TEMA
- Indi_TRIX
- Indi_UltimateOscillator
- Indi_VIDYA
- Indi_ZigZagColor

Check for the comments in the indicators' test files or the classes that the tests uses for testing. E.g., `Indi_TRIX.text.cpp`  includes `Indi_TRIX.mqh` file in which we cann see following comment:

```
/**
 * Implements the Triple Exponential Average indicator.
 */
```

so we know which type of indicator we are working on.

Let match the indicator with the MetaTrader platform indicator.

If there is no corresponding MetaTrader indicacator then try to search the corrent implementation of the algorith on the web, so you can create reliable expected data for each indicators' scenarios.

If there still no information about the indicator on the web then assume that the indicator is a custom one and just prepare expected data from the result of the indicator run, so we can test that indicator later for regression.


## Ensuring that output from testing scenarios are correct

For each `Indi_<name>` indicator that has corresponding `Indi_<name>.test.cpp` file execute instructions that are written in the corresponding `Indi_<name>.test.bars-prompt.txt` file. This will ensure that the output from the testing scenarios is verified against the expected results and input bars. Write the conclusions of the test to the corresponding `Indi_<name>.test.final-thoughts.h` file. Such file should contain a summary of the test results, any discrepancies found, and any relevant observations about the indicator's behavior during the test. Let the file also contain information how to fix the problems encountered during the test.


## Exporting strategy input variables and strategy class from C++ into WASM via Emscripten

We need a script to automate the process of exporting strategy input variables and the strategy class from C++ into WASM via Emscripten. This script should:

- Parse the strategy header files to identify all input variables defined using the `input` keyword and `INPUT`, `INPUT2`, `INPUT3`, `OINPUT` macros (which are equivalent to the `input` keyword).
- In order to know if a variable should be exported, we need to parse `config/define.h` file that is inside the folder of the strategy's `.mqh` file:
  - If there is `#define __input__` then the variables defined with the `INPUT` macros should be exported.
  - If there is `#define __input2__` then the variables defined with the `INPUT2` macros should be exported.
  - If there is `#define __input3__` then the variables defined with the `INPUT3` macros should be exported.
  - If there is `#define __optimize__` then the variables defined with the `OINPUT` macros should be exported.
  No other variables should be exported.
- Generate the necessary structure with input variables and generate emscripten bindings for that structure. We will need that structure to pass it to the strategy class factory function in the WASM environment. Such structure should be placed in the bindings header file for the strategy, e.g., `Stg_<name>.bindings.h`.
- Generate a function for that given strategy that will take the input variables' structure and populate global variables associated with inputs for the strategy using the values from the structure. That function will be needed in order to set up the strategy's input variables correctly just before initializing the strategy instance via the `OnInit()` method. Such function should be placed in the bindings header file for the strategy, e.g., `Stg_<name>.bindings.h`.
- Strategy factory function will take following arguments:
  - Time-frame used for the strategy of type `ENUM_TIMEFRAMES`. Note that that type is already exported into Emscripten. We can use it now in the TypeScript via E.g., `lib.timeframes.M1` where `lib` is WASM module.
  - A structure containing the input variables for the strategy.
  - An optional pointer/reference to the EA object (the same as argument to strategy's `Init()` method). Note that `EA` class with all its methods should also be exported to Emscripten to be accessible from the WASM environment.
- Strategy factory function should call the static `Init()` method of given strategy class to construct the strategy instance which also initializes default settings.
- After constructing the strategy instance using the factory function, it should call the function that modifies global variables of the strategy using the values from the input variables' structure. Such function was previously generated for that strategy.
- Now call the `OnInit()` method on the instance to perform any necessary initialization steps. `OnInit()` will use actual values of the strategy's input variables, which have been set up in the previous step.
- Ensure that the strategy class itself is properly exported so that it can be instantiated and used within the WASM context.
- The class doesn't need exporting a constructor as the factory function will handle the construction and initialization of the strategy instance.
- Handle any dependencies or linked classes, such as `Trade` and `IndicatorData`, to ensure they are also accessible from WASM. Emscripten bindings should be generated for these classes as well and placed at the bottom of their respective header files, guarded with appropriate `#ifdef __EMSCRIPTEN__` directives.
- Output with Emscripten bindings for the strategies should be stored in a file next to the corresponding strategy header file, e.g., for `Stg_MA.mqh` strategy file the bindings file will be `Stg_MA.bindings.h` and that file will be quarded with #ifdefs to be only included in the WASM build. An example of the strategy bindings file:
```cpp
// WARNING: THIS FILE WAS AUTOGENERATED! DO NOT EDIT IT MANUALLY.

#pragma once

#include <emscripten.h>
#include <emscripten/bind.h>

#ifdef __EMSCRIPTEN__

// Emscripten bindings for the strategy go here.

#endif
```

The goal is to enable seamless interaction with the strategy and its inputs from a web environment, allowing for testing, configuration, and execution of strategies directly in the browser.

Emscripten bindings for the strategies should be put into a `strategies` namespace, similarly as indicator, e.g., `indicators` namespace is used for indicator bindings, e.g., `Indi_MA` indicator bindings are in the `indicators` namespace:
```cpp
EMSCRIPTEN_BINDINGS(Indi_MA) {
  emscripten::class_<Indi_MA, emscripten::base<Indicator<IndiMAParams>>>("indicators.MA")
```
so we should put the `Stg_MA` strategy bindings into the `strategies` namespace, e.g., `strategies.Stg_MA` like:
```cpp
EMSCRIPTEN_BINDINGS(Stg_MA) {
  emscripten::class_<Stg_MA, emscripten::base<Strategy>>("strategies.MA")
```
so we don't use `Stg_` in the exposed name, only the strategy name itself.

Note that all exports of classes to Emscripten should be at the bottom of the class file itself. One exception is when it's a strategy class, in which case the bindings can be placed in the corresponding `Stg_<name>.bindings.h` file to keep the strategy class file clean and maintainable.
