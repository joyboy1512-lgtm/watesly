# Production deployment (watesly.com)

## Canonical branch

Deploy from **`cursor/production-unified-813f`** — this branch merges:

- Meta reliability P1 + branch isolation (`cursor/meta-reliability-p1-813f`)
- Inbox chat landing style (`cursor/inbox-chat-landing-style-813f`)
- Template media download fix (`cursor/template-media-download-fix-813f`)
- External site Arabic content + clients section (`cursor/external-site-ar-813f`)
- Catalog Meta wizard, variants, sync status, create UI polish (PRs #61–#68)
- Contact reachability + campaign role permissions (PRs #80–#81)
- Brevo email transport + Meta live health sync (PRs #82–#83)

**GitHub `main` is kept in sync with this branch** after each production deploy.

**Canonical version file:** `deploy/VERSION.json`

### Production snapshot (2026-12-09) — Visible channel cards

| Item | Value |
|------|-------|
| Commit | `4f9720d` (PR #264) |
| Alembic | `0082_messaging_accounts` (no new migration) |
| Frontend | `0.33.94` |
| Live assets | `index-BXoE_5EN.js`, `index-wDIxXV8L.css` |
| Rollback | redeploy `422515c` (0.33.93) |

### Production snapshot (2026-12-09) — Channels campaigns look

| Item | Value |
|------|-------|
| Commit | `422515c` (PR #263) |
| Alembic | `0082_messaging_accounts` (no new migration) |
| Frontend | `0.33.93` |
| Live assets | `index-B80-HaQf.js`, `index-CZ54Rah5.css` |
| Rollback | redeploy `4cd9d17` (0.33.92) |

### Production snapshot (2026-12-09) — Per-type channel table

| Item | Value |
|------|-------|
| Commit | `4cd9d17` (PR #262) |
| Alembic | `0082_messaging_accounts` (no new migration) |
| Frontend | `0.33.92` |
| Live assets | `index-C9Ib2KNv.js`, `index-BNdknVuX.css` |
| Rollback | redeploy `75d8f76` (0.33.91) |

### Production snapshot (2026-12-09) — Real channel logos

| Item | Value |
|------|-------|
| Commit | `75d8f76` (PR #261) |
| Alembic | `0082_messaging_accounts` (no new migration) |
| Frontend | `0.33.91` |
| Live assets | `index-BgWcSkmB.js`, `index-eNSBnQ8N.css` |
| Rollback | redeploy `9a26ad9` (0.33.90) |

### Production snapshot (2026-12-09) — Eight channel catalog

| Item | Value |
|------|-------|
| Commit | `9a26ad9` (PR #260) |
| Alembic | `0082_messaging_accounts` |
| Frontend | `0.33.90` |
| Live assets | `index-C8uEpTdF.js`, `index-eNSBnQ8N.css` |
| Rollback | redeploy `c189d22` (0.33.89); the new table can stay |

### Production snapshot (2026-12-09) — Channel catalog stage

| Item | Value |
|------|-------|
| Commit | `c189d22` (PR #259) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.89` |
| Live assets | `index-CMx9Mc6j.js`, `index-BONDViLk.css` |
| Rollback | redeploy `4215de8` (0.33.88) |

### Production snapshot (2026-12-09) — Channel catalog

| Item | Value |
|------|-------|
| Commit | `4215de8` (PR #258) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.88` |
| Live assets | `index-05DmO5fU.js`, `index-BAlZmHaA.css` |
| Rollback | redeploy `b684fa2` (0.33.87) |

### Production snapshot (2026-12-09) — Campaign filter text

| Item | Value |
|------|-------|
| Commit | `b684fa2` (PR #257) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.87` |
| Live assets | `index-C9EP0Lev.js`, `index-B3ld4Gmw.css` |
| Rollback | redeploy `77c3582` (0.33.86) |

### Production snapshot (2026-12-09) — Analytics filter spacing

| Item | Value |
|------|-------|
| Commit | `77c3582` (PR #256) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.86` |
| Live assets | `index-Bjfg1Zs-.js`, `index-CbR4r3z0.css` |
| Rollback | redeploy `f097539` (0.33.85) |

### Production snapshot (2026-12-09) — Analytics filter row

| Item | Value |
|------|-------|
| Commit | `f097539` (PR #255) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.85` |
| Live assets | `index-41XTZaJa.js`, `index-DLmd67lT.css` |
| Rollback | redeploy `9124eae` (0.33.84) |

### Production snapshot (2026-12-09) — Campaign period alignment

| Item | Value |
|------|-------|
| Commit | `9124eae` (PR #254) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.84` |
| Live assets | `index-Ck4K-jpC.js`, `index-C80IbjVs.css` |
| Rollback | redeploy `afc4ff3` (0.33.83) |

### Production snapshot (2026-12-09) — Report and analytics flow

| Item | Value |
|------|-------|
| Commit | `afc4ff3` (PR #253) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.83` |
| Live assets | `index-C-r_GA5L.js`, `index-C80IbjVs.css` |
| Rollback | redeploy `a36a416` (0.33.82) |

### Production snapshot (2026-12-09) — Canvas, reports, and automations

| Item | Value |
|------|-------|
| Commit | `a36a416` (PR #252) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.82` |
| Live assets | `index-B1U7nCz-.js`, `index-C6EGJruh.css` |
| Rollback | redeploy `020ee89` (0.33.81) |

### Production snapshot (2026-12-09) — Desktop canvas

| Item | Value |
|------|-------|
| Commit | `020ee89` (PR #251) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.81` |
| Live assets | `index-OdsXo2s3.js`, `index-C7MAqwxB.css` |
| Rollback | redeploy `52d052a` (0.33.80) |

### Production snapshot (2026-12-09) — Analytics fixes

| Item | Value |
|------|-------|
| Commit | `52d052a` (PR #250) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.80` |
| Live assets | `index-Bvf3XOja.js`, `index-Cjdqq_kT.css` |
| Rollback | redeploy `5c1e7ff` (0.33.79) |

### Production snapshot (2026-12-09) — Automations UI

| Item | Value |
|------|-------|
| Commit | `5c1e7ff` (PR #249) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.79` |
| Live assets | `index-DYIBl8KH.js`, `index-EYQiWO3S.css` |
| Rollback | redeploy `ca6e1b5` (0.33.78) |

### Production snapshot (2026-12-09) — Analytics analysis layer

| Item | Value |
|------|-------|
| Commit | `ca6e1b5` (PR #248) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.78` |
| Live assets | `index-DN8VnGun.js`, `index-BgLXFQOv.css` |
| Rollback | redeploy `469c4a8` (0.33.77) |

### Production snapshot (2026-12-09) — Reports page redesign

| Item | Value |
|------|-------|
| Commit | `469c4a8` (PR #247) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.77` |
| Live assets | `index-DCrIExBt.js`, `index-zljvlRvr.css` |
| Rollback | redeploy `1890711` (0.33.76) |

### Production snapshot (2026-12-09) — Campaign create wizard redesign

| Item | Value |
|------|-------|
| Commit | `1890711` (PR #246) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.76` |
| Live assets | `index-BEh2caVY.js`, `index-B5Dd51yy.css` |
| Rollback | redeploy `0188c2f` (0.33.75) |

### Production snapshot (2026-12-09) — Campaigns dashboard redesign

| Item | Value |
|------|-------|
| Commit | `f2e5c5a` (PR #245) |
| Alembic | `0081_contact_avatar_url` (no migration) |
| Frontend | `0.33.75` |
| Live assets | `index-CFXqDfPO.js`, `index-B_qja66t.css` |
| Server backup | `/opt/watesly/backups/20261208-222554` |
| Rollback | redeploy `a3d2270` (0.33.74) |

### Production snapshot (2026-12-06) — Translate overlap fix

| Item | Value |
|------|-------|
| Commit | `8e6350f` |
| Alembic | `0081_contact_avatar_url` |
| Frontend | `0.33.69` |
| Live assets | `index-BbbGOwrh.js`, `index-BIguhmJe.css` |

### Production snapshot (2026-12-06) — Inbox mobile declutter

| Item | Value |
|------|-------|
| Commit | `92ed1a9` |
| Alembic | `0081_contact_avatar_url` |
| Frontend | `0.33.68` |
| Live assets | `index-DzMTeCRW.js`, `index-idAjWMVR.css` |

### Production snapshot (2026-12-05) — Inbox mobile composer cleanup

| Item | Value |
|------|-------|
| Commit | `0af0445` |
| Alembic | `0081_contact_avatar_url` |
| Frontend | `0.33.67` |
| Live assets | `index-ynaWW9c7.js`, `index-BejLPSpA.css` |

### Production snapshot (2026-12-05) — Contacts table controls

| Item | Value |
|------|-------|
| Commit | `d65c1e9` |
| Alembic | `0081_contact_avatar_url` |
| Frontend | `0.33.66` |
| Live assets | `index-DNLmW0bY.js`, `index-uWqGvey1.css` |

### Production snapshot (2026-12-04) — Customer panel upgrade

| Item | Value |
|------|-------|
| Commit | `28e4fcd` |
| Alembic | `0081_contact_avatar_url` |
| Frontend | `0.33.65` |
| Live assets | `index-GLlN4Aom.js`, `index-B6ZuRq8l.css` |

### Production snapshot (2026-12-04) — Inbox mine↔all one-click race fix

| Item | Value |
|------|-------|
| Commit | `427f225` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.64` |
| Live assets | `index-BSZZHiWV.js`, `index-atyImym2.css` |

### Production snapshot (2026-12-04) — Inbox الكل one-click + المعيّنة لي

| Item | Value |
|------|-------|
| Commit | `c0f5444` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.63` |
| Live assets | `index-52A85LLY.js`, `index-atyImym2.css` |

### Production snapshot (2026-12-03) — Inbox list avatar green

| Item | Value |
|------|-------|
| Commit | `7dde796` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.62` |
| Live assets | `index-BL-muBKa.js`, `index-atyImym2.css` |

### Production snapshot (2026-12-03) — Inbox header dropdown menu

| Item | Value |
|------|-------|
| Commit | `44d61b9` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.61` |
| Live assets | `index-DGRfqsdL.js`, `index-Ch4TJqoM.css` |

### Production snapshot (2026-12-03) — Inbox WhatsApp layout polish

| Item | Value |
|------|-------|
| Commit | `85d4fe2` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.60` |
| Live assets | `index-BKIF2bng.js`, `index-CJXt4PaT.css` |

### Production snapshot (2026-12-03) — Inbox chat polish

| Item | Value |
|------|-------|
| Commit | `72fa3fb` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.59` |
| Live assets | `index-B8Pa-a8l.js`, `index-B4TOqBF4.css` |

### Production snapshot (2026-12-03) — Inbox top/list visual split

| Item | Value |
|------|-------|
| Commit | `915798a` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.58` |
| Live assets | `index-DXi8TLwA.js`, `index-BohyGAaN.css` |

### Production snapshot (2026-12-03) — Inbox chat-list calm colors

| Item | Value |
|------|-------|
| Commit | `66d762f` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.57` |
| Live assets | `index-BizODvIA.js`, `index-BNn9ukbw.css` |

### Production snapshot (2026-12-03) — Assignments UI mock match

| Item | Value |
|------|-------|
| Commit | `0b9bf22` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.56` |
| Live assets | `index-CVc8sQIz.js`, `index-BHkFH-k_.css` |

### Production snapshot (2026-12-03) — Assignments waiting drilldown

| Item | Value |
|------|-------|
| Commit | `7202e53` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.55` |
| Live assets | `index-kCdjG0Bs.js`, `index-DlvgImt1.css` |

### Production snapshot (2026-12-03) — Assignments prestige UI

| Item | Value |
|------|-------|
| Commit | `27bb8e5` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.54` |
| Live assets | `index-Csi2l4PQ.js`, `index-BjMfC9ol.css` |

### Production snapshot (2026-12-03) — Assignments create full-width layout

| Item | Value |
|------|-------|
| Commit | `6b74f26` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.53` |
| Live assets | `index-BVx9DhDC.js`, `index-B0tMxs4H.css` |

### Production snapshot (2026-12-03) — One-step assignment activate

| Item | Value |
|------|-------|
| Commit | `a992cb7` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.52` |
| Live assets | `index-D6n522bc.js`, `index-dF_GKQ-M.css` |

### Production snapshot (2026-12-03) — Unify assignments teams/rules table

| Item | Value |
|------|-------|
| Commit | `3e0ba2f` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.51` |
| Live assets | `index-BK6WyZR-.js`, `index-DFTJrXw3.css` |

### Production snapshot (2026-12-03) — Remove assignments workload table

| Item | Value |
|------|-------|
| Commit | `29e4099` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.50` |
| Live assets | `index-CE7sh2MM.js`, `index-BSDtOtV9.css` |

### Production snapshot (2026-12-03) — Shift-aware assignment

| Item | Value |
|------|-------|
| Commit | `85d0d0d` |
| Alembic | `0080_team_shift_hours` |
| Frontend | `0.33.49` |
| Live assets | `index-trF7__pm.js`, `index-BSDtOtV9.css` |

### Production snapshot (2026-12-02) — Inbox menus polish

| Item | Value |
|------|-------|
| Commit | `cc0226a` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.48` |
| Live assets | `index-D4j0QYBG.js`, `index-CD2ALjhQ.css` |

### Production snapshot (2026-12-02) — UX phase 1–2 shell

| Item | Value |
|------|-------|
| Commit | `3568536` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.47` |
| Live assets | `index-RBK2pHMD.js`, `index-CQaOpCzP.css` |

### Production snapshot (2026-11-30) — Attachment preview before send

| Item | Value |
|------|-------|
| Commit | `7bf52bc` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.46` |
| Live assets | `index-CVJdF4mx.js`, `index-BMGfwwwp.css` |

### Production snapshot (2026-11-29) — Translate button midpoint

| Item | Value |
|------|-------|
| Commit | `4006c91` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.45` |
| Live assets | `index-CD3ZZ0Qs.js`, `index-FkmKbk8G.css` |

### Production snapshot (2026-11-29) — Compact translate label

| Item | Value |
|------|-------|
| Commit | `92b623b` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.44` |
| Live assets | `index-DLhhel8K.js`, `index-DcYCq-61.css` |

### Production snapshot (2026-11-29) — Fix translate layout

| Item | Value |
|------|-------|
| Commit | `05ea33a` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.43` |
| Live assets | `index-AfBTV9Wq.js`, `index-COh966Ki.css` |

### Production snapshot (2026-11-29) — Restore translate toggle

| Item | Value |
|------|-------|
| Commit | `bf17169` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.42` |
| Live assets | `index-DRZzVhyR.js`, `index-DD9_nHOC.css` |

### Production snapshot (2026-11-29) — ME translate languages

| Item | Value |
|------|-------|
| Commit | `3a1cf4e` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.41` |
| Live assets | `index-1It7aYBx.js`, `index-DQDipPNZ.css` |

### Production snapshot (2026-11-29) — Composer controls swap

| Item | Value |
|------|-------|
| Commit | `fcecf1d` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.40` |
| Live assets | `index-D2mB13YJ.js`, `index-BUJUx8y9.css` |

### Production snapshot (2026-11-29) — Composer footer same-row

| Item | Value |
|------|-------|
| Commit | `e7931ff` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.39` |
| Live assets | `index-D3Ix2IoN.js`, `index-BFfPPd3e.css` |

### Production snapshot (2026-11-29) — Composer footer polish

| Item | Value |
|------|-------|
| Commit | `cb90286` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.38` |
| Live assets | `index-CM0hoKVh.js`, `index-C17WQlfc.css` |

### Production snapshot (2026-11-29) — Composer footer layout

| Item | Value |
|------|-------|
| Commit | `078c4d2` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.37` |
| Live assets | `index-CzTaCfza.js`, `index-BYlfcSJT.css` |

### Production snapshot (2026-11-29) — Composer footer compact

| Item | Value |
|------|-------|
| Commit | `6791f85` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.36` |
| Live assets | `index-CLw6TZiM.js`, `index-BXwIk6eo.css` |

### Production snapshot (2026-11-29) — Remove respond.io mentions

| Item | Value |
|------|-------|
| Commit | `c66482d` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.35` |
| Live assets | `index-pRr0mSUy.js`, `index-CymK3SO2.css` |

### Production snapshot (2026-11-28) — Wave6 channels

| Item | Value |
|------|-------|
| Commit | `d12d620` |
| Alembic | `0079_messenger_accounts` |
| Frontend | `0.33.34` |
| Live assets | `index-CbFTouS0.js`, `index-CymK3SO2.css` |

### Production snapshot (2026-11-28) — Inbox attachments strip

| Item | Value |
|------|-------|
| Commit | `792739b` |
| Alembic | `0078_conversation_collaborators` |
| Frontend | `0.33.33` |
| Live assets | `index-BCp5FLb-.js`, `index-CymK3SO2.css` |

### Production snapshot (2026-11-28) — Wave5 inbox ops

| Item | Value |
|------|-------|
| Commit | `fb84605` |
| Alembic | `0078_conversation_collaborators` |
| Frontend | `0.33.32` |
| Live assets | `index-7rEdvOHh.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-28) — Wave4 respond parity

| Item | Value |
|------|-------|
| Commit | `5b2ec7b` |
| Alembic | `0078_conversation_collaborators` |
| Frontend | `0.33.31` |
| Live assets | `index-DlxQmVtM.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-28) — Wave3 respond parity

| Item | Value |
|------|-------|
| Commit | `6fafc26` |
| Alembic | `0078_conversation_collaborators` |
| Frontend | `0.33.30` |
| Live assets | `index-DHDd6TlF.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-28) — Wave2 respond parity

| Item | Value |
|------|-------|
| Commit | `2d5dc5f` |
| Alembic | `0078_conversation_collaborators` |
| Frontend | `0.33.29` |
| Live assets | `index-CW3FCHW-.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-28) — Wave1 respond parity

| Item | Value |
|------|-------|
| Commit | `119affe` |
| Alembic | `0077_ai_agent_skills` |
| Frontend | `0.33.28` |
| Live assets | `index-BgA6d5VP.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-28) — Inbox chat translate

| Item | Value |
|------|-------|
| Commit | `4328aff` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.27` |
| Live assets | `index-88_c8A1m.js`, `index-D-GJdJ-F.css` |

### Production snapshot (2026-11-27) — AI page mobile polish

| Item | Value |
|------|-------|
| Commit | `25b8bce` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.26` |
| Live assets | `index-DaP2iK22.js`, `index-CqNl_kxn.css` |

### Production snapshot (2026-11-27) — Knowledge mobile green actions

| Item | Value |
|------|-------|
| Commit | `c3af677` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.25` |
| Live assets | `index-BWQcpKNB.js`, `index-Bg5Ab8A3.css` |

### Production snapshot (2026-11-27) — Knowledge mobile card borders

| Item | Value |
|------|-------|
| Commit | `a9f4380` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.24` |
| Live assets | `index-DjEj0LS1.js`, `index-wNfIHfQM.css` |

### Production snapshot (2026-11-27) — Knowledge mobile cards

| Item | Value |
|------|-------|
| Commit | `41e35da` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.23` |
| Live assets | `index-CnBt9ZtC.js`, `index-kLz_qsS4.css` |

### Production snapshot (2026-11-27) — Centered send-mode pills

| Item | Value |
|------|-------|
| Commit | `c6ae64a` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.22` |
| Live assets | `index-Cne-4KFu.js`, `index-T6te6i1d.css` |

### Production snapshot (2026-11-27) — Compact send-mode tabs

| Item | Value |
|------|-------|
| Commit | `2e50e45` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.21` |
| Live assets | `index-Hg_ohNNd.js`, `index-5QAtoNtN.css` |

### Production snapshot (2026-11-27) — Customer vs whisper send mode UI

| Item | Value |
|------|-------|
| Commit | `3ddc623` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.20` |
| Live assets | `index-Cm0nL3p8.js`, `index-B8Ug2aXQ.css` |

### Production snapshot (2026-11-27) — Customer profile card brand green

| Item | Value |
|------|-------|
| Commit | `4ae5abd` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.19` |
| Live assets | `index-kkbtdFhP.js`, `index-D4NRQsK-.css` |

### Production snapshot (2026-11-27) — Customer panel brand green

| Item | Value |
|------|-------|
| Commit | `c2c1028` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.18` |
| Live assets | `index-ArvEvq-N.js`, `index-CDXH3Hdq.css` |

### Production snapshot (2026-11-27) — Inbox brand green header

| Item | Value |
|------|-------|
| Commit | `892d9dd` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.17` |
| Live assets | `index-C1-a0VQJ.js`, `index-BoH2nsGe.css` |

### Production snapshot (2026-11-27) — Manager whisper coaching

| Item | Value |
|------|-------|
| Commit | `1123ddc` |
| Alembic | `0076_conversation_whisper` |
| Frontend | `0.33.16` |
| Live assets | `index-btwREZXM.js`, `index-eUF-S-3t.css` |

### Production snapshot (2026-11-26) — Ops boards drill-down

| Item | Value |
|------|-------|
| Commit | `d5c907d` |
| Alembic | `0075_crm_followup_loss` |
| Frontend | `0.33.15` |
| Live assets | `index-ChvYyIKo.js`, `index-vUmBpzio.css` |

### Production snapshot (2026-11-26) — AI template full provider chat

| Item | Value |
|------|-------|
| Commit | `d662b42` |
| Alembic | `0074_ai_welcome_message` |
| Frontend | `0.33.14` |
| Live assets | `index-a_TMuFZu.js`, `index-Ns-QFdfR.css` |

### Production snapshot (2026-11-26) — AI template image chat edits

| Item | Value |
|------|-------|
| Commit | `aeca049` |
| Alembic | `0074_ai_welcome_message` |
| Frontend | `0.33.13` |
| Live assets | `index-DldgBHtm.js`, `index-DkykFUoJ.css` |

### Production snapshot (2026-11-26) — AI template idea chat

| Item | Value |
|------|-------|
| Commit | `f67abed` |
| Alembic | `0074_ai_welcome_message` |
| Frontend | `0.33.12` |
| Live assets | `index-CSZlyg0t.js`, `index-DN9B3IZc.css` |

### Production snapshot (2026-11-25) — AI template editor full drafts

| Item | Value |
|------|-------|
| Commit | `b3a8f64` |
| Alembic | `0074_ai_welcome_message` |
| Frontend | `0.33.11` |
| Live assets | `index-C1mmGXBq.js`, `index-BtXtZC71.css` |

### Production snapshot (2026-11-25) — AI ops lab/templates

| Item | Value |
|------|-------|
| Commit | `7acf3b9` |
| Alembic | `0074_ai_welcome_message` |
| Frontend | `0.33.10` |
| Live assets | `index-BOOG9OXQ.js`, `index-Bl5Pa8DP.css` |

### Production snapshot (2026-11-25) — AI add-provider below table

| Item | Value |
|------|-------|
| Commit | `51361c6` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-qLMqw8-m.js`, `index-C5Ys3zym.css` |

### Production snapshot (2026-11-25) — AI provider align + add panel

| Item | Value |
|------|-------|
| Commit | `c28c98e` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-CGWTYibq.js`, `index-B5z9Qy9M.css` |

### Production snapshot (2026-11-25) — AI provider settings columns

| Item | Value |
|------|-------|
| Commit | `598df05` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-Be6RYb4C.js`, `index-B0GVRR4x.css` |

### Production snapshot (2026-11-25) — AI ops chip/header polish

| Item | Value |
|------|-------|
| Commit | `d7ce0fc` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-CMXT8aVG.js`, `index-C-3a4u0j.css` |

### Production snapshot (2026-11-25) — AI ops staff polish

| Item | Value |
|------|-------|
| Commit | `461cc88` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-NhTl2CO9.js`, `index-CACBc0Qc.css` |

### Production snapshot (2026-11-25) — AI ops mode layout

| Item | Value |
|------|-------|
| Commit | `6ae202c` |
| Alembic | `0074_ai_welcome_message` |
| Live assets | `index-CFjB4rzs.js`, `index-C1hV8JXx.css` |

### Production snapshot (2026-11-25) — AI ops card borders

| Item | Value |
|------|-------|
| Commit | `2a7707d` |
| Alembic | `0073_ai_image_model` |
| Live assets | `index-Du8SLgjR.js`, `index-BB-FyZUL.css` |

### Production snapshot (2026-11-25) — AI ops UI mock match

| Item | Value |
|------|-------|
| Commit | `6462018` |
| Alembic | `0073_ai_image_model` |
| Live assets | `index-BSyzerll.js`, `index-kI1k52Qy.css` |


### Production snapshot (2026-11-25) — AI ops UI redesign

| Item | Value |
|------|-------|
| Commit | `9a8f4df` |
| Alembic | `0073_ai_image_model` |
| Live assets | `index-542NpBtc.js`, `index-BJrBHu3A.css` |


### Production snapshot (2026-11-25) — AI ops console

| Item | Value |
|------|-------|
| Commit | `b3ee763` |
| Alembic | `0073_ai_image_model` |
| Live assets | `index-ClJiMA2D.js`, `index-DQNKRCgc.css` |


### Production snapshot (2026-11-25) — WhatsApp name sync

| Item | Value |
|------|-------|
| Commit | `de0ff74` |
| Alembic | `0071_ai_local_engine_toggle` |
| Live assets | `index-DvLdCXoj.js`, `index-DCqqqMeP.css` |

### Production snapshot (2026-11-25) — Knowledge header stat cards

| Item | Value |
|------|-------|
| Commit | `7cb3266` |
| Alembic | `0071_ai_local_engine_toggle` |
| Live assets | `index-DvLdCXoj.js`, `index-DCqqqMeP.css` |

### Production snapshot (2026-11-25) — Dedicated AI page + templates

| Item | Value |
|------|-------|
| Commit | `1b1ea22` |
| Alembic | `0071_ai_local_engine_toggle` |
| Live assets | `index-KWIJtR7F.js`, `index-DCqqqMeP.css` |

### Production snapshot (2026-11-25) — Local/external AI toggles

| Item | Value |
|------|-------|
| Commit | `bf163b4` |
| Alembic | `0071_ai_local_engine_toggle` |
| Live assets | `index-CqCcbtZz.js`, `index-DCqqqMeP.css` |

### Production snapshot (2026-11-25) — AI auto-reply on inbound

| Item | Value |
|------|-------|
| Commit | `bd45277` |
| Alembic | `0070_ai_auto_reply_on_inbound` |
| Live assets | `index-l8IPNdmC.js`, `index-DCqqqMeP.css` |

### Production snapshot (2026-11-25) — Knowledge header filters + bulk

| Item | Value |
|------|-------|
| Commit | `7df1ea1` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-zCvcEgPX.js`, `index-CrV0a0ou.css` |

### Production snapshot (2026-11-25) — Knowledge Excel table fit

| Item | Value |
|------|-------|
| Commit | `7dd9d28` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-ByEVZLFB.js`, `index-C0ODjGws.css` |

### Production snapshot (2026-11-25) — Knowledge catalog match + Excel table

| Item | Value |
|------|-------|
| Commit | `9085d46` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-C-KrJrsk.js`, `index-De0WwqDq.css` |

### Production snapshot (2026-11-25) — Knowledge status vibrant + centered

| Item | Value |
|------|-------|
| Commit | `3dda9f2` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-DfBqik3k.js`, `index-DbUXS5X7.css` |

### Production snapshot (2026-11-25) — Knowledge brand status cards

| Item | Value |
|------|-------|
| Commit | `a9078d7` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-CGFkUqwW.js`, `index-B9VN_sIi.css` |

### Production snapshot (2026-11-25) — Brand-stat-card site-wide

| Item | Value |
|------|-------|
| Commit | `55aa8b1` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-6uSfR5tH.js`, `index-CShtYg2E.css` |

### Production snapshot (2026-11-25) — Dashboard attention green cards

| Item | Value |
|------|-------|
| Commit | `1ab2837` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-CJSzN7xO.js`, `index-BxK_NqGA.css` |

### Production snapshot (2026-11-25) — Local AI bilingual + channel isolation

| Item | Value |
|------|-------|
| Commit | `a0097bf` |
| Alembic | `0069_knowledge_article_channel` |
| Live assets | `index-DCrwCtoi.js`, `index-CxHd-WQ8.css` |
| Snapshot record | `deploy/production-snapshot-20261125-local-ai-channel-isolation.json` |

### Production snapshot (2026-11-25) — Catalog green polish + bulk Meta

| Item | Value |
|------|-------|
| Commit | `d1b1100` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DYvwuese.js`, `index-CxHd-WQ8.css` |
| Snapshot record | `deploy/production-snapshot-20261125-catalog-green-bulk-meta.json` |

### Production snapshot (2026-11-25) — Catalog UI redesign

| Item | Value |
|------|-------|
| Commit | `cd6d80b` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-5DXpXf1B.js`, `index-tpDFDDkW.css` |
| Snapshot record | `deploy/production-snapshot-20261125-catalog-ui-redesign.json` |

### Production snapshot (2026-11-25) — Catalog visibility channel-scoped proof

| Item | Value |
|------|-------|
| Commit | `9aa9201` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-CksUWsrD.js`, `index-CM0sUaIe.css` |
| Snapshot record | `deploy/production-snapshot-20261125-catalog-visibility-proof.json` |

### Production snapshot (2026-11-25) — Catalog WhatsApp visibility

| Item | Value |
|------|-------|
| Commit | `ab707d9` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-v7VRMN0i.js`, `index-COVkhPa6.css` |
| Snapshot record | `deploy/production-snapshot-20261125-catalog-visibility.json` |

### Production snapshot (2026-11-25) — Inbox waiting workbench

| Item | Value |
|------|-------|
| Commit | `a61c9f8` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-BK3lSufC.js`, `index-CAnYRp72.css` |
| Snapshot record | `deploy/production-snapshot-20261125-inbox-waiting-workbench.json` |

### Production snapshot (2026-11-25) — Dashboard attention board

| Item | Value |
|------|-------|
| Commit | `fc35ccf` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-BXdPaMLN.js`, `index-DqyTk2e7.css` |
| Snapshot record | `deploy/production-snapshot-20261125-dashboard-attention.json` |

### Production snapshot (2026-11-25) — Campaign report tabs

| Item | Value |
|------|-------|
| Commit | `867cbb7` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DZ9NTFna.js`, `index-AoHcMUYa.css` |
| Snapshot record | `deploy/production-snapshot-20261125-campaign-report-tabs.json` |

### Production snapshot (2026-11-24) — Campaign report compact + sticky recipients

| Item | Value |
|------|-------|
| Commit | `5296619` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-2LIz2zZC.js`, `index-D02f1nPH.css` |
| Snapshot record | `deploy/production-snapshot-20261124-campaign-report-compact.json` |

### Production snapshot (2026-11-24) — Campaign headers match active green

| Item | Value |
|------|-------|
| Commit | `2604405` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-D1MybPNu.js`, `index-Dx_kBA4_.css` |
| Snapshot record | `deploy/production-snapshot-20261124-campaign-header-active-green.json` |

### Production snapshot (2026-11-24) — Campaign report sticky + close

| Item | Value |
|------|-------|
| Commit | `e4ac555` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DUKWtALB.js`, `index-DnGkgl9g.css` |
| Snapshot record | `deploy/production-snapshot-20261124-campaign-report-sticky.json` |

### Production snapshot (2026-11-24) — Campaign report table green headers

| Item | Value |
|------|-------|
| Commit | `e4319bf` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-Cb9lZBCD.js`, `index-BD8d2lep.css` |
| Snapshot record | `deploy/production-snapshot-20261124-campaign-report-table.json` |

### Production snapshot (2026-11-23) — Period exclude sync Meta + campaigns

| Item | Value |
|------|-------|
| Commit | `a5ce9cc` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-0fJxtY6V.js`, `index-CP6qzJoz.css` |
| Snapshot record | `deploy/production-snapshot-20261123-period-exclude-sync.json` |

### Production snapshot (2026-11-23) — Audience UI polish

| Item | Value |
|------|-------|
| Commit | `a5fcb69` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-BxoMOdgA.js`, `index-CP6qzJoz.css` |
| Snapshot record | `deploy/production-snapshot-20261123-audience-ui-polish.json` |

### Production snapshot (2026-11-23) — Audience cards match brand stats

| Item | Value |
|------|-------|
| Commit | `e4c2d45` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-BXPqNlR2.js`, `index-CtID4NkW.css` |
| Snapshot record | `deploy/production-snapshot-20261123-audience-cards-brand.json` |

### Production snapshot (2026-11-23) — Campaign audience green cards

| Item | Value |
|------|-------|
| Commit | `9b9a29b` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-C9eIU2yV.js`, `index-Dmjh1CCz.css` |
| Snapshot record | `deploy/production-snapshot-20261123-audience-cards.json` |

### Production snapshot (2026-11-23) — Campaign exclude smart + auto DND

| Item | Value |
|------|-------|
| Commit | `efbf22c` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-BkIB2Yan.js`, `index-DTr_Ronu.css` |
| Snapshot record | `deploy/production-snapshot-20261123-exclude-smart.json` |

### Production snapshot (2026-11-23) — Campaign exclude stages

| Item | Value |
|------|-------|
| Commit | `cb6108d` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-CxKtl3Ao.js`, `index-XpdWnwCt.css` |
| Snapshot record | `deploy/production-snapshot-20261123-exclude-stages.json` |

### Production snapshot (2026-11-23) — Header filters + Excel dates

| Item | Value |
|------|-------|
| Commit | `664be25` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-QqhDL5NG.js`, `index-EBlZQDRP.css` |
| Snapshot record | `deploy/production-snapshot-20261123-header-filters-fix.json` |

### Production snapshot (2026-11-23) — Campaign audience polish

| Item | Value |
|------|-------|
| Commit | `ddc5519` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DsTNxqUj.js`, `index-DqSDUOmS.css` |
| Snapshot record | `deploy/production-snapshot-20261123-audience-polish.json` |

### Production snapshot (2026-11-23) — Campaign audience columns

| Item | Value |
|------|-------|
| Commit | `f78543e` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-CK2IoXGj.js`, `index-BBgSkdWO.css` |
| Snapshot record | `deploy/production-snapshot-20261123-audience-columns.json` |

### Production snapshot (2026-11-23) — Green column-header filters

| Item | Value |
|------|-------|
| Commit | `47dc123` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DNQBT_lU.js`, `index-BsWUhsAP.css` |
| Snapshot record | `deploy/production-snapshot-20261123-header-filters.json` |

### Production snapshot (2026-11-23) — Searchable multi-select filters

| Item | Value |
|------|-------|
| Commit | `84ffecc` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-qtsP63pi.js`, `index-7AJHoHYh.css` |
| Snapshot record | `deploy/production-snapshot-20261123-multiselect-filters.json` |

### Production snapshot (2026-11-22) — Interests parity with tags

| Item | Value |
|------|-------|
| Commit | `7b86e54` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-Ca7NH6EN.js`, `index-DCfk6lGe.css` |
| Snapshot record | `deploy/production-snapshot-20261122-interests-parity.json` |

### Production snapshot (2026-11-22) — Knowledge UI brand polish

| Item | Value |
|------|-------|
| Commit | `b5c9bdc` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DBKgyvy6.js`, `index-DCfk6lGe.css` |
| Snapshot record | `deploy/production-snapshot-20261122-knowledge-ui-polish.json` |

### Production snapshot (2026-11-22) — AI control panel status UI

| Item | Value |
|------|-------|
| Commit | `791f7e2` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-DwMWz7lw.js`, `index-BnL6m3sE.css` |
| Snapshot record | `deploy/production-snapshot-20261122-ai-control-ui.json` |

### Production snapshot (2026-11-22) — Bilingual catalog + clarifying dialogue

| Item | Value |
|------|-------|
| Commit | `191196a` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-XzxrybLR.js`, `index-Ds0DWfmF.css` |
| Snapshot record | `deploy/production-snapshot-20261122-bilingual-clarify.json` |

### Production snapshot (2026-11-22) — Internal AI engine upgrade

| Item | Value |
|------|-------|
| Commit | `6e754c9` |
| Alembic | `0068_internal_ai_feedback` |
| Live assets | `index-CJ_s0gMW.js`, `index-Ds0DWfmF.css` |
| Snapshot record | `deploy/production-snapshot-20261122-internal-ai.json` |

### Production snapshot (2026-11-22) — AI agent control panel

| Item | Value |
|------|-------|
| Commit | `dc90c8e` |
| Alembic | `0067_ai_agent_control_panel` |
| Live assets | `index-C6a0zhtH.js`, `index-Ds0DWfmF.css` |
| Snapshot record | `deploy/production-snapshot-20261122-ai-agent-control.json` |

### Production snapshot (2026-11-22) — Branch logo on orgs + invoices

| Item | Value |
|------|-------|
| Commit | `e8e85f1` |
| Alembic | `0066_organization_logo` |
| Live assets | `index-DrxMk3Zn.js`, `index-DQMzW1yI.css` |
| Snapshot record | `deploy/production-snapshot-20261122-branch-logo.json` |

### Production snapshot (2026-11-22) — Message Library center-align

| Item | Value |
|------|-------|
| Commit | `36f3d5d` |
| Alembic | `0065_composer_library` |
| Live assets | `index-Cbda4Kof.js`, `index-BH4Qn_C4.css` |
| Snapshot record | `deploy/production-snapshot-20261122-composer-library-center.json` |

### Production snapshot (2026-11-22) — Message Library compact rows

| Item | Value |
|------|-------|
| Commit | `636e5fa` |
| Alembic | `0065_composer_library` |
| Live assets | `index-BFWXxohz.js`, `index-bSVzo8ze.css` |
| Snapshot record | `deploy/production-snapshot-20261122-composer-library-compact.json` |

### Production snapshot (2026-11-22) — Message Library table

| Item | Value |
|------|-------|
| Commit | `b9da59f` |
| Alembic | `0065_composer_library` |
| Live assets | `index-BMmt8Zb9.js`, `index-DMhpXSTu.css` |
| Snapshot record | `deploy/production-snapshot-20261122-composer-library-table.json` |



### Production snapshot (2026-10-06) — Campaign never-sent isolation live

| Item | Value |
|------|-------|
| Commit | `0aeeb60` |
| Alembic | `0062_instagram_accounts` |
| Live assets | `index-DtppAWDx.js`, `index-B8Zc_O7B.css` |
| Server backup | `/opt/watesly/backups/20261006-172727` |
| Snapshot record | `deploy/production-snapshot-20261006-campaign-never-sent.json` |

**Includes:** PR #124 campaign filter for contacts never messaged before.

### Production snapshot (2026-09-19) — Inbox +conversation fix live

| Item | Value |
|------|-------|
| Commit | `8c22655` |
| Alembic | `0062_instagram_accounts` |
| Live assets | `index-B-yy-DwN.js`, `index-B8Zc_O7B.css` |
| Server backup | `/opt/watesly/backups/20260919-180139` |
| Snapshot record | `deploy/production-snapshot-20260919-inbox-start.json` |

**Includes:** PR #123 inbox start for archived/snoozed threads.

### Production snapshot (2026-09-10) — Forgot password live

| Item | Value |
|------|-------|
| Commit | `76ee6ad` |
| Alembic | `0062_instagram_accounts` |
| Live assets | `index-BDO3lewv.js`, `index-B8Zc_O7B.css` |
| Server backup | `/opt/watesly/backups/20260910-091231` |
| Snapshot record | `deploy/production-snapshot-20260910-forgot-password.json` |

**Includes:** self-service forgot/reset password via email (PR #122).

### Production snapshot (2026-08-30) — Account Tools live

| Item | Value |
|------|-------|
| Commit | `53dd811` |
| Alembic | `0061_organization_branch_limits` |
| Live assets | `index-qXe1YU0r.js`, `index-DQqT_K6S.css` |
| Server backup | `/opt/watesly/backups/20260830-170118` |
| Snapshot record | `deploy/production-snapshot-20260830-account-tools.json` |

### Production snapshot (2026-08-30) — pre Account Tools backup

| Item | Value |
|------|-------|
| Commit | `47c7721` |
| Git backup tag | `backup/published-pre-account-tools-20260830-164059` |
| Live assets | `index-DYQS9EAZ.js`, `index-BYWFz4_-.css` |
| Snapshot record | `deploy/production-snapshot-20260830.json` |
| Server DB backup | Run on VPS: `bash /opt/watesly/deploy/backup-server.sh` (SSH not available from Cloud Agent) |

### Production snapshot (2026-08-22) — previous documented baseline

| Item | Value |
|------|-------|
| Commit | `1114cae` |
| Alembic | `0058_whatsapp_branding` |
| Backend | `0.28.0` |
| Frontend | `0.32.5` |
| Live assets | `index-DD45zkrQ.js`, `index-B4sBDhS-.css` |
| Snapshot record | `deploy/production-snapshot-20260822.json` |

**Includes:** PR #96 WhatsApp accounts table; PR #97 knowledge horizontal table; branding + mobile table fixes.

### Production snapshot (2026-08-21)

| Item | Value |
|------|-------|
| Commit | `d43b0eb` |
| Alembic | `0057_account_email_notifications` |
| Frontend | `0.32.5` |
| Live assets | `index-BmF7wnjs.js`, `index-DeCmc5dC.css` |
| Snapshot record | `deploy/production-snapshot-20260821.json` |

**Includes:** PR #86 email notifications + catalog order PDF emails; PR #87 team page UI.

### Production snapshot (2026-08-20)

| Item | Value |
|------|-------|
| Commit | `c550ca1` |
| Alembic | `0056_whatsapp_meta_health` |
| Frontend | `0.32.5` |
| Backend | `0.28.0` |
| Live assets | `index-CNNlhcHB.js`, `index-C9piTbv5.css` |
| Snapshot record | `deploy/production-snapshot-20260820.json` |

**Status:** GitHub `main` + `cursor/production-unified-813f` aligned at **`1114cae`** as of 2026-08-22 (see `deploy/VERSION.json`).

### Production snapshot (2026-08-16)

| Item | Value |
|------|-------|
| Commit | `c550ca1` |
| Alembic | `0056_whatsapp_meta_health` |
| Server backup | run before deploy — see `/opt/watesly/backups/latest` |
| Snapshot record | `deploy/production-snapshot-20260816.json` |

Previous snapshot: `deploy/production-snapshot-20260814.json` (commit `04ad119`, Alembic `0056`).

### Production snapshot (2026-08-14)

| Item | Value |
|------|-------|
| Commit | `41c322e` |
| Alembic | `0056_whatsapp_meta_health` |
| Server backup | see `/opt/watesly/backups/latest` after sync |
| Snapshot record | `deploy/production-snapshot-20260814.json` |

Previous snapshot: `deploy/production-snapshot-20260812.json` (commit `c3cbc46`, Alembic `0055`).

## Server

| Item | Value |
|------|-------|
| Host | `64.226.69.159` |
| App path | `/opt/watesly` |
| Compose | `/opt/watesly/backend/compose.prod.yaml` |
| Site | https://www.watesly.com |
| API | https://api.watesly.com |

## Backup

Run on the server (as root):

```bash
bash /opt/watesly/deploy/backup-server.sh
```

Backups are stored under `/opt/watesly/backups/<timestamp>/` with a `latest` symlink.

Contents: PostgreSQL dump, MinIO data, Redis snapshot, `.env`, Caddyfile, project config tarball, manifest.

## Deploy

From a machine with the deploy SSH key:

```bash
export DEPLOY_SSH_KEY_FILE=~/.ssh/watesly-deploy
bash deploy/push-and-deploy.sh
```

Or on the server directly:

```bash
cd /opt/watesly
git fetch origin cursor/production-unified-813f
git checkout cursor/production-unified-813f
git pull origin cursor/production-unified-813f
bash deploy/upgrade-production.sh
```

## Site content snapshot

Production marketing content (company info, clients, landing copy) is stored in the database table `platform_site_config`.

A JSON snapshot from production (2026-08-09) is kept at:

`backend/data/production_snapshots/platform_site_config_2026-08-09.json`

To restore site content on a fresh database:

```bash
cd backend
python scripts/restore_site_config_snapshot.py \
  data/production_snapshots/platform_site_config_2026-08-09.json
```

## Email (SMTP / Brevo) — team invitations

Watesly sends email when you **invite an employee** from **الموظفون**.

### Recommended: Brevo API (works on DigitalOcean — HTTPS, no blocked SMTP ports)

```env
APP_PUBLIC_URL=https://www.watesly.com
BREVO_API_KEY=xkeysib-...
SMTP_FROM_EMAIL=info@watesly.com
SMTP_FROM_NAME=Watesly
```

Create the key at [Brevo → SMTP & API → API Keys](https://app.brevo.com/settings/keys/api). Verify sender `info@watesly.com` under **Senders & Domains**.

**Quick activate on server** (after you have the key):

```bash
ssh root@64.226.69.159
/opt/watesly/deploy/activate-brevo.sh xkeysib-YOUR_KEY
```

### تفعيل Brevo — خطوات يدوية (مرة واحدة)

الكود على السيرفر جاهز، لكن `BREVO_API_KEY` فارغ حالياً. GoDaddy SMTP محجوب من DigitalOcean؛ Brevo API يعمل عبر HTTPS.

1. **فعّل MFA لبريد info@watesly.com** (Microsoft 365 عبر GoDaddy):
   - افتح https://email.secureserver.net
   - سجّل دخول `info@watesly.com`
   - أكمل إعداد Microsoft Authenticator على جوالك (مطلوب مرة واحدة)
2. **ادخل Brevo**: https://login.brevo.com بحساب `admin@watesly.com` (أو أنشئ حساباً جديداً وتحقق من البريد)
3. **أنشئ API Key**: Settings → SMTP & API → API Keys → `Watesly Production`
4. **تحقق من المرسل**: Senders & Domains → `info@watesly.com` (أو domain `watesly.com` + سجلات DNS)
5. **على السيرفر**:
   ```bash
   /opt/watesly/deploy/activate-brevo.sh xkeysib-...
   ```
6. **اختبر**: من لوحة Watesly → **الموظفون** → دعوة موظف

**الحالة الحالية على الإنتاج:** `BREVO_API_KEY` فارغ → `is_brevo_configured()=False` → الدعوات لا تُرسل فعلياً رغم ظهور واجهة الدعوة.

### إشعارات البريد (Inbox + طلبات الكتالوج)

بعد تفعيل Brevo:

1. من Watesly → **المطور** → تبويب **«البريد»**
2. أدخل عناوين الإشعارات (مثل `info@watesly.com`)
3. اختياري: بريد منفصل لطلبات الكتالوج (يُرفق PDF الفاتورة)
4. اضغط **اختبار** للتأكد

**ما يُرسل تلقائياً:**

| الحدث | البريد |
|-------|--------|
| دعوة موظف | من «الموظفون» (موجود مسبقاً) |
| رسالة WhatsApp / SLA / قالب | نسخة إلى `notification_emails` |
| طلب كتالوج جديد | إلى `catalog_order_emails` + **PDF فاتورة** |

Env اختياري على السيرفر:

```env
NOTIFICATION_EMAILS=info@watesly.com
CATALOG_ORDER_EMAILS=orders@watesly.com
```

### Alternative: Brevo SMTP on port 2525

```env
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=2525
SMTP_USERNAME=your-login@smtp-brevo.com
SMTP_PASSWORD=your-smtp-key
SMTP_FROM_EMAIL=info@watesly.com
SMTP_USE_TLS=true
SMTP_USE_SSL=false
```

GoDaddy direct SMTP (`smtpout.secureserver.net:587`) is blocked from DigitalOcean droplets.

Test:

```bash
cd /opt/watesly/backend
docker compose -f compose.prod.yaml exec api python3 -c "from app.services.email import is_email_configured; print(is_email_configured())"
```


Migration chain ends at **`0055_contact_reachability`**. Recent migrations include branch admin enum fix (0054), catalog orders (0053), and contact reachability scoring (0055).
