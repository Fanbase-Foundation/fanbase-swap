// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.28;

import {Base, IPair} from "./Base.sol";
import {DeflatingERC20} from "./Mocks.sol";

/// Ported from Uniswap v2-periphery test/UniswapV2Router01.spec.ts (Router02 part) and
/// UniswapV2Router02.spec.ts, same numbers. Gas-exact tests are not ported.
contract RouterTest is Base {
    uint256 internal constant MAX = type(uint256).max;

    IPair internal pair;
    IPair internal wethPair;
    DeflatingERC20 internal dtt;

    function setUp() public override {
        super.setUp();
        pair = IPair(factory.createPair(address(token0), address(token1)));
        dtt = new DeflatingERC20(10_000e18);
        wethPair = IPair(factory.createPair(address(dtt), address(weth)));
        token0.approve(address(router), MAX);
        token1.approve(address(router), MAX);
        dtt.approve(address(router), MAX);
        weth.approve(address(router), MAX);
        vm.deal(wallet, 1000e18);
    }

    function _routerHoldsNoEth() internal view {
        assertEq(address(router).balance, 0);
    }

    function _addLiquidity(uint256 a0, uint256 a1) internal {
        token0.transfer(address(pair), a0);
        token1.transfer(address(pair), a1);
        pair.mint(wallet);
    }

    function test_factoryAndWeth() public view {
        assertEq(router.factory(), address(factory));
        assertEq(router.WETH(), address(weth));
    }

    function test_addLiquidity() public {
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Mint(address(router), 1e18, 4e18);
        router.addLiquidity(address(token0), address(token1), 1e18, 4e18, 0, 0, wallet, MAX);
        assertEq(pair.balanceOf(wallet), 2e18 - MINIMUM_LIQUIDITY);
        _routerHoldsNoEth();
    }

    function test_addLiquidity_createsPair() public {
        address newToken = address(new DeflatingERC20(1e18));
        assertEq(factory.getPair(newToken, address(token0)), address(0));
        DeflatingERC20(newToken).approve(address(router), MAX);
        router.addLiquidity(newToken, address(token0), 1e17, 1e17, 0, 0, wallet, MAX);
        assertTrue(factory.getPair(newToken, address(token0)) != address(0));
    }

    function test_addLiquidity_minAmounts() public {
        _addLiquidity(1e18, 4e18);
        vm.expectRevert(bytes("FanbaseV2Router: INSUFFICIENT_B_AMOUNT"));
        router.addLiquidity(address(token0), address(token1), 1e18, 4e18, 0, 4e18 + 1, wallet, MAX);
        vm.expectRevert(bytes("FanbaseV2Router: INSUFFICIENT_A_AMOUNT"));
        router.addLiquidity(address(token0), address(token1), 2e18, 4e18, 1e18 + 1, 0, wallet, MAX);
    }

    function test_deadline() public {
        vm.expectRevert(bytes("FanbaseV2Router: EXPIRED"));
        router.addLiquidity(address(token0), address(token1), 1e18, 4e18, 0, 0, wallet, block.timestamp - 1);
    }

    function test_addLiquidityETH() public {
        IPair p = IPair(factory.createPair(address(token0), address(weth)));
        router.addLiquidityETH{value: 4e18}(address(token0), 1e18, 1e18, 4e18, wallet, MAX);
        assertEq(p.balanceOf(wallet), 2e18 - MINIMUM_LIQUIDITY);
        _routerHoldsNoEth();
    }

    function test_addLiquidityETH_refundsDust() public {
        router.addLiquidityETH{value: 4e18}(address(token0), 1e18, 1e18, 4e18, wallet, MAX);
        uint256 before = wallet.balance;
        router.addLiquidityETH{value: 5e18}(address(token0), 1e18, 0, 0, wallet, MAX);
        assertEq(before - wallet.balance, 4e18);
        _routerHoldsNoEth();
    }

    function test_removeLiquidity() public {
        _addLiquidity(1e18, 4e18);
        pair.approve(address(router), MAX);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Burn(address(router), 1e18 - 500, 4e18 - 2000, wallet);
        router.removeLiquidity(address(token0), address(token1), 2e18 - MINIMUM_LIQUIDITY, 0, 0, wallet, MAX);
        assertEq(pair.balanceOf(wallet), 0);
        assertEq(token0.balanceOf(wallet), token0.totalSupply() - 500);
        assertEq(token1.balanceOf(wallet), token1.totalSupply() - 2000);
    }

    function test_removeLiquidity_minAmounts() public {
        _addLiquidity(1e18, 4e18);
        pair.approve(address(router), MAX);
        uint256 lp = 2e18 - MINIMUM_LIQUIDITY;
        vm.expectRevert(bytes("FanbaseV2Router: INSUFFICIENT_A_AMOUNT"));
        router.removeLiquidity(address(token0), address(token1), lp, 1e18, 0, wallet, MAX);
        vm.expectRevert(bytes("FanbaseV2Router: INSUFFICIENT_B_AMOUNT"));
        router.removeLiquidity(address(token0), address(token1), lp, 0, 4e18, wallet, MAX);
    }

    function _addTokenEth(uint256 tokenAmount, uint256 ethAmount) internal returns (IPair p) {
        router.addLiquidityETH{value: ethAmount}(address(token0), tokenAmount, tokenAmount, ethAmount, wallet, MAX);
        p = IPair(factory.getPair(address(token0), address(weth)));
    }

    function test_removeLiquidityETH() public {
        IPair p = _addTokenEth(1e18, 4e18);
        p.approve(address(router), MAX);
        uint256 tokenBefore = token0.balanceOf(wallet);
        uint256 ethBefore = wallet.balance;
        router.removeLiquidityETH(address(token0), 2e18 - MINIMUM_LIQUIDITY, 0, 0, wallet, MAX);
        assertEq(p.balanceOf(wallet), 0);
        assertEq(token0.balanceOf(wallet) - tokenBefore, 1e18 - 500);
        assertEq(wallet.balance - ethBefore, 4e18 - 2000);
        _routerHoldsNoEth();
    }

    function _permitSig(IPair p, address owner, uint256 key, uint256 value)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                p.DOMAIN_SEPARATOR(),
                keccak256(abi.encode(p.PERMIT_TYPEHASH(), owner, address(router), value, p.nonces(owner), MAX))
            )
        );
        (v, r, s) = vm.sign(key, digest);
    }

    function test_removeLiquidityWithPermit() public {
        (address owner, uint256 key) = makeAddrAndKey("owner");
        token0.transfer(address(pair), 1e18);
        token1.transfer(address(pair), 4e18);
        pair.mint(owner);
        uint256 lp = 2e18 - MINIMUM_LIQUIDITY;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(pair, owner, key, lp);
        vm.prank(owner);
        router.removeLiquidityWithPermit(address(token0), address(token1), lp, 0, 0, owner, MAX, false, v, r, s);
        assertEq(pair.balanceOf(owner), 0);
        assertEq(token0.balanceOf(owner), 1e18 - 500);
        assertEq(token1.balanceOf(owner), 4e18 - 2000);
    }

    function test_removeLiquidityETHWithPermit() public {
        (address owner, uint256 key) = makeAddrAndKey("owner");
        router.addLiquidityETH{value: 4e18}(address(token0), 1e18, 1e18, 4e18, owner, MAX);
        IPair p = IPair(factory.getPair(address(token0), address(weth)));
        uint256 lp = 2e18 - MINIMUM_LIQUIDITY;
        (uint8 v, bytes32 r, bytes32 s) = _permitSig(p, owner, key, lp);
        vm.prank(owner);
        router.removeLiquidityETHWithPermit(address(token0), lp, 0, 0, owner, MAX, false, v, r, s);
        assertEq(p.balanceOf(owner), 0);
        assertEq(token0.balanceOf(owner), 1e18 - 500);
        assertEq(owner.balance, 4e18 - 2000);
    }

    // ---------- swaps, numbers from the upstream tests ----------

    function test_swapExactTokensForTokens() public {
        _addLiquidity(5e18, 10e18);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Swap(address(router), 1e18, 0, 0, 1662497915624478906, wallet);
        uint256[] memory amounts =
            router.swapExactTokensForTokens(1e18, 0, _path(address(token0), address(token1)), wallet, MAX);
        assertEq(amounts[0], 1e18);
        assertEq(amounts[1], 1662497915624478906);
    }

    function test_swapExactTokensForTokens_minOut() public {
        _addLiquidity(5e18, 10e18);
        address[] memory p = _path(address(token0), address(token1));
        vm.expectRevert(bytes("FanbaseV2Router: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForTokens(1e18, 1662497915624478907, p, wallet, MAX);
    }

    function test_swapTokensForExactTokens() public {
        _addLiquidity(5e18, 10e18);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Swap(address(router), 557227237267357629, 0, 0, 1e18, wallet);
        uint256[] memory amounts =
            router.swapTokensForExactTokens(1e18, MAX, _path(address(token0), address(token1)), wallet, MAX);
        assertEq(amounts[0], 557227237267357629);
        assertEq(amounts[1], 1e18);
        address[] memory p = _path(address(token0), address(token1));
        vm.expectRevert(bytes("FanbaseV2Router: EXCESSIVE_INPUT_AMOUNT"));
        router.swapTokensForExactTokens(1e18, 1, p, wallet, MAX);
    }

    function test_swapExactETHForTokens() public {
        IPair p = _addTokenEth(10e18, 5e18);
        uint256 before = token0.balanceOf(wallet);
        uint256[] memory amounts =
            router.swapExactETHForTokens{value: 1e18}(0, _path(address(weth), address(token0)), wallet, MAX);
        assertEq(amounts[1], 1662497915624478906);
        assertEq(token0.balanceOf(wallet) - before, 1662497915624478906);

        _routerHoldsNoEth();
        address[] memory bad = _path(address(token0), address(weth));
        vm.expectRevert(bytes("FanbaseV2Router: INVALID_PATH"));
        router.swapExactETHForTokens{value: 1e18}(0, bad, wallet, MAX);
    }

    function test_swapTokensForExactETH() public {
        _addTokenEth(5e18, 10e18);
        uint256 ethBefore = wallet.balance;
        uint256[] memory amounts =
            router.swapTokensForExactETH(1e18, MAX, _path(address(token0), address(weth)), wallet, MAX);
        assertEq(amounts[0], 557227237267357629);
        assertEq(wallet.balance - ethBefore, 1e18);
        _routerHoldsNoEth();
    }

    function test_swapExactTokensForETH() public {
        _addTokenEth(5e18, 10e18);
        uint256 ethBefore = wallet.balance;
        uint256[] memory amounts =
            router.swapExactTokensForETH(1e18, 0, _path(address(token0), address(weth)), wallet, MAX);
        assertEq(amounts[1], 1662497915624478906);
        assertEq(wallet.balance - ethBefore, 1662497915624478906);
        _routerHoldsNoEth();
    }

    function test_swapETHForExactTokens() public {
        _addTokenEth(10e18, 5e18);
        uint256 ethBefore = wallet.balance;
        uint256[] memory amounts =
            router.swapETHForExactTokens{value: 1e18}(1e18, _path(address(weth), address(token0)), wallet, MAX);
        assertEq(amounts[0], 557227237267357629);
        assertEq(ethBefore - wallet.balance, 557227237267357629); // the rest is refunded
        _routerHoldsNoEth();
    }

    function test_multiHop() public {
        _addLiquidity(10e18, 10e18);
        _addTokenEth(10e18, 10e18);
        address[] memory p = new address[](3);
        p[0] = address(token1);
        p[1] = address(token0);
        p[2] = address(weth);
        uint256[] memory expected = router.getAmountsOut(1e18, p);
        uint256 ethBefore = wallet.balance;
        router.swapExactTokensForETH(1e18, expected[2], p, wallet, MAX);
        assertEq(wallet.balance - ethBefore, expected[2]);
    }

    // ---------- Router02 views ----------

    function test_quote() public {
        assertEq(router.quote(1, 100, 200), 2);
        assertEq(router.quote(2, 200, 100), 1);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_AMOUNT"));
        router.quote(0, 100, 200);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_LIQUIDITY"));
        router.quote(1, 0, 200);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_LIQUIDITY"));
        router.quote(1, 100, 0);
    }

    function test_getAmountOut() public {
        assertEq(router.getAmountOut(2, 100, 100), 1);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_INPUT_AMOUNT"));
        router.getAmountOut(0, 100, 100);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_LIQUIDITY"));
        router.getAmountOut(2, 0, 100);
    }

    function test_getAmountIn() public {
        assertEq(router.getAmountIn(1, 100, 100), 2);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.getAmountIn(0, 100, 100);
        vm.expectRevert(bytes("FanbaseV2Library: INSUFFICIENT_LIQUIDITY"));
        router.getAmountIn(1, 100, 0);
    }

    function test_getAmountsOutIn() public {
        router.addLiquidity(address(token0), address(token1), 10000, 10000, 0, 0, wallet, MAX);
        address[] memory one = new address[](1);
        one[0] = address(token0);
        vm.expectRevert(bytes("FanbaseV2Library: INVALID_PATH"));
        router.getAmountsOut(2, one);
        vm.expectRevert(bytes("FanbaseV2Library: INVALID_PATH"));
        router.getAmountsIn(1, one);
        address[] memory p = _path(address(token0), address(token1));
        uint256[] memory out = router.getAmountsOut(2, p);
        assertEq(out[0], 2);
        assertEq(out[1], 1);
        uint256[] memory inn = router.getAmountsIn(1, p);
        assertEq(inn[0], 2);
        assertEq(inn[1], 1);
    }

    // ---------- fee-on-transfer tokens (Router02) ----------

    function _addDtt(uint256 dttAmount, uint256 ethAmount) internal {
        router.addLiquidityETH{value: ethAmount}(address(dtt), dttAmount, dttAmount, ethAmount, wallet, MAX);
    }

    function test_feeOnTransfer_removeLiquidityETH() public {
        _addDtt(1e18, 4e18);
        uint256 lp = wethPair.balanceOf(wallet);
        (uint112 r0, uint112 r1,) = wethPair.getReserves();
        uint256 total = wethPair.totalSupply();
        uint256 dttReserve = wethPair.token0() == address(dtt) ? r0 : r1;
        uint256 ethReserve = wethPair.token0() == address(dtt) ? r1 : r0;
        uint256 dttExpected = dttReserve * lp / total;
        uint256 ethExpected = ethReserve * lp / total;
        wethPair.approve(address(router), MAX);
        uint256 ethBefore = wallet.balance;
        router.removeLiquidityETHSupportingFeeOnTransferTokens(
            address(dtt), lp, dttExpected * 99 / 100, ethExpected, wallet, MAX
        );
        assertEq(wallet.balance - ethBefore, ethExpected);
        _routerHoldsNoEth();
    }

    function test_feeOnTransfer_swapExactTokensForTokens() public {
        _addDtt(5e18, 10e18);
        // DTT -> WETH
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            1e18, 0, _path(address(dtt), address(weth)), wallet, MAX
        );
        // WETH -> DTT
        weth.deposit{value: 1e18}();
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            1e18, 0, _path(address(weth), address(dtt)), wallet, MAX
        );
    }

    function test_feeOnTransfer_swapExactETHForTokens() public {
        _addDtt(10e18, 5e18);
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 1e18}(
            0, _path(address(weth), address(dtt)), wallet, MAX
        );
        _routerHoldsNoEth();
    }

    function test_feeOnTransfer_swapExactTokensForETH() public {
        _addDtt(5e18, 10e18);
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(
            1e18, 0, _path(address(dtt), address(weth)), wallet, MAX
        );
        _routerHoldsNoEth();
    }

    /// The normal swap fails for a fee-on-transfer token; the "supporting" variant must be used.
    function test_feeOnTransfer_normalSwapReverts() public {
        _addDtt(5e18, 10e18);
        address[] memory p = _path(address(dtt), address(weth));
        vm.expectRevert(bytes("FanbaseV2: K"));
        router.swapExactTokensForTokens(1e18, 0, p, wallet, MAX);
    }
}
