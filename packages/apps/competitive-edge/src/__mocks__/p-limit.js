// CJS-compatible stub for p-limit (ESM-only) used in Jest tests
const pLimit = (_concurrency) => {
  return (fn) => fn()
}

module.exports = pLimit
module.exports.default = pLimit
