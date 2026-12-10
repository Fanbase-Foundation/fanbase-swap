# Fanbase Swap

Token swap for Fanbase: Uniswap V2 core (https://github.com/Uniswap/v2-core, commit `6a9e7c9`) and periphery (https://github.com/Uniswap/v2-periphery, commit `ed24991`), unmodified.

- `core/`: `UniswapV2Factory` and `UniswapV2Pair`, solc 0.5.16.
- `periphery/`: `UniswapV2Router02`, solc 0.6.6.

The build reproduces the Uniswap V2 pair bytecode, so the pair init code hash stays the upstream value `0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f`. The router therefore needs no change.

## Build

```
cd core && forge build
cd ../periphery && forge build
```

Periphery needs `@uniswap/lib` 4.0.1-alpha in `periphery/node_modules`. Compiler settings (optimizer 999999 runs, EVM istanbul) match the upstream `.waffle.json`.

## License

GPL-3.0, see `core/LICENSE`, `periphery/LICENSE` and `NOTICE`.
