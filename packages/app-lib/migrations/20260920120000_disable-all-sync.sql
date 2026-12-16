-- Syncing between instances (game options, command history, hotbars,
-- servers, resource/data packs) and across devices is permanently disabled.
-- The combined screenshots view is not a sync and keeps its settings.
UPDATE sync_feature_settings
SET globally_enabled = 0, new_instance_default = 0
WHERE feature != 'screenshots';

UPDATE instance_sync_preferences
SET enabled = 0
WHERE feature != 'screenshots';

UPDATE settings
SET sync_theme_across_devices = 0,
	sync_behavior_across_devices = 0,
	sync_features_across_devices = 0;
