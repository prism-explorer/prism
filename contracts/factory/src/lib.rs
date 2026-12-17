#![no_std]
//! A factory contract that deploys another contract from a nested call.
//!
//! The deploy script uploads the showcase Wasm, then passes its hash here,
//! so the transaction deploys the showcase through this contract instead of
//! directly from the deployer account. That is the contract-deploys-contract
//! shape Prism needs to be able to render.

use soroban_sdk::{
    contract, contractevent, contractimpl, Address, BytesN, ContractExecutable, Env,
};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deployed {
    #[topic]
    pub contract: Address,
    pub wasm_hash: BytesN<32>,
    pub salt: BytesN<32>,
}

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    /// Deploy the Wasm identified by `wasm_hash` and return its address.
    ///
    /// The address is derived from this contract's address and `salt`, so
    /// repeating a salt targets the same address and fails once a contract
    /// already exists there. The hash has to be Wasm already uploaded to the
    /// network (`stellar contract upload`). The showcase has no constructor,
    /// so no constructor arguments are passed, and initialization stays with
    /// the caller: the script calls `init` on the returned address next.
    pub fn deploy(env: Env, wasm_hash: BytesN<32>, salt: BytesN<32>) -> Address {
        let contract = env
            .deployer()
            .with_current_contract(salt.clone())
            .deploy_contract(ContractExecutable::Wasm(wasm_hash.clone()), ());
        Deployed {
            contract: contract.clone(),
            wasm_hash,
            salt,
        }
        .publish(&env);
        contract
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        events::Event,
        testutils::Events,
        xdr::{ContractExecutable as XdrContractExecutable, LedgerEntryData, ScAddress, ScVal},
        Bytes,
    };

    /// Register the factory and upload a fixture Wasm, returning its client,
    /// address, and hash.
    ///
    /// The factory is deployed against whatever hash it is given, and the
    /// script passes the showcase hash, so a fixture module exercises the
    /// same deployment path without needing a prebuilt showcase Wasm: plain
    /// `cargo test` runs before any Wasm build.
    fn setup(env: &Env, marker: u8) -> (FactoryClient<'static>, Address, BytesN<32>) {
        env.mock_all_auths();
        let factory = env.register(Factory, ());
        let wasm_hash = env
            .deployer()
            .upload_contract_wasm(fixture_wasm(env, marker));
        (FactoryClient::new(env, &factory), factory, wasm_hash)
    }

    /// A minimal Wasm module the host accepts as contract code, mirroring
    /// the fixture in the showcase upgrade tests: a `contractenvmetav0`
    /// section declaring the current protocol, plus a marker section so
    /// each fixture has its own hash. It exports nothing, so the tests
    /// inspect the deployed contract's executable instead of calling it.
    #[allow(deprecated)]
    fn fixture_wasm(env: &Env, marker: u8) -> Bytes {
        let protocol = env.ledger().protocol_version().to_be_bytes();
        let mut wasm = Bytes::from_slice(env, b"\0asm\x01\0\0\0");
        // Custom section: id 0, 30 bytes, name "contractenvmetav0" (17 bytes),
        // then ScEnvMetaEntry::InterfaceVersion { protocol, pre_release: 0 } as XDR.
        wasm.extend_from_slice(&[0x00, 30, 17]);
        wasm.extend_from_slice(b"contractenvmetav0");
        wasm.extend_from_slice(&[0, 0, 0, 0]);
        wasm.extend_from_slice(&protocol);
        wasm.extend_from_slice(&[0, 0, 0, 0]);
        // Custom section: id 0, 8 bytes, name "marker" (6 bytes), one marker byte.
        wasm.extend_from_slice(&[0x00, 8, 6]);
        wasm.extend_from_slice(b"marker");
        wasm.push_back(marker);
        wasm
    }

    /// The Wasm hash the ledger records as `contract`'s executable.
    fn executable_wasm_hash(env: &Env, contract: &Address) -> Option<[u8; 32]> {
        let target = ScAddress::from(contract);
        env.to_ledger_snapshot()
            .ledger_entries
            .iter()
            .find_map(|(_, (entry, _))| match &entry.data {
                LedgerEntryData::ContractData(data)
                    if data.contract == target && data.key == ScVal::LedgerKeyContractInstance =>
                {
                    match &data.val {
                        ScVal::ContractInstance(instance) => match &instance.executable {
                            XdrContractExecutable::Wasm(hash) => Some(hash.0),
                            _ => None,
                        },
                        _ => None,
                    }
                }
                _ => None,
            })
    }

    #[test]
    fn deploy_returns_the_address_derived_from_the_salt() {
        let env = Env::default();
        let (client, factory, wasm_hash) = setup(&env, 1);
        let salt = BytesN::from_array(&env, &[7u8; 32]);

        let expected = env
            .deployer()
            .with_address(factory.clone(), salt.clone())
            .deployed_address();
        let deployed = client.deploy(&wasm_hash, &salt);

        assert_eq!(deployed, expected);
        assert_ne!(deployed, factory);
        assert_eq!(
            executable_wasm_hash(&env, &deployed),
            Some(wasm_hash.to_array())
        );

        let expected_event = Deployed {
            contract: deployed,
            wasm_hash,
            salt,
        }
        .to_xdr(&env, &factory);
        assert_eq!(env.events().all().events().last(), Some(&expected_event));
    }

    #[test]
    fn deploy_with_different_salts_gives_different_addresses() {
        let env = Env::default();
        let (client, _, wasm_hash) = setup(&env, 2);
        let first_salt = BytesN::from_array(&env, &[1u8; 32]);
        let second_salt = BytesN::from_array(&env, &[2u8; 32]);

        let first = client.deploy(&wasm_hash, &first_salt);
        let second = client.deploy(&wasm_hash, &second_salt);

        assert_ne!(first, second);
        assert_eq!(
            executable_wasm_hash(&env, &first),
            Some(wasm_hash.to_array())
        );
        assert_eq!(
            executable_wasm_hash(&env, &second),
            Some(wasm_hash.to_array())
        );
    }

    #[test]
    fn deploying_twice_with_the_same_salt_fails() {
        let env = Env::default();
        let (client, _, wasm_hash) = setup(&env, 3);
        let salt = BytesN::from_array(&env, &[3u8; 32]);

        let deployed = client.deploy(&wasm_hash, &salt);

        // The salt derives this address, so a second deployment to it fails
        // rather than replacing the contract already there.
        assert!(client.try_deploy(&wasm_hash, &salt).is_err());
        assert_eq!(
            executable_wasm_hash(&env, &deployed),
            Some(wasm_hash.to_array())
        );
    }

    #[test]
    fn deploying_a_wasm_hash_that_was_never_uploaded_fails() {
        let env = Env::default();
        let (client, factory, _) = setup(&env, 4);
        let unknown = BytesN::from_array(&env, &[9u8; 32]);
        let salt = BytesN::from_array(&env, &[4u8; 32]);
        let expected = env
            .deployer()
            .with_address(factory, salt.clone())
            .deployed_address();

        assert!(client.try_deploy(&unknown, &salt).is_err());
        assert_eq!(executable_wasm_hash(&env, &expected), None);
    }
}
