const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const L1_RPC = process.env.SEPOLIA_RPC_URL;
const L2_RPC = process.env.BASE_SEPOLIA_RPC;
const PRIVATE_KEY = process.env.PRIVATE_KEY;
const L1_CONTRACT = process.env.L1_TOKEN_ADDRESS;
const L2_CONTRACT = process.env.L2_TOKEN_ADDRESS;

const CONFIRMATIONS_L1 = Number(process.env.CONFIRMATIONS_L1 || 6);
const CONFIRMATIONS_L2 = Number(process.env.CONFIRMATIONS_L2 || 10);
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const MAX_BLOCK_RANGE = Number(process.env.MAX_BLOCK_RANGE || 500);

const STATE_FILE = path.join(__dirname, "bridge-state.json");

const L1_ABI = [
  "event BurnedL1(address indexed sender, address indexed recipient, uint256 amount, uint256 nonce)",
  "function mintL1(address sender, address recipient, uint256 amount, uint256 nonce) external",
  "function processedTransfers(bytes32) view returns (bool)"
];

const L2_ABI = [
  "function mintL2(address sender, address recipient, uint256 amount, uint256 nonce) external",
  "function processedTransfers(bytes32) view returns (bool)",
  "event BurnedL2(address indexed sender, address indexed recipient, uint256 amount, uint256 nonce)"
];

// ✅ FIX: direction prefix add kiya — L1 aur L2 nonce=0 ka ID alag hoga
function transferId(direction, sender, recipient, amount, nonce) {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["string", "address", "address", "uint256", "uint256"],
      [direction, sender, recipient, amount, nonce]
    )
  );
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function scanDirection(opts) {
  const { srcProvider, eventContract, confirmations, stateKey, state, handle } = opts;

  const head = await srcProvider.getBlockNumber();
  const safeHead = head - confirmations;
  if (safeHead < 0) return;

  if (state[stateKey] === undefined) {
    state[stateKey] = safeHead;
    saveState(state);
    return;
  }

  let from = state[stateKey] + 1;
  if (from > safeHead) return;

  while (from <= safeHead) {
    const to = Math.min(from + MAX_BLOCK_RANGE - 1, safeHead);
    const events = await eventContract.queryFilter(eventContract.filters[opts.eventName](), from, to);

    for (const ev of events) {
      const [sender, recipient, amount, nonce] = ev.args;
      await handle({ sender, recipient, amount, nonce, blockNumber: ev.blockNumber, txHash: ev.transactionHash });
    }

    state[stateKey] = to;
    saveState(state);
    from = to + 1;
  }
}

async function main() {
  const l1Provider = new ethers.JsonRpcProvider(L1_RPC);
  const l2Provider = new ethers.JsonRpcProvider(L2_RPC);

  const l1Wallet = new ethers.Wallet(PRIVATE_KEY, l1Provider);
  const l2Wallet = new ethers.Wallet(PRIVATE_KEY, l2Provider);

  const l1Token     = new ethers.Contract(L1_CONTRACT, L1_ABI, l1Wallet);
  const l2Token     = new ethers.Contract(L2_CONTRACT, L2_ABI, l2Wallet);
  const l1TokenRead = new ethers.Contract(L1_CONTRACT, L1_ABI, l1Provider);
  const l2TokenRead = new ethers.Contract(L2_CONTRACT, L2_ABI, l2Provider);

  const state = loadState();

  console.log("Bridge relayer started.");
  console.log(`  L1->L2 confirmations: ${CONFIRMATIONS_L1}`);
  console.log(`  L2->L1 confirmations: ${CONFIRMATIONS_L2}`);
  console.log(`  Poll interval: ${POLL_INTERVAL_MS} ms`);
  console.log(`  State file: ${STATE_FILE}`);

  // L1 -> L2 handler
  async function handleBurnedL1({ sender, recipient, amount, nonce, blockNumber, txHash }) {
    console.log(`\n[L1->L2] BurnedL1 @ block ${blockNumber} (${txHash})`);
    console.log(`  ${sender} -> ${recipient} : ${ethers.formatEther(amount)} MTK (nonce ${nonce})`);

    // ✅ "L1->L2" prefix — L2 ke processedTransfers se match karega
    const id = transferId("L1->L2", sender, recipient, amount, nonce);
    if (await l2Token.processedTransfers(id)) {
      console.log(`  Already processed, skipping`);
      return;
    }
    const tx = await l2Token.mintL2(sender, recipient, amount, nonce);
    await tx.wait();
    console.log(`  L2 mint done! ${tx.hash}`);
  }

  // L2 -> L1 handler
  async function handleBurnedL2({ sender, recipient, amount, nonce, blockNumber, txHash }) {
    console.log(`\n[L2->L1] BurnedL2 @ block ${blockNumber} (${txHash})`);
    console.log(`  ${sender} -> ${recipient} : ${ethers.formatEther(amount)} MTK (nonce ${nonce})`);

    // ✅ "L2->L1" prefix — L1 ke processedTransfers se match karega
    const id = transferId("L2->L1", sender, recipient, amount, nonce);
    if (await l1TokenRead.processedTransfers(id)) {
      console.log(`  Already processed, skipping`);
      return;
    }
    const tx = await l1Token.mintL1(sender, recipient, amount, nonce);
    await tx.wait();
    console.log(`  L1 mint done! ${tx.hash}`);
  }

  async function tick() {
    try {
      await scanDirection({
        srcProvider: l1Provider,
        eventContract: l1TokenRead,
        eventName: "BurnedL1",
        confirmations: CONFIRMATIONS_L1,
        stateKey: "l1LastBlock",
        state,
        handle: handleBurnedL1
      });
    } catch (err) {
      console.error("L1->L2 scan error:", err.message);
    }

    try {
      await scanDirection({
        srcProvider: l2Provider,
        eventContract: l2TokenRead,
        eventName: "BurnedL2",
        confirmations: CONFIRMATIONS_L2,
        stateKey: "l2LastBlock",
        state,
        handle: handleBurnedL2
      });
    } catch (err) {
      console.error("L2->L1 scan error:", err.message);
    }
  }

  await tick();
  setInterval(tick, POLL_INTERVAL_MS);
}

main().catch(console.error);
