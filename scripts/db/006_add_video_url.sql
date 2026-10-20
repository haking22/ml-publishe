-- Profile video link (YouTube or Matterport) that goes into every listing
ALTER TABLE users ADD COLUMN IF NOT EXISTS video_url VARCHAR(300);
