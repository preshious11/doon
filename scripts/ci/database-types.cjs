const fs = require('node:fs');
const { demand } = require('../release/contract.cjs');
const { ciContainerLabels } = require('./postgres-vault.cjs');

const generator = 'supabase/postgres-meta@sha256:fb86956e979d155e44db9ab3a410177de84030472f71ef9119969c2cd50cc025';
const file = 'src/lib/database.generated.ts';

function verifyDatabaseTypes(docker, databaseContainer, write = false) {
  const socket = docker(['inspect', '--format',
    '{{range .Mounts}}{{if eq .Destination "/var/run/postgresql"}}{{.Name}}{{end}}{{end}}', databaseContainer]).trim();
  demand(/^[a-f0-9]{64}$/.test(socket), 'database_type_socket_unavailable');
  const generate = () => docker(['run', '--rm', '--pull=never', '--network=none',
    ...ciContainerLabels(), '--mount', 'type=volume,src=' + socket + ',dst=/var/run/postgresql,readonly',
    '-e', 'PG_META_DB_URL=postgresql://postgres@localhost/doon_109_seed?host=%2Fvar%2Frun%2Fpostgresql',
    '-e', 'PG_META_GENERATE_TYPES=typescript',
    '-e', 'PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public',
    '-e', 'PG_META_GENERATE_TYPES_DETECT_ONE_TO_ONE_RELATIONSHIPS=true', generator]);
  const first = generate();
  demand(first === generate() && first.includes('export type Database = {'), 'database_type_generation_not_deterministic');
  if (write) fs.writeFileSync(file, first);
  else demand(fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === first, 'database_types_out_of_date');
}

module.exports = { verifyDatabaseTypes };
