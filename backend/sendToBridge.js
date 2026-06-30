const { ethers } = require("ethers");
require("dotenv").config();

// sign.js ka output yahan paste karo. "direction" field se decide hota hai
// L1 (burnWithSig) ya L2 (burnL2WithSig) — ek hi file dono ke liye.
const data = {
  "direction": "l2",
  "sender": "0xbbfB81177556a741eB2befAB7aF27EBF478E5eD8",
  "recipient": "0xbbfB81177556a741eB2befAB7aF27EBF478E5eD8",
  "amount": "100000000000000000000",
  "deadline": 1782735435,
  "signature": "0x13697263d9b57d52621ca351ad3be4b3017ee867a21cd873bc8b21a1abe093e322d449f3548657ee7fdfe02b37459b657e9d71cadc88bc6685c8b5e82d3845021c"
};

// Direction ke hisaab se config
const CONFIG = {
    l1: {
        label:    "L1 -> L2",
        contract: process.env.L1_TOKEN_ADDRESS,
        rpc:      process.env.SEPOLIA_RPC_URL,
        fn:       "burnWithSig",
        eventMsg: "BurnedL1 event emit hua — listener L2 pe mint karega!"
    },
    l2: {
        label:    "L2 -> L1",
        contract: process.env.L2_TOKEN_ADDRESS,
        rpc:      process.env.BASE_SEPOLIA_RPC,
        fn:       "burnL2WithSig",
        eventMsg: "BurnedL2 event emit hua — listener L1 pe mint karega!"
    }
};

async function sendToBridge() {
    const cfg = CONFIG[(data.direction || "l1").toLowerCase()];
    if (!cfg) {
        console.error(`Unknown direction "${data.direction}". Use "l1" ya "l2".`);
        return;
    }

    const provider = new ethers.JsonRpcProvider(cfg.rpc);
    const wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider);

    // Dono functions ka signature same shape ka hai — sirf naam alag
    const ABI = [
        `function ${cfg.fn}(address sender, address recipient, uint256 amount, uint256 deadline, bytes calldata sig) external`,
        "function balanceOf(address) view returns (uint256)",
        "function burnNonces(address) view returns (uint256)"
    ];

    const token = new ethers.Contract(cfg.contract, ABI, wallet);

    // Step 1: balance check
    const balance = await token.balanceOf(data.sender);
    console.log(`Direction      : ${cfg.label}`);
    console.log("Sender balance :", ethers.formatEther(balance), "MTK");

    if (balance < BigInt(data.amount)) {
        console.log("Insufficient balance! Aborting.");
        return;
    }

    // Step 2: burn-with-sig call
    console.log(`\nCalling ${cfg.fn}...`);
    console.log("  Sender    :", data.sender);
    console.log("  Recipient :", data.recipient);
    console.log("  Amount    :", ethers.formatEther(data.amount), "MTK");
    console.log("  Deadline  :", data.deadline);

    const tx = await token[cfg.fn](
        data.sender,
        data.recipient,
        data.amount,
        data.deadline,
        data.signature
    );

    console.log("\nTx sent! Hash:", tx.hash);
    console.log("Waiting for confirmation...");

    const receipt = await tx.wait();
    console.log("Confirmed! Block:", receipt.blockNumber);
    console.log("\n" + cfg.eventMsg);
}

sendToBridge().catch(console.error);
