-- In the test database a To do for an Admin needs its reason in app.todo_rule.admin_only (REQ-112): a new Admin kind without one fails.
-- A trigger that runs before the rules, because the user of the tests may not change settings of the database.
create function test.todo_strict() returns trigger language plpgsql as $$ begin
  if coalesce(current_setting('app.todo_strict', true), '') = '' then perform set_config('app.todo_strict', 'on', true); end if; return new;
end $$;
create trigger a_todo_strict before insert on app.todo for each row execute function test.todo_strict();
