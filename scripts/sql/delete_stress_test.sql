-- What seed_stress.py added, and the copies clean_stress.py's deletes left
-- in the history - those are whole rows, so a big run can be a lot of it.
-- Snapshots of a collection that had any go too: they hold copies of the rows,
-- and are only there to make a rollback quicker.
BEGIN;
DELETE FROM history."Snapshots" WHERE "CollectionId" IN (
  SELECT "CollectionId" FROM "Annotations" WHERE "Notes" = 'stress-test'
  UNION SELECT "CollectionId" FROM "CellCounts" WHERE "Notes" = 'stress-test'
  UNION SELECT "CollectionId" FROM history."Entries" WHERE "Before" ->> 'Notes' = 'stress-test');
DELETE FROM "Annotations" WHERE "Notes" = 'stress-test';
DELETE FROM "CellCounts" WHERE "Notes" = 'stress-test';
-- Only empty ones, as someone may have put their own in since.
DELETE FROM "AnnotationGroups" g WHERE g."Notes" = 'stress-test' AND NOT EXISTS (SELECT 1 FROM "Annotations" a WHERE a."GroupId" = g."Id");
DELETE FROM history."Entries" WHERE "Before" ->> 'Notes' = 'stress-test';
COMMIT;
