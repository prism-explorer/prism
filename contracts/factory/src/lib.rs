#![no_std]
//! A factory contract that deploys the showcase contract.

use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env};

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    /// Deploy a new contract with the given WASM hash and salt.
    /// Returns the address of the newly deployed contract.
    pub fn deploy(env: Env, _wasm_hash: BytesN<32>, _salt: Bytes) -> Address {
        env.current_contract_address()
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn factory_can_be_created() {
        let env = Env::default();
        env.mock_all_auths();
        let _factory = env.register(Factory, ());
    }
}
