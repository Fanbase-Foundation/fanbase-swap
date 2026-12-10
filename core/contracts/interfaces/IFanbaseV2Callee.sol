// SPDX-License-Identifier: GPL-3.0
// Based on Uniswap V2 (https://github.com/Uniswap/v2-core). Modified by Fanbase (2026): names only.

pragma solidity >=0.5.0;

interface IFanbaseV2Callee {
    function fanbaseV2Call(address sender, uint amount0, uint amount1, bytes calldata data) external;
}
