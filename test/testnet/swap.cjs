// Deploys Fanbase Swap on Arbitrum Sepolia and checks every function with real transactions.
//   node swap.cjs deploy   node swap.cjs check
// RPC_URL overrides the network (a local fork for rehearsal); OUT is the folder for the result files.
// Keys come from tickets-contracts/.env and are never printed.
const fs = require("node:fs"), path = require("node:path");
const T = path.resolve(__dirname, "../../../tickets-contracts"), S = path.resolve(__dirname, "../..");
const { ethers } = require(path.join(T, "node_modules/ethers"));
const RPC = process.env.RPC_URL || "https://sepolia-rollup.arbitrum.io/rpc";
const OUT = process.env.OUT || path.join(S, "deployments");
const env = Object.fromEntries(fs.readFileSync(path.join(T, ".env"), "utf8").split("\n").map((l) => l.match(/^(\w+)=["']?([^"'\s]+)/)).filter(Boolean).map((m) => [m[1], m[2]]));
const provider = new ethers.JsonRpcProvider(RPC, 421614, { staticNetwork: true, batchMaxCount: 1, polling: true, pollingInterval: 400 });
const A = new ethers.Wallet(env.DEPLOYER_PRIVATE_KEY, provider), B = new ethers.Wallet(env.SALE_SIGNER_PRIVATE_KEY, provider), C = new ethers.Wallet(env.OPERATOR_PRIVATE_KEY, provider);
const who = { [A.address]: "deployer", [B.address]: "user", [C.address]: "treasury" };
const USDC = "0x0ff861d14ee7D8bC6551a847A34FD6DBad5AdA21", USDT = "0xa842e2D97cDd0856241C431Ec0Af54cd62D94B20", WETH = "0x980B62Da83eFf3D4576C647993b0c1D7faf17c73";
const art = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const aF = art(path.join(S, "core/out/FanbaseV2Factory.sol/FanbaseV2Factory.json")), aP = art(path.join(S, "core/out/FanbaseV2Pair.sol/FanbaseV2Pair.json")), aR = art(path.join(S, "periphery/out/FanbaseV2Router02.sol/FanbaseV2Router02.json"));
const aD = art(path.join(S, "test/out/Mocks.sol/DeflatingERC20.json")), aB = art(path.join(S, "test/out/FlashBorrower.sol/FlashBorrower.json"));
const aN = art(path.join(T, "artifacts/contracts/mocks/MockUsdtNoReturn.sol/MockUsdtNoReturn.json"));
// the reviewed builds, the same values as in DeployFanbase.s.sol
const HASH = { factory: "0x12cf8cac61e4bb94d3e3709cd8a4c7cd43848ef29ba44034b544188909a253f9", router: "0x67991b26f036b90e44312cc6d856cbd66d42e3611d19536a1a1d531937e7658c", pair: "0x5fa74f34962a418c2cee0a022e7e7f080c3ad9db5bb8d674c342c5fb8ea4b2f9" };
const erc20 = ["function mint(address,uint256)", "function approve(address,uint256)", "function transfer(address,uint256)", "function balanceOf(address) view returns(uint256)", "function allowance(address,address) view returns(uint256)"];
const MAX = ethers.MaxUint256, Z = ethers.ZeroAddress;
let at = "latest", n = {}, rows = [], bad = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// reads are pinned to the block of the last transaction; a lagging public node is asked again
async function retry(f) { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (e.code === "CALL_EXCEPTION" && (e.reason || e.data !== null) || i > 8) throw e; await sleep(400 * (i + 1)); } }
const rd = (c, f, ...a) => retry(() => c.getFunction(f).staticCall(...a, { blockTag: at }));
const eth = (a) => retry(() => provider.getBalance(a, at));
function row(fn, what, ok, detail = "", tx = "") { rows.push({ fn, what, ok, detail: String(detail), tx }); if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", fn, "|", what, detail ? "| " + detail : "", tx); }
const eq = (fn, what, got, want, tx) => row(fn, what, String(got) === String(want), String(got) === String(want) ? String(got).slice(0, 80) : `got ${got}, expected ${want}`, tx);
async function nonce(w) { return (n[w.address] ??= await provider.getTransactionCount(w.address, "latest")); }
async function mined(w, req) {
  const base = (await retry(() => provider.getBlock("latest"))).baseFeePerGas; // Arbitrum ignores the priority fee
  const t = await w.sendTransaction({ ...req, nonce: await nonce(w), maxFeePerGas: base * 2n, maxPriorityFeePerGas: 0n }); n[w.address]++;
  let r; for (let i = 0; !r && i < 150; i++) { r = await provider.getTransactionReceipt(t.hash).catch(() => null); if (!r) await sleep(300); }
  if (!r) throw Error("no receipt " + t.hash); at = r.blockNumber; return r;
}
async function tx(w, c, f, args, o = {}) {
  const req = await c.getFunction(f).populateTransaction(...args, o);
  const g = await retry(() => provider.estimateGas({ ...req, from: w.address }));
  // an estimate made in the second of the last trade misses the price accumulators (two storage writes)
  const r = await mined(w, { ...req, gasLimit: (g * 13n) / 10n + 100000n }); if (r.gasUsed > (g * 13n) / 10n) console.log(`note ${f}: estimated ${g}, used ${r.gasUsed}`);
  if (r.status !== 1) throw Error(`${f} reverted ${r.hash}, gas used ${r.gasUsed}, estimated ${g}`); return r;
}
// a call that must fail: the reason is read from a simulation, then the transaction is really sent and must revert
async function no(fn, what, w, c, f, args, reason, o = {}) {
  const req = f ? await c.getFunction(f).populateTransaction(...args, o) : { to: c.target, ...o }; let got = null;
  for (let i = 0; i < 6 && got === null; i++) try { await provider.call({ ...req, from: w.address, blockTag: at }); got = "SUCCEEDED"; } catch (e) { if (e.code === "CALL_EXCEPTION") got = e.reason ?? (e.data && e.data !== "0x" ? e.data : "reverted without a reason"); else if (/opcode|revert/i.test(e.message)) got = "reverted without a reason"; else await sleep(500); }
  const r = await mined(w, { ...req, gasLimit: 1500000n }); const ok = r.status === 0 && got === reason;
  row(fn, what, ok, ok ? got : `got ${got}, expected ${reason}, status ${r.status}`, r.hash);
}
async function deploy(w, a, args = []) { const r = await (async () => { const f = new ethers.ContractFactory(a.abi, a.bytecode.object ?? a.bytecode, w), req = await f.getDeployTransaction(...args); const g = await retry(() => provider.estimateGas({ ...req, from: w.address })); return mined(w, { ...req, gasLimit: (g * 13n) / 10n }); })(); if (r.status !== 1) throw Error("deploy failed"); return r; }
const sqrt = (x) => { if (x < 2n) return x; let r = BigInt(Math.floor(Math.sqrt(Number(x)))); while (r * r > x) r--; while ((r + 1n) * (r + 1n) <= x) r++; return r; };
const out = (i, a, b) => (i * 997n * b) / (a * 1000n + i * 997n), inn = (o, a, b) => (a * o * 1000n) / ((b - o) * 997n) + 1n;
const big = (x) => { let lo = 0n, hi = 1n << 128n; while (lo < hi) { const m = (lo + hi + 1n) >> 1n; if (m * m <= x) lo = m; else hi = m - 1n; } return lo; };

async function doDeploy() {
  const file = path.join(OUT, "421614.json"); if (fs.existsSync(file)) throw Error("already deployed: " + file);
  for (const [k, a] of [["factory", aF], ["router", aR], ["pair", aP]]) if (ethers.keccak256(a.bytecode.object) !== HASH[k]) throw Error("not the reviewed build: " + k);
  const before = await provider.getBalance(A.address);
  const f = await deploy(A, aF, [A.address]), r = await deploy(A, aR, [f.contractAddress, WETH]);
  const d = { chainId: 421614, factory: f.contractAddress, router: r.contractAddress, weth: WETH, feeToSetter: A.address, deployer: A.address, deployBlock: f.blockNumber, factoryTx: f.hash, routerTx: r.hash, spentEth: ethers.formatEther(before - (await eth(A.address))), deployedAt: new Date().toISOString() };
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n"); console.log(d);
}

async function check() {
  const d = art(path.join(OUT, "421614.json")); at = await provider.getBlockNumber();
  const start = {}; for (const w of [A, B, C]) start[w.address] = await eth(w.address);
  const F = new ethers.Contract(d.factory, aF.abi, provider), R = new ethers.Contract(d.router, aR.abi, provider), usdc = new ethers.Contract(USDC, erc20, provider), usdt = new ethers.Contract(USDT, erc20, provider), weth = new ethers.Contract(WETH, erc20, provider);
  const pairC = (a) => new ethers.Contract(a, aP.abi, provider), dl = () => Math.floor(Date.now() / 1000) + 3600, R_ = d.router;
  const u = (x) => ethers.parseUnits(x, 6), e = (x) => ethers.parseUnits(x, 18);
  const pairAddr = (a, b) => ethers.getCreate2Address(d.factory, ethers.solidityPackedKeccak256(["address", "address"], BigInt(a) < BigInt(b) ? [a, b] : [b, a]), HASH.pair);
  const res = async (P) => { const x = await rd(P, "getReserves"); return [x[0], x[1], x[2]]; };
  const bal = (t, a) => rd(t, "balanceOf", a);

  // ---- code on chain
  const codeF = await provider.getCode(d.factory), codeR = await provider.getCode(d.router);
  eq("code", "factory on chain = our build", ethers.keccak256(codeF), ethers.keccak256(aF.deployedBytecode.object));
  let want = aR.deployedBytecode.object.slice(2); const ids = aR.deployedBytecode.immutableReferences, found = new Set();
  let have = codeR.slice(2); for (const refs of Object.values(ids)) for (const { start: s, length: l } of refs) { found.add("0x" + have.slice(s * 2 + 24, s * 2 + l * 2)); have = have.slice(0, s * 2) + "0".repeat(l * 2) + have.slice((s + l) * 2); }
  row("code", "router on chain = our build (immutables: factory and WETH only)", have === want && found.size === 2 && found.has(d.factory.toLowerCase()) && found.has(WETH.toLowerCase()));

  // ---- factory
  eq("Factory.feeToSetter", "the deployer at start", await rd(F, "feeToSetter"), A.address); eq("Factory.feeTo", "empty at start", await rd(F, "feeTo"), Z); eq("Factory.allPairsLength", "0 at start", await rd(F, "allPairsLength"), 0n);
  await no("Factory.setFeeTo", "stranger is refused", B, F, "setFeeTo", [B.address], "FanbaseV2: FORBIDDEN"); await no("Factory.setFeeToSetter", "stranger is refused", B, F, "setFeeToSetter", [B.address], "FanbaseV2: FORBIDDEN");
  let r = await tx(A, F, "setFeeTo", [C.address]); eq("Factory.setFeeTo", "treasury set", await rd(F, "feeTo"), C.address, r.hash);
  r = await tx(A, F, "setFeeToSetter", [B.address]); eq("Factory.setFeeToSetter", "right handed over", await rd(F, "feeToSetter"), B.address, r.hash);
  await no("Factory.setFeeTo", "the old admin is refused after the handover", A, F, "setFeeTo", [A.address], "FanbaseV2: FORBIDDEN");
  r = await tx(B, F, "setFeeToSetter", [A.address]); eq("Factory.setFeeToSetter", "returned", await rd(F, "feeToSetter"), A.address, r.hash);
  r = await tx(B, F, "createPair", [USDT, USDC]); const P = pairC(pairAddr(USDC, USDT)), p = P.target, ev = r.logs.map((l) => F.interface.parseLog(l)).find((l) => l?.name === "PairCreated");
  row("Factory.createPair", "anyone creates; tokens sorted, event and address as computed", ev.args[0] === USDC && ev.args[1] === USDT && ev.args[2] === p && ev.args[3] === 1n, p, r.hash);
  eq("Factory.getPair", "both orders", [await rd(F, "getPair", USDC, USDT), await rd(F, "getPair", USDT, USDC)], [p, p]); eq("Factory.allPairs", "first pair", await rd(F, "allPairs", 0), p); eq("Factory.allPairsLength", "1", await rd(F, "allPairsLength"), 1n);
  await no("Factory.createPair", "a second pair is refused", B, F, "createPair", [USDC, USDT], "FanbaseV2: PAIR_EXISTS"); await no("Factory.createPair", "same token twice", B, F, "createPair", [USDC, USDC], "FanbaseV2: IDENTICAL_ADDRESSES"); await no("Factory.createPair", "zero address", B, F, "createPair", [Z, USDC], "FanbaseV2: ZERO_ADDRESS");
  eq("code", "pair on chain = our build", ethers.keccak256(await retry(() => provider.getCode(p, at))), ethers.keccak256(aP.deployedBytecode.object));
  await no("Pair.initialize", "only the factory", A, P, "initialize", [USDC, WETH], "FanbaseV2: FORBIDDEN");
  eq("Pair.factory/token0/token1", "set", [await rd(P, "factory"), await rd(P, "token0"), await rd(P, "token1")], [d.factory, USDC, USDT]); eq("Pair.MINIMUM_LIQUIDITY", "1000", await rd(P, "MINIMUM_LIQUIDITY"), 1000n);
  eq("Pair.name/symbol/decimals", "Fanbase names", [await rd(P, "name"), await rd(P, "symbol"), await rd(P, "decimals")], ["Fanbase V2", "FNB-V2", 18]);
  eq("Pair.DOMAIN_SEPARATOR", "chain 421614 and this pair", await rd(P, "DOMAIN_SEPARATOR"), ethers.TypedDataEncoder.hashDomain({ name: "Fanbase V2", version: "1", chainId: 421614, verifyingContract: p })); eq("Pair.PERMIT_TYPEHASH", "standard", await rd(P, "PERMIT_TYPEHASH"), ethers.id("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"));
  eq("Router.factory/WETH", "set", [await rd(R, "factory"), await rd(R, "WETH")], [d.factory, WETH]);

  // ---- add liquidity
  for (const w of [A, B]) { await tx(w, usdc, "mint", [w.address, u("1000000")]); await tx(w, usdt, "mint", [w.address, e("1000000")]); await tx(w, usdc, "approve", [R_, MAX]); await tx(w, usdt, "approve", [R_, MAX]); }
  await no("Pair.mint", "nothing deposited, empty pair", A, P, "mint", [A.address], "ds-math-sub-underflow");
  const add = (w, a, b, c, m, x, y, t) => [a, b, c, m, x, y, w.address, t ?? dl()];
  await no("Router.addLiquidity", "late transaction", A, R, "addLiquidity", add(A, USDC, USDT, u("100000"), e("100000"), 0n, 0n, 1), "FanbaseV2Router: EXPIRED");
  r = await tx(A, R, "addLiquidity", add(A, USDC, USDT, u("100000"), e("100000"), 0n, 0n)); const L0 = big(u("100000") * e("100000"));
  eq("Router.addLiquidity", "first deposit, shares by the formula, 1000 locked", [await bal(P, A.address), await bal(P, Z), await rd(P, "totalSupply")], [L0 - 1000n, 1000n, L0], r.hash); eq("Pair.getReserves", "equal to the deposit", (await res(P)).slice(0, 2), [u("100000"), e("100000")]); eq("Pair.kLast", "product of the reserves", await rd(P, "kLast"), u("100000") * e("100000"));
  let b0 = [await bal(usdc, B.address), await bal(usdt, B.address)]; r = await tx(B, R, "addLiquidity", add(B, USDC, USDT, u("10000"), e("20000"), u("10000"), e("10000")));
  eq("Router.addLiquidity", "too much of token B: only the needed part is taken", [b0[0] - (await bal(usdc, B.address)), b0[1] - (await bal(usdt, B.address)), await bal(P, B.address)], [u("10000"), e("10000"), L0 / 10n], r.hash);
  b0 = [await bal(usdc, B.address), await bal(usdt, B.address)]; r = await tx(B, R, "addLiquidity", add(B, USDC, USDT, u("20000"), e("10000"), 0n, 0n)); eq("Router.addLiquidity", "too much of token A: only the needed part is taken", [b0[0] - (await bal(usdc, B.address)), b0[1] - (await bal(usdt, B.address))], [u("10000"), e("10000")], r.hash);
  await no("Router.addLiquidity", "minimum of B not met", B, R, "addLiquidity", add(B, USDC, USDT, u("10000"), e("20000"), 0n, e("10001")), "FanbaseV2Router: INSUFFICIENT_B_AMOUNT"); await no("Router.addLiquidity", "minimum of A not met", B, R, "addLiquidity", add(B, USDC, USDT, u("20000"), e("10000"), u("10001"), 0n), "FanbaseV2Router: INSUFFICIENT_A_AMOUNT");
  await no("Pair.mint", "nothing deposited", A, P, "mint", [A.address], "FanbaseV2: INSUFFICIENT_LIQUIDITY_MINTED");
  await tx(B, usdc, "transfer", [p, u("100")]); await tx(B, usdt, "transfer", [p, e("100")]); b0 = await bal(P, B.address); let ts = await rd(P, "totalSupply"); r = await tx(B, P, "mint", [B.address]); eq("Pair.mint", "direct deposit, shares by the formula", (await bal(P, B.address)) - b0, (u("100") * ts) / u("120000"), r.hash);

  // ---- prices
  let [x, y] = await res(P); eq("Router.quote", "by the formula", await rd(R, "quote", u("5"), x, y), (u("5") * y) / x); eq("Router.getAmountOut", "by the formula, 0.3% fee", await rd(R, "getAmountOut", u("5"), x, y), out(u("5"), x, y)); eq("Router.getAmountIn", "by the formula", await rd(R, "getAmountIn", e("5"), x, y), inn(e("5"), x, y));
  eq("Router.getAmountsOut", "by the formula", (await rd(R, "getAmountsOut", u("5"), [USDC, USDT]))[1], out(u("5"), x, y)); eq("Router.getAmountsIn", "by the formula", (await rd(R, "getAmountsIn", e("5"), [USDC, USDT]))[0], inn(e("5"), x, y));
  await no("Router.quote", "zero amount", A, R, "quote", [0n, x, y], "FanbaseV2Library: INSUFFICIENT_AMOUNT"); await no("Router.getAmountOut", "zero amount", A, R, "getAmountOut", [0n, x, y], "FanbaseV2Library: INSUFFICIENT_INPUT_AMOUNT"); await no("Router.getAmountOut", "empty pool", A, R, "getAmountOut", [1n, 0n, y], "FanbaseV2Library: INSUFFICIENT_LIQUIDITY"); await no("Router.getAmountIn", "zero amount", A, R, "getAmountIn", [0n, x, y], "FanbaseV2Library: INSUFFICIENT_OUTPUT_AMOUNT"); await no("Router.getAmountIn", "more than the pool holds", A, R, "getAmountIn", [y + 1n, x, y], "ds-math-sub-underflow"); await no("Router.getAmountsOut", "path of one token", A, R, "getAmountsOut", [1n, [USDC]], "FanbaseV2Library: INVALID_PATH"); await no("Router.getAmountsIn", "path of one token", A, R, "getAmountsIn", [1n, [USDC]], "FanbaseV2Library: INVALID_PATH");

  // ---- swaps of two tokens
  const trade = async (fn, what, w, f, args, o, tIn, tOut, wantIn, wantOut) => { const i = await bal(tIn, w.address), q = await bal(tOut, w.address); const rr = await tx(w, R, f, args, o); eq(fn, what, [i - (await bal(tIn, w.address)), (await bal(tOut, w.address)) - q], [wantIn, wantOut], rr.hash); return rr; };
  [x, y] = await res(P); let want1 = out(u("1000"), x, y);
  await no("Router.swapExactTokensForTokens", "price worse than the limit", B, R, "swapExactTokensForTokens", [u("1000"), want1 + 1n, [USDC, USDT], B.address, dl()], "FanbaseV2Router: INSUFFICIENT_OUTPUT_AMOUNT"); await no("Router.swapExactTokensForTokens", "late transaction", B, R, "swapExactTokensForTokens", [u("1000"), 0n, [USDC, USDT], B.address, 1], "FanbaseV2Router: EXPIRED"); await no("Router.swapExactTokensForTokens", "no allowance", C, R, "swapExactTokensForTokens", [u("1000"), 0n, [USDC, USDT], C.address, dl()], "TransferHelper::transferFrom: transferFrom failed");
  const pc = async () => [await rd(P, "price0CumulativeLast"), await rd(P, "price1CumulativeLast")]; const c0 = await pc(), t0 = (await res(P))[2];
  await trade("Router.swapExactTokensForTokens", "1000 USDC for USDT at the formula price", B, "swapExactTokensForTokens", [u("1000"), want1, [USDC, USDT], B.address, dl()], {}, usdc, usdt, u("1000"), want1);
  const c1 = await pc(), dt = (await res(P))[2] - t0; eq("Pair.price0/1CumulativeLast", `grow by price x time (${dt} s)`, [c1[0] - c0[0], c1[1] - c0[1]], [(((y << 112n) / x) * dt), (((x << 112n) / y) * dt)]);
  [x, y] = await res(P); let in1 = inn(u("500"), y, x); await no("Router.swapTokensForExactTokens", "costs more than the limit", B, R, "swapTokensForExactTokens", [u("500"), in1 - 1n, [USDT, USDC], B.address, dl()], "FanbaseV2Router: EXCESSIVE_INPUT_AMOUNT");
  await trade("Router.swapTokensForExactTokens", "exactly 500 USDC for USDT", B, "swapTokensForExactTokens", [u("500"), in1, [USDT, USDC], B.address, dl()], {}, usdt, usdc, in1, u("500"));
  for (let i = 0; i < 2; i++) { [x, y] = await res(P); await trade("Router.swapExactTokensForTokens", "large trade " + (i + 1), B, "swapExactTokensForTokens", i ? [e("30000"), 0n, [USDT, USDC], B.address, dl()] : [u("30000"), 0n, [USDC, USDT], B.address, dl()], {}, i ? usdt : usdc, i ? usdc : usdt, i ? e("30000") : u("30000"), i ? out(e("30000"), y, x) : out(u("30000"), x, y)); }

  // ---- remove liquidity and the treasury share
  const rem = (w, q, x1, y1, t) => [USDC, USDT, q, x1, y1, w.address, t ?? dl()]; const q = (await bal(P, A.address)) / 4n;
  await no("Router.removeLiquidity", "shares not approved", A, R, "removeLiquidity", rem(A, q, 0n, 0n), "ds-math-sub-underflow"); await tx(A, P, "approve", [R_, MAX]); await no("Router.removeLiquidity", "late transaction", A, R, "removeLiquidity", rem(A, q, 0n, 0n, 1), "FanbaseV2Router: EXPIRED");
  [x, y] = await res(P); ts = await rd(P, "totalSupply"); const k = big(x * y), kl = big(await rd(P, "kLast")), fee = (ts * (k - kl)) / (k * 5n + kl), oA = (q * x) / (ts + fee), oB = (q * y) / (ts + fee);
  await no("Router.removeLiquidity", "minimum of A not met", A, R, "removeLiquidity", rem(A, q, oA + 1n, 0n), "FanbaseV2Router: INSUFFICIENT_A_AMOUNT"); await no("Router.removeLiquidity", "minimum of B not met", A, R, "removeLiquidity", rem(A, q, 0n, oB + 1n), "FanbaseV2Router: INSUFFICIENT_B_AMOUNT");
  const c_ = await bal(P, C.address); b0 = [await bal(usdc, A.address), await bal(usdt, A.address)]; r = await tx(A, R, "removeLiquidity", rem(A, q, oA, oB)); eq("Router.removeLiquidity", "share of the pool by the formula", [(await bal(usdc, A.address)) - b0[0], (await bal(usdt, A.address)) - b0[1]], [oA, oB], r.hash); row("treasury fee", "treasury got shares worth 1/6 of the fees, by the formula", fee > 0n && (await bal(P, C.address)) - c_ === fee, fee, r.hash);
  await no("Pair.burn", "no shares sent", A, P, "burn", [A.address], "FanbaseV2: INSUFFICIENT_LIQUIDITY_BURNED");
  const dom = (a) => ({ name: "Fanbase V2", version: "1", chainId: 421614, verifyingContract: a }), types = { Permit: [["owner", "address"], ["spender", "address"], ["value", "uint256"], ["nonce", "uint256"], ["deadline", "uint256"]].map(([name, type]) => ({ name, type })) };
  const sign = async (w, pr, spender, value, t) => { const s = ethers.Signature.from(await w.signTypedData(dom(pr.target), types, { owner: w.address, spender, value, nonce: await rd(pr, "nonces", w.address), deadline: t })); return [s.v, s.r, s.s]; };
  let t = dl(), half = (await bal(P, B.address)) / 4n, s = await sign(B, P, R_, half, t), l0 = await bal(P, B.address); r = await tx(B, R, "removeLiquidityWithPermit", [USDC, USDT, half, 0n, 0n, B.address, t, false, ...s]); eq("Router.removeLiquidityWithPermit", "signature instead of an approval, allowance fully used", [l0 - (await bal(P, B.address)), await rd(P, "allowance", B.address, R_), await rd(P, "nonces", B.address)], [half, 0n, 1n], r.hash);
  await no("Router.removeLiquidityWithPermit", "the same signature again", B, R, "removeLiquidityWithPermit", [USDC, USDT, half, 0n, 0n, B.address, t, false, ...s], "FanbaseV2: INVALID_SIGNATURE");

  // ---- shares as a token
  r = await tx(A, P, "transfer", [B.address, 1000n]); row("Pair.transfer", "shares move", true, "1000", r.hash); await no("Pair.transfer", "more than the balance", C, P, "transfer", [B.address, e("1000000")], "ds-math-sub-underflow");
  r = await tx(A, P, "approve", [B.address, 5000n]); eq("Pair.approve/allowance", "recorded", await rd(P, "allowance", A.address, B.address), 5000n, r.hash); r = await tx(B, P, "transferFrom", [A.address, B.address, 2000n]); eq("Pair.transferFrom", "allowance goes down", await rd(P, "allowance", A.address, B.address), 3000n, r.hash); await no("Pair.transferFrom", "over the allowance", B, P, "transferFrom", [A.address, B.address, 3001n], "ds-math-sub-underflow");
  await tx(A, P, "approve", [B.address, MAX]); r = await tx(B, P, "transferFrom", [A.address, B.address, 10n]); eq("Pair.transferFrom", "unlimited allowance stays", await rd(P, "allowance", A.address, B.address), MAX, r.hash); await tx(A, P, "approve", [B.address, 0n]);
  t = dl(); s = await sign(A, P, B.address, 777n, t); r = await tx(B, P, "permit", [A.address, B.address, 777n, t, ...s]); eq("Pair.permit/nonces", "another wallet submits the signature", [await rd(P, "allowance", A.address, B.address), await rd(P, "nonces", A.address)], [777n, 1n], r.hash); await no("Pair.permit", "the same signature again", B, P, "permit", [A.address, B.address, 777n, t, ...s], "FanbaseV2: INVALID_SIGNATURE"); s = await sign(B, P, B.address, 9n, t); await no("Pair.permit", "signed by someone else", B, P, "permit", [A.address, B.address, 9n, t, ...s], "FanbaseV2: INVALID_SIGNATURE"); s = await sign(A, P, B.address, 9n, 1); await no("Pair.permit", "expired signature", B, P, "permit", [A.address, B.address, 9n, 1, ...s], "FanbaseV2: EXPIRED");

  // ---- direct calls to the pair, flash swaps, re-entry
  [x, y] = await res(P); await no("Pair.swap", "nothing asked", B, P, "swap", [0n, 0n, B.address, "0x"], "FanbaseV2: INSUFFICIENT_OUTPUT_AMOUNT"); await no("Pair.swap", "the whole reserve asked", B, P, "swap", [x, 0n, B.address, "0x"], "FanbaseV2: INSUFFICIENT_LIQUIDITY"); await no("Pair.swap", "sent to the token itself", B, P, "swap", [1n, 0n, USDC, "0x"], "FanbaseV2: INVALID_TO"); await no("Pair.swap", "nothing paid", B, P, "swap", [u("1"), 0n, B.address, "0x"], "FanbaseV2: INSUFFICIENT_INPUT_AMOUNT");
  await tx(B, usdc, "transfer", [p, u("10")]); const o10 = out(u("10"), x, y); await no("Pair.swap", "one unit over the fair price", B, P, "swap", [0n, o10 + e("0.0001"), B.address, "0x"], "FanbaseV2: K"); b0 = await bal(usdt, B.address); r = await tx(B, P, "swap", [0n, o10, B.address, "0x"]); eq("Pair.swap", "direct trade at the fair price", (await bal(usdt, B.address)) - b0, o10, r.hash);
  r = await deploy(B, aB); const X = new ethers.Contract(r.contractAddress, aB.abi, provider); await tx(B, usdc, "transfer", [X.target, u("1000")]); await tx(B, usdt, "transfer", [X.target, e("1000")]);
  let pre = await res(P); r = await tx(B, X, "borrow", [p, u("1000"), 0n, 0]); let post = await res(P); eq("Pair.swap (flash)", "borrow 1000 USDC, return with the 0.3% fee", post[0] - pre[0], (u("1000") * 1000n + 996n) / 997n - u("1000"), r.hash); r = await tx(B, X, "borrow", [p, u("100"), e("100"), 0]); eq("Pair.swap (flash)", "both tokens at once; the pair reports the caller", [await rd(X, "calls"), await rd(X, "lastSender")], [2n, X.target], r.hash);
  await no("Pair.swap (flash)", "returned one unit less", B, X, "borrow", [p, u("1000"), 0n, 1], "FanbaseV2: K"); for (const [i, name] of [[2, "swap"], [3, "mint"], [4, "burn"], [5, "skim"], [6, "sync"]]) await no("re-entry", `${name} called inside a flash swap`, B, X, "borrow", [p, u("1"), 0n, i], "FanbaseV2: LOCKED");
  await tx(B, usdc, "transfer", [p, u("7")]); b0 = await bal(usdc, B.address); pre = await res(P); r = await tx(B, P, "skim", [B.address]); eq("Pair.skim", "takes only the surplus, reserves unchanged", [(await bal(usdc, B.address)) - b0, (await res(P))[0]], [u("7"), pre[0]], r.hash); await tx(B, usdc, "transfer", [p, u("3")]); r = await tx(B, P, "sync", []); eq("Pair.sync", "reserves follow the balance", (await res(P))[0], pre[0] + u("3"), r.hash);

  // ---- ETH
  const E = (v) => ethers.parseEther(v), spend = async (w, f, args, o) => { const i = await eth(w.address), rr = await tx(w, R, f, args, o); return [i - (await eth(w.address)) - rr.fee, rr]; }; const W = pairC(pairAddr(WETH, USDT)), rw = async () => { const [m, v] = await res(W); return BigInt(WETH) < BigInt(USDT) ? [m, v] : [v, m]; };
  let [sp, rr] = await spend(A, "addLiquidityETH", [USDT, e("1000"), 0n, 0n, A.address, dl()], { value: E("0.0004") }); eq("Router.addLiquidityETH", "creates the pair", [sp, ...(await rw()), await bal(W, A.address)], [E("0.0004"), E("0.0004"), e("1000"), big(E("0.0004") * e("1000")) - 1000n], rr.hash);
  [sp, rr] = await spend(B, "addLiquidityETH", [USDT, e("250"), 0n, 0n, B.address, dl()], { value: E("0.0002") }); eq("Router.addLiquidityETH", "extra ETH comes back", sp, E("0.0001"), rr.hash); await no("Router.addLiquidityETH", "late transaction", B, R, "addLiquidityETH", [USDT, e("1"), 0n, 0n, B.address, 1], "FanbaseV2Router: EXPIRED", { value: 1000n });
  [x, y] = await rw(); want1 = out(E("0.00002"), x, y); b0 = await bal(usdt, B.address); [sp, rr] = await spend(B, "swapExactETHForTokens", [want1, [WETH, USDT], B.address, dl()], { value: E("0.00002") }); eq("Router.swapExactETHForTokens", "formula price", [sp, (await bal(usdt, B.address)) - b0], [E("0.00002"), want1], rr.hash);
  [x, y] = await rw(); in1 = inn(e("20"), x, y); b0 = await bal(usdt, B.address); [sp, rr] = await spend(B, "swapETHForExactTokens", [e("20"), [WETH, USDT], B.address, dl()], { value: in1 * 2n }); eq("Router.swapETHForExactTokens", "extra ETH comes back", [sp, (await bal(usdt, B.address)) - b0], [in1, e("20")], rr.hash);
  [x, y] = await rw(); want1 = out(e("30"), y, x); [sp, rr] = await spend(B, "swapExactTokensForETH", [e("30"), want1, [USDT, WETH], B.address, dl()], {}); eq("Router.swapExactTokensForETH", "formula price", -sp, want1, rr.hash);
  [x, y] = await rw(); in1 = inn(E("0.00001"), y, x); b0 = await bal(usdt, B.address); [sp, rr] = await spend(B, "swapTokensForExactETH", [E("0.00001"), in1, [USDT, WETH], B.address, dl()], {}); eq("Router.swapTokensForExactETH", "exact ETH out", [-sp, b0 - (await bal(usdt, B.address))], [E("0.00001"), in1], rr.hash);
  const bp = "FanbaseV2Router: INVALID_PATH", io = "FanbaseV2Router: INSUFFICIENT_OUTPUT_AMOUNT", xi = "FanbaseV2Router: EXCESSIVE_INPUT_AMOUNT";
  await no("Router.swapExactETHForTokens", "path does not start with WETH", B, R, "swapExactETHForTokens", [0n, [USDC, USDT], B.address, dl()], bp, { value: 1000n }); await no("Router.swapETHForExactTokens", "path does not start with WETH", B, R, "swapETHForExactTokens", [1n, [USDC, USDT], B.address, dl()], bp, { value: 1000n }); await no("Router.swapExactTokensForETH", "path does not end with WETH", B, R, "swapExactTokensForETH", [1000n, 0n, [USDC, USDT], B.address, dl()], bp); await no("Router.swapTokensForExactETH", "path does not end with WETH", B, R, "swapTokensForExactETH", [1000n, MAX, [USDC, USDT], B.address, dl()], bp);
  await no("Router.swapExactETHForTokens", "price limit", B, R, "swapExactETHForTokens", [e("900"), [WETH, USDT], B.address, dl()], io, { value: 1000n }); await no("Router.swapETHForExactTokens", "price limit", B, R, "swapETHForExactTokens", [e("20"), [WETH, USDT], B.address, dl()], xi, { value: 1000n }); await no("Router.swapExactTokensForETH", "price limit", B, R, "swapExactTokensForETH", [1000n, E("1"), [USDT, WETH], B.address, dl()], io); await no("Router.swapTokensForExactETH", "price limit", B, R, "swapTokensForExactETH", [E("0.00001"), 1n, [USDT, WETH], B.address, dl()], xi);
  for (const [f, a, o] of [["swapExactETHForTokens", [0n, [WETH, USDT], B.address, 1], { value: 1000n }], ["swapETHForExactTokens", [1n, [WETH, USDT], B.address, 1], { value: 1000n }], ["swapExactTokensForETH", [1000n, 0n, [USDT, WETH], B.address, 1], {}], ["swapTokensForExactETH", [1000n, MAX, [USDT, WETH], B.address, 1], {}], ["swapTokensForExactTokens", [1000n, MAX, [USDC, USDT], B.address, 1], {}]]) await no("Router." + f, "late transaction", B, R, f, a, "FanbaseV2Router: EXPIRED", o);
  { const [m, v] = await res(P), [g, h] = await rw(), mid = out(u("5"), m, v), fin = out(mid, h, g); [sp, rr] = await spend(B, "swapExactTokensForETH", [u("5"), fin, [USDC, USDT, WETH], B.address, dl()], {}); eq("Router.swapExactTokensForETH", "two pairs in a row", -sp, fin, rr.hash); }
  { const [m, v] = await res(P), [g, h] = await rw(), mid = inn(u("2"), v, m), fin = inn(mid, g, h); b0 = await bal(usdc, B.address); [sp, rr] = await spend(B, "swapETHForExactTokens", [u("2"), [WETH, USDT, USDC], B.address, dl()], { value: fin }); eq("Router.swapETHForExactTokens", "two pairs in a row", [sp, (await bal(usdc, B.address)) - b0], [fin, u("2")], rr.hash); }
  await no("Router.receive", "plain ETH transfer is refused", B, R, null, [], "reverted without a reason", { value: 1000n });
  await tx(A, W, "approve", [R_, MAX]); const ra = (await bal(W, A.address)) / 4n; await no("Router.removeLiquidityETH", "minimum of ETH not met", A, R, "removeLiquidityETH", [USDT, ra, 0n, E("1"), A.address, dl()], "FanbaseV2Router: INSUFFICIENT_B_AMOUNT"); await no("Router.removeLiquidityETH", "late transaction", A, R, "removeLiquidityETH", [USDT, ra, 0n, 0n, A.address, 1], "FanbaseV2Router: EXPIRED");
  const expectW = async (amount) => { const [g, h] = await rw(), S_ = await rd(W, "totalSupply"), k1 = big(g * h), k0 = big(await rd(W, "kLast")), f_ = k0 && k1 > k0 ? (S_ * (k1 - k0)) / (k1 * 5n + k0) : 0n; return [(amount * g) / (S_ + f_), (amount * h) / (S_ + f_)]; };
  let ex = await expectW(ra); b0 = await bal(usdt, A.address); [sp, rr] = await spend(A, "removeLiquidityETH", [USDT, ra, 0n, 0n, A.address, dl()], {}); eq("Router.removeLiquidityETH", "ETH and tokens by the formula", [-sp, (await bal(usdt, A.address)) - b0], ex, rr.hash);
  const rb = (await bal(W, B.address)) / 2n; t = dl(); s = await sign(B, W, R_, MAX, t); ex = await expectW(rb); b0 = await bal(usdt, B.address); [sp, rr] = await spend(B, "removeLiquidityETHWithPermit", [USDT, rb, 0n, 0n, B.address, t, true, ...s], {}); eq("Router.removeLiquidityETHWithPermit", "unlimited signature", [-sp, (await bal(usdt, B.address)) - b0, await rd(W, "allowance", B.address, R_)], [...ex, MAX], rr.hash);

  // ---- a token that burns 1% of each transfer
  r = await deploy(A, aD, [e("100000")]); const D = new ethers.Contract(r.contractAddress, erc20, provider), Dd = D.target; await tx(A, D, "approve", [R_, MAX]); await tx(A, weth, "approve", [R_, MAX]); await tx(A, R, "addLiquidityETH", [Dd, e("10000"), 0n, 0n, A.address, dl()], { value: E("0.0004") }); const Q = pairC(pairAddr(Dd, WETH)); const rq = async () => { const [m, v] = await res(Q); return BigInt(Dd) < BigInt(WETH) ? [m, v] : [v, m]; };
  [x, y] = await rq(); eq("fee-on-transfer token", "the pair counts what arrived: 99%", [x, y], [e("9900"), E("0.0004")]);
  await no("fee-on-transfer token", "the ordinary swap refuses it", A, R, "swapExactTokensForTokens", [e("100"), 0n, [Dd, WETH], A.address, dl()], "FanbaseV2: K");
  want1 = out(e("99"), x, y); b0 = await bal(weth, A.address); r = await tx(A, R, "swapExactTokensForTokensSupportingFeeOnTransferTokens", [e("100"), want1, [Dd, WETH], A.address, dl()]); eq("Router.swapExactTokensForTokensSupportingFeeOnTransferTokens", "price for what arrived", (await bal(weth, A.address)) - b0, want1, r.hash);
  [x, y] = await rq(); want1 = out(e("99"), x, y); [sp, rr] = await spend(A, "swapExactTokensForETHSupportingFeeOnTransferTokens", [e("100"), want1, [Dd, WETH], A.address, dl()], {}); eq("Router.swapExactTokensForETHSupportingFeeOnTransferTokens", "price for what arrived", -sp, want1, rr.hash);
  [x, y] = await rq(); want1 = out(E("0.00001"), y, x); want1 -= want1 / 100n; b0 = await bal(D, A.address); r = await tx(A, R, "swapExactETHForTokensSupportingFeeOnTransferTokens", [want1, [WETH, Dd], A.address, dl()], { value: E("0.00001") }); eq("Router.swapExactETHForTokensSupportingFeeOnTransferTokens", "receiver gets 99%", (await bal(D, A.address)) - b0, want1, r.hash);
  const sf = "SupportingFeeOnTransferTokens"; await no("Router.swapExactTokensForTokens" + sf, "price limit", A, R, "swapExactTokensForTokens" + sf, [e("100"), E("1"), [Dd, WETH], A.address, dl()], io); await no("Router.swapExactTokensForETH" + sf, "price limit", A, R, "swapExactTokensForETH" + sf, [e("100"), E("1"), [Dd, WETH], A.address, dl()], io); await no("Router.swapExactETHForTokens" + sf, "price limit", A, R, "swapExactETHForTokens" + sf, [e("9000"), [WETH, Dd], A.address, dl()], io, { value: 1000n }); await no("Router.swapExactTokensForETH" + sf, "path does not end with WETH", A, R, "swapExactTokensForETH" + sf, [e("1"), 0n, [WETH, Dd], A.address, dl()], bp); await no("Router.swapExactETHForTokens" + sf, "path does not start with WETH", A, R, "swapExactETHForTokens" + sf, [0n, [Dd, WETH], A.address, dl()], bp, { value: 1000n });
  for (const [f, a, o] of [["swapExactTokensForTokens", [1000n, 0n, [Dd, WETH], A.address, 1], {}], ["swapExactTokensForETH", [1000n, 0n, [Dd, WETH], A.address, 1], {}], ["swapExactETHForTokens", [0n, [WETH, Dd], A.address, 1], { value: 1000n }]]) await no("Router." + f + sf, "late transaction", A, R, f + sf, a, "FanbaseV2Router: EXPIRED", o);
  await tx(A, Q, "approve", [R_, MAX]); const qa = (await bal(Q, A.address)) / 3n; await no("Router.removeLiquidityETH", "refuses a fee-on-transfer token", A, R, "removeLiquidityETH", [Dd, qa, 0n, 0n, A.address, dl()], "TransferHelper::safeTransfer: transfer failed");
  b0 = await bal(D, A.address); [sp, rr] = await spend(A, "removeLiquidityETHSupportingFeeOnTransferTokens", [Dd, qa, 0n, 0n, A.address, dl()], {}); row("Router.removeLiquidityETHSupportingFeeOnTransferTokens", "ETH and tokens returned", sp < 0n && (await bal(D, A.address)) > b0, -sp, rr.hash); await tx(A, Q, "approve", [R_, 0n]); t = dl(); s = await sign(A, Q, R_, qa, t); b0 = await bal(D, A.address); [sp, rr] = await spend(A, "removeLiquidityETHWithPermitSupportingFeeOnTransferTokens", [Dd, qa, 0n, 0n, A.address, t, false, ...s], {}); row("Router.removeLiquidityETHWithPermitSupportingFeeOnTransferTokens", "by signature, allowance fully used", sp < 0n && (await bal(D, A.address)) > b0 && (await rd(Q, "allowance", A.address, R_)) === 0n, -sp, rr.hash);

  // ---- a token whose transfer returns nothing, as USDT on Ethereum
  const ctor = aN.abi.find((i) => i.type === "constructor")?.inputs ?? []; r = await deploy(A, aN, ctor.map((i) => (i.type === "string" ? "Tether" : 6))); const N = new ethers.Contract(r.contractAddress, erc20, provider), Nn = N.target; await tx(A, N, "mint", [A.address, u("10000")]); await tx(A, N, "approve", [R_, u("10000")]); r = await tx(A, R, "addLiquidity", add(A, Nn, USDC, u("1000"), u("1000"), 0n, 0n)); const V = pairC(pairAddr(Nn, USDC)); row("token without a return value", "deposit", (await bal(V, A.address)) === u("1000") - 1000n, "", r.hash); await trade("token without a return value", "swap in", A, "swapExactTokensForTokens", [u("10"), 0n, [Nn, USDC], A.address, dl()], {}, N, usdc, u("10"), out(u("10"), u("1000"), u("1000"))); await tx(A, V, "approve", [R_, MAX]); b0 = await bal(N, A.address); r = await tx(A, R, "removeLiquidity", [Nn, USDC, await bal(V, A.address), 0n, 0n, A.address, dl()]); row("token without a return value", "withdrawal", (await bal(N, A.address)) > b0, "", r.hash);

  // ---- fee off and on again
  await tx(A, F, "setFeeTo", [Z]); const tl = await bal(P, C.address); await tx(B, R, "swapExactTokensForTokens", [u("1000"), 0n, [USDC, USDT], B.address, dl()]); await tx(B, P, "approve", [R_, MAX]); r = await tx(B, R, "removeLiquidity", rem(B, (await bal(P, B.address)) / 100n, 0n, 0n)); eq("treasury fee", "switched off: the treasury gets nothing, kLast is cleared", [(await bal(P, C.address)) - tl, await rd(P, "kLast")], [0n, 0n], r.hash); r = await tx(A, F, "setFeeTo", [C.address]); eq("Factory.setFeeTo", "switched on again", await rd(F, "feeTo"), C.address, r.hash);

  // ---- everyone leaves
  await tx(C, P, "approve", [R_, MAX]); for (const w of [C, B, A]) { const left = await bal(P, w.address); b0 = [await bal(usdc, w.address), await bal(usdt, w.address)]; r = await tx(w, R, "removeLiquidity", rem(w, left, 0n, 0n)); row("everyone withdraws", who[w.address] + " takes all of the share", (await bal(P, w.address)) === 0n && (await bal(usdc, w.address)) > b0[0] && (await bal(usdt, w.address)) > b0[1], ethers.formatUnits((await bal(usdc, w.address)) - b0[0], 6) + " USDC", r.hash); }
  eq("everyone withdraws", "only the locked 1000 shares remain", await rd(P, "totalSupply"), 1000n + (await bal(P, C.address)));
  await tx(A, W, "approve", [R_, MAX]); await tx(A, R, "removeLiquidityETH", [USDT, await bal(W, A.address), 0n, 0n, A.address, dl()]); await tx(B, R, "removeLiquidityETH", [USDT, await bal(W, B.address), 0n, 0n, B.address, dl()]);
  for (const [name, pr, t0_, t1_] of [["USDC/USDT", P, usdc, usdt], ["WETH/USDT", W, weth, usdt], ["burning token/WETH", Q, ...(BigInt(Dd) < BigInt(WETH) ? [D, weth] : [weth, D])]]) { const m = await res(pr); eq("final state", `${name}: reserves = balances`, m.slice(0, 2), [await bal(t0_, pr.target), await bal(t1_, pr.target)]); }
  eq("final state", "router holds no tokens and no ETH", [await bal(usdc, R_), await bal(usdt, R_), await bal(weth, R_), await bal(D, R_), await bal(N, R_), await eth(R_)], [0n, 0n, 0n, 0n, 0n, 0n]);
  const called = new Set(rows.flatMap((i) => i.fn.split(".").slice(1).join(".").split("/"))); const all = [["Factory", aF], ["Pair", aP], ["Router", aR]].flatMap(([c, a]) => a.abi.filter((i) => i.type === "function").map((i) => [c, i.name]));
  const names = rows.map((i) => i.fn).join(" "), missing = all.filter(([, f]) => !names.includes(f) && !called.has(f)); console.log("functions in the ABI:", all.length, "never named in the table:", missing.map((m) => m.join(".")).join(", ") || "none");
  let spent = 0n; for (const w of [A, B, C]) spent += start[w.address] - (await eth(w.address)); console.log("ETH used (gas and what stays in pools):", ethers.formatEther(spent)); fs.writeFileSync(path.join(OUT, "421614-check.json"), JSON.stringify({ date: new Date().toISOString(), factory: d.factory, router: d.router, pairs: { usdcUsdt: p, wethUsdt: W.target, burning: Q.target, noReturn: V.target }, passed: rows.length - bad, failed: bad, rows }, null, 1) + "\n"); console.log(`passed ${rows.length - bad}, failed ${bad}`); process.exitCode = bad ? 1 : 0;
}
(process.argv[2] === "deploy" ? doDeploy() : check()).catch((e) => { console.error("STOPPED:", e.shortMessage ?? e.message); process.exitCode = 2; });
