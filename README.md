# Fanbase Swap

Fanbase Swap is a decentralized exchange for ERC-20 tokens. Anyone can create a pair, provide liquidity and swap. It is Uniswap V2 under the Fanbase name: the math and the logic are unchanged.

## Contracts

- [`FanbaseV2Factory`](core/contracts/FanbaseV2Factory.sol) creates pairs and holds the protocol fee setting.
- [`FanbaseV2Pair`](core/contracts/FanbaseV2Pair.sol) holds the liquidity of two tokens, swaps them and issues the LP token.
- [`FanbaseV2Router02`](periphery/contracts/FanbaseV2Router02.sol) is the entry point for users: liquidity and swaps, with ETH support, slippage limits and deadlines.

A swap costs 0.3%. When the protocol fee is on, 1/6 of it goes to the protocol and the rest to liquidity providers.

## Differences from Uniswap V2

Based on [v2-core](https://github.com/Uniswap/v2-core) (`6a9e7c9`) and [v2-periphery](https://github.com/Uniswap/v2-periphery) (`ed24991`). Only names are changed: the contracts, the LP token (`FNB-V2`), the error messages and the flash swap callback, which is `fanbaseV2Call`. The pair init code hash is therefore different:

```
0x5fa74f34962a418c2cee0a022e7e7f080c3ad9db5bb8d674c342c5fb8ea4b2f9
```

## Testnet deployments

These contracts are deployed for testing only, on Arbitrum Sepolia. There is no mainnet deployment yet.

| Contract | Address |
|---|---|
| FanbaseV2Factory | [`0xe4298F81A4B86857C73C1065e71aC271dacbb504`](https://sepolia.arbiscan.io/address/0xe4298F81A4B86857C73C1065e71aC271dacbb504) |
| FanbaseV2Router02 | [`0x4F95D06A8721AFfF3e9e85972acc5Ad72079326e`](https://sepolia.arbiscan.io/address/0x4F95D06A8721AFfF3e9e85972acc5Ad72079326e) |

## Build and test

Requires [Foundry](https://book.getfoundry.sh).

```
git submodule update --init --recursive
(cd core && forge build)
(cd periphery && forge build)
(cd test && forge test)
```

## License

GPL-3.0, see [`core/LICENSE`](core/LICENSE), [`periphery/LICENSE`](periphery/LICENSE) and [`NOTICE`](NOTICE).
