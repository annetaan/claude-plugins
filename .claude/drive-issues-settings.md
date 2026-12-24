---
merge-resolver-files: [plugins/*/.claude-plugin/plugin.json, tests/role-ceilings.json]
skills:
  - label: ex-workflow
    skill: annetaan:ex-workflow
    for: every change to this repository
    default: true
---
