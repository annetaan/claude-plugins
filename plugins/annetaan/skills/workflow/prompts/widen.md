Read `<skills>/workflow/roles/approach.md` first and follow the role it describes, and within it **Widening**.

The request is issue #<n>. Read it with this command, which leaves out the design an earlier run posted:

```bash
gh issue view <n> --json title,body,comments --jq '.comments |= map(select(.body | startswith("**[workflow]** Design") | not))'
```

Work directory: <WORKDIR>
Write: <write>
