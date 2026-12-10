// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestERC20, TestWETH} from "./Mocks.sol";

interface IFactory {
    event PairCreated(address indexed token0, address indexed token1, address pair, uint256);

    function feeTo() external view returns (address);
    function feeToSetter() external view returns (address);
    function getPair(address, address) external view returns (address);
    function allPairs(uint256) external view returns (address);
    function allPairsLength() external view returns (uint256);
    function createPair(address, address) external returns (address);
    function setFeeTo(address) external;
    function setFeeToSetter(address) external;
}

interface IPair {
    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(
        address indexed sender,
        uint256 amount0In,
        uint256 amount1In,
        uint256 amount0Out,
        uint256 amount1Out,
        address indexed to
    );
    event Sync(uint112 reserve0, uint112 reserve1);

    function name() external view returns (string memory);
    function symbol() external view returns (string memory);
    function decimals() external view returns (uint8);
    function totalSupply() external view returns (uint256);
    function balanceOf(address) external view returns (uint256);
    function allowance(address, address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function PERMIT_TYPEHASH() external view returns (bytes32);
    function nonces(address) external view returns (uint256);
    function permit(address, address, uint256, uint256, uint8, bytes32, bytes32) external;
    function MINIMUM_LIQUIDITY() external view returns (uint256);
    function factory() external view returns (address);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function price0CumulativeLast() external view returns (uint256);
    function price1CumulativeLast() external view returns (uint256);
    function mint(address) external returns (uint256);
    function burn(address) external returns (uint256, uint256);
    function swap(uint256, uint256, address, bytes calldata) external;
    function skim(address) external;
    function sync() external;
}

interface IRouter {
    function factory() external view returns (address);
    function WETH() external view returns (address);
    function addLiquidity(address, address, uint256, uint256, uint256, uint256, address, uint256)
        external
        returns (uint256, uint256, uint256);
    function addLiquidityETH(address, uint256, uint256, uint256, address, uint256)
        external
        payable
        returns (uint256, uint256, uint256);
    function removeLiquidity(address, address, uint256, uint256, uint256, address, uint256)
        external
        returns (uint256, uint256);
    function removeLiquidityETH(address, uint256, uint256, uint256, address, uint256)
        external
        returns (uint256, uint256);
    function removeLiquidityWithPermit(
        address,
        address,
        uint256,
        uint256,
        uint256,
        address,
        uint256,
        bool,
        uint8,
        bytes32,
        bytes32
    ) external returns (uint256, uint256);
    function removeLiquidityETHWithPermit(
        address,
        uint256,
        uint256,
        uint256,
        address,
        uint256,
        bool,
        uint8,
        bytes32,
        bytes32
    ) external returns (uint256, uint256);
    function removeLiquidityETHSupportingFeeOnTransferTokens(address, uint256, uint256, uint256, address, uint256)
        external
        returns (uint256);
    function swapExactTokensForTokens(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
    function swapTokensForExactTokens(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
    function swapExactETHForTokens(uint256, address[] calldata, address, uint256)
        external
        payable
        returns (uint256[] memory);
    function swapTokensForExactETH(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
    function swapExactTokensForETH(uint256, uint256, address[] calldata, address, uint256)
        external
        returns (uint256[] memory);
    function swapETHForExactTokens(uint256, address[] calldata, address, uint256)
        external
        payable
        returns (uint256[] memory);
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256,
        uint256,
        address[] calldata,
        address,
        uint256
    ) external;
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256, address[] calldata, address, uint256)
        external
        payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256,
        uint256,
        address[] calldata,
        address,
        uint256
    ) external;
    function quote(uint256, uint256, uint256) external pure returns (uint256);
    function getAmountOut(uint256, uint256, uint256) external pure returns (uint256);
    function getAmountIn(uint256, uint256, uint256) external pure returns (uint256);
    function getAmountsOut(uint256, address[] calldata) external view returns (uint256[] memory);
    function getAmountsIn(uint256, address[] calldata) external view returns (uint256[] memory);
}

/// Deploys the real build of FanbaseV2Factory and FanbaseV2Router02 and two sorted test tokens.
abstract contract Base is Test {
    string internal constant FACTORY = "../core/out/FanbaseV2Factory.sol/FanbaseV2Factory.json";
    string internal constant PAIR = "../core/out/FanbaseV2Pair.sol/FanbaseV2Pair.json";
    string internal constant ROUTER = "../periphery/out/FanbaseV2Router02.sol/FanbaseV2Router02.json";

    // pair init code hash written in periphery/contracts/libraries/FanbaseV2Library.sol
    bytes32 internal constant INIT_CODE_HASH = 0x5fa74f34962a418c2cee0a022e7e7f080c3ad9db5bb8d674c342c5fb8ea4b2f9;

    uint256 internal constant MINIMUM_LIQUIDITY = 1000;

    address internal wallet = address(this);
    address internal other = makeAddr("other");

    IFactory internal factory;
    IRouter internal router;
    TestWETH internal weth;
    TestERC20 internal token0;
    TestERC20 internal token1;

    function setUp() public virtual {
        factory = IFactory(deployCode(FACTORY, abi.encode(wallet)));
        weth = new TestWETH();
        router = IRouter(deployCode(ROUTER, abi.encode(address(factory), address(weth))));
        TestERC20 a = new TestERC20("A", 10_000e18);
        TestERC20 b = new TestERC20("B", 10_000e18);
        (token0, token1) = address(a) < address(b) ? (a, b) : (b, a);
    }

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        p[0] = a;
        p[1] = b;
    }

    receive() external payable {}
}
