# 0233: "a person will reply" is no end of an agent's work (REQ-050)

An agent could tell somebody that a person will reply or check something, and then call its work done. No To do opened, so nobody was told and the person waited. Now the last message of an agent decides: when it leaves something to a person, the work is handed over and the To do opens. A sentence about a later step ("once you send the file, our team will check it") is not meant. The message itself still goes out.

New functions `app._agent_says_person` and `app._agent_leaves_it`, one change in `app._agent_finished`. After a rollback the older image still works.

Extra time in other words ("we are offering you two free days") is refused too, like every other gift.
