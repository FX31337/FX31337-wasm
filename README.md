# FX31337-wasm

## Build

1. `npm install`
1. `npm run build`

WebAssembly files should be compiled in `dist/` directory.

## Testing

### Indicator tests

`npm run test` compiles and runs every `*.test.cpp` that has a matching
`*.test.expected.h` or `*.test.scenario-1.expected.h` with the native compiler.

Each scenario also exports the bars it ran on and the values it calculated to
`<Indi>.test.scenario-<n>.bars-input.csv` and
`<Indi>.test.scenario-<n>.bars-output.csv`, together with a verification prompt
in `<Indi>.test.scenario-<n>.bars-prompt.md`.

### Verifying the exported bars

`npm run verify:bars` follows the instructions in those prompt files: it
recalculates every exported scenario from the input bars with an independent
implementation and compares the result with the exported values row by row.

```
npm run verify:bars                    # verify everything
npm run verify:bars -- Indi_RSI        # only matching indicators
npm run verify:bars -- --verbose       # list every mismatch
npm run verify:bars -- --json out.json # write a machine-readable report
```

The conclusions are recorded in `<Indi>.test.final-thoughts.md` next to each
test. Regenerate them with `npm run verify:bars:thoughts`.

### npm

Run `npm run start` to run a local HTTP server.

### Python

Install requirements by: `pip3 install -r tests/python/requirements.txt`.

Run scripts in: `tests/python/`.
