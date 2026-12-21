<if standalone>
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
<end>
<if issue>
Read `<skills>/workflow/roles/design.md` first and follow the role it describes, and within it **Detailing an issue** in `<skills>/workflow/roles/design.md`.

The issue: #<n>
The parent: #<P>
Waits on: the issues in `parent.waitsOn` of `project.sh <P>`, or none
The format of an issue: <plugin>/shared/format.md
The script that reads a project: <plugin>/scripts/project.sh, which you run as `project.sh <P>` and `project.sh <P> --check <n>` with that path

Work directory: <WORKDIR>
Design: <WORKDIR>/design.md
Handover notes: <WORKDIR>/notes.md
<if express>

Express: nobody reviews this issue's pull request before it merges.
<end>
<if ask>

Decisions: ask. No question counts as one that can be taken back, and a fork in technology, infrastructure, database or delivery that the request and the code leave open is an open question too.
<end>

Scratch: <WORKDIR>/scratch/design
<end>
