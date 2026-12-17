// Standalone Edge deployment bypasses the database/application compatibility contract.
console.error('Standalone Edge deployment is disabled. Use the reviewed release workflow.');
process.exitCode = 1;
