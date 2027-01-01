# No follow-up is sent at night, and what the team asks an agent to send goes out (platform REQ-145)

Before: follow-ups to a lead are made between 9 in the morning and 8 in the evening in Toronto, but one that waited, for example for the next day's budget, could leave just after midnight. And an agent refused what one of the team asked it to send when a colleague had written to that person within two hours.

Now (0272):

- A follow-up that no agent finished by 8 in the evening is taken off the list. The morning makes it again. One that was begun keeps its record as cancelled.
- What one of the team asks an agent to send goes out. The checks on money and promises stay as they are.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzz_agents_learn.sql`, its last part.

A colleague's text after an agent's text to the same person is learned from again (the two were kept under different names since the change before this one).
