// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

contract MyTokenL1 is ERC20, Ownable, EIP712 {
    using ECDSA for bytes32;

    constructor()
        ERC20("MyToken", "MTK")
        Ownable(msg.sender)
        EIP712("MyToken", "1")          // domain separator
    {
        _mint(msg.sender, 1000 * 1e18);
    }

    // deadline ab signature ka hissa hai — purani sign hamesha valid na rahe
    bytes32 public constant BURN_TYPEHASH = keccak256(
        "BurnRequest(address sender,address recipient,uint256 amount,uint256 nonce,uint256 deadline)"
    );

    // har sender ka outbound nonce (L1 -> L2) — same-chain replay rokne ke liye
    mapping(address => uint256) public burnNonces;

    // inbound transfers (L2 -> L1) ki replay protection — id mein sender shaamil hai
    mapping(bytes32 => bool) public processedTransfers;

    event BurnedL1(
        address indexed sender,     // kisne burn kiya
        address indexed recipient,  // L2 pe kise milenge tokens
        uint256 amount,
        uint256 nonce
    );

    event MintedL1(
        address indexed sender,     // L2 pe kisne burn kiya tha
        address indexed recipient,  // L1 pe kise mile
        uint256 amount,
        uint256 nonce
    );

    // har cross-chain transfer ki unique id — sender ko bind karta hai
    function _transferId(
    address sender,
    address recipient,
    uint256 amount,
    uint256 nonce
) internal pure returns (bytes32) {
    // "L2->L1" prefix add karo — L1 inbound transfers ke liye
    return keccak256(abi.encode("L2->L1", sender, recipient, amount, nonce));
}
    // Backend yeh call karta hai — signature ke saath (L1 -> L2 burn)
    function burnWithSig(
        address sender,      // kisne sign kiya
        address recipient,   // L2 pe kise milenge
        uint256 amount,      // kitna burn ho
        uint256 deadline,    // is waqt ke baad signature invalid
        bytes calldata sig   // sender ki signature
    ) external onlyOwner {
        require(block.timestamp <= deadline, "Signature expired");

        // signed nonce = current nonce (pre-increment) — yahi emit bhi hoga
        uint256 nonce = burnNonces[sender];

        bytes32 structHash = keccak256(abi.encode(
            BURN_TYPEHASH,
            sender,
            recipient,
            amount,
            nonce,
            deadline
        ));

        bytes32 digest = _hashTypedDataV4(structHash);
        address recovered = ECDSA.recover(digest, sig);
        require(recovered == sender, "Invalid signature");

        require(balanceOf(sender) >= amount, "Insufficient balance");

        // pehle nonce badhao, phir signed nonce emit karo (off-by-one fix)
        burnNonces[sender] = nonce + 1;

        _burn(sender, amount);

        emit BurnedL1(sender, recipient, amount, nonce);
    }

    // Backend yeh call karta hai — L2 burn ke baad (L2 -> L1 mint).
    // Ab inbound mint ki apni replay protection hai.
    function mintL1(
        address sender,      // L2 pe kisne burn kiya
        address recipient,   // L1 pe kise milenge
        uint256 amount,
        uint256 nonce        // L2 ka burn nonce
    ) external onlyOwner {
        bytes32 id = _transferId(sender, recipient, amount, nonce);
        require(!processedTransfers[id], "Already processed");
        processedTransfers[id] = true;

        _mint(recipient, amount);
        emit MintedL1(sender, recipient, amount, nonce);
    }
}
