-- Photo exchange setup. Only needed if you want to actually see each
-- other's photos. Skip it and the page still works — photos just stay
-- on whichever phone uploaded them.
--
-- 1. New Supabase project.
-- 2. Storage > New bucket > name it "moments" > tick Public bucket.
-- 3. SQL Editor > paste everything below > Run.
-- 4. Settings > API > copy Project URL and the anon public key into
--    CONFIG.supabaseUrl and CONFIG.supabaseKey in index.html.

-- Anyone with the link can read the photos.
create policy "read moments"
on storage.objects for select
using ( bucket_id = 'moments' );

-- Anyone with the link can add a photo.
create policy "add moments"
on storage.objects for insert
with check ( bucket_id = 'moments' );

-- Needed because the page re-uploads to the same filename if you
-- pick a different photo for a day.
create policy "replace moments"
on storage.objects for update
using ( bucket_id = 'moments' )
with check ( bucket_id = 'moments' );


-- ------------------------------------------------------------------
-- Worth knowing: this is wide open to anyone who has the URL. That's
-- the right trade for a 5-day page only two people know about, but it
-- means don't put anything on here you'd mind a stranger finding, and
-- delete the bucket when the trip's over.
--
-- If you'd rather lock it down, the small version is a Netlify function
-- that holds the service key and checks the passphrase server-side
-- before it'll hand back a signed upload URL. About an hour's work.
-- ------------------------------------------------------------------
