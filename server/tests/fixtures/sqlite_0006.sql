-- Schema of the SQLite database at its last revision (0006), dumped with sqlite3 .schema.
-- app.tools.migrate_sqlite copies databases of this shape into Postgres.
CREATE TABLE alembic_version (
	version_num VARCHAR(32) NOT NULL,
	CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);
CREATE TABLE channels (
	id VARCHAR(36) NOT NULL,
	title VARCHAR(255) NOT NULL,
	chat_id VARCHAR(64) NOT NULL,
	is_test BOOLEAN NOT NULL,
	position INTEGER NOT NULL,
	created_at DATETIME NOT NULL,
	CONSTRAINT pk_channels PRIMARY KEY (id)
);
CREATE TABLE reviews (
	id VARCHAR(36) NOT NULL,
	artist_query VARCHAR(300) NOT NULL,
	album_query VARCHAR(300) NOT NULL,
	status VARCHAR(16) NOT NULL,
	post_mode VARCHAR(16) NOT NULL,
	body JSON,
	tech JSON NOT NULL,
	tech_auto JSON NOT NULL,
	cover_id VARCHAR(36),
	lookup_status VARCHAR(16) NOT NULL,
	lookup_error TEXT,
	created_at DATETIME NOT NULL,
	updated_at DATETIME NOT NULL, year_query INTEGER, label_query VARCHAR(300),
	CONSTRAINT pk_reviews PRIMARY KEY (id),
	CONSTRAINT fk_reviews_cover_id_covers FOREIGN KEY(cover_id) REFERENCES covers (id) ON DELETE SET NULL,
	CONSTRAINT ck_reviews_review_status CHECK (status IN ('draft', 'scheduled', 'published', 'missed')),
	CONSTRAINT ck_reviews_post_mode CHECK (post_mode IN ('caption', 'text')),
	CONSTRAINT ck_reviews_lookup_status CHECK (lookup_status IN ('pending', 'running', 'done', 'failed'))
);
CREATE INDEX ix_reviews_status ON reviews (status);
CREATE INDEX ix_reviews_updated_at ON reviews (updated_at);
CREATE TABLE covers (
	id VARCHAR(36) NOT NULL,
	review_id VARCHAR(36) NOT NULL,
	origin VARCHAR(16) NOT NULL,
	source VARCHAR(64),
	public_url TEXT,
	path VARCHAR(255) NOT NULL,
	thumbnail_path VARCHAR(255),
	width INTEGER NOT NULL,
	height INTEGER NOT NULL,
	position INTEGER NOT NULL,
	created_at DATETIME NOT NULL, source_format VARCHAR(16),
	CONSTRAINT pk_covers PRIMARY KEY (id),
	CONSTRAINT fk_covers_review_id_reviews FOREIGN KEY(review_id) REFERENCES reviews (id) ON DELETE CASCADE,
	CONSTRAINT ck_covers_cover_origin CHECK (origin IN ('upload', 'deadwax'))
);
CREATE INDEX ix_covers_review_id ON covers (review_id);
CREATE TABLE dossiers (
	review_id VARCHAR(36) NOT NULL,
	payload JSON NOT NULL,
	deadwax_version VARCHAR(32) NOT NULL,
	generated_at DATETIME NOT NULL, tag_suggestions JSON DEFAULT '[]' NOT NULL,
	CONSTRAINT pk_dossiers PRIMARY KEY (review_id),
	CONSTRAINT fk_dossiers_review_id_reviews FOREIGN KEY(review_id) REFERENCES reviews (id) ON DELETE CASCADE
);
CREATE TABLE publications (
	id VARCHAR(36) NOT NULL,
	review_id VARCHAR(36) NOT NULL,
	channel_id VARCHAR(36),
	kind VARCHAR(16) NOT NULL,
	mode VARCHAR(16) NOT NULL,
	message_id INTEGER,
	silent BOOLEAN NOT NULL,
	scheduled_at DATETIME,
	published_at DATETIME,
	edited_at DATETIME,
	error TEXT,
	created_at DATETIME NOT NULL, cover_id VARCHAR(36), claimed_at DATETIME,
	CONSTRAINT pk_publications PRIMARY KEY (id),
	CONSTRAINT fk_publications_channel_id_channels FOREIGN KEY(channel_id) REFERENCES channels (id) ON DELETE SET NULL,
	CONSTRAINT fk_publications_review_id_reviews FOREIGN KEY(review_id) REFERENCES reviews (id) ON DELETE CASCADE,
	CONSTRAINT ck_publications_publication_kind CHECK (kind IN ('channel', 'test')),
	CONSTRAINT ck_publications_post_mode CHECK (mode IN ('caption', 'text'))
);
CREATE INDEX ix_publications_channel_id ON publications (channel_id);
CREATE INDEX ix_publications_review_id ON publications (review_id);
CREATE INDEX ix_publications_scheduled_at ON publications (scheduled_at);
CREATE TABLE album_cache (
	url VARCHAR(2048) NOT NULL,
	tracks JSON NOT NULL,
	fetched_at DATETIME NOT NULL,
	CONSTRAINT pk_album_cache PRIMARY KEY (url)
);
INSERT INTO alembic_version (version_num) VALUES ('0006');
