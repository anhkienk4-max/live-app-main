import { runNonOverwritingContractGenerator } from './contract-registry-engine.mjs'

const result = runNonOverwritingContractGenerator()
console.log(
  `Reconciled ${result.registry.totalContracts} contracts (version=${result.registry.contractVersion}, aligned=${result.syncState.alignedCount}, backend=${result.syncState.backendStatus}).`,
)
