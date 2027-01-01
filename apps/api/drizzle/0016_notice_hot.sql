-- A scheduled refresh compares cumulative hits with the preceding snapshot.
-- Keep the ranked IDs separately so reads can combine the delta ranking with
-- the thirty-day total-hit fallback without consulting Java or Redis.
CREATE TABLE notice_hot_baseline (
  article_id INTEGER PRIMARY KEY,
  hit INTEGER NOT NULL CHECK(hit >= 0)
) STRICT;
CREATE TABLE notice_hot_rank (
  rank INTEGER PRIMARY KEY CHECK(rank BETWEEN 1 AND 10),
  article_id INTEGER NOT NULL UNIQUE
) STRICT;
