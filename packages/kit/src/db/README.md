# @almash/kit/db
`Repo` over Postgres (`postgres.ts`, loaded by path), the staff door (`createDoor`: `app.door(p_staff, p_aal, p_call, p_name, p)` with calls admin/staff/ops _read/_do), friendly error text, refusal mapping, personal-data masking.
Wire up: `DATABASE_URL`; `app.door` from sql/door.sql.tmpl with one `when` per allowed name; a request-scoped `cache` for reads.
