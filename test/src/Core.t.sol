// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.28;

import {Base, IPair, IFactory} from "./Base.sol";

/// Ported from Uniswap v2-core test/UniswapV2Factory.spec.ts, UniswapV2Pair.spec.ts and
/// UniswapV2ERC20.spec.ts, same numbers. Gas-exact tests are not ported.
contract CoreTest is Base {
    IPair internal pair;

    function setUp() public override {
        super.setUp();
        pair = IPair(factory.createPair(address(token0), address(token1)));
    }

    // ---------- build ----------

    function test_libraryHashMatchesPairBuild() public view {
        assertEq(keccak256(vm.getCode(PAIR)), INIT_CODE_HASH);
    }

    function test_names() public view {
        assertEq(pair.name(), "Fanbase V2");
        assertEq(pair.symbol(), "FNB-V2");
        assertEq(pair.decimals(), 18);
    }

    // ---------- factory ----------

    function test_factory_initialState() public {
        IFactory fresh = IFactory(deployCode(FACTORY, abi.encode(wallet)));
        assertEq(fresh.feeTo(), address(0));
        assertEq(fresh.feeToSetter(), wallet);
        assertEq(fresh.allPairsLength(), 0);
    }

    function _create2(address a, address b) internal view returns (address) {
        (address t0, address t1) = a < b ? (a, b) : (b, a);
        return address(
            uint160(
                uint256(
                    keccak256(
                        abi.encodePacked(hex"ff", address(factory), keccak256(abi.encodePacked(t0, t1)), INIT_CODE_HASH)
                    )
                )
            )
        );
    }

    function _checkCreatePair(address a, address b) internal {
        address expected = _create2(a, b);
        (address t0, address t1) = a < b ? (a, b) : (b, a);
        uint256 n = factory.allPairsLength();
        vm.expectEmit(true, true, false, true, address(factory));
        emit IFactoryEvents.PairCreated(t0, t1, expected, n + 1);
        assertEq(factory.createPair(a, b), expected);
        vm.expectRevert(bytes("FanbaseV2: PAIR_EXISTS"));
        factory.createPair(a, b);
        vm.expectRevert(bytes("FanbaseV2: PAIR_EXISTS"));
        factory.createPair(b, a);
        assertEq(factory.getPair(a, b), expected);
        assertEq(factory.getPair(b, a), expected);
        assertEq(factory.allPairs(n), expected);
        assertEq(factory.allPairsLength(), n + 1);
        assertEq(IPair(expected).factory(), address(factory));
        assertEq(IPair(expected).token0(), t0);
        assertEq(IPair(expected).token1(), t1);
    }

    function test_createPair() public {
        _checkCreatePair(0x1000000000000000000000000000000000000000, 0x2000000000000000000000000000000000000000);
    }

    function test_createPair_reverse() public {
        _checkCreatePair(0x2000000000000000000000000000000000000000, 0x1000000000000000000000000000000000000000);
    }

    function test_createPair_badTokens() public {
        vm.expectRevert(bytes("FanbaseV2: IDENTICAL_ADDRESSES"));
        factory.createPair(address(token0), address(token0));
        vm.expectRevert(bytes("FanbaseV2: ZERO_ADDRESS"));
        factory.createPair(address(0), address(token0));
    }

    function test_setFeeTo() public {
        vm.prank(other);
        vm.expectRevert(bytes("FanbaseV2: FORBIDDEN"));
        factory.setFeeTo(other);
        factory.setFeeTo(wallet);
        assertEq(factory.feeTo(), wallet);
    }

    function test_setFeeToSetter() public {
        vm.prank(other);
        vm.expectRevert(bytes("FanbaseV2: FORBIDDEN"));
        factory.setFeeToSetter(other);
        factory.setFeeToSetter(other);
        assertEq(factory.feeToSetter(), other);
        vm.expectRevert(bytes("FanbaseV2: FORBIDDEN"));
        factory.setFeeToSetter(wallet);
    }

    // ---------- pair ----------

    function _addLiquidity(uint256 a0, uint256 a1) internal {
        token0.transfer(address(pair), a0);
        token1.transfer(address(pair), a1);
        pair.mint(wallet);
    }

    function test_mint() public {
        uint256 a0 = 1e18;
        uint256 a1 = 4e18;
        token0.transfer(address(pair), a0);
        token1.transfer(address(pair), a1);
        uint256 expectedLiquidity = 2e18;
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Sync(uint112(a0), uint112(a1));
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Mint(wallet, a0, a1);
        pair.mint(wallet);
        assertEq(pair.totalSupply(), expectedLiquidity);
        assertEq(pair.balanceOf(wallet), expectedLiquidity - MINIMUM_LIQUIDITY);
        assertEq(pair.balanceOf(address(0)), MINIMUM_LIQUIDITY);
        assertEq(token0.balanceOf(address(pair)), a0);
        assertEq(token1.balanceOf(address(pair)), a1);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, a0);
        assertEq(r1, a1);
    }

    function _getInputPrice(uint256 swapAmount, uint256 a0, uint256 a1, uint256 expectedOut) internal {
        _addLiquidity(a0, a1);
        token0.transfer(address(pair), swapAmount);
        vm.expectRevert(bytes("FanbaseV2: K"));
        pair.swap(0, expectedOut + 1, wallet, "");
        pair.swap(0, expectedOut, wallet, "");
    }

    function test_getInputPrice_0() public { _getInputPrice(1e18, 5e18, 10e18, 1662497915624478906); }
    function test_getInputPrice_1() public { _getInputPrice(1e18, 10e18, 5e18, 453305446940074565); }
    function test_getInputPrice_2() public { _getInputPrice(2e18, 5e18, 10e18, 2851015155847869602); }
    function test_getInputPrice_3() public { _getInputPrice(2e18, 10e18, 5e18, 831248957812239453); }
    function test_getInputPrice_4() public { _getInputPrice(1e18, 10e18, 10e18, 906610893880149131); }
    function test_getInputPrice_5() public { _getInputPrice(1e18, 100e18, 100e18, 987158034397061298); }
    function test_getInputPrice_6() public { _getInputPrice(1e18, 1000e18, 1000e18, 996006981039903216); }

    function _optimistic(uint256 outputAmount, uint256 a0, uint256 a1, uint256 inputAmount) internal {
        _addLiquidity(a0, a1);
        token0.transfer(address(pair), inputAmount);
        vm.expectRevert(bytes("FanbaseV2: K"));
        pair.swap(outputAmount + 1, 0, wallet, "");
        pair.swap(outputAmount, 0, wallet, "");
    }

    function test_optimistic_0() public { _optimistic(997000000000000000, 5e18, 10e18, 1e18); }
    function test_optimistic_1() public { _optimistic(997000000000000000, 10e18, 5e18, 1e18); }
    function test_optimistic_2() public { _optimistic(997000000000000000, 5e18, 5e18, 1e18); }
    function test_optimistic_3() public { _optimistic(1e18, 5e18, 5e18, 1003009027081243732); }

    function test_swap_token0() public {
        uint256 a0 = 5e18;
        uint256 a1 = 10e18;
        _addLiquidity(a0, a1);
        uint256 swapAmount = 1e18;
        uint256 out = 1662497915624478906;
        token0.transfer(address(pair), swapAmount);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Swap(wallet, swapAmount, 0, 0, out, wallet);
        pair.swap(0, out, wallet, "");
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, a0 + swapAmount);
        assertEq(r1, a1 - out);
        assertEq(token0.balanceOf(wallet), token0.totalSupply() - a0 - swapAmount);
        assertEq(token1.balanceOf(wallet), token1.totalSupply() - a1 + out);
    }

    function test_swap_token1() public {
        uint256 a0 = 5e18;
        uint256 a1 = 10e18;
        _addLiquidity(a0, a1);
        uint256 swapAmount = 1e18;
        uint256 out = 453305446940074565;
        token1.transfer(address(pair), swapAmount);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Swap(wallet, 0, swapAmount, out, 0, wallet);
        pair.swap(out, 0, wallet, "");
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, a0 - out);
        assertEq(r1, a1 + swapAmount);
        assertEq(token0.balanceOf(wallet), token0.totalSupply() - a0 + out);
        assertEq(token1.balanceOf(wallet), token1.totalSupply() - a1 - swapAmount);
    }

    function test_burn() public {
        _addLiquidity(3e18, 3e18);
        uint256 expectedLiquidity = 3e18;
        pair.transfer(address(pair), expectedLiquidity - MINIMUM_LIQUIDITY);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Sync(1000, 1000);
        vm.expectEmit(true, true, true, true, address(pair));
        emit IPair.Burn(wallet, 3e18 - 1000, 3e18 - 1000, wallet);
        pair.burn(wallet);
        assertEq(pair.balanceOf(wallet), 0);
        assertEq(pair.totalSupply(), MINIMUM_LIQUIDITY);
        assertEq(token0.balanceOf(address(pair)), 1000);
        assertEq(token1.balanceOf(address(pair)), 1000);
        assertEq(token0.balanceOf(wallet), token0.totalSupply() - 1000);
        assertEq(token1.balanceOf(wallet), token1.totalSupply() - 1000);
    }

    function _encodePrice(uint256 r0, uint256 r1) internal pure returns (uint256, uint256) {
        return ((r1 << 112) / r0, (r0 << 112) / r1);
    }

    function test_priceCumulativeLast() public {
        _addLiquidity(3e18, 3e18);
        (,, uint32 ts) = pair.getReserves();
        vm.warp(uint256(ts) + 1);
        pair.sync();
        (uint256 p0, uint256 p1) = _encodePrice(3e18, 3e18);
        assertEq(pair.price0CumulativeLast(), p0);
        assertEq(pair.price1CumulativeLast(), p1);
        (,, uint32 ts1) = pair.getReserves();
        assertEq(ts1, uint256(ts) + 1);

        token0.transfer(address(pair), 3e18);
        vm.warp(uint256(ts) + 10);
        pair.swap(0, 1e18, wallet, "");
        assertEq(pair.price0CumulativeLast(), p0 * 10);
        assertEq(pair.price1CumulativeLast(), p1 * 10);

        vm.warp(uint256(ts) + 20);
        pair.sync();
        (uint256 n0, uint256 n1) = _encodePrice(6e18, 2e18);
        assertEq(pair.price0CumulativeLast(), p0 * 10 + n0 * 10);
        assertEq(pair.price1CumulativeLast(), p1 * 10 + n1 * 10);
    }

    function _swapAndExit() internal {
        _addLiquidity(1000e18, 1000e18);
        token1.transfer(address(pair), 1e18);
        pair.swap(996006981039903216, 0, wallet, "");
        pair.transfer(address(pair), 1000e18 - MINIMUM_LIQUIDITY);
        pair.burn(wallet);
    }

    function test_feeTo_off() public {
        _swapAndExit();
        assertEq(pair.totalSupply(), MINIMUM_LIQUIDITY);
    }

    /// Treasury gets 1/6 of the LP fee growth, as in Uniswap V2.
    function test_feeTo_on() public {
        factory.setFeeTo(other);
        _swapAndExit();
        assertEq(pair.totalSupply(), MINIMUM_LIQUIDITY + 249750499251388);
        assertEq(pair.balanceOf(other), 249750499251388);
        assertEq(token0.balanceOf(address(pair)), 1000 + 249501683697445);
        assertEq(token1.balanceOf(address(pair)), 1000 + 250000187312969);
    }

    // ---------- LP token (FanbaseV2ERC20) ----------

    function test_lp_domainAndTypehash() public view {
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("Fanbase V2")),
                keccak256(bytes("1")),
                block.chainid,
                address(pair)
            )
        );
        assertEq(pair.DOMAIN_SEPARATOR(), expected);
        assertEq(
            pair.PERMIT_TYPEHASH(),
            keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)")
        );
    }

    function test_lp_approveTransferTransferFrom() public {
        _addLiquidity(10e18, 10e18);
        uint256 bal = pair.balanceOf(wallet);
        pair.approve(other, 10);
        assertEq(pair.allowance(wallet, other), 10);
        pair.transfer(other, 10);
        assertEq(pair.balanceOf(other), 10);
        vm.expectRevert(bytes("ds-math-sub-underflow"));
        pair.transfer(other, bal);
        vm.prank(other);
        pair.transferFrom(wallet, other, 10);
        assertEq(pair.allowance(wallet, other), 0);
        assertEq(pair.balanceOf(other), 20);
        pair.approve(other, type(uint256).max);
        vm.prank(other);
        pair.transferFrom(wallet, other, 10);
        assertEq(pair.allowance(wallet, other), type(uint256).max);
    }

    function test_lp_permit() public {
        (address owner, uint256 key) = makeAddrAndKey("owner");
        uint256 deadline = block.timestamp + 1;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                pair.DOMAIN_SEPARATOR(),
                keccak256(abi.encode(pair.PERMIT_TYPEHASH(), owner, other, 10, 0, deadline))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        pair.permit(owner, other, 10, deadline, v, r, s);
        assertEq(pair.allowance(owner, other), 10);
        assertEq(pair.nonces(owner), 1);
        vm.expectRevert(bytes("FanbaseV2: INVALID_SIGNATURE"));
        pair.permit(owner, other, 10, deadline, v, r, s);
        vm.warp(deadline + 1);
        vm.expectRevert(bytes("FanbaseV2: EXPIRED"));
        pair.permit(owner, other, 10, deadline, v, r, s);
    }
}

interface IFactoryEvents {
    event PairCreated(address indexed token0, address indexed token1, address pair, uint256);
}
