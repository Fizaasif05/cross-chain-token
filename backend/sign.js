const { ethers } = require("ethers");
require("dotenv").config();

// Ek hi file dono directions ke liye:
//   node sign.js l1   -> L1 burn request sign (L1 -> L2)
//   node sign.js l2   -> L2 burn request sign (L2 -> L1)
// Default: l1
const DIRECTION = (process.argv[2] || "l1").toLowerCase();

// Direction ke hisaab se config
const CONFIG = {
    l1: {
        label:    "L1 -> L2",
        contract: process.env.L1_TOKEN_ADDRESS,
        rpc:      process.env.SEPOLIA_RPC_URL,
        chainId:  11155111,          // Sepolia
        domain:   "MyToken"          // L1 contract ka EIP712 name
    },
    l2: {
        label:    "L2 -> L1",
        contract: process.env.L2_TOKEN_ADDRESS,
        rpc:      process.env.BASE_SEPOLIA_RPC,
        chainId:  84532,             // Base Sepolia
        domain:   "MyTokenL2"        // L2 contract ka EIP712 name
    }
};

async function signBurnRequest() {
    const cfg = CONFIG[DIRECTION];
    if (!cfg) {
        console.error(`Unknown direction "${DIRECTION}". Use "l1" ya "l2".`);
        return;
    }

    const wallet = new ethers.Wallet(process.env.PRIVATE_KEY);

    // Jo address dusri chain pe tokens receive karega
    const recipient = "0xbbfB81177556a741eB2befAB7aF27EBF478E5eD8";

    // Kitne MTK burn karne hain
    const amount = ethers.parseEther("100");

    // Signature 1 ghante baad expire ho jaye
    const deadline = Math.floor(Date.now() / 1000) + 3600;

    // Current nonce fetch karo us chain ke contract se
    const provider = new ethers.JsonRpcProvider(cfg.rpc);
    const contract = new ethers.Contract(
        cfg.contract,
        ["function burnNonces(address) view returns (uint256)"],
        provider
    );
    const nonce = await contract.burnNonces(wallet.address);
    console.log(`Direction      : ${cfg.label}`);
    console.log("Current nonce  :", nonce.toString());

    // EIP-712 domain — chain ke hisaab se
    const domain = {
        name: cfg.domain,
        version: "1",
        chainId: cfg.chainId,
        verifyingContract: cfg.contract
    };

    // Types — deadline ab signature ka hissa hai (dono contracts mein same)
    const types = {
        BurnRequest: [
            { name: "sender",    type: "address" },
            { name: "recipient", type: "address" },
            { name: "amount",    type: "uint256" },
            { name: "nonce",     type: "uint256" },
            { name: "deadline",  type: "uint256" }
        ]
    };

    const value = {
        sender:    wallet.address,
        recipient: recipient,
        amount:    amount,
        nonce:     nonce,
        deadline:  deadline
    };

    console.log("\nSigning burn request:");
    console.log("  Sender    :", wallet.address);
    console.log("  Recipient :", recipient);
    console.log("  Amount    :", ethers.formatEther(amount), "MTK");
    console.log("  Nonce     :", nonce.toString());
    console.log("  Deadline  :", deadline);

    const signature = await wallet.signTypedData(domain, types, value);
    console.log("\nSignature:", signature);
    console.log("\nAb backend ko yeh data bhejo (sendToBridge.js mein paste karo):");
    console.log(JSON.stringify({
        direction: DIRECTION,
        sender: wallet.address,
        recipient,
        amount: amount.toString(),
        deadline,
        signature
    }, null, 2));
}

signBurnRequest().catch(console.error);
