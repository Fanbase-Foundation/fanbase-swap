// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.28;

interface IPairLike {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function mint(address to) external returns (uint256);
    function burn(address to) external returns (uint256, uint256);
    function skim(address to) external;
    function sync() external;
}

interface ITokenLike {
    function transfer(address to, uint256 value) external returns (bool);
}

/// Flash-swap receiver for tests: repays the exact cost, one unit less, or calls the pair again.
contract FlashBorrower {
    enum Mode {
        Repay,
        Underpay,
        ReenterSwap,
        ReenterMint,
        ReenterBurn,
        ReenterSkim,
        ReenterSync
    }

    address public lastSender;
    uint256 public calls;

    function borrow(address pair, uint256 amount0, uint256 amount1, Mode mode) external {
        IPairLike(pair).swap(amount0, amount1, address(this), abi.encode(mode));
    }

    function fanbaseV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        lastSender = sender;
        calls++;
        IPairLike pair = IPairLike(msg.sender);
        Mode mode = abi.decode(data, (Mode));
        if (mode == Mode.ReenterSwap) pair.swap(1, 0, address(this), "");
        if (mode == Mode.ReenterMint) pair.mint(address(this));
        if (mode == Mode.ReenterBurn) pair.burn(address(this));
        if (mode == Mode.ReenterSkim) pair.skim(address(this));
        if (mode == Mode.ReenterSync) pair.sync();
        uint256 less = mode == Mode.Underpay ? 1 : 0;
        if (amount0 > 0) ITokenLike(pair.token0()).transfer(msg.sender, _cost(amount0) - less);
        if (amount1 > 0) ITokenLike(pair.token1()).transfer(msg.sender, _cost(amount1) - less);
    }

    /// smallest repayment in the same token that covers the 0.3% fee, rounded up
    function _cost(uint256 amount) private pure returns (uint256) {
        return (amount * 1000 + 996) / 997;
    }
}
