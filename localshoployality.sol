// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract LoyaltyPoints {

    address public owner;

    uint256 public totalPointsIssued;
    uint256 public totalPointsRedeemed;

    struct Shop {
        string name;
        bool isRegistered;
        bool isApproved;
    }

    struct Customer {
        string name;
        bool isRegistered;
    }

    mapping(address => Shop) public shops;
    mapping(address => Customer) public customers;
    mapping(address => uint256) public balances;

    event ShopRegistered(address indexed shop, string name);
    event ShopApproved(address indexed shop);
    event CustomerRegistered(address indexed customer, string name);
    event PointsAwarded(address indexed shop, address indexed customer, uint256 points);
    event PointsRedeemed(address indexed customer, uint256 points);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only admin can perform this action");
        _;
    }

    modifier onlyApprovedShop() {
        require(shops[msg.sender].isApproved, "Shop is not approved");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    // Register a new shop
    function registerShop(string memory _name) public {
        require(bytes(_name).length > 0, "Shop name required");
        require(!shops[msg.sender].isRegistered, "Shop already registered");

        shops[msg.sender] = Shop({
            name: _name,
            isRegistered: true,
            isApproved: false
        });

        emit ShopRegistered(msg.sender, _name);
    }

    // Admin approves shop
    function approveShop(address _shop) public onlyOwner {
        require(shops[_shop].isRegistered, "Shop not registered");
        require(!shops[_shop].isApproved, "Shop already approved");

        shops[_shop].isApproved = true;

        emit ShopApproved(_shop);
    }

    // Customer registration
    function registerCustomer(string memory _name) public {
        require(bytes(_name).length > 0, "Customer name required");
        require(!customers[msg.sender].isRegistered, "Customer already registered");

        customers[msg.sender] = Customer({
            name: _name,
            isRegistered: true
        });

        emit CustomerRegistered(msg.sender, _name);
    }

    // Shop awards points to customer
    function awardPoints(address _customer, uint256 _points)
        public
        onlyApprovedShop
    {
        require(customers[_customer].isRegistered, "Customer not registered");
        require(_points > 0, "Points must be greater than zero");

        balances[_customer] += _points;
        totalPointsIssued += _points;

        emit PointsAwarded(msg.sender, _customer, _points);
    }

    // Customer redeems points
    function redeemPoints(uint256 _points) public {
        require(customers[msg.sender].isRegistered, "Register first");
        require(_points > 0, "Points must be greater than zero");
        require(balances[msg.sender] >= _points, "Insufficient points");

        balances[msg.sender] -= _points;
        totalPointsRedeemed += _points;

        emit PointsRedeemed(msg.sender, _points);
    }

    // Check customer balance
    function checkBalance(address _customer)
        public
        view
        returns (uint256)
    {
        return balances[_customer];
    }

    // Admin can remove shop approval
    function removeShop(address _shop) public onlyOwner {
        require(shops[_shop].isRegistered, "Shop not registered");

        shops[_shop].isApproved = false;
    }

    // Transfer admin ownership
    function transferOwnership(address _newOwner) public onlyOwner {
        require(_newOwner != address(0), "Invalid address");

        owner = _newOwner;
    }
}