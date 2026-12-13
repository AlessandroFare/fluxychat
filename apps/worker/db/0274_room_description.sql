-- Room info panel (NW-105) reads rooms.description; the column never
-- existed in the baseline schema or any earlier migration, so the panel
-- query failed with SQLITE_ERROR on schema-faithful databases.
ALTER TABLE rooms ADD COLUMN description TEXT;
