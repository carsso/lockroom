-- Session ids are now stored as a SHA-256 hash and Discord tokens encrypted: old rows can't be used.
delete from sessions;
