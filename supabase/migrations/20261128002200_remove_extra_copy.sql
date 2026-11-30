-- Removes wording that was added without being asked for: the intro and end-marker text in the terms agreement, the separate wording for
-- the one-time terms screen, the line under the name sheet title, and the new wording for the platforms and watchlist setup steps.
delete from app_copy where key in ('legal.modal.intro', 'legal.endMarker', 'legal.returning.title', 'legal.returning.intro', 'profile.name.line',
  'setup.platforms.title', 'setup.platforms.line', 'setup.platforms.button', 'setup.watchlist.line', 'setup.watchlist.button');
update app_copy set text = 'Pick assets to follow' where key = 'setup.watchlist.title';
