# dp1 example fixtures

Byte copies of example documents from display-protocol/dp1 at the commit pinned in
`src/schema/dp1-commit.txt`. Kept verbatim so a resync is a plain copy:

| Here | dp1 |
|:-----|:----|
| `profiles/*.json`, `profiles/rejected/*.json` | `core/v1.2.0/examples/profiles/` |
| `playlists/items/item-with-entity-ref.json`, `playlists/items/rejected/entity-*.json` | `extensions/playlists/examples/items/` |
| `playlists/items/item-with-entity-alias.json`, `item-with-renditions.json`, `playlists/items/rejected/rendition-*.json` | `extensions/playlists/examples/items/` |

Accepted files MUST validate and every file under `rejected/` MUST be refused (dp1 profile.md
§7). Their signatures are placeholders: they exercise the schema, not verification.
