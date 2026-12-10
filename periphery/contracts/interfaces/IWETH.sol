// SPDX-License-Identifier: GPL-3.0
// From Uniswap V2 (https://github.com/Uniswap/v2-periphery), unmodified.

pragma solidity >=0.5.0;

interface IWETH {
    function deposit() external payable;
    function transfer(address to, uint value) external returns (bool);
    function withdraw(uint) external;
}
