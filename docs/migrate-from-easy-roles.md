# Migrate from easy-roles

The importer reads a Mongo export of easy-roles. Each menu becomes a Lockroom panel posted in the same channel, with the same title, text and color. Each code-protected button becomes a Lockroom button with one code, reusing the existing role and the same code (compared exactly, as before). Channel permissions are left alone: Lockroom only assigns the role. When a role opens exactly one channel, that channel is detected and gets an "Open the channel" link.

Buttons without a code are not imported. Neither are images attached to menus (temporary Discord links): set them again from the dashboard.

Lockroom must already be installed on those servers, with its role above the imported roles.

1. Export the easy-roles data:

   ```bash
   mkdir -p /opt/lockroom/export
   cd /opt/easy-roles
   docker compose --profile prod exec -T mongo mongoexport --quiet --db easyroles --collection guilds --jsonArray > /opt/lockroom/export/guilds.json
   docker compose --profile prod exec -T mongo mongoexport --quiet --db easyroles --collection secrets --jsonArray > /opt/lockroom/export/secrets.json
   ```

   `secrets.json` holds the codes in clear text: delete it once the import is done.

2. Dry run to see what will be created:

   ```bash
   cd /opt/lockroom
   docker compose run --rm -v ./export:/export app node dist/import/easy-roles.js --dir /export
   ```

   `--guild <id>` limits the import to one server.

3. Import:

   ```bash
   docker compose run --rm -v ./export:/export app node dist/import/easy-roles.js --dir /export --apply --delete-old
   ```

   `--delete-old` deletes the old easy-roles menus (through their webhook; easy-roles doesn't need to run). Without it they stay in place, and their buttons stop working once easy-roles is stopped. Running the import again creates no duplicates: menus already imported are skipped.

4. Stop easy-roles, then `rm -r /opt/lockroom/export`.

Imported buttons are tagged "imported" in the dashboard, where you can then turn on permission management, change the code or switch to lenient matching.
