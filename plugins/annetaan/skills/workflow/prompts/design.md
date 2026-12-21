Read `<skills>/workflow/roles/design.md` first and follow the role it describes.

The request is issue #<n>. Read it with `gh issue view <n> --json title,body,labels,comments`.
<if express>

Express: this run asks the user only a question that cannot be taken back.
<end>
<if ask>

Decisions: ask. No question counts as one that can be taken back, and a fork in technology, infrastructure, database or delivery that the request and the code leave open is an open question too.
<end>

Work directory: <WORKDIR>

Scratch: <WORKDIR>/scratch/design
