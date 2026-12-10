// SPDX-License-Identifier: GPL-3.0
pragma solidity 0.8.28;

/// Plain ERC-20 for tests; the whole supply goes to the deployer.
contract TestERC20 {
    string public name;
    string public constant symbol = "TST";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory name_, uint256 supply) {
        name = name_;
        totalSupply = supply;
        balanceOf[msg.sender] = supply;
        emit Transfer(address(0), msg.sender, supply);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        if (allowance[from][msg.sender] != type(uint256).max) allowance[from][msg.sender] -= value;
        _transfer(from, to, value);
        return true;
    }

    function _transfer(address from, address to, uint256 value) internal virtual {
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

/// Burns 1% of every transfer, like the upstream DeflatingERC20 test token.
contract DeflatingERC20 is TestERC20 {
    constructor(uint256 supply) TestERC20("Deflating", supply) {}

    function _transfer(address from, address to, uint256 value) internal override {
        uint256 burned = value / 100;
        balanceOf[from] -= value;
        totalSupply -= burned;
        balanceOf[to] += value - burned;
        emit Transfer(from, address(0), burned);
        emit Transfer(from, to, value - burned);
    }
}

/// Minimal WETH9 for tests.
contract TestWETH is TestERC20 {
    constructor() TestERC20("Wrapped Ether", 0) {}

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
        totalSupply += msg.value;
        emit Transfer(address(0), msg.sender, msg.value);
    }

    function withdraw(uint256 value) external {
        balanceOf[msg.sender] -= value;
        totalSupply -= value;
        emit Transfer(msg.sender, address(0), value);
        payable(msg.sender).transfer(value);
    }

    receive() external payable {
        balanceOf[msg.sender] += msg.value;
        totalSupply += msg.value;
    }
}
