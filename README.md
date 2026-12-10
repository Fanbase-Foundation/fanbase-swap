# Fanbase Swap

Token swap for Fanbase, based on Uniswap V2: core (https://github.com/Uniswap/v2-core, commit `6a9e7c9`) and periphery (https://github.com/Uniswap/v2-periphery, commit `ed24991`).

Changes from Uniswap V2: names only. Contracts, the LP token ("Fanbase V2", "FNB-V2"), the flash-swap callback (`fanbaseV2Call`) and error messages are renamed, and the pair init code hash in `FanbaseV2Library` is set for the renamed pair. Math and logic are unchanged. The protocol fee is the Uniswap V2 one: when `feeTo` is set, it receives 1/6 of the 0.3% swap fee.

- `core/`: `FanbaseV2Factory` and `FanbaseV2Pair`, solc 0.5.16.
- `periphery/`: `FanbaseV2Router02`, solc 0.6.6. `TransferHelper` is copied unmodified from `@uniswap/lib` 4.0.1-alpha.
- `test/`: Foundry tests, ported from the upstream tests with the same numbers. They deploy the exact build of `core/` and `periphery/`.

Pair init code hash: `0x5fa74f34962a418c2cee0a022e7e7f080c3ad9db5bb8d674c342c5fb8ea4b2f9`.

## Build and test

```
cd core && forge build
cd ../periphery && forge build
cd ../test && forge test
```

Compiler settings (optimizer 999999 runs, EVM istanbul) match the upstream Uniswap V2 build. Any change to the pair source, comments included, changes the init code hash: update `FanbaseV2Library` and run the tests, which check it.

## License

GPL-3.0, see `core/LICENSE`, `periphery/LICENSE` and `NOTICE`.
