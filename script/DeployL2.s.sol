// script/DeployL1.s.sol
pragma solidity ^0.8.20;
import "forge-std/Script.sol";
import "../src/contracts/MyTokenL2.sol";

contract DeployL2 is Script {
    function run() external {
        vm.startBroadcast();
        MyTokenL2 token = new MyTokenL2();
        console.log("L2 Token:", address(token));
        vm.stopBroadcast();
    }
}