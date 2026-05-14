// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract BeneficiaryManager {
    struct Beneficiary {
        address wallet;
        uint256 allocation;
        bool exists;
    }

    mapping(address => Beneficiary[]) public userBeneficiaries;

    function addBeneficiary(address _wallet, uint256 _allocation) external {
        userBeneficiaries[msg.sender].push(Beneficiary(_wallet, _allocation, true));
    }

    function getBeneficiaries(address _user) external view returns (Beneficiary[] memory) {
        return userBeneficiaries[_user];
    }
}
