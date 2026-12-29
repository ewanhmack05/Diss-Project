BEGIN;
-- Every table annotation-store has - test_sql.py fails if one's missing.
TRUNCATE "Collections", "CollectionMembers", "CollectionInvites", "AnnotationGroups", "Annotations", "CellCountGroups", "CellCounts",
  "RegionsOfInterest", "ImageAdjustments", "UserPresets", "UserPreferences", "ViewedAreas", "SlideTags", "KnownNames",
  history."ChangeSets", history."Entries", history."Snapshots", history."SentVersions";
COMMIT;
