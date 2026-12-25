-- In the test database a To do for an Admin needs its reason in app.todo_rule.admin_only (REQ-112): a new Admin kind without one fails.
do $$ begin execute format('alter database %I set app.todo_strict = ''on''', current_database()); end $$;
