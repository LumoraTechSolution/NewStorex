-- V125 — the offline licence (M7-08).
--
-- Production StoreX never talks to the internet (ROADMAP §E, 2026-11-19), so the licence cannot
-- come down from the cloud the way M4-09's entitlement does. It is a key the vendor signs with
-- Ed25519 and the shop pastes in; the till checks the signature against a public key baked into
-- the jar. See LicenceKey for the format and scripts/licence.mjs for the issuing side.
--
-- ## One row
--
-- A till has one licence at a time. Keyed on a constant rather than on the tenant because the
-- licence is about the machine (it names the machine code), not about the shop data — a restored
-- backup on a new PC brings the shop with it and must not bring the licence.
--
-- ## Not a policy table
--
-- The key is stored verbatim and re-verified on every read. Nothing here is trusted on its own:
-- editing licence_id or pasting a hand-made key into this column gets a signature failure, not
-- a licensed till.

CREATE TABLE licence (
    id                  smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),

    -- The key exactly as pasted. Null on a till that has never had one (an upgraded pilot till).
    licence_key         text,
    -- Copied out of the key for support conversations ("which key is on that till?"). Never read
    -- back as a fact — the verified key is.
    licence_id          text,
    installed_at        timestamptz,

    -- When this till was first seen running without a valid key: the start of its 14-day grace.
    -- Cleared when a valid key is installed, set again the first time it stops being valid (a
    -- backup restored onto a different PC, say).
    first_unlicensed_at timestamptz,

    -- The latest time this till has seen. Expiry is judged against max(now, last_seen_at), so
    -- winding the PC's clock back does not wind the licence back with it.
    last_seen_at        timestamptz NOT NULL DEFAULT now(),

    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_licence_updated_at BEFORE UPDATE ON licence
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE licence IS
    'The offline licence key for this till (M7-08). Re-verified on every read; at most one row.';
