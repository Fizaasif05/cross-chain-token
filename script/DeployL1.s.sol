// script/DeployL1.s.sol
pragma solidity ^0.8.20;
import "forge-std/Script.sol";
import "../src/contracts/MyTokenL1.sol";

contract DeployL1 is Script {
    function run() external {
        vm.startBroadcast();
        MyTokenL1 token = new MyTokenL1();
        console.log("L1 Token:", address(token));
        vm.stopBroadcast();
    }
}