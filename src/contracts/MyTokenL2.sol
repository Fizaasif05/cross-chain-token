// contracts/L2/MyTokenL2.sol
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

contract MyTokenL2 is ERC20, Ownable, Pausable, EIP712 {
    using ECDSA for bytes32;

    // L1 jaisa hi typehash — L2 burn request sign karne ke liye
    bytes32 public constant BURN_TYPEHASH = keccak256(
        "BurnRequest(address sender,address recipient,uint256 amount,uint256 nonce,uint256 deadline)"
    );

    event MintedL2(
        address indexed sender,     // L1 pe kisne burn kiya tha
        address indexed recipient,  // L2 pe kise mile
        uint256 amount,
        uint256 nonce
    );

    event BurnedL2(
        address indexed sender,     // L2 pe kisne burn kiya
        address indexed recipient,  // L1 pe kise milenge
        uint256 amount,
        uint256 nonce
    );

    // inbound transfers (L1 -> L2) ki replay protection — id mein sender shaamil hai
    mapping(bytes32 => bool) public processedTransfers;

    // har sender ka outbound nonce (L2 -> L1)
    mapping(address => uint256) public burnNonces;

    constructor()
        ERC20("MyToken", "MTK")
        Ownable(msg.sender)
        EIP712("MyTokenL2", "1")        // L2 ka apna domain separator
    {}

    // Emergency mein bridge functions rok do
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // har cross-chain transfer ki unique id — sender ko bind karta hai
    function _transferId(
    address sender,
    address recipient,
    uint256 amount,
    uint256 nonce
) internal pure returns (bytes32) {
    // "L1->L2" prefix add karo — L2 inbound transfers ke liye
    return keccak256(abi.encode("L1->L2", sender, recipient, amount, nonce));
}

    // Backend yeh call karta hai — L1 burn ke baad (L1 -> L2 mint)
    function mintL2(
        address sender,      // L1 pe kisne burn kiya
        address recipient,   // L2 pe kise milenge
        uint256 amount,
        uint256 nonce        // L1 ka burn nonce
    ) external onlyOwner whenNotPaused {
        require(amount > 0, "Amount must be > 0");
        bytes32 id = _transferId(sender, recipient, amount, nonce);
        require(!processedTransfers[id], "Already processed");
        processedTransfers[id] = true;

        _mint(recipient, amount);
        emit MintedL2(sender, recipient, amount, nonce);
    }

    // L2 se L1 wapis bhejna — sender apne hi tokens burn karta hai (direct, bina signature)
    function burnL2MintL1(
        address recipient,
        uint256 amount
    ) external whenNotPaused {
        require(amount > 0, "Amount must be > 0");
        require(balanceOf(msg.sender) >= amount, "Insufficient balance");

        uint256 nonce = burnNonces[msg.sender];
        burnNonces[msg.sender] = nonce + 1;

        _burn(msg.sender, amount);
        emit BurnedL2(msg.sender, recipient, amount, nonce);
    }

    // Backend (owner) yeh call karta hai — sender ki signature ke saath (L2 -> L1).
    // L1 ke burnWithSig jaisa hi pattern: gas backend deta hai, authority sender ki signature.
    function burnL2WithSig(
        address sender,      // kisne sign kiya (jiske tokens burn honge)
        address recipient,   // L1 pe kise milenge
        uint256 amount,
        uint256 deadline,    // is waqt ke baad signature invalid
        bytes calldata sig
    ) external onlyOwner whenNotPaused {
        require(amount > 0, "Amount must be > 0");
        require(block.timestamp <= deadline, "Signature expired");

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

        burnNonces[sender] = nonce + 1;

        _burn(sender, amount);
        emit BurnedL2(sender, recipient, amount, nonce);
    }
}
