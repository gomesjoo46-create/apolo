---
name: DB position codes
description: The actual position codes stored in the players table, important for any stat grouping or filtering logic
---

Only **CF, CM, CB, GK** exist in the `players` table as of the last sync (~1,903 players from API-Football free plan, quota exhausted until August).

**Why:** The API-Football data uses simplified position labels. The eFootball-style codes (CMF, AMF, LWF, RWF, DMF, LMF, RMF, LB, RB) do not exist in the DB yet.

**How to apply:** Any backend route that groups players by position (e.g. attackers/midfielders/defenders) must include both the legacy short codes AND the extended eFootball codes so it works now and after a data re-sync. Example:
```ts
const MIDFIELDER_POSITIONS = ["CM", "CMF", "AMF", "DMF", "LMF", "RMF", "CAM", "CDM"];
const ATTACKER_POSITIONS   = ["CF", "SS", "LWF", "RWF"];
const DEFENDER_POSITIONS   = ["CB", "LB", "RB", "LWB", "RWB"];
const KEEPER_POSITIONS     = ["GK"];
```
