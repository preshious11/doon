-- Close text prompt, version 3: the result is never rounded. The model kept writing 2.9R for 2.98R and every try was rejected.
update ai_prompts set is_active = false where key = 'close_text' and is_active;
insert into ai_prompts (key, version, text, is_active, notes)
select 'close_text', 3, text || '

Never round the result. If the facts say 2.98R, write 2.98R: not 3R and not 2.9R.', true, 'Version 3: version 2 plus the rule that the result is never rounded.'
from ai_prompts where key = 'close_text' and version = 2;
